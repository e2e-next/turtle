import Combine
import SwiftUI

/// The times of messages, in the device's time zone and its 12- or 24-hour setting, read each time a
/// time is shown, so a change in Settings shows as soon as Pond is back in front.
enum MessageTimes {

    /// A message's time of day: "14:20", or "2:20 PM" under the 12-hour setting.
    static func clock(_ iso: String) -> String {
        guard let time = at(iso) else { return iso }
        return pattern("jm").string(from: time)
    }

    /// A chat's time in the list: the time of day for today, "Yesterday", the day of the week within
    /// the week, else the date ("Nov 20", with the year when it is not this one).
    static func list(_ iso: String) -> String {
        guard let time = at(iso) else { return iso }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        let today = calendar.startOfDay(for: Date())
        let day = calendar.startOfDay(for: time)
        let days = calendar.dateComponents([.day], from: day, to: today).day ?? 0
        switch true {
        case days == 0: return clock(iso)
        case days == 1: return tr("messages", "messages_yesterday")
        case days < 7: return pattern("EEE").string(from: time)
        case calendar.component(.year, from: time) == calendar.component(.year, from: today):
            return pattern("MMMd").string(from: time)
        default: return pattern("yMMMd").string(from: time)
        }
    }

    /// The locale's own pattern for [skeleton]; "j" is the hour as the device's setting has it.
    private static func pattern(_ skeleton: String) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = .autoupdatingCurrent
        formatter.timeZone = .current
        formatter.setLocalizedDateFormatFromTemplate(skeleton)
        return formatter
    }

    /// An ISO 8601 instant, with or without fractional seconds, as java.time's Instant.parse reads one.
    private static func at(_ iso: String) -> Date? {
        let plain = ISO8601DateFormatter()
        if let date = plain.date(from: iso) { return date }
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fractional.date(from: iso)
    }
}

extension View {
    /// Runs [action] when the device's time zone, clock or 12- or 24-hour setting changes while the
    /// page shows, as when a phone crosses into another time zone; a change made in Settings shows
    /// anyway as Pond comes back.
    func onClockChange(_ action: @escaping () -> Void) -> some View {
        let center = NotificationCenter.default
        let changes = Publishers.MergeMany(
            center.publisher(for: .NSSystemTimeZoneDidChange),
            center.publisher(for: .NSSystemClockDidChange),
            center.publisher(for: UIApplication.significantTimeChangeNotification),
            center.publisher(for: NSLocale.currentLocaleDidChangeNotification)
        )
        return onReceive(changes.receive(on: RunLoop.main)) { _ in
            NSTimeZone.resetSystemTimeZone()
            action()
        }
    }
}
