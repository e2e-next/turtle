package io.github.e2e_next.pond.ui.checkout

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.Address
import io.github.e2e_next.pond.data.ApiException
import io.github.e2e_next.pond.data.OrderResult
import io.github.e2e_next.pond.data.PondApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException
import java.util.UUID

/** Why the order did not go through. */
sealed interface OrderProblem {
    /** 409 out_of_stock: the server's text names the item, [itemId] is the line that is short. */
    data class OutOfStock(val text: String, val itemId: String?) : OrderProblem
    /** Any other answer the server gave: its text when it sent one. */
    data class Server(val status: Int, val text: String?) : OrderProblem
    data object Network : OrderProblem
}

data class CheckoutState(
    /** What is being ordered, as the cart last answered: until it does, what the cart showed. */
    val count: Int,
    val total: Long,
    val name: String = "",
    val phone: String = "",
    val line1: String = "",
    val city: String = "",
    val postcode: String = "",
    val placing: Boolean = false,
    val problem: OrderProblem? = null,
    val order: OrderResult? = null,
) {
    /** Every field has something in it: Place order is enabled only then. */
    val complete: Boolean get() = listOf(name, phone, line1, city, postcode).all { it.isNotBlank() }
}

/**
 * The address form and POST /orders {address}. The cart is read (GET /cart) as the page opens and
 * after an order that failed, so the count and total said above the form are what is ordered. On
 * 201 the cart is empty, so [onCart] sets the cart tab's badge to 0.
 */
class CheckoutViewModel(
    private val api: PondApi,
    private val onCart: (Int) -> Unit,
    count: Int,
    total: Long,
) : ViewModel() {
    /** One for the page: Try again sends the same order, not another one. */
    private val orderKey = UUID.randomUUID().toString()
    private val _state = MutableStateFlow(CheckoutState(count = count, total = total))
    val state: StateFlow<CheckoutState> = _state.asStateFlow()

    init {
        readCart()
    }

    private fun readCart() {
        viewModelScope.launch {
            try {
                val cart = api.cart()
                onCart(cart.count)
                _state.update { it.copy(count = cart.count, total = cart.total) }
            } catch (_: IOException) {
                // What the cart showed stays.
            }
        }
    }

    fun onName(value: String) = _state.update { it.copy(name = value) }
    fun onPhone(value: String) = _state.update { it.copy(phone = value) }
    fun onLine1(value: String) = _state.update { it.copy(line1 = value) }
    fun onCity(value: String) = _state.update { it.copy(city = value) }
    fun onPostcode(value: String) = _state.update { it.copy(postcode = value) }

    fun dismissProblem() = _state.update { it.copy(problem = null) }

    fun place() {
        val s = _state.value
        if (!s.complete || s.placing || s.order != null) return
        _state.update { it.copy(placing = true, problem = null) }
        viewModelScope.launch {
            try {
                val order = api.placeOrder(
                    Address(name = s.name.trim(), phone = s.phone.trim(), line1 = s.line1.trim(), city = s.city.trim(), postcode = s.postcode.trim()),
                    key = orderKey,
                )
                onCart(0)
                _state.update { it.copy(placing = false, order = order) }
            } catch (e: ApiException) {
                val problem = if (e.code == ApiException.OUT_OF_STOCK) {
                    OrderProblem.OutOfStock(e.message.orEmpty(), e.itemId)
                } else {
                    // A server error's text is "Internal Server Error" or the like: only an answer in
                    // the API's shape (`{error, message}`) has words for a person.
                    OrderProblem.Server(e.status, e.message?.takeIf { e.status < 500 && !e.code.startsWith("http_") })
                }
                _state.update { it.copy(placing = false, problem = problem) }
                readCart()
            } catch (_: IOException) {
                _state.update { it.copy(placing = false, problem = OrderProblem.Network) }
                readCart()
            }
        }
    }
}
