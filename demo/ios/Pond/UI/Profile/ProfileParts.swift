import SwiftUI

/// Body/large/semibold in the 22 high box Figma gives it.
private let profileNameStyle = PondTextStyle(PondType.bodyLargeSemibold.fontName, 16, lineHeight: 22, letterSpacing: 0.2)

/// Body/small/regular in the 19 high box Figma gives it.
private let profileLabelStyle = PondTextStyle(PondType.bodySmall.fontName, 12, lineHeight: 19, letterSpacing: 0.1)

/// The kit's Profile frame: 16 under the top bar (15 in 7.2) the 78 photo, 16, the name in
/// Body/large/semibold over the handle in Body/small/regular, 4 apart, 16, the counts
/// (Body/large/semibold over Body/small/regular, lines 36 high between them, 28 in from a frame 28 in
/// from the page, 8 above and below), then the buttons: Edit Profile 16 under them (7), or Follow and
/// Message 11 apart and 18 under them, their tops level (7.2). Each text keeps the height Figma gives
/// its box (22 and 19), so the stack ends where the kit's does.
struct ProfileHeader: View {
    let user: User
    let photo: ProfilePhoto
    let own: Bool
    let onEdit: () -> Void
    let onFollow: () -> Void
    let onMessage: () -> Void

    var body: some View {
        // 7 draws its lines in Greyscale/100, 7.2 in Gray.
        let line = own ? PondColors.divider : PondColors.dividerSoft
        VStack(spacing: 0) {
            ProfileAvatar(
                photo: photo,
                serverPath: user.avatar,
                size: 78,
                contentDescription: tr("profile", "profile_photo"),
                testTag: "profile_avatar"
            )
            Spacer().frame(height: 16)
            VStack(spacing: 4) {
                Text(user.name)
                    .pondText(profileNameStyle)
                    .foregroundStyle(PondColors.textPrimary)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .padding(.horizontal, 24)
                    .accessibilityIdentifier("profile_name")
                Text(tr("profile", "profile_handle", user.handle))
                    .pondText(profileLabelStyle)
                    .foregroundStyle(PondColors.textSecondary)
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("profile_handle")
            }
            Spacer().frame(height: 16)
            HStack(spacing: 0) {
                Stat(count: user.followers, label: tr("profile", "profile_followers"), testTag: "profile_followers")
                Spacer(minLength: 0)
                StatLine(color: line)
                Spacer(minLength: 0)
                Stat(count: user.following, label: tr("profile", "profile_following"), testTag: "profile_following")
                Spacer(minLength: 0)
                StatLine(color: line)
                Spacer(minLength: 0)
                Stat(count: user.likes, label: tr("profile", "profile_likes"), testTag: "profile_likes")
            }
            .padding(.horizontal, 56)
            .padding(.vertical, 8)
            if own {
                Spacer().frame(height: 16)
                SmallButton(text: tr("profile", "profile_edit"), onClick: onEdit, testTag: "profile_edit", tonal: true)
            } else {
                Spacer().frame(height: 18)
                // Follow is 34 high and Message 36, their tops level as 7.2 draws them; once followed,
                // Following takes Message's fill and its 36.
                HStack(alignment: .top, spacing: 11) {
                    if user.followedByMe {
                        ProfileButton(text: tr("profile", "profile_following_button"), onClick: onFollow, testTag: "profile_follow", tonal: true, height: 36, sidePadding: 32)
                    } else {
                        ProfileButton(text: tr("profile", "profile_follow"), onClick: onFollow, testTag: "profile_follow", tonal: false, height: 34, sidePadding: 40)
                    }
                    ProfileButton(text: tr("profile", "profile_message"), onClick: onMessage, testTag: "profile_message", tonal: true, height: 36, sidePadding: 32)
                }
            }
        }
        .frame(maxWidth: .infinity)
        // 16 under the top bar in 7, 15 in 7.2.
        .padding(.top, own ? 16 : 15)
    }
}

private struct Stat: View {
    let count: Int
    let label: String
    let testTag: String

    var body: some View {
        VStack(spacing: 0) {
            Text(verbatim: String(count))
                .pondText(profileNameStyle)
                .foregroundStyle(PondColors.textPrimary)
                .accessibilityIdentifier(testTag)
            Text(label)
                .pondText(profileLabelStyle)
                .foregroundStyle(PondColors.textSecondary)
        }
    }
}

private struct StatLine: View {
    let color: Color

    var body: some View {
        color.frame(width: 1, height: 36).accessibilityHidden(true)
    }
}

