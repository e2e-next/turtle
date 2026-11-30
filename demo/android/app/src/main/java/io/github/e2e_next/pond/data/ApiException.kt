package io.github.e2e_next.pond.data

import java.io.IOException

/** The server answered with an error: `{"error": code, "message": text}`, the text in the App's language. */
class ApiException(
    val status: Int,
    val code: String,
    message: String,
    /** Set by `409 out_of_stock` on POST /orders. */
    val itemId: String? = null,
) : IOException(message) {
    companion object {
        const val UNAUTHORIZED = "unauthorized"
        const val UNKNOWN_PHONE = "unknown_phone"
        const val WRONG_CODE = "wrong_code"
        const val INVALID = "invalid"
        const val OUT_OF_STOCK = "out_of_stock"
        const val COUPON_THRESHOLD = "coupon_threshold"
        const val COUPON_LIMIT = "coupon_limit"
        const val UNKNOWN_COUPON = "unknown_coupon"
    }
}

/** No answer: no network, the host did not resolve, the connection broke, or the answer was not JSON we know. */
class NetworkException(cause: Throwable) : IOException(cause.message, cause)
