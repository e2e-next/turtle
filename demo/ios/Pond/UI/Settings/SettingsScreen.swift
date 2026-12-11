import SwiftUI
import UIKit

/// Settings, composed from the kit's 7.4 Edit Profile and 7.3 Profile - More on a white page under
/// the top bar with back: 7.4's photo (78) with the name and handle as 7. Profile sets them, its line,
/// then its label and value rows, the first group bare and "Private information" in Title/Large over
/// the second; the notification switches, the Developer actions (debug builds only), About and Sign
/// out as 7.3's menu rows, 20 icons and Body/Large text over the Greyscale/100 line, Sign out last in
/// coral. Groups go 32 apart, as 7.4's.
///
/// A page above the tabs (Route.settings) with a view model of its own, made as the page first shows.
struct SettingsScreen: View {
    @Environment(AppContainer.self) private var container
    @State private var vm: SettingsViewModel?

    var body: some View {
        Group {
            if let vm {
                SettingsPage(vm: vm)
            } else {
                PondColors.background.ignoresSafeArea()
            }
        }
        .onAppear {
            if vm == nil { vm = SettingsViewModel(api: container.api) }
        }
    }
}

private struct SettingsPage: View {
    let vm: SettingsViewModel

    @Environment(Navigator.self) private var navigator

