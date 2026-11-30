package io.github.e2e_next.pond.ui.item

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.ApiException
import io.github.e2e_next.pond.data.Item
import io.github.e2e_next.pond.data.PondApi
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException

data class ItemState(
    val item: Item? = null,
    val loading: Boolean = true,
    val error: Boolean = false,
    /** How many of it the cart holds already. */
    val inCart: Int = 0,
    /** How many to add, 1 up to what the stock leaves. */
    val quantity: Int = 1,
    val adding: Boolean = false,
    /** The last add went through. */
    val added: Boolean = false,
    /** The server's text when the last add failed, or null for no answer at all. */
    val addError: String? = null,
    val addFailed: Boolean = false,
) {
    /** What the stock leaves once the cart's are counted. */
    val available: Int get() = ((item?.stock ?: 0) - inCart).coerceAtLeast(0)
}

/**
 * The item and how many of it the cart holds (GET /items/{id} and GET /cart). Add to cart sends
 * PUT /cart/items/{id} with the cart's quantity and the chosen one together, so the item's line
 * grows by what was chosen, and [onCart] gives the new count to the cart tab's badge.
 */
class ItemViewModel(
    private val api: PondApi,
    private val itemId: String,
    private val onCart: (Int) -> Unit,
) : ViewModel() {
    private val _state = MutableStateFlow(ItemState())
    val state: StateFlow<ItemState> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        _state.update { it.copy(loading = true, error = false) }
        viewModelScope.launch {
            try {
                val (item, cart) = coroutineScope {
                    val item = async { api.item(itemId) }
                    val cart = async { api.cart() }
                    item.await() to cart.await()
                }
                onCart(cart.count)
                _state.update {
                    it.copy(
                        item = item,
                        inCart = cart.items.firstOrNull { line -> line.item.id == itemId }?.quantity ?: 0,
                        quantity = 1,
                        loading = false,
                    )
                }
            } catch (_: IOException) {
                _state.update { it.copy(loading = false, error = true) }
            }
        }
    }

    /** The item and the cart read again in place, leaving the last add's result as it is. */
    private suspend fun refresh() {
        try {
            val (item, cart) = coroutineScope {
                val item = async { api.item(itemId) }
                val cart = async { api.cart() }
                item.await() to cart.await()
            }
            onCart(cart.count)
            _state.update {
                val inCart = cart.items.firstOrNull { line -> line.item.id == itemId }?.quantity ?: 0
                val available = (item.stock - inCart).coerceAtLeast(0)
                it.copy(item = item, inCart = inCart, quantity = it.quantity.coerceIn(1, available.coerceAtLeast(1)))
            }
        } catch (_: IOException) {
            // The page keeps what it had; the next add asks the server again.
        }
    }

    fun less() = _state.update { it.copy(quantity = (it.quantity - 1).coerceAtLeast(1), added = false, addError = null, addFailed = false) }

    fun more() = _state.update {
        it.copy(quantity = (it.quantity + 1).coerceAtMost(it.available.coerceAtLeast(1)), added = false, addError = null, addFailed = false)
    }

    fun add() {
        val s = _state.value
        if (s.adding || s.item == null || s.available <= 0) return
        _state.update { it.copy(adding = true, added = false, addError = null, addFailed = false) }
        viewModelScope.launch {
            try {
                val cart = api.setCartQuantity(itemId, s.inCart + s.quantity)
                onCart(cart.count)
                _state.update {
                    it.copy(
                        adding = false,
                        added = true,
                        inCart = cart.items.firstOrNull { line -> line.item.id == itemId }?.quantity ?: 0,
                        quantity = 1,
                    )
                }
            } catch (e: ApiException) {
                _state.update { it.copy(adding = false, addError = e.message, addFailed = true) }
                // Someone else took what was left: read the item and the cart again, so the stock and
                // Add to cart say what there is now, and the server's text stays.
                if (e.status == 409) refresh()
            } catch (_: IOException) {
                _state.update { it.copy(adding = false, addFailed = true) }
            }
        }
    }
}
