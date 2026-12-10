import SwiftUI

/// The first year a birthday can be in.
private let firstYear = 1920

/// A birthday is a day: midnight UTC in a Gregorian calendar, written in English, as Android's
/// LocalDate with Locale.ENGLISH. A month is counted as year * 12 + month - 1.
enum BirthdayCalendar {
    static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        calendar.locale = Locale(identifier: "en")
        return calendar
    }()

    private static func formatter(_ pattern: String) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.calendar = calendar
        formatter.timeZone = calendar.timeZone
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = pattern
        return formatter
    }

    private static let wireFormat = formatter("yyyy-MM-dd")
    /// A birthday as "12 April 1996".
    private static let shownFormat = formatter("d MMMM yyyy")
    private static let monthFormat = formatter("MMMM yyyy")
    private static let dayLabelFormat = formatter("EEEE, d MMMM yyyy")

    static func parse(_ text: String) -> Date? { wireFormat.date(from: text) }
    static func wire(_ day: Date) -> String { wireFormat.string(from: day) }
    static func shown(_ day: Date) -> String { shownFormat.string(from: day) }
    static func dayLabel(_ day: Date) -> String { dayLabelFormat.string(from: day) }

    static var today: Date { calendar.startOfDay(for: Date()) }

    static func month(of day: Date) -> Int {
        let parts = calendar.dateComponents([.year, .month], from: day)
        return parts.year! * 12 + parts.month! - 1
    }

    static func firstDay(ofMonth month: Int) -> Date {
        calendar.date(from: DateComponents(year: month / 12, month: month % 12 + 1, day: 1))!
    }

    static func monthTitle(_ month: Int) -> String { monthFormat.string(from: firstDay(ofMonth: month)) }

    static func day(_ day: Date) -> Int { calendar.component(.day, from: day) }
}

/// The birthday's date dialog: a window of its own (shown with pondDialog), drawn as Pond's dialog (the
/// kit's sheet: white, radius 32, 24 inside, over the Greyscale/900 30 % scrim). The title in Heading
/// 4, the date chosen in Heading 2, a Greyscale/100 line; the month in Body/large/semibold with a
/// chevron that opens the years, and the kit's Iconly arrows to go a month back or on; the days in the
/// kit's 14/24, today in Primary, the chosen one on a Primary circle, days after today in Greyscale/400
/// and not to be chosen; then Cancel and OK, the sheet's 48 high buttons. A month takes as many rows as
/// it has weeks. It is 8 from the screen's sides, as the kit's sheets are.
struct BirthdayDialog: View {
    let onDismiss: () -> Void
    let onConfirm: (Date) -> Void

    private let today = BirthdayCalendar.today
    @State private var chosen: Date?
    @State private var shownMonth: Int
    @State private var years = false

    init(initial: Date?, onDismiss: @escaping () -> Void, onConfirm: @escaping (Date) -> Void) {
        self.onDismiss = onDismiss
        self.onConfirm = onConfirm
        _chosen = State(initialValue: initial)
        _shownMonth = State(initialValue: BirthdayCalendar.month(of: initial ?? BirthdayCalendar.today))
    }

