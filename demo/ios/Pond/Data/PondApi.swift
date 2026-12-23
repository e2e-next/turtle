import Foundation

/// Every endpoint of demo/server/API.md. Each call throws ApiError when the server answers with an
/// error and NetworkError when there is no answer. A 401 on a signed-in call clears the session,
/// which sends the App back to sign in.
@MainActor
final class PondApi {
    private let session: URLSession
    private let store: SessionStore
    private let base: URL

    init(session: URLSession = Http.session, store: SessionStore, baseURL: URL = Http.baseURL) {
        self.session = session
        self.store = store
        self.base = baseURL
    }

    /// Resolves an image path from the API ("/images/x.webp") against the API's base URL.
    func imageUrl(_ path: String) -> URL { Http.imageURL(path) }

    // Auth

    func requestCode(phone: String) async throws {
        _ = try await raw("POST", url("auth", "code"), body: PhoneBody(phone: phone))
    }

    func login(phone: String, code: String) async throws -> LoginResult {
        try await call("POST", url("auth", "login"), body: LoginBody(phone: phone, code: code))
    }

    // Me

    func me() async throws -> Me { try await get(url("me")) }

    func updateProfile(_ change: ProfileChange) async throws -> Me {
        try await call("PUT", url("me", "profile"), body: change)
    }

    /// Every field of [change] as it is, a birthday of nil too, as `"birthday": null`, which takes it
    /// away: updateProfile leaves every nil out, as the server reads a field it is sent.
    func replaceProfile(_ change: ProfileChange) async throws -> Me {
        try await call("PUT", url("me", "profile"), body: ReplaceProfileBody(change: change))
    }

    func updateNotifications(_ change: NotificationChange) async throws -> Me {
        try await call("PUT", url("me", "settings"), body: SettingsBody(notifications: change))
    }

    // Recommendations

    func recommendations() async throws -> [Recommendation] {
        let answer: Items<Recommendation> = try await get(url("recommendations"))
        return answer.items
    }

    func recommendationAction(userId: String, action: RecommendationAction) async throws -> ActionResult {
        try await call("POST", url("recommendations", userId, "action"), body: ActionBody(action: action.wire))
    }

    // Feed and posts

    /// The first page has no cursor at all.
    func feed(tab: FeedTab, cursor: String? = nil) async throws -> Page<Post> {
        try await get(url("feed", query: [("tab", tab.query)] + cursorQuery(cursor)))
    }

    func likePost(postId: String, liked: Bool) async throws -> LikeResult {
        try await call("PUT", url("posts", postId, "like"), body: LikedBody(liked: liked))
    }

    func comments(postId: String) async throws -> [Comment] {
        let answer: Items<Comment> = try await get(url("posts", postId, "comments"))
        return answer.items
    }

    func addComment(postId: String, text: String) async throws -> Comment {
        try await call("POST", url("posts", postId, "comments"), body: TextBody(text: text))
    }

    // Users

    func user(userId: String) async throws -> UserPage {
        let data = try await raw("GET", url("users", userId))
        let user: User = try decode(data)
        let stall: StallBody = try decode(data)
        return UserPage(user: user, stall: stall.stall)
    }

    func works(userId: String, cursor: String? = nil) async throws -> Page<Work> {
        try await get(url("users", userId, "works", query: cursorQuery(cursor)))
    }

    func follow(userId: String, follow: Bool) async throws -> FollowResult {
        try await call("POST", url("users", userId, "follow"), body: FollowBody(follow: follow))
    }

    // Conversations

    func conversations() async throws -> [Conversation] {
        let answer: Items<Conversation> = try await get(url("conversations"))
        return answer.items
    }

    /// Oldest first. Without [after] it reads them all and marks the conversation read.
    func messages(conversationId: String, after: String? = nil) async throws -> [Message] {
        let query = after.map { [("after", $0)] } ?? []
        let answer: Items<Message> = try await get(url("conversations", conversationId, "messages", query: query))
        return answer.items
    }

    func sendMessage(conversationId: String, text: String) async throws -> Message {
        try await call("POST", url("conversations", conversationId, "messages"), body: TextBody(text: text))
    }

    // Market

    func items(
        cursor: String? = nil,
        topic: String? = nil,
        maxPrice: Int64? = nil,
        inStockOnly: Bool = false
    ) async throws -> Page<Item> {
        var query = cursorQuery(cursor)
        if let topic { query.append(("topic", topic)) }
        if let maxPrice { query.append(("max_price", String(maxPrice))) }
        if inStockOnly { query.append(("in_stock", "true")) }
        return try await get(url("items", query: query))
    }

    func item(itemId: String) async throws -> Item { try await get(url("items", itemId)) }

    // Cart and orders

    func cart() async throws -> Cart { try await get(url("cart")) }