/// 7.2's two buttons, radius 8: Follow in Primary with white Body/small/semibold, 34 high and 40 in;
/// Message (and Following, once followed) in Primary/50 with Primary Button/Small, 36 high and 32 in.
private struct ProfileButton: View {
    let text: String
    let onClick: () -> Void
    let testTag: String
    let tonal: Bool
    let height: CGFloat
    let sidePadding: CGFloat

    var body: some View {
        Button(action: onClick) {
            Text(text)
                .pondText(tonal ? PondType.buttonSmall : PondType.bodySmallSemibold)
                .foregroundStyle(tonal ? PondColors.onPrimaryContainer : PondColors.onPrimary)
                .lineLimit(1)
                .padding(.horizontal, sidePadding)
                .frame(height: height)
                .background(PondShapes.rounded(PondShapes.small).fill(tonal ? PondColors.primaryContainer : PondColors.primary))
                .contentShape(PondShapes.rounded(PondShapes.small))
        }
        .buttonStyle(PondPressStyle())
        .accessibilityIdentifier(testTag)
    }
}

/// The kit's row of tiles under the buttons (its Live Memories on the Profile), here the person's
/// interests: 100 by 164 with radius 20, 8 apart from the page's 24, each a photo of their works under
/// Greyscale/900 at 40 % with its blur of 2, the interest's emoji and name in white 13/18 semibold in
/// the middle.
struct InterestTiles: View {
    let interests: [String]
    let covers: [String]

    var body: some View {
        ScrollView(.horizontal) {
            LazyHStack(spacing: 8) {
                ForEach(Array(interests.enumerated()), id: \.element) { index, topic in
                    ZStack {
                        PondColors.imagePlaceholder
                        if !covers.isEmpty {
                            RemoteImage(path: covers[index % covers.count])
                                .blur(radius: 2)
                        }
                        // The kit's Greyscale/900 at 40 % over the photo.
                        PondColors.textPrimary.opacity(0.40)
                        Text(interestLabel(topic))
                            .pondText(PondType.captionLarge)
                            .foregroundStyle(PondColors.onPrimary)
                            .multilineTextAlignment(.center)
                            .lineLimit(1)
                            .padding(.horizontal, 4)
                            .accessibilityIdentifier("profile_interest_name")
                    }
                    .frame(width: 100, height: 164)
                    .clipShape(PondShapes.rounded(PondShapes.card))
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("profile_interest")
                }
            }
            .padding(.horizontal, 24)
        }
        .scrollIndicators(.hidden)
        .accessibilityIdentifier("profile_interests")
    }
}

/// An interest's emoji and name, as the kit labels its tiles ("🎭 Friends"); a topic Pond does not know shows its id.
private func interestLabel(_ topic: String) -> String {
    switch topic {
    case "film": tr("profile", "profile_interest_film")
    case "pottery": tr("profile", "profile_interest_pottery")
    case "succulents": tr("profile", "profile_interest_succulents")
    case "cycling": tr("profile", "profile_interest_cycling")
    case "coffee": tr("profile", "profile_interest_coffee")
    case "knitting": tr("profile", "profile_interest_knitting")
    default: topic
    }
}

/// An item of the stall, as a post's item is drawn in the Feed: the chat row's metrics on
/// Greyscale/50, radius 12, 12 inside, its 40 photo with radius 8, the title in Body/medium/semibold
/// over the price in Body/small/regular, and a chevron.
struct StallRow: View {
    let item: ItemLite
    let onClick: () -> Void

    var body: some View {
        HStack(spacing: 0) {
            RemoteImage(path: item.image)
                .frame(width: 40, height: 40)
                .clipShape(PondShapes.rounded(PondShapes.small))
            Spacer().frame(width: 12)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.title)
                    .pondText(PondType.bodyMediumSemibold)
                    .foregroundStyle(PondColors.textPrimary)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .accessibilityIdentifier("profile_stall_item_title")
                Text(tr("profile", "profile_price", Int(item.price / 100), Int(item.price % 100)))
                    .pondText(PondType.bodySmall)
                    .foregroundStyle(PondColors.textSecondary)
                    .accessibilityIdentifier("profile_stall_item_price")
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Spacer().frame(width: 8)
            Image(decorative: "ic_chevron_right")
                .renderingMode(.template)
                .resizable()
                .foregroundStyle(PondColors.textSecondary)
                .frame(width: 20, height: 20)
        }
        .padding(12)
        .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surfaceMuted))
        .contentShape(PondShapes.rounded(PondShapes.control))
        .onTapGesture(perform: onClick)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default, onClick)
        .accessibilityIdentifier("profile_stall_item")
    }
}