    var body: some View {
        let todayMonth = BirthdayCalendar.month(of: today)
        ZStack {
            // The scrim: a tap on it dismisses. Decoration in the tree.
            PondColors.scrim
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture(perform: onDismiss)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 0) {
                Text(tr("edit_profile", "edit_profile_birthday_title"))
                    .pondText(PondType.heading4)
                    .foregroundStyle(PondColors.textPrimary)
                Text(chosen.map(BirthdayCalendar.shown) ?? tr("edit_profile", "edit_profile_empty"))
                    .pondText(PondType.heading2)
                    .foregroundStyle(PondColors.textPrimary)
                    .padding(.top, 8)
                    .accessibilityIdentifier("edit_profile_birthday_date")
                PondColors.divider
                    .frame(height: 1)
                    .padding(.vertical, 16)
                    .accessibilityHidden(true)
                MonthBar(
                    month: shownMonth,
                    years: years,
                    onYears: { years.toggle() },
                    onPrevious: shownMonth / 12 > firstYear || shownMonth % 12 > 0 ? { shownMonth -= 1 } : nil,
                    onNext: shownMonth < todayMonth ? { shownMonth += 1 } : nil
                )
                Spacer().frame(height: 8)
                if years {
                    YearGrid(
                        shown: shownMonth / 12,
                        last: todayMonth / 12,
                        onYear: { year in
                            shownMonth = min(year * 12 + shownMonth % 12, todayMonth)
                            years = false
                        }
                    )
                } else {
                    DayGrid(month: shownMonth, today: today, chosen: chosen, onDay: { chosen = $0 })
                }
                HStack(spacing: PondSpacing.m) {
                    SecondaryButton(
                        text: tr("common", "common_cancel"),
                        onClick: onDismiss,
                        testTag: "edit_profile_birthday_cancel",
                        height: PondSpacing.controlHeightSmall
                    )
                    PrimaryButton(
                        text: tr("common", "common_ok"),
                        onClick: {
                            if let chosen { onConfirm(chosen) } else { onDismiss() }
                        },
                        testTag: "edit_profile_birthday_ok",
                        height: PondSpacing.controlHeightSmall
                    )
                }
                .padding(.top, PondSpacing.xl)
            }
            .padding(PondSpacing.xl)
            .frame(maxWidth: 420, alignment: .leading)
            .background(PondShapes.rounded(PondShapes.sheet).fill(PondColors.surface))
            .pondShadow(PondShadows.sheet, shape: PondShapes.rounded(PondShapes.sheet))
            .contentShape(PondShapes.rounded(PondShapes.sheet))
            .onTapGesture {}
            .accessibilityElement(children: .contain)
            .accessibilityAddTraits(.isModal)
            .accessibilityAction(.escape, onDismiss)
            .accessibilityIdentifier("edit_profile_birthday_dialog")
            .padding(.horizontal, 8)
        }
    }
}

/// The month shown, which opens the years, and the arrows to the month before and after.
private struct MonthBar: View {
    let month: Int
    let years: Bool
    let onYears: () -> Void
    let onPrevious: (() -> Void)?
    let onNext: (() -> Void)?

    var body: some View {
        HStack(spacing: 0) {
            Button(action: onYears) {
                HStack(spacing: 8) {
                    Text(BirthdayCalendar.monthTitle(month))
                        .pondText(PondType.titleLarge)
                        .foregroundStyle(PondColors.textPrimary)
                    Image(decorative: "ic_chevron_right")
                        .renderingMode(.template)
                        .resizable()
                        .foregroundStyle(PondColors.textPrimary)
                        .frame(width: 16, height: 16)
                        .rotationEffect(.degrees(years ? -90 : 90))
                }
                .padding(.vertical, 8)
                .contentShape(PondShapes.rounded(PondShapes.small))
            }
            .buttonStyle(PondPressStyle())
            .accessibilityIdentifier("edit_profile_birthday_month")
            Spacer(minLength: 0)
            if !years {
                PondIconButton(
                    icon: Image(decorative: "ic_arrow_left"),
                    contentDescription: tr("edit_profile", "edit_profile_birthday_previous"),
                    onClick: { onPrevious?() },
                    testTag: "edit_profile_birthday_previous",
                    tint: onPrevious != nil ? PondColors.icon : PondColors.textTertiary,
                    enabled: onPrevious != nil
                )
                PondIconButton(
                    icon: Image(decorative: "ic_arrow_left"),
                    contentDescription: tr("edit_profile", "edit_profile_birthday_next"),
                    onClick: { onNext?() },
                    testTag: "edit_profile_birthday_next",
                    tint: onNext != nil ? PondColors.icon : PondColors.textTertiary,
                    enabled: onNext != nil
                )
                .scaleEffect(x: -1, y: 1)
            }
        }
    }
}

