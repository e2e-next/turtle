import Foundation
import Observation

struct ItemState {
    var item: Item? = nil
    var loading = true
    var error = false
    /// How many of it the cart holds already.
    var inCart = 0
    /// How many to add, 1 up to what the stock leaves.
    var quantity = 1
    var adding = false
    /// The last add went through.
    var added = false
    /// The server's text when the last add failed, or nil for no answer at all.
    var addError: String? = nil
    var addFailed = false

    /// What the stock leaves once the cart's are counted.
    var available: Int { max((item?.stock ?? 0) - inCart, 0) }
}

/// The item and how many of it the cart holds (GET /items/{id} and GET /cart). Add to cart sends
/// PUT /cart/items/{id} with the cart's quantity and the chosen one together, so the item's line
/// grows by what was chosen, and [onCart] gives the new count to the cart tab's badge.
@Observable
@MainActor
final class ItemViewModel {
    private(set) var state = ItemState()

    private let api: PondApi
    private let itemId: String
    private let onCart: (Int) -> Void

    init(api: PondApi, itemId: String, onCart: @escaping (Int) -> Void) {
        self.api = api
        self.itemId = itemId
        self.onCart = onCart
        load()
    }

    func load() {
        state.loading = true
        state.error = false
        Task {
            do {
                async let item = api.item(itemId: itemId)
                async let cart = api.cart()
                let (i, c) = try await (item, cart)
                onCart(c.count)
                state.item = i
                state.inCart = c.items.first { $0.item.id == itemId }?.quantity ?? 0
                state.quantity = 1
                state.loading = false
            } catch {
                state.loading = false
                state.error = true
            }
        }
    }

    /// The item and the cart read again in place, leaving the last add's result as it is.
    private func refresh() async {
        do {
            async let item = api.item(itemId: itemId)
            async let cart = api.cart()
            let (i, c) = try await (item, cart)
            onCart(c.count)
            let inCart = c.items.first { $0.item.id == itemId }?.quantity ?? 0
            let available = max(i.stock - inCart, 0)
            state.item = i
            state.inCart = inCart
            state.quantity = min(max(state.quantity, 1), max(available, 1))
        } catch {
            // The page keeps what it had; the next add asks the server again.
        }
    }

    func less() {
        state.quantity = max(state.quantity - 1, 1)
        clearResult()
    }

    func more() {
        state.quantity = min(state.quantity + 1, max(state.available, 1))
        clearResult()
    }

    private func clearResult() {
        state.added = false
        state.addError = nil
        state.addFailed = false
    }

    func add() {
        let s = state
        if s.adding || s.item == nil || s.available <= 0 { return }
        state.adding = true
        clearResult()
        Task {
            do {
                let cart = try await api.setCartQuantity(itemId: itemId, quantity: s.inCart + s.quantity)
                onCart(cart.count)
                state.adding = false
                state.added = true
                state.inCart = cart.items.first { $0.item.id == itemId }?.quantity ?? 0
                state.quantity = 1
            } catch let e as ApiError {
                state.adding = false
                state.addError = e.message
                state.addFailed = true
                // Someone else took what was left: read the item and the cart again, so the stock and
                // Add to cart say what there is now, and the server's text stays.
                if e.status == 409 { await refresh() }
            } catch {
                state.adding = false
                state.addFailed = true
            }
        }
    }
}
