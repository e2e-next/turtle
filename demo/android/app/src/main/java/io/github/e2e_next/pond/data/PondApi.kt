package io.github.e2e_next.pond.data

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * Every endpoint of demo/server/API.md. Each call throws [ApiException] when the server answers with an
 * error and [NetworkException] when there is no answer. A 401 on a signed-in call clears the session,
 * which sends the App back to sign in.
 */
class PondApi(
    private val client: OkHttpClient,
    private val store: SessionStore,
    baseUrl: String = API_BASE_URL,
) {
    private val base: HttpUrl = baseUrl.toHttpUrl()

    /** Resolves an image path from the API ("/images/x.webp") against the API's base URL. */
    fun imageUrl(path: String): String = base.resolve(path)?.toString() ?: path

    // Auth

    suspend fun requestCode(phone: String) {
        send("POST", url("auth", "code"), PhoneBody(phone), PhoneBody.serializer())
    }

    suspend fun login(phone: String, code: String): LoginResult =
        call("POST", url("auth", "login"), LoginBody(phone, code), LoginBody.serializer(), LoginResult.serializer())

    // Me

    suspend fun me(): Me = get(url("me"), Me.serializer())

    suspend fun updateProfile(change: ProfileChange): Me =
        call("PUT", url("me", "profile"), change, ProfileChange.serializer(), Me.serializer())

    /**
     * Every field of [change] as it is, a birthday of null too, as `"birthday": null`, which takes it
     * away: [updateProfile] leaves every null out, as the server reads a field it is sent.
     */
    suspend fun replaceProfile(change: ProfileChange): Me {
        val body = buildJsonObject {
            json.encodeToJsonElement(ProfileChange.serializer(), change).jsonObject.forEach { (key, value) -> put(key, value) }
            if (change.birthday == null) put("birthday", JsonNull)
        }
        return call("PUT", url("me", "profile"), body, JsonObject.serializer(), Me.serializer())
    }

    suspend fun updateNotifications(change: NotificationChange): Me =
        call("PUT", url("me", "settings"), SettingsBody(change), SettingsBody.serializer(), Me.serializer())

    // Recommendations

    suspend fun recommendations(): List<Recommendation> =
        get(url("recommendations"), Items.serializer(Recommendation.serializer())).items

    suspend fun recommendationAction(userId: String, action: RecommendationAction): ActionResult = call(
        "POST", url("recommendations", userId, "action"),
        ActionBody(action.wire), ActionBody.serializer(), ActionResult.serializer(),
    )

    // Feed and posts

    /** The first page has no cursor at all. */
    suspend fun feed(tab: FeedTab, cursor: String? = null): Page<Post> =
        get(url("feed") { addQueryParameter("tab", tab.query); cursor(cursor) }, Page.serializer(Post.serializer()))

    suspend fun likePost(postId: String, liked: Boolean): LikeResult =
        call("PUT", url("posts", postId, "like"), LikedBody(liked), LikedBody.serializer(), LikeResult.serializer())

    suspend fun comments(postId: String): List<Comment> =
        get(url("posts", postId, "comments"), Items.serializer(Comment.serializer())).items

    suspend fun addComment(postId: String, text: String): Comment =
        call("POST", url("posts", postId, "comments"), TextBody(text), TextBody.serializer(), Comment.serializer())

    // Users

    suspend fun user(userId: String): UserPage {
        val body = raw("GET", url("users", userId), null)
        return UserPage(decode(body, User.serializer()), decode(body, StallBody.serializer()).stall)
    }

    suspend fun works(userId: String, cursor: String? = null): Page<Work> =
        get(url("users", userId, "works") { cursor(cursor) }, Page.serializer(Work.serializer()))

    suspend fun follow(userId: String, follow: Boolean): FollowResult =
        call("POST", url("users", userId, "follow"), FollowBody(follow), FollowBody.serializer(), FollowResult.serializer())

    // Conversations

    suspend fun conversations(): List<Conversation> =
        get(url("conversations"), Items.serializer(Conversation.serializer())).items

    /** Oldest first. Without [after] it reads them all and marks the conversation read. */
    suspend fun messages(conversationId: String, after: String? = null): List<Message> = get(
        url("conversations", conversationId, "messages") { if (after != null) addQueryParameter("after", after) },
        Items.serializer(Message.serializer()),
    ).items

    suspend fun sendMessage(conversationId: String, text: String): Message = call(
        "POST", url("conversations", conversationId, "messages"),
        TextBody(text), TextBody.serializer(), Message.serializer(),
    )

    // Market

    suspend fun items(
        cursor: String? = null,
        topic: String? = null,
        maxPrice: Long? = null,
        inStockOnly: Boolean = false,
    ): Page<Item> = get(
        url("items") {
            cursor(cursor)
            if (topic != null) addQueryParameter("topic", topic)
            if (maxPrice != null) addQueryParameter("max_price", maxPrice.toString())
            if (inStockOnly) addQueryParameter("in_stock", "true")
        },
        Page.serializer(Item.serializer()),
    )

    suspend fun item(itemId: String): Item = get(url("items", itemId), Item.serializer())

    // Cart and orders

    suspend fun cart(): Cart = get(url("cart"), Cart.serializer())

    /** Quantity 0 removes the line; beyond the stock it is `409 out_of_stock`. */
    suspend fun setCartQuantity(itemId: String, quantity: Int): Cart =
        call("PUT", url("cart", "items", itemId), QuantityBody(quantity), QuantityBody.serializer(), Cart.serializer())

    suspend fun removeFromCart(itemId: String): Cart = call("DELETE", url("cart", "items", itemId), Cart.serializer())

    suspend fun applyCoupon(code: String): Cart =
        call("POST", url("cart", "coupons"), CodeBody(code), CodeBody.serializer(), Cart.serializer())

    suspend fun removeCoupon(code: String): Cart = call("DELETE", url("cart", "coupons", code), Cart.serializer())

    /**
     * Empties the cart. `409 out_of_stock` carries the item's id in [ApiException.itemId]. An order sent
     * again with the same [key] is the same order: the server answers as it did the first time.
     */
    suspend fun placeOrder(address: Address, note: String? = null, key: String): OrderResult =
        call("POST", url("orders"), OrderBody(address, note), OrderBody.serializer(), OrderResult.serializer(), key)

    // Prompts

    suspend fun prompts(): Prompts = get(url("prompts"), Prompts.serializer())

    // Plumbing

    private fun url(vararg segments: String, query: HttpUrl.Builder.() -> Unit = {}): HttpUrl =
        base.newBuilder().apply {
            segments.forEach { addPathSegment(it) }
            query()
        }.build()

    private fun HttpUrl.Builder.cursor(cursor: String?) {
        if (!cursor.isNullOrEmpty()) addQueryParameter("cursor", cursor)
    }

    private suspend fun <R> get(url: HttpUrl, answer: KSerializer<R>): R = decode(raw("GET", url, null), answer)

    private suspend fun <R> call(method: String, url: HttpUrl, answer: KSerializer<R>): R =
        decode(raw(method, url, null), answer)

    private suspend fun <B, R> call(
        method: String,
        url: HttpUrl,
        body: B,
        bodySerializer: KSerializer<B>,
        answer: KSerializer<R>,
        key: String? = null,
    ): R = decode(raw(method, url, json.encodeToString(bodySerializer, body).toRequestBody(JSON), key), answer)

    private suspend fun <B> send(method: String, url: HttpUrl, body: B, bodySerializer: KSerializer<B>) {
        raw(method, url, json.encodeToString(bodySerializer, body).toRequestBody(JSON))
    }

    private suspend fun raw(method: String, url: HttpUrl, body: RequestBody?, key: String? = null): String {
        val request = Request.Builder()
            .url(url)
            .method(method, body ?: if (method == "GET" || method == "DELETE") null else EMPTY)
            .header("accept", "application/json")
            .apply { key?.let { header("idempotency-key", it) } }
            .build()
        val response = try {
            client.newCall(request).await()
        } catch (e: IOException) {
            throw NetworkException(e)
        }
        return response.use {
            val text = try {
                it.body.string()
            } catch (e: IOException) {
                throw NetworkException(e)
            }
            if (!it.isSuccessful) {
                val error = runCatching { json.decodeFromString(ErrorBody.serializer(), text) }.getOrNull()
                val code = error?.error ?: "http_${it.code}"
                if (it.code == 401 && url.pathSegments.firstOrNull() != "auth") store.clear()
                throw ApiException(it.code, code, error?.message ?: it.message, error?.itemId)
            }
            text
        }
    }

    private fun <R> decode(text: String, answer: KSerializer<R>): R = try {
        json.decodeFromString(answer, text)
    } catch (e: SerializationException) {
        throw NetworkException(e)
    } catch (e: IllegalArgumentException) {
        throw NetworkException(e)
    }

    @Serializable private data class PhoneBody(val phone: String)
    @Serializable private data class LoginBody(val phone: String, val code: String)
    @Serializable private data class SettingsBody(val notifications: NotificationChange)
    @Serializable private data class ActionBody(val action: String)
    @Serializable private data class LikedBody(val liked: Boolean)
    @Serializable private data class TextBody(val text: String)
    @Serializable private data class FollowBody(val follow: Boolean)
    @Serializable private data class QuantityBody(val quantity: Int)
    @Serializable private data class CodeBody(val code: String)
    @Serializable private data class OrderBody(val address: Address, val note: String? = null)
    @Serializable private data class StallBody(val stall: List<ItemLite>)

    @Serializable
    private data class ErrorBody(
        val error: String,
        val message: String? = null,
        @SerialName("item_id") val itemId: String? = null,
    )

    private companion object {
        val JSON = "application/json".toMediaType()
        val EMPTY = ByteArray(0).toRequestBody(null)
        val json = Json {
            ignoreUnknownKeys = true
            explicitNulls = false
            encodeDefaults = true
        }
    }
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    cont.invokeOnCancellation { cancel() }
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) = cont.resume(response) { _, _, _ -> response.close() }
        override fun onFailure(call: Call, e: IOException) = cont.resumeWithException(e)
    })
}
