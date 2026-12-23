import Observation
import SwiftUI

/// Why the order did not go through.
enum OrderProblem: Equatable {
    /// 409 out_of_stock: the server's text names the item, [itemId] is the line that is short.
    case outOfStock(text: String, itemId: String?)
    /// Any other answer the server gave: its text when it sent one.
    case server(status: Int, text: String?)
    case network
}

struct CheckoutState: Equatable {
    /// What is being ordered, as the cart last answered: until it does, what the cart showed.
    var count: Int
    var total: Int64
    var name = ""
    var phone = ""
    var line1 = ""
    var city = ""
    var postcode = ""
    var placing = false
    var problem: OrderProblem?
    var order: OrderResult?

    /// Every field has something in it: Place order is enabled only then.
    var complete: Bool {
        [name, phone, line1, city, postcode].allSatisfy { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }
}

/// The address form and POST /orders {address}. The cart is read (GET /cart) as the page opens and
/// after an order that failed, so the count and total said above the form are what is ordered. On
/// 201 the cart is empty, so [onCart] sets the cart tab's badge to 0.
@Observable
@MainActor
final class CheckoutViewModel {
    private(set) var state: CheckoutState

    private let api: PondApi
    private let onCart: (Int) -> Void
    /// One for the page: Try again sends the same order, not another one.
    private let orderKey = UUID().uuidString

    init(api: PondApi, onCart: @escaping (Int) -> Void, count: Int, total: Int64) {
        self.api = api
        self.onCart = onCart
        state = CheckoutState(count: count, total: total)
        readCart()
    }

    private func readCart() {
        Task {
            do {
                let cart = try await api.cart()
                onCart(cart.count)
                state.count = cart.count
                state.total = cart.total
            } catch {
                // What the cart showed stays.
            }
        }
    }

    func onName(_ value: String) { state.name = value }
    func onPhone(_ value: String) { state.phone = value }
    func onLine1(_ value: String) { state.line1 = value }
    func onCity(_ value: String) { state.city = value }
    func onPostcode(_ value: String) { state.postcode = value }

    func dismissProblem() { state.problem = nil }

    func place() {
        let s = state
        if !s.complete || s.placing || s.order != nil { return }
        state.placing = true
        state.problem = nil
        let address = Address(
            name: trimmed(s.name),
            phone: trimmed(s.phone),
            line1: trimmed(s.line1),
            city: trimmed(s.city),
            postcode: trimmed(s.postcode)
        )
        Task {
            do {
                let order = try await api.placeOrder(address: address, key: orderKey)
                onCart(0)
                state.placing = false
                state.order = order
            } catch let error as ApiError {
                let problem: OrderProblem = if error.code == ApiError.outOfStock {
                    .outOfStock(text: error.message, itemId: error.itemId)
                } else {
                    // A server error's text is "Internal Server Error" or the like: only an answer in
                    // the API's shape (`{error, message}`) has words for a person.
                    .server(status: error.status, text: error.status < 500 && !error.code.hasPrefix("http_") ? error.message : nil)
                }
                state.placing = false
                state.problem = problem
                readCart()
            } catch {
                state.placing = false
                state.problem = .network
                readCart()
            }
        }
    }

    private func trimmed(_ value: String) -> String {
        value.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