    /// Quantity 0 removes the line; beyond the stock it is `409 out_of_stock`.
    func setCartQuantity(itemId: String, quantity: Int) async throws -> Cart {
        try await call("PUT", url("cart", "items", itemId), body: QuantityBody(quantity: quantity))
    }

    func removeFromCart(itemId: String) async throws -> Cart {
        try decode(try await raw("DELETE", url("cart", "items", itemId)))
    }

    func applyCoupon(code: String) async throws -> Cart {
        try await call("POST", url("cart", "coupons"), body: CodeBody(code: code))
    }

    func removeCoupon(code: String) async throws -> Cart {
        try decode(try await raw("DELETE", url("cart", "coupons", code)))
    }

    /// Empties the cart. `409 out_of_stock` carries the item's id in ApiError.itemId. An order sent
    /// again with the same [key] is the same order: the server answers as it did the first time.
    func placeOrder(address: Address, note: String? = nil, key: String) async throws -> OrderResult {
        try await call("POST", url("orders"), body: OrderBody(address: address, note: note), key: key)
    }

    // Prompts

    func prompts() async throws -> Prompts { try await get(url("prompts")) }

    // Plumbing

    private func url(_ segments: String..., query: [(String, String)] = []) -> URL {
        var url = base
        for segment in segments { url.appendPathComponent(segment) }
        guard !query.isEmpty, var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return url }
        components.queryItems = query.map { URLQueryItem(name: $0.0, value: $0.1) }
        return components.url ?? url
    }

    private func cursorQuery(_ cursor: String?) -> [(String, String)] {
        guard let cursor, !cursor.isEmpty else { return [] }
        return [("cursor", cursor)]
    }

    private func get<R: Decodable>(_ url: URL) async throws -> R {
        try decode(try await raw("GET", url))
    }

    private func call<B: Encodable, R: Decodable>(_ method: String, _ url: URL, body: B, key: String? = nil) async throws -> R {
        try decode(try await raw(method, url, body: body, key: key))
    }

    private func raw(_ method: String, _ url: URL) async throws -> Data {
        try await send(method, url, body: nil)
    }

    private func raw<B: Encodable>(_ method: String, _ url: URL, body: B, key: String? = nil) async throws -> Data {
        let data: Data
        do {
            data = try Http.encoder().encode(body)
        } catch {
            throw NetworkError(cause: error)
        }
        return try await send(method, url, body: data, key: key)
    }

    private func send(_ method: String, _ url: URL, body: Data?, key: String? = nil) async throws -> Data {
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "accept")
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "content-type")
        }
        if let key { request.setValue(key, forHTTPHeaderField: "idempotency-key") }
        PondHeaders.apply(to: &request)
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            throw NetworkError(cause: error)
        }
        guard let http = response as? HTTPURLResponse else {
            throw NetworkError(cause: URLError(.badServerResponse))
        }
        guard (200..<300).contains(http.statusCode) else {
            let error = try? Http.decoder().decode(ErrorBody.self, from: data)
            if http.statusCode == 401 && url.pathComponents.dropFirst().first != "auth" {
                store.clear()
            }
            throw ApiError(
                status: http.statusCode,
                code: error?.error ?? "http_\(http.statusCode)",
                message: error?.message ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode),
                itemId: error?.itemId
            )
        }
        return data
    }

    private func decode<R: Decodable>(_ data: Data) throws -> R {
        do {
            return try Http.decoder().decode(R.self, from: data)
        } catch {
            throw NetworkError(cause: error)
        }
    }

    private struct PhoneBody: Encodable { let phone: String }
    private struct LoginBody: Encodable { let phone: String; let code: String }
    private struct SettingsBody: Encodable { let notifications: NotificationChange }
    private struct ActionBody: Encodable { let action: String }
    private struct LikedBody: Encodable { let liked: Bool }
    private struct TextBody: Encodable { let text: String }
    private struct FollowBody: Encodable { let follow: Bool }
    private struct QuantityBody: Encodable { let quantity: Int }
    private struct CodeBody: Encodable { let code: String }
    private struct OrderBody: Encodable { let address: Address; let note: String? }
    private struct StallBody: Decodable { let stall: [ItemLite] }

    /// ProfileChange with its nil fields left out, but for the birthday, which goes as null.
    private struct ReplaceProfileBody: Encodable {
        let change: ProfileChange

        enum CodingKeys: String, CodingKey { case name, bio, birthday, interests }

        func encode(to encoder: Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encodeIfPresent(change.name, forKey: .name)
            try container.encodeIfPresent(change.bio, forKey: .bio)
            try container.encode(change.birthday, forKey: .birthday)
            try container.encodeIfPresent(change.interests, forKey: .interests)
        }
    }

    private struct ErrorBody: Decodable {
        let error: String
        let message: String?
        let itemId: String?
    }
}