    var body: some View {
        let state = vm.state
        VStack(spacing: 0) {
            PondTopBar(
                title: tr("settings", "settings_title"),
                titleTestTag: "settings_title",
                onBack: { navigator.pop() },
                backTestTag: "settings_back"
            )
            ZStack {
                if let me = state.me, let notifications = state.notifications {
                    SettingsContent(me: me, notifications: notifications, state: state, vm: vm)
                } else if state.loading {
                    LoadingRows()
                } else if state.serverError {
                    // A server that answered with an error is not a connection that failed, as the cart tells them apart.
                    PageEmptyState(
                        icon: Image(decorative: "ic_danger"),
                        title: tr("common", "common_error_title"),
                        testTag: "settings_error",
                        message: tr("settings", "settings_error_server"),
                        actionText: tr("common", "common_retry"),
                        onAction: { vm.load() },
                        actionTestTag: "settings_retry"
                    )
                } else {
                    PageErrorState(onRetry: { vm.load() }, testTag: "settings_error", retryTestTag: "settings_retry")
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(PondColors.background.ignoresSafeArea())
    }
}

private struct SettingsContent: View {
    let me: Me
    let notifications: NotificationSettings
    let state: SettingsState
    let vm: SettingsViewModel

    @Environment(AppContainer.self) private var container
    @State private var about = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: PondSpacing.xxl) {
                // 7.4's Profile: the photo, the line and the first rows, 24 apart.
                VStack(alignment: .leading, spacing: PondSpacing.xl) {
                    Header(me: me)
                    PondColors.divider.frame(height: 1)
                    InfoGroup(testTag: "settings_profile") {
                        InfoRow(
                            label: tr("settings", "settings_name"),
                            value: me.name,
                            testTag: "settings_name",
                            labelTestTag: "settings_name_label",
                            valueTestTag: "settings_name_value"
                        )
                        InfoRow(
                            label: tr("settings", "settings_handle"),
                            value: me.handle,
                            testTag: "settings_handle",
                            labelTestTag: "settings_handle_label",
                            valueTestTag: "settings_handle_value"
                        )
                        InfoRow(
                            label: tr("settings", "settings_bio"),
                            value: me.bio,
                            testTag: "settings_bio",
                            labelTestTag: "settings_bio_label",
                            valueTestTag: "settings_bio_value"
                        )
                    }
                }
                Section(title: tr("settings", "settings_private"), titleTestTag: "settings_private_title") {
                    InfoGroup(testTag: "settings_private") {
                        InfoRow(
                            label: tr("settings", "settings_phone"),
                            value: phone(me.phone),
                            testTag: "settings_phone",
                            labelTestTag: "settings_phone_label",
                            valueTestTag: "settings_phone_value"
                        )
                        InfoRow(
                            label: tr("settings", "settings_birthday"),
                            value: birthday(me.birthday),
                            testTag: "settings_birthday",
                            labelTestTag: "settings_birthday_label",
                            valueTestTag: "settings_birthday_value"
                        )
                    }
                }
                Section(title: tr("settings", "settings_notifications"), titleTestTag: "settings_notifications_title") {
                    MenuColumn {
                        SwitchRow(
                            icon: "ic_heart",
                            text: tr("settings", "settings_notify_likes"),
                            checked: notifications.likes,
                            onCheckedChange: { vm.set(.likes, $0) },
                            testTag: "settings_notify_likes"
                        )
                        SwitchRow(
                            icon: "ic_chat",
                            text: tr("settings", "settings_notify_comments"),
                            checked: notifications.comments,
                            onCheckedChange: { vm.set(.comments, $0) },
                            testTag: "settings_notify_comments"
                        )
                        SwitchRow(
                            icon: "ic_message",
                            text: tr("settings", "settings_notify_messages"),
                            checked: notifications.messages,
                            onCheckedChange: { vm.set(.messages, $0) },
                            testTag: "settings_notify_messages"
                        )
                        SwitchRow(
                            icon: "ic_bag",
                            text: tr("settings", "settings_notify_orders"),
                            checked: notifications.orders,
                            onCheckedChange: { vm.set(.orders, $0) },
                            testTag: "settings_notify_orders",
                            divider: false
                        )
                        if state.notificationFailed {
                            Text(state.notificationError ?? tr("settings", "settings_notify_error"))
                                .pondText(PondType.bodySmall)
                                .foregroundStyle(PondColors.error)
                                .fixedSize(horizontal: false, vertical: true)
                                .accessibilityIdentifier("settings_notify_error")
                        }
                    }
                }
                #if DEBUG
                // Only a debug build has it.
                Section(title: tr("settings", "settings_developer"), titleTestTag: "settings_developer_title") {
                    MenuColumn(testTag: "settings_developer") {
                        PondMenuRow(
                            icon: Image(decorative: "ic_danger"),
                            text: tr("settings", "settings_dev_crash"),
                            onClick: { fatalError("Crashed on purpose from Settings > Developer") },
                            testTag: "settings_dev_crash"
                        )
                        PondMenuRow(
                            icon: Image(decorative: "ic_time_circle"),
                            text: tr("settings", "settings_dev_freeze"),
                            // The main thread blocked: iOS shows no dialog for it, Pond just stops answering.
                            onClick: { Thread.sleep(forTimeInterval: freezeSeconds) },
                            testTag: "settings_dev_freeze"
                        )
                        PondMenuRow(
                            icon: Image(decorative: "ic_arrow_up_square"),
                            text: tr("settings", "settings_dev_browser"),
                            onClick: { UIApplication.shared.open(browserUrl) },
                            testTag: "settings_dev_browser",
                            divider: false
                        )
                    }
                }
                #endif
                MenuColumn {
                    AboutRow(onClick: { about = true })
                    PondMenuRow(
                        icon: Image(decorative: "ic_logout"),
                        text: tr("settings", "settings_sign_out"),
                        // The session going takes the App back to sign in (App/RootView.swift).
                        onClick: { container.store.clear() },
                        testTag: "settings_sign_out",
                        destructive: true,
                        divider: false
                    )
                }
            }
            .padding(EdgeInsets(top: PondSpacing.l, leading: PondSpacing.gutter, bottom: PondSpacing.xxl, trailing: PondSpacing.gutter))
        }
        // 7.3's floating sheet with 4.7 Share's title and button at its foot.
        .pondBottomSheet(isPresented: $about) {
            PondBottomSheet(
                onDismissRequest: { about = false },
                testTag: "settings_about_sheet",
                title: tr("settings", "settings_about"),
                titleTestTag: "settings_about_title"
            ) {
                Text(tr("settings", "settings_about_text"))
                    .pondText(PondType.bodyMedium)
                    .foregroundStyle(PondColors.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("settings_about_text")
                Spacer().frame(height: PondSpacing.xl)
                PrimaryButton(
                    text: tr("common", "common_close"),
                    onClick: { about = false },
                    testTag: "settings_about_close",
                    height: PondSpacing.controlHeightSmall
                )
            }
        }
    }
}

/// 7.4's photo, 78, and under it, 16 down, the name and handle as 7. Profile sets them, 8 apart.
private struct Header: View {
    let me: Me