/// The weekdays over the month's days, 40 high a row, Sunday first.
private struct DayGrid: View {
    let month: Int
    let today: Date
    let chosen: Date?
    let onDay: (Date) -> Void

    var body: some View {
        let calendar = BirthdayCalendar.calendar
        let first = BirthdayCalendar.firstDay(ofMonth: month)
        // Sunday is 1 in Foundation's weekdays.
        let lead = calendar.component(.weekday, from: first) - 1
        let count = calendar.range(of: .day, in: .month, for: first)!.count
        let cells: [Date?] = Array(repeating: nil, count: lead) +
            (0 ..< count).map { calendar.date(byAdding: .day, value: $0, to: first) }
        let weeks = stride(from: 0, to: cells.count, by: 7).map { Array(cells[$0 ..< min($0 + 7, cells.count)]) }
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                ForEach(Array(calendar.veryShortWeekdaySymbols.enumerated()), id: \.offset) { _, day in
                    Text(day)
                        .pondText(PondType.bodySmall)
                        .foregroundStyle(PondColors.textSecondary)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                }
            }
            ForEach(Array(weeks.enumerated()), id: \.offset) { _, week in
                HStack(spacing: 0) {
                    ForEach(0 ..< 7, id: \.self) { i in
                        ZStack {
                            if i < week.count, let date = week[i] {
                                DayCell(date: date, today: today, selected: chosen == date, onDay: onDay)
                            }
                        }
                        .frame(maxWidth: .infinity)
                        .frame(height: 40)
                    }
                }
            }
        }
    }
}

private struct DayCell: View {
    let date: Date
    let today: Date
    let selected: Bool
    let onDay: (Date) -> Void

    var body: some View {
        let enabled = date <= today
        let color: Color = selected ? PondColors.onPrimary : !enabled ? PondColors.textTertiary
            : date == today ? PondColors.primaryText : PondColors.textPrimary
        Button(action: { onDay(date) }) {
            Text(verbatim: String(BirthdayCalendar.day(date)))
                .pondText(selected || date == today ? PondType.bodyMediumSemibold : PondType.textLarge)
                .foregroundStyle(color)
                .frame(width: 36, height: 36)
                .background(Circle().fill(selected ? PondColors.primary : PondColors.surface))
                .contentShape(Circle())
        }
        .buttonStyle(PondPressStyle())
        .disabled(!enabled)
        .accessibilityLabel(BirthdayCalendar.dayLabel(date))
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("edit_profile_birthday_day")
    }
}

/// The years, three across in the kit's 10 radius pills, the newest last; six rows show at once.
private struct YearGrid: View {
    let shown: Int
    let last: Int
    let onYear: (Int) -> Void

    var body: some View {
        let all = Array(firstYear ... last)
        ScrollViewReader { proxy in
            ScrollView {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                    ForEach(all, id: \.self) { year in
                        let selected = year == shown
                        Button(action: { onYear(year) }) {
                            Text(String(year))
                                .pondText(PondType.bodyMediumSemibold)
                                .foregroundStyle(selected ? PondColors.onPrimary : PondColors.textPrimary)
                                .frame(maxWidth: .infinity)
                                .frame(height: 36)
                                .background(PondShapes.rounded(PondShapes.pill).fill(selected ? PondColors.primary : PondColors.surfaceMuted))
                                .contentShape(PondShapes.rounded(PondShapes.pill))
                        }
                        .buttonStyle(PondPressStyle())
                        .accessibilityAddTraits(selected ? .isSelected : [])
                        .accessibilityIdentifier("edit_profile_birthday_year")
                        .id(year)
                    }
                }
            }
            .frame(height: 36 * 6 + 8 * 5)
            .accessibilityIdentifier("edit_profile_birthday_years")
            .onAppear {
                // Six rows above the year shown, as Android's first visible item.
                let index = max(0, (all.firstIndex(of: shown) ?? 0) - 6)
                proxy.scrollTo(all[index], anchor: .top)
            }
        }
    }
}
