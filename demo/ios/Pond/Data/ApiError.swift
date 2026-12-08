import Foundation

/// The server answered with an error: `{"error": code, "message": text}`, the text in the App's language.
struct ApiError: Error, LocalizedError {
    let status: Int
    let code: String
    let message: String
    /// Set by `409 out_of_stock` on POST /orders.
    let itemId: String?

    var errorDescription: String? { message }

    static let unauthorized = "unauthorized"
    static let unknownPhone = "unknown_phone"
    static let wrongCode = "wrong_code"
    static let invalid = "invalid"
    static let outOfStock = "out_of_stock"
    static let couponThreshold = "coupon_threshold"
    static let couponLimit = "coupon_limit"
    static let unknownCoupon = "unknown_coupon"
}

/// No answer: no network, the host did not resolve, the connection broke, or the answer was not JSON we know.
struct NetworkError: Error {
    let cause: Error
}
