package io.github.e2e_next.pond.ui.cart

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.ApiException
import io.github.e2e_next.pond.data.Cart
import io.github.e2e_next.pond.data.Line
import io.github.e2e_next.pond.data.PondApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException

/** What went wrong: the server's text (already in the App's language), or no answer at all. */
sealed interface Problem {
    data class Server(val text: String) : Problem
    data object Network : Problem
    /** Apply with nothing typed. */
    data object NoCode : Problem
}

data class CartState(
    val cart: Cart? = null,
    /** The first read is on its way. */
    val loading: Boolean = true,
    /** Why the first read failed; a cart read before stays on screen instead. */
    val error: LoadError? = null,
    /** The line whose quantity or removal is on its way. */
    val busyItem: String? = null,
    /** The last change to a line that failed, by the line's item id. */
    val lineProblem: Pair<String, Problem>? = null,
    /** A line checkout was short of has just been marked: the page shows the lines from the top. */
    val revealLines: Boolean = false,
    /** The line Remove asks about. */
    val confirmRemove: Line? = null,
    val couponCode: String = "",
    val couponBusy: Boolean = false,
    val couponProblem: Problem? = null,
)

/** No answer at all, or an answer that was an error (a 500 from the server or a tunnel rule). */
enum class LoadError { Network, Server }

/**
 * Where checkout leaves the line it was short of, on the main page's saved state, when its order
 * answers 409 out_of_stock and the person goes back to the cart: the item's id and the server's text.
 */
const val SHORT_ITEM_KEY = "cart_short_item"
const val SHORT_TEXT_KEY = "cart_short_text"

/**
 * The cart (GET /cart), read again each time the tab shows. A line's quantity is PUT
 * /cart/items/{id}; Remove asks first, then DELETE /cart/items/{id}. Coupons are POST /cart/coupons
 * {code} and DELETE /cart/coupons/{code}. Every answer is the whole cart, whose count goes to the
 * cart tab's badge through [onCart].
 */
class CartViewModel(
    private val api: PondApi,
    private val onCart: (Int) -> Unit,
) : ViewModel() {
    private val _state = MutableStateFlow(CartState())
    val state: StateFlow<CartState> = _state.asStateFlow()

    /** [short] is the line an order was short of (its item id and the server's text), shown under that line. */
    fun load(short: Pair<String, String>? = null) {
        _state.update { it.copy(loading = it.cart == null, error = null) }
        viewModelScope.launch {
            try {
                val cart = api.cart()
                show(cart)
                val problem = short?.takeIf { (id) -> cart.items.any { it.item.id == id } }
                _state.update {
                    if (problem == null) {
                        it.copy(loading = false)
                    } else {
                        it.copy(loading = false, lineProblem = problem.first to Problem.Server(problem.second), revealLines = true)
                    }
                }
            } catch (e: IOException) {
                val error = if (e is ApiException) LoadError.Server else LoadError.Network
                _state.update { it.copy(loading = false, error = if (it.cart == null) error else null) }
            }
        }
    }

    fun linesRevealed() = _state.update { it.copy(revealLines = false) }

    fun less(line: Line) = setQuantity(line, line.quantity - 1)

    fun more(line: Line) = setQuantity(line, line.quantity + 1)

    private fun setQuantity(line: Line, quantity: Int) {
        if (quantity < 1) return
        lineCall(line.item.id) { api.setCartQuantity(line.item.id, quantity) }
    }

    fun askRemove(line: Line) = _state.update { it.copy(confirmRemove = line) }

    fun cancelRemove() = _state.update { it.copy(confirmRemove = null) }

    fun remove() {
        val line = _state.value.confirmRemove ?: return
        _state.update { it.copy(confirmRemove = null) }
        lineCall(line.item.id) { api.removeFromCart(line.item.id) }
    }

    private fun lineCall(itemId: String, call: suspend () -> Cart) {
        if (_state.value.busyItem != null) return
        _state.update { it.copy(busyItem = itemId, lineProblem = null, couponProblem = null) }
        viewModelScope.launch {
            try {
                show(call())
                _state.update { it.copy(busyItem = null) }
            } catch (e: ApiException) {
                _state.update { it.copy(busyItem = null, lineProblem = itemId to Problem.Server(e.message.orEmpty())) }
            } catch (_: IOException) {
                _state.update { it.copy(busyItem = null, lineProblem = itemId to Problem.Network) }
            }
        }
    }

    fun onCouponCodeChange(code: String) = _state.update { it.copy(couponCode = code, couponProblem = null) }

    /** The code typed in the field. */
    fun applyTyped() {
        val code = _state.value.couponCode.trim()
        if (code.isEmpty()) _state.update { it.copy(couponProblem = Problem.NoCode) } else applyCoupon(code, fromField = true)
    }

    /** "Use" on one the cart offers. */
    fun use(code: String) = applyCoupon(code, fromField = false)

    private fun applyCoupon(code: String, fromField: Boolean) = couponCall(clearField = fromField) { api.applyCoupon(code) }

    fun removeCoupon(code: String) = couponCall(clearField = false) { api.removeCoupon(code) }

    private fun couponCall(clearField: Boolean, call: suspend () -> Cart) {
        if (_state.value.couponBusy) return
        _state.update { it.copy(couponBusy = true, couponProblem = null) }
        viewModelScope.launch {
            try {
                show(call())
                _state.update { it.copy(couponBusy = false, couponCode = if (clearField) "" else it.couponCode) }
            } catch (e: ApiException) {
                _state.update { it.copy(couponBusy = false, couponProblem = Problem.Server(e.message.orEmpty())) }
            } catch (_: IOException) {
                _state.update { it.copy(couponBusy = false, couponProblem = Problem.Network) }
            }
        }
    }

    private fun show(cart: Cart) {
        onCart(cart.count)
        _state.update { it.copy(cart = cart, error = null) }
    }
}
