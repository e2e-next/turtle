import Foundation

// The types of demo/server/API.md, field for field. Money is in fen, times are ISO 8601 strings in UTC,
// images are paths on the API ("/images/x.webp"): resolve them with PondApi.imageUrl. The JSON's
// snake_case names are the decoder's and encoder's business (Http.decoder, Http.encoder).

struct UserLite: Codable, Hashable, Sendable {
    let id: String
    let name: String
    let handle: String
    let avatar: String
}

struct User: Codable, Hashable, Sendable {
    let id: String
    let name: String
    let handle: String
    let avatar: String
    let bio: String
    let interests: [String]
    let followers: Int
    let following: Int
    let likes: Int
    let followedByMe: Bool
    let followsMe: Bool
}

struct NotificationSettings: Codable, Hashable, Sendable {
    let likes: Bool
    let comments: Bool
    let messages: Bool
    let orders: Bool
}

struct Settings: Codable, Hashable, Sendable {
    let notifications: NotificationSettings
}

struct Me: Codable, Hashable, Sendable {
    let id: String
    let name: String
    let handle: String
    let avatar: String
    let bio: String
    let interests: [String]
    let followers: Int
    let following: Int
    let likes: Int
    let followedByMe: Bool
    let followsMe: Bool
    let phone: String
    /// "YYYY-MM-DD" or nil.
    let birthday: String?
    let settings: Settings
}

struct ItemLite: Codable, Hashable, Sendable {
    let id: String
    let title: String
    let price: Int64
    let image: String
}

struct Item: Codable, Hashable, Sendable {
    let id: String
    let title: String
    let price: Int64
    let image: String
    let images: [String]
    let description: String
    let stock: Int
    let topic: String
    let seller: UserLite
}

struct Post: Codable, Hashable, Sendable {
    let id: String
    let author: UserLite
    let text: String
    let images: [String]
    let topic: String
    let liked: Bool
    let likeCount: Int
    let commentCount: Int
    let createdAt: String
    let item: ItemLite?
}

struct Comment: Codable, Hashable, Sendable {
    let id: String
    let author: UserLite
    let text: String
    let createdAt: String
}

struct Work: Codable, Hashable, Sendable {
    let id: String
    let image: String
    let title: String
}

struct Line: Codable, Hashable, Sendable {
    let item: ItemLite
    let quantity: Int
}

/// 满 threshold 减 amount: amount off an order of at least threshold.
struct Coupon: Codable, Hashable, Sendable {
    let code: String
    let title: String
    let threshold: Int64
    let amount: Int64
}

struct Cart: Codable, Hashable, Sendable {
    let items: [Line]
    let coupons: [Coupon]
    let availableCoupons: [Coupon]
    let subtotal: Int64
    let discount: Int64
    let total: Int64
    /// The quantities summed: the cart tab's badge.
    let count: Int
}

struct Message: Codable, Hashable, Sendable {
    let id: String
    /// The sender's user id.
    let fromUserId: String
    let text: String
    let sentAt: String

    enum CodingKeys: String, CodingKey {
        case id
        case fromUserId = "from"
        case text
        case sentAt
    }
}

struct Conversation: Codable, Hashable, Sendable {
    let id: String
    let peer: UserLite
    let lastMessage: Message
    let unread: Int
}

struct Recommendation: Codable, Hashable, Sendable {
    let user: User
    let cover: String
    let works: [String]
}

/// A page of a list that pages: nextCursor is nil on the last page.
struct Page<T: Codable & Sendable>: Codable, Sendable {
    let items: [T]
    let nextCursor: String?
}

struct Items<T: Codable & Sendable>: Codable, Sendable {
    let items: [T]
}

/// GET /users/{id}: the user and what they sell.
struct UserPage: Sendable {
    let user: User
    let stall: [ItemLite]
}

struct LoginResult: Codable, Sendable {
    let accessToken: String
    let user: Me
}

struct LikeResult: Codable, Sendable {
    let liked: Bool
    let likeCount: Int
}

struct FollowResult: Codable, Sendable {
    let followedByMe: Bool
    let followsMe: Bool
    let followers: Int
}

struct ActionResult: Codable, Sendable {
    let mutual: Bool
}

struct Address: Codable, Hashable, Sendable {
    let name: String
    let phone: String
    let line1: String
    let city: String
    let postcode: String
}

struct OrderResult: Codable, Hashable, Sendable {
    let id: String
    let total: Int64
}

struct Promo: Codable, Hashable, Sendable {
    let id: String
    let title: String
    let image: String
}

struct Prompts: Codable, Sendable {
    let rateUs: Bool
    let promo: Promo?
}

enum FeedTab: String, Sendable {
    case following
    case latest

    var query: String { rawValue }
}

enum RecommendationAction: String, Sendable {
    case like
    case skip

    var wire: String { rawValue }
}

/// PUT /me/profile: only the fields that are not nil are sent.
struct ProfileChange: Codable, Hashable, Sendable {
    var name: String?
    var bio: String?
    var birthday: String?
    var interests: [String]?
}

/// PUT /me/settings: only the switches that are not nil are sent; the server merges them.
struct NotificationChange: Codable, Hashable, Sendable {
    var likes: Bool?
    var comments: Bool?
    var messages: Bool?
    var orders: Bool?
}
