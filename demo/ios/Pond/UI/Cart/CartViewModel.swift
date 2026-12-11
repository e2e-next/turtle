import Observation
import SwiftUI

/// What went wrong: the server's text (already in the App's language), or no answer at all.
/// Android's Problem in ui/cart.
enum CartProblem: Equatable {
    case server(String)
    case network
    /// Apply with nothing typed.
    case noCode
}

/// No answer at all, or an answer that was an error (a 500 from the server or a tunnel rule).
/// Android's LoadError in ui/cart.
enum CartLoadError {
    case network
    case server
}

/// The last change to a line that failed, by the line's item id.
struct LineProblem: Equatable {
    let itemId: String
    let problem: CartProblem
}

struct CartState: Equatable {
    var cart: Cart?
    /// The first read is on its way.
    var loading = true
    /// Why the first read failed; a cart read before stays on screen instead.
    var error: CartLoadError?
    /// The line whose quantity or removal is on its way.
    var busyItem: String?
    var lineProblem: LineProblem?
    /// A line checkout was short of has just been marked: the page shows the lines from the top.
    var revealLines = false
    /// The line Remove asks about.
    var confirmRemove: Line?
    var couponCode = ""
    var couponBusy = false
    var couponProblem: CartProblem?
}

/// Where checkout leaves the line it was short of when its order answers 409 out_of_stock and the
/// person goes back to the cart: the item's id and the server's text. Android keeps them on the main
/// page's saved state (SHORT_ITEM_KEY, SHORT_TEXT_KEY); the cart takes them as it shows.
@MainActor
enum CartShortLine {
    static var pending: (itemId: String, text: String)?
}

/// The cart (GET /cart), read again each time the tab shows. A line's quantity is PUT
/// /cart/items/{id}; Remove asks first, then DELETE /cart/items/{id}. Coupons are POST /cart/coupons
/// {code} and DELETE /cart/coupons/{code}. Every answer is the whole cart, whose count goes to the
/// cart tab's badge through [onCart].
@Observable
@MainActor
final class CartViewModel {
    private(set) var state = CartState()
    /// The id of the row at the top of the page, as `scrollPosition(id:)` keeps it across a switch of tabs.
    @ObservationIgnored var scroll: String?
    /// How many changes (a line's, a coupon's) have been sent: a read sent before the last of them
    /// answers with a cart older than that change's answer, and is dropped.
    @ObservationIgnored private var changes = 0

    private let api: PondApi
    private let onCart: (Int) -> Void

    init(api: PondApi, onCart: @escaping (Int) -> Void) {
        self.api = api
        self.onCart = onCart
    }

    /// [short] is the line an order was short of (its item id and the server's text), shown under that line.
    func load(short: (itemId: String, text: String)? = nil) {
        state.loading = state.cart == nil
        state.error = nil
        let sent = changes
        Task {
            do {
                let read = try await api.cart()
                if changes == sent { show(read) }
                state.loading = false
                if let short, let cart = state.cart, cart.items.contains(where: { $0.item.id == short.itemId }) {
                    state.lineProblem = LineProblem(itemId: short.itemId, problem: .server(short.text))
                    state.revealLines = true
                }
            } catch {
                let failure: CartLoadError = error is ApiError ? .server : .network
                state.loading = false
                state.error = state.cart == nil ? failure : nil
            }
        }
    }

    func linesRevealed() { state.revealLines = false }

    func less(_ line: Line) { setQuantity(line, line.quantity - 1) }

    func more(_ line: Line) { setQuantity(line, line.quantity + 1) }

    private func setQuantity(_ line: Line, _ quantity: Int) {
        if quantity < 1 { return }
        let api = api
        lineCall(line.item.id) { try await api.setCartQuantity(itemId: line.item.id, quantity: quantity) }
    }

    func askRemove(_ line: Line) { state.confirmRemove = line }

    func cancelRemove() { state.confirmRemove = nil }

    func remove() {
        guard let line = state.confirmRemove else { return }
        state.confirmRemove = nil
        let api = api
        lineCall(line.item.id) { try await api.removeFromCart(itemId: line.item.id) }
    }

    private func lineCall(_ itemId: String, _ call: @escaping () async throws -> Cart) {
        if state.busyItem != nil { return }
        changes += 1
        state.busyItem = itemId
        state.lineProblem = nil
        state.couponProblem = nil
        Task {
            do {
                show(try await call())
                state.busyItem = nil
            } catch let error as ApiError {
                state.busyItem = nil
                state.lineProblem = LineProblem(itemId: itemId, problem: .server(error.message))
            } catch {
                state.busyItem = nil
                state.lineProblem = LineProblem(itemId: itemId, problem: .network)
            }
        }
    }

    func onCouponCodeChange(_ code: String) {
        state.couponCode = code
        state.couponProblem = nil
    }

    /// The code typed in the field.
    func applyTyped() {
        let code = state.couponCode.trimmingCharacters(in: .whitespacesAndNewlines)
        if code.isEmpty {
            state.couponProblem = .noCode
        } else {
            applyCoupon(code, fromField: true)
        }
    }

    /// "Use" on one the cart offers.
    func use(_ code: String) { applyCoupon(code, fromField: false) }

    private func applyCoupon(_ code: String, fromField: Bool) {
        let api = api
        couponCall(clearField: fromField) { try await api.applyCoupon(code: code) }
    }

    func removeCoupon(_ code: String) {
        let api = api
        couponCall(clearField: false) { try await api.removeCoupon(code: code) }
    }

    private func couponCall(clearField: Bool, _ call: @escaping () async throws -> Cart) {
        if state.couponBusy { return }
        changes += 1
        state.couponBusy = true
        state.couponProblem = nil
        Task {
            do {
                show(try await call())
                state.couponBusy = false
                if clearField { state.couponCode = "" }
            } catch let error as ApiError {
                state.couponBusy = false
                state.couponProblem = .server(error.message)
            } catch {
                state.couponBusy = false
                state.couponProblem = .network
            }
        }
    }

    private func show(_ cart: Cart) {
        onCart(cart.count)
        state.cart = cart
        state.error = nil
    }
}