    var body: some View {
        VStack(spacing: PondSpacing.l) {
            PondAvatar(imagePath: me.avatar, size: 78, testTag: "settings_avatar", contentDescription: tr("settings", "settings_avatar"))
            VStack(spacing: PondSpacing.s) {
                Text(me.name)
                    .pondText(PondType.titleLarge)
                    .foregroundStyle(PondColors.textPrimary)
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("settings_header_name")
                Text(verbatim: "@\(me.handle)")
                    .pondText(PondType.textSmall)
                    .foregroundStyle(PondColors.textSecondary)
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("settings_header_handle")
            }
        }
        .frame(maxWidth: .infinity)
    }
}

/// 7.4's "Private Information": its name in Title/Large, the rows 24 under it.
private struct Section<Content: View>: View {
    let title: String
    let titleTestTag: String
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: PondSpacing.xl) {
            Text(title)
                .pondText(PondType.titleLarge)
                .foregroundStyle(PondColors.textPrimary)
                .accessibilityIdentifier(titleTestTag)
            content()
        }
    }
}

/// 7.4's rows, 12 apart.
private struct InfoGroup<Content: View>: View {
    let testTag: String
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: PondSpacing.m, content: content)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier(testTag)
    }
}

/// 7.4's label and value: Body/Large (Inter 14/24), the label in Greyscale/500, the value 92 in and
/// Greyscale/900 with a Greyscale/100 line 12 under it from there to the right; an empty value is
/// the kit's "-" in Greyscale/500. Not a button, so the label and the value stay elements of their own.
private struct InfoRow: View {
    let label: String
    let value: String
    let testTag: String
    let labelTestTag: String
    let valueTestTag: String

