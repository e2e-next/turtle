package io.github.e2e_next.pond.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// The types of demo/server/API.md, field for field. Money is in fen, times are ISO 8601 strings in UTC,
// images are paths on the API ("/images/x.webp"): resolve them with PondApi.imageUrl.

@Serializable
data class UserLite(
    val id: String,
    val name: String,
    val handle: String,
    val avatar: String,
)

@Serializable
data class User(
    val id: String,
    val name: String,
    val handle: String,
    val avatar: String,
    val bio: String,
    val interests: List<String>,
    val followers: Int,
    val following: Int,
    val likes: Int,
    @SerialName("followed_by_me") val followedByMe: Boolean,
    @SerialName("follows_me") val followsMe: Boolean,
)

@Serializable
data class NotificationSettings(
    val likes: Boolean,
    val comments: Boolean,
    val messages: Boolean,
    val orders: Boolean,
)

@Serializable
data class Settings(val notifications: NotificationSettings)

@Serializable
data class Me(
    val id: String,
    val name: String,
    val handle: String,
    val avatar: String,
    val bio: String,
    val interests: List<String>,
    val followers: Int,
    val following: Int,
    val likes: Int,
    @SerialName("followed_by_me") val followedByMe: Boolean,
    @SerialName("follows_me") val followsMe: Boolean,
    val phone: String,
    /** "YYYY-MM-DD" or null. */
    val birthday: String? = null,
    val settings: Settings,
)

@Serializable
data class ItemLite(
    val id: String,
    val title: String,
    val price: Long,
    val image: String,
)

@Serializable
data class Item(
    val id: String,
    val title: String,
    val price: Long,
    val image: String,
    val images: List<String>,
    val description: String,
    val stock: Int,
    val topic: String,
    val seller: UserLite,
)

@Serializable
data class Post(
    val id: String,
    val author: UserLite,
    val text: String,
    val images: List<String>,
    val topic: String,
    val liked: Boolean,
    @SerialName("like_count") val likeCount: Int,
    @SerialName("comment_count") val commentCount: Int,
    @SerialName("created_at") val createdAt: String,
    val item: ItemLite? = null,
)

@Serializable
data class Comment(
    val id: String,
    val author: UserLite,
    val text: String,
    @SerialName("created_at") val createdAt: String,
)

@Serializable
data class Work(
    val id: String,
    val image: String,
    val title: String,
)

@Serializable
data class Line(
    val item: ItemLite,
    val quantity: Int,
)

/** 满 [threshold] 减 [amount]: [amount] off an order of at least [threshold]. */
@Serializable
data class Coupon(
    val code: String,
    val title: String,
    val threshold: Long,
    val amount: Long,
)

@Serializable
data class Cart(
    val items: List<Line>,
    val coupons: List<Coupon>,
    @SerialName("available_coupons") val availableCoupons: List<Coupon>,
    val subtotal: Long,
    val discount: Long,
    val total: Long,
    /** The quantities summed: the cart tab's badge. */
    val count: Int,
)

@Serializable
data class Message(
    val id: String,
    /** The sender's user id. */
    @SerialName("from") val fromUserId: String,
    val text: String,
    @SerialName("sent_at") val sentAt: String,
)

@Serializable
data class Conversation(
    val id: String,
    val peer: UserLite,
    @SerialName("last_message") val lastMessage: Message,
    val unread: Int,
)

@Serializable
data class Recommendation(
    val user: User,
    val cover: String,
    val works: List<String>,
)

/** A page of a list that pages: [nextCursor] is null on the last page. */
@Serializable
data class Page<T>(
    val items: List<T>,
    @SerialName("next_cursor") val nextCursor: String? = null,
)

@Serializable
data class Items<T>(val items: List<T>)

/** GET /users/{id}: the user and what they sell. */
data class UserPage(val user: User, val stall: List<ItemLite>)

@Serializable
data class LoginResult(
    @SerialName("access_token") val accessToken: String,
    val user: Me,
)

@Serializable
data class LikeResult(
    val liked: Boolean,
    @SerialName("like_count") val likeCount: Int,
)

@Serializable
data class FollowResult(
    @SerialName("followed_by_me") val followedByMe: Boolean,
    @SerialName("follows_me") val followsMe: Boolean,
    val followers: Int,
)

@Serializable
data class ActionResult(val mutual: Boolean)

@Serializable
data class Address(
    val name: String,
    val phone: String,
    val line1: String,
    val city: String,
    val postcode: String,
)

@Serializable
data class OrderResult(
    val id: String,
    val total: Long,
)

@Serializable
data class Promo(
    val id: String,
    val title: String,
    val image: String,
)

@Serializable
data class Prompts(
    @SerialName("rate_us") val rateUs: Boolean,
    val promo: Promo? = null,
)

enum class FeedTab(val query: String) { Following("following"), Latest("latest") }

enum class RecommendationAction(val wire: String) { Like("like"), Skip("skip") }

/** PUT /me/profile: only the fields that are not null are sent. */
@Serializable
data class ProfileChange(
    val name: String? = null,
    val bio: String? = null,
    val birthday: String? = null,
    val interests: List<String>? = null,
)

/** PUT /me/settings: only the switches that are not null are sent; the server merges them. */
@Serializable
data class NotificationChange(
    val likes: Boolean? = null,
    val comments: Boolean? = null,
    val messages: Boolean? = null,
    val orders: Boolean? = null,
)
