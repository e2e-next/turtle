import Foundation

/// When a post or a comment was made, as the kit writes it under a caption: "Just now", "5 minutes
/// ago", "20 hours ago", "2 days ago", and the date from a week on ("Nov 20", with the year when it
/// is not this one).
func relativeTime(_ iso: String, now: Date = Date()) -> String {
    guard let then = parseInstant(iso) else { return iso }
    let seconds = now.timeIntervalSince(then)
    // Whole units, cut toward zero, as java.time's Duration counts them.
    let minutes = Int(seconds / 60)
    let hours = Int(seconds / 3600)
    let days = Int(seconds / 86400)
    if minutes < 1 { return tr("feed", "feed_time_now") }
    if minutes < 60 { return trPlural("feed", "feed_time_minutes", minutes) }
    if hours < 24 { return trPlural("feed", "feed_time_hours", hours) }
    if days < 7 { return trPlural("feed", "feed_time_days", days) }
    let calendar = Calendar.current
    let sameYear = calendar.component(.year, from: then) == calendar.component(.year, from: now)
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = .current
    formatter.dateFormat = sameYear ? "MMM d" : "MMM d, yyyy"
    return formatter.string(from: then)
}

/// An ISO 8601 instant, with or without fractional seconds, as java.time's Instant.parse reads one.
private func parseInstant(_ iso: String) -> Date? {
    let plain = ISO8601DateFormatter()
    plain.formatOptions = [.withInternetDateTime]
    if let date = plain.date(from: iso) { return date }
    let fractional = ISO8601DateFormatter()
    fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return fractional.date(from: iso)
}

/// A count as the kit's pills show one: 845, 1.2K, 12K, 1.5M.
func compactCount(_ count: Int) -> String {
    if count < 1_000 { return String(count) }
    if count < 1_000_000 { return shortened(Double(count) / 1_000, "K") }
    return shortened(Double(count) / 1_000_000, "M")
}

private func shortened(_ value: Double, _ unit: String) -> String {
    if value >= 10 { return "\(Int(value))\(unit)" }
    var text = String(format: "%.1f", locale: Locale(identifier: "en_US_POSIX"), (value * 10).rounded(.down) / 10)
    if text.hasSuffix(".0") { text.removeLast(2) }
    return text + unit
}

/// Money in fen as yuan, "¥72.00".
func price(_ fen: Int64) -> String {
    tr("feed", "feed_price", Int(fen / 100), Int(fen % 100))
}