    var body: some View {
        let empty = value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        HStack(alignment: .top, spacing: 0) {
            Text(label)
                .pondText(PondType.textLarge)
                .foregroundStyle(PondColors.textSecondary)
                .lineLimit(1)
                .frame(width: valueStart, alignment: .leading)
                .accessibilityIdentifier(labelTestTag)
            VStack(alignment: .leading, spacing: 0) {
                // One line of 14/24, as every value of the kit's; the whole text stays its label.
                Text(empty ? tr("settings", "settings_none") : value)
                    .pondText(PondType.textLarge)
                    .foregroundStyle(empty ? PondColors.textSecondary : PondColors.textPrimary)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .accessibilityIdentifier(valueTestTag)
                // The row 36 high with its line, as the kit's.
                Spacer().frame(height: 11)
                PondColors.divider.frame(height: 1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(testTag)
    }
}

/// 7.3's menu: rows 40 high with their line on the bottom edge, 16 apart, so 56 apart.
private struct MenuColumn<Content: View>: View {
    var testTag: String? = nil
    @ViewBuilder let content: () -> Content

    var body: some View {
        let column = VStack(alignment: .leading, spacing: PondSpacing.l, content: content)
            .frame(maxWidth: .infinity, alignment: .leading)
        if let testTag {
            column
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier(testTag)
        } else {
            column
        }
    }
}

/// A notification switch on 7.3's menu row: the 20 icon, 16, the text in Body/Large, and at the right
/// the switch drawn in the kit's manner (a 52 by 28 pill, Primary on and Greyscale/200 off, a white
/// 24 thumb 2 inside it). The row keeps 7.3's 24 high line, so the 28 high switch reaches 2 over it
/// at either side and these rows are 56 apart as the menu's. The whole row is the switch, labelled by
/// its text, so a tap anywhere on it turns it: a toggle, selected when on (CONVENTIONS, ids).
private struct SwitchRow: View {
    let icon: String
    let text: String
    let checked: Bool
    let onCheckedChange: (Bool) -> Void
    let testTag: String
    var divider: Bool = true

    var body: some View {
        Button(action: { onCheckedChange(!checked) }) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: PondSpacing.l) {
                    Image(decorative: icon)
                        .renderingMode(.template)
                        .resizable()
                        .foregroundStyle(PondColors.icon)
                        .frame(width: 20, height: 20)
                    Text(text)
                        .pondText(PondType.textLarge)
                        .foregroundStyle(PondColors.textPrimary)
                        .lineLimit(1)
                        .truncationMode(.tail)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    SwitchMark(checked: checked)
                        .frame(width: switchWidth, height: menuLine)
                }
                .frame(height: menuLine)
                if divider {
                    Spacer().frame(height: menuGap)
                    PondColors.divider
                        .frame(height: 1)
                        .padding(.leading, 36)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(PondPressStyle())
        .accessibilityLabel(text)
        .accessibilityAddTraits(.isToggle)
        .accessibilityAddTraits(checked ? .isSelected : [])
        .accessibilityIdentifier(testTag)
    }
}

private struct SwitchMark: View {
    let checked: Bool

    var body: some View {
        ZStack(alignment: .leading) {
            Capsule().fill(checked ? PondColors.primary : PondColors.ornament)
            Circle()
                .fill(PondColors.surface)
                .frame(width: switchHeight - 4, height: switchHeight - 4)
                .offset(x: checked ? switchWidth - switchHeight + 2 : 2)
        }
        .frame(width: switchWidth, height: switchHeight)
        .animation(.easeInOut(duration: 0.2), value: checked)
    }
}

/// 7.3's menu row with the version at its right in Body/Large and Greyscale/500; it opens About in
/// the kit's sheet. The row is a container, so the version stays an element of its own inside it.
private struct AboutRow: View {
    let onClick: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: PondSpacing.l) {
                Image(decorative: "ic_info_square")
                    .renderingMode(.template)
                    .resizable()
                    .foregroundStyle(PondColors.icon)
                    .frame(width: 20, height: 20)
                Text(tr("settings", "settings_about"))
                    .pondText(PondType.textLarge)
                    .foregroundStyle(PondColors.textPrimary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(tr("settings", "settings_version", appVersion))
                    .pondText(PondType.textLarge)
                    .foregroundStyle(PondColors.textSecondary)
                    .accessibilityIdentifier("settings_version")
            }
            .frame(height: menuLine)
            Spacer().frame(height: menuGap)
            PondColors.divider
                .frame(height: 1)
                .padding(.leading, 36)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .onTapGesture(perform: onClick)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default, onClick)
        .accessibilityIdentifier("settings_about")
    }
}

/// The page on its way, as the cart and the item page show theirs (the kit has no loader): the page's
/// outline as it will stand, the photo, the name and the handle, the label and value rows with their
/// lines, each section's name and the menu rows with theirs, the shapes in the kit's Gray at 50 %,
/// breathing slowly, the lines in Greyscale/100 as the loaded page draws them.
private struct LoadingRows: View {
    @State private var dim = false

