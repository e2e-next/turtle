import Foundation

/// The six interests of API.md, in its order, with their names on screen.
enum Topic: String, CaseIterable {
    case film
    case pottery
    case succulents
    case cycling
    case coffee
    case knitting

    var id: String { rawValue }

    var label: String {
        switch self {
        case .film: tr("market", "market_topic_film")
        case .pottery: tr("market", "market_topic_pottery")
        case .succulents: tr("market", "market_topic_succulents")
        case .cycling: tr("market", "market_topic_cycling")
        case .coffee: tr("market", "market_topic_coffee")
        case .knitting: tr("market", "market_topic_knitting")
        }
    }

    static func of(_ id: String) -> Topic? { Topic(rawValue: id) }
}

/// Money in fen as yuan, its thousands grouped: "¥128.00", "¥1,800.00". Android's market `price`,
/// which the cart and checkout use too.
func marketPrice(_ fen: Int64) -> String {
    tr("market", "market_price", Int(fen / 100), Int(fen % 100))
}