/// One stretch of the works grid: the kit's big square beside two small ones, or a row of three.
struct GridPart: Identifiable {
    let works: [Work]
    /// A block's big square goes at the end; nil for a row of three.
    let bigAtEnd: Bool?
    let index: Int

    var id: String { "works_\(works[0].id)_\(index)" }

    /// Every nine start with a square two tiles wide beside two small ones, its side turning each
    /// time, then two rows of three.
    static func parts(_ works: [Work]) -> [GridPart] {
        var parts: [GridPart] = []
        for (group, start) in stride(from: 0, to: works.count, by: 9).enumerated() {
            let nine = Array(works[start ..< min(start + 9, works.count)])
            parts.append(GridPart(works: Array(nine.prefix(3)), bigAtEnd: group % 2 == 1, index: parts.count))
            let rest = Array(nine.dropFirst(3))
            for line in stride(from: 0, to: rest.count, by: 3) {
                parts.append(GridPart(works: Array(rest[line ..< min(line + 3, rest.count)]), bigAtEnd: nil, index: parts.count))
            }
        }
        return parts
    }
}

/// The works in the kit's grid (7, 7.1): squares with radius 12, 8 apart, three across between the
/// page's 24 margins. Each tile is the work's photo, labelled with its title. [tile] is a small
/// square's side.
struct WorksGridPart: View {
    let part: GridPart
    let tile: CGFloat

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            if let bigAtEnd = part.bigAtEnd {
                let big = part.works[0]
                let small = Array(part.works.dropFirst())
                if !bigAtEnd { WorkTile(work: big, size: tile * 2 + 8) }
                VStack(spacing: 8) {
                    ForEach(small, id: \.id) { WorkTile(work: $0, size: tile) }
                }
                if bigAtEnd {
                    // Kept to the right even while its small ones are still to come.
                    if small.isEmpty { Spacer().frame(width: tile) }
                    WorkTile(work: big, size: tile * 2 + 8)
                }
            } else {
                ForEach(part.works, id: \.id) { WorkTile(work: $0, size: tile) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct WorkTile: View {
    let work: Work
    let size: CGFloat

    var body: some View {
        RemoteImage(path: work.image, contentDescription: work.title)
            .frame(width: size, height: size)
            .clipShape(PondShapes.rounded(PondShapes.control))
            .accessibilityIdentifier("profile_work")
    }
}

/// Another person's more menu, over the page and the tab bar and alone in the tree while it is up
/// (`.isModal`), as Android's Popup that takes the focus is a window of its own. The kit has no menu of
/// this kind; it is the Profile More sheet's rows (a 20 icon, 16, Body/Large, the Greyscale/100 line)
/// on a white card with radius 20 and the kit's raised shadow, 24 inside, 8 under the top bar with its
/// right edge on the page's 24 margin. A tap anywhere else puts it away.
struct ProfileMenuPopup: View {
    let followed: Bool
    let onDismiss: () -> Void
    let onFollow: () -> Void
    let onCopyLink: () -> Void
    let onReport: () -> Void

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.clear
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture(perform: onDismiss)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 16) {
                PondMenuRow(
                    icon: Image(decorative: "ic_user"),
                    text: tr("profile", followed ? "profile_menu_unfollow" : "profile_menu_follow"),
                    onClick: onFollow,
                    testTag: "profile_menu_follow"
                )
                PondMenuRow(
                    icon: Image(decorative: "ic_paper"),
                    text: tr("profile", "profile_menu_copy"),
                    onClick: onCopyLink,
                    testTag: "profile_menu_copy"
                )
                PondMenuRow(
                    icon: Image(decorative: "ic_danger"),
                    text: tr("profile", "profile_menu_report"),
                    onClick: onReport,
                    testTag: "profile_menu_report",
                    destructive: true,
                    divider: false
                )
            }
            .padding(24)
            .frame(width: 232)
            .background(PondShapes.rounded(PondShapes.card).fill(PondColors.surface))
            .pondShadow(PondShadows.raised, shape: PondShapes.rounded(PondShapes.card))
            .accessibilityElement(children: .contain)
            .accessibilityAddTraits(.isModal)
            .accessibilityAction(.escape, onDismiss)
            .accessibilityIdentifier("profile_menu")
            .padding(.top, PondSpacing.topBarHeight + 8)
            .padding(.trailing, 24)
        }
    }
}