    var body: some View {
        VStack(alignment: .leading, spacing: PondSpacing.xxl) {
            VStack(alignment: .leading, spacing: PondSpacing.xl) {
                // The photo, then the name and the handle where they will stand.
                VStack(spacing: 0) {
                    Circle().fill(PondColors.imagePlaceholder).frame(width: 78, height: 78).opacity(dim ? 0.5 : 1)
                    Spacer().frame(height: 18)
                    Bone(width: 120, height: 16, dim: dim)
                    Spacer().frame(height: 12)
                    Bone(width: 96, height: 12, dim: dim)
                    Spacer().frame(height: 2)
                }
                .frame(maxWidth: .infinity)
                PondColors.divider.frame(height: 1)
                BoneRows(count: 3, dim: dim)
            }
            VStack(alignment: .leading, spacing: PondSpacing.xl) {
                BoneTitle(width: 160, dim: dim)
                BoneRows(count: 2, dim: dim)
            }
            VStack(alignment: .leading, spacing: PondSpacing.xl) {
                BoneTitle(width: 120, dim: dim)
                VStack(alignment: .leading, spacing: PondSpacing.l) {
                    ForEach(0..<4, id: \.self) { index in
                        VStack(alignment: .leading, spacing: 0) {
                            HStack(spacing: PondSpacing.l) {
                                PondShapes.rounded(PondShapes.small)
                                    .fill(PondColors.imagePlaceholder)
                                    .frame(width: 20, height: 20)
                                    .opacity(dim ? 0.5 : 1)
                                Bone(width: index % 2 == 0 ? 160 : 112, height: 14, dim: dim)
                            }
                            .frame(height: menuLine)
                            Spacer().frame(height: menuGap)
                            PondColors.divider.frame(height: 1).padding(.leading, 36)
                        }
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .padding(EdgeInsets(top: PondSpacing.l, leading: PondSpacing.gutter, bottom: 0, trailing: PondSpacing.gutter))
        // minHeight with maxHeight: the frame takes the room it is given, the rows running on below it
        // and cut, as Android's clipToBounds; with maxHeight alone it took the rows' height, taller
        // than the room on the iPhone, and pushed the top bar up.
        .frame(maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .topLeading)
        .clipped()
        .animation(.easeInOut(duration: 0.8).repeatForever(autoreverses: true), value: dim)
        .onAppear { dim = true }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(tr("common", "common_loading"))
        .accessibilityIdentifier("settings_loading")
    }
}

/// A section's name in Title/Large: a 16 high bar on its 20 high line.
private struct BoneTitle: View {
    let width: CGFloat
    let dim: Bool

    var body: some View {
        Bone(width: width, height: 16, dim: dim).frame(height: 20)
    }
}

/// 7.4's rows, 12 apart: a 14 high bar on each 24 high line, the value's line 11 under it from 92 in.
private struct BoneRows: View {
    let count: Int
    let dim: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: PondSpacing.m) {
            ForEach(0..<count, id: \.self) { index in
                HStack(alignment: .top, spacing: 0) {
                    Bone(width: 56, height: 14, dim: dim)
                        .frame(width: valueStart, height: menuLine, alignment: .leading)
                    VStack(alignment: .leading, spacing: 0) {
                        GeometryReader { proxy in
                            Bone(width: proxy.size.width * (index % 2 == 0 ? 0.7 : 0.5), height: 14, dim: dim)
                                .frame(height: menuLine)
                        }
                        .frame(height: menuLine)
                        Spacer().frame(height: 11)
                        PondColors.divider.frame(height: 1)
                    }
                }
            }
        }
    }
}

private struct Bone: View {
    let width: CGFloat
    let height: CGFloat
    let dim: Bool

    var body: some View {
        Capsule().fill(PondColors.imagePlaceholder).frame(width: width, height: height).opacity(dim ? 0.5 : 1)
    }
}

/// The seed's seven digits as Pond shows a phone, 555-0101.
private func phone(_ digits: String) -> String {
    digits.count == 7 && digits.allSatisfy(\.isASCIIDigit) ? "\(digits.prefix(3))-\(digits.dropFirst(3))" : digits
}

/// A birthday in the device's long date style ("April 12, 1996" in English), as Android's
/// FormatStyle.LONG; a date it cannot read as it is.
private func birthday(_ date: String?) -> String {
    guard let date else { return "" }
    guard let day = BirthdayCalendar.parse(date) else { return date }
    let formatter = DateFormatter()
    formatter.dateStyle = .long
    formatter.timeStyle = .none
    formatter.timeZone = BirthdayCalendar.calendar.timeZone
    return formatter.string(from: day)
}

/// The bundle's version, as Android's BuildConfig.VERSION_NAME.
private let appVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""

/// Where 7.4's values start, from the label's left.
private let valueStart: CGFloat = 92
private let switchWidth: CGFloat = 52
private let switchHeight: CGFloat = 28
/// 7.3's menu row: its 24 high line, and the line 15 under it on the row's bottom edge.
private let menuLine: CGFloat = 24
private let menuGap: CGFloat = 15
private let freezeSeconds: TimeInterval = 10
private let browserUrl = URL(string: "https://example.com")!

private extension Character {
    var isASCIIDigit: Bool { isASCII && isNumber }
}
