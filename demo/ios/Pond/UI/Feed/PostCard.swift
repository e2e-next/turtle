import SwiftUI
import UIKit

/// A post as the kit's Timeline draws it: the white card (radius 20, 16 inside, its parts 16 apart)
/// with the author's 32 avatar and name in Caption/Large and the more button; the photos, a 295
/// square with radius 16 or the Post Grid's tiles 3 apart; 8 under them the like, comment and share
/// pills; Pond's item row when the post has an item; and the caption, two lines of Body/Medium
/// ending in "more", which opens into the whole text, the topic's tag in blue and the time.
/// [captionOpen] is kept by the view model, so a caption stays open across a switch of tabs.
struct PostCard: View {
    let post: Post
    let captionOpen: Bool
    let onCaption: () -> Void
    let onLike: () -> Void
    let onComments: () -> Void
    let onShare: () -> Void
    let onMore: () -> Void
    let onItem: (ItemLite) -> Void
    let onAuthor: () -> Void

    var body: some View {
        PondCard(testTag: "feed_post") {
            HStack(spacing: 8) {
                // The avatar and the name open the author's page.
                HStack(spacing: 8) {
                    PondAvatar(imagePath: post.author.avatar, size: 32)
                    Text(post.author.name)
                        .pondText(PondType.captionLarge)
                        .foregroundStyle(PondColors.textPrimary)
                        .lineLimit(1)
                        .truncationMode(.tail)
                        .accessibilityIdentifier("feed_post_author")
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(PondShapes.rounded(PondShapes.small))
                .onTapGesture(perform: onAuthor)
                .accessibilityElement(children: .contain)
                .accessibilityAddTraits(.isButton)
                .accessibilityAction(.default, onAuthor)
                Button(action: onMore) {
                    Image(decorative: "ic_more_horizontal")
                        .renderingMode(.template)
                        .resizable()
                        .foregroundStyle(PondColors.icon)
                        .frame(width: 24, height: 24)
                        .contentShape(PondShapes.rounded(PondShapes.small))
                }
                .buttonStyle(PondPressStyle())
                .accessibilityLabel(tr("feed", "feed_post_more"))
                .accessibilityIdentifier("feed_post_more")
            }
            VStack(alignment: .leading, spacing: 8) {
                if !post.images.isEmpty { PostPhotos(images: post.images) }
                HStack(spacing: 4) {
                    LikePill(liked: post.liked, count: post.likeCount, onToggle: onLike)
                    CommentsPill(count: compactCount(post.commentCount), onClick: onComments)
                    SharePill(onClick: onShare)
                }
            }
            if let item = post.item {
                ItemRow(item: item, onClick: { onItem(item) })
            }
            Caption(post: post, open: captionOpen, onToggle: onCaption)
        }
    }
}

/// The photos in the kit's 295 square: one fills it; two, three or four are the Post Grid's tiles 3
/// apart, only the square's outer corners rounded.
private struct PostPhotos: View {
    let images: [String]

    var body: some View {
        let r: CGFloat = 16
        let gap: CGFloat = 3
        let count = images.count
        ZStack {
            switch count {
            case 1:
                Photo(path: images[0], index: 1, of: 1, shape: corners(r, r, r, r))
            case 2:
                HStack(spacing: gap) {
                    Photo(path: images[0], index: 1, of: 2, shape: corners(r, 0, 0, r))
                    Photo(path: images[1], index: 2, of: 2, shape: corners(0, r, r, 0))
                }
            case 3:
                HStack(spacing: gap) {
                    Photo(path: images[0], index: 1, of: 3, shape: corners(r, 0, 0, r))
                    VStack(spacing: gap) {
                        Photo(path: images[1], index: 2, of: 3, shape: corners(0, r, 0, 0))
                        Photo(path: images[2], index: 3, of: 3, shape: corners(0, 0, r, 0))
                    }
                }
            default:
                VStack(spacing: gap) {
                    HStack(spacing: gap) {
                        Photo(path: images[0], index: 1, of: count, shape: corners(r, 0, 0, 0))
                        Photo(path: images[1], index: 2, of: count, shape: corners(0, r, 0, 0))
                    }
                    HStack(spacing: gap) {
                        Photo(path: images[2], index: 3, of: count, shape: corners(0, 0, 0, r))
                        Photo(path: images[3], index: 4, of: count, shape: corners(0, 0, r, 0))
                    }
                }
            }
        }
        .frame(maxWidth: .infinity)
        .aspectRatio(1, contentMode: .fit)
    }

    /// Compose's RoundedCornerShape(topStart, topEnd, bottomEnd, bottomStart).
    private func corners(_ topStart: CGFloat, _ topEnd: CGFloat, _ bottomEnd: CGFloat, _ bottomStart: CGFloat) -> UnevenRoundedRectangle {
        UnevenRoundedRectangle(
            topLeadingRadius: topStart,
            bottomLeadingRadius: bottomStart,
            bottomTrailingRadius: bottomEnd,
            topTrailingRadius: topEnd,
            style: .circular
        )
    }
}

private struct Photo: View {
    let path: String
    let index: Int
    let of: Int
    let shape: UnevenRoundedRectangle

    var body: some View {
        RemoteImage(path: path, contentDescription: tr("feed", "feed_post_photo", index, min(of, 4)))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(shape)
            .accessibilityIdentifier("feed_post_image")
    }
}

/// The kit's like pill: coral with a white filled heart and count when liked, Greyscale/50 with a
/// Greyscale/500 outline and count when not. It is a toggle (Android's checkbox role), selected when liked.
private struct LikePill: View {
    let liked: Bool
    let count: Int
    let onToggle: () -> Void

    var body: some View {
        let content = liked ? PondColors.onPrimary : PondColors.textSecondary
        Button(action: onToggle) {
            PillRow(fill: liked ? PondColors.like : PondColors.surfaceMuted) {
                Image(decorative: liked ? "ic_heart_filled" : "ic_heart")
                    .renderingMode(.template)
                    .resizable()
                    .foregroundStyle(content)
                    .frame(width: 20, height: 20)
                Text(compactCount(count))
                    .pondText(PondType.captionLarge)
                    .foregroundStyle(content)
            }
        }
        .buttonStyle(PondPressStyle())
        .accessibilityLabel(tr("feed", "feed_post_like"))
        .accessibilityAddTraits(.isToggle)
        .accessibilityAddTraits(liked ? .isSelected : [])
        .accessibilityIdentifier("feed_post_like")
    }
}

/// The kit's comment pill: no fill, a 20 icon and the count in Greyscale/500.
private struct CommentsPill: View {
    let count: String
    let onClick: () -> Void

    var body: some View {
        Button(action: onClick) {
            PillContent(icon: Image(decorative: "ic_chat"), count: count)
        }
        .buttonStyle(PondPressStyle())
        .accessibilityLabel(tr("feed", "feed_post_comments"))
        .accessibilityValue(count)
        .accessibilityIdentifier("feed_post_comments")
    }
}

/// The kit's share pill: no fill, a 20 icon in Greyscale/500.
private struct SharePill: View {
    let onClick: () -> Void

    var body: some View {
        Button(action: onClick) {
            PillContent(icon: Image(decorative: "ic_share"), count: nil)
        }
        .buttonStyle(PondPressStyle())
        .accessibilityLabel(tr("feed", "feed_post_share"))
        .accessibilityIdentifier("feed_post_share")
    }
}

/// A pill with no fill: a 20 icon and maybe a count in Greyscale/500.
private struct PillContent: View {
    let icon: Image
    let count: String?

    var body: some View {
        let tint = PondColors.textSecondary
        PillRow(fill: .clear) {
            icon
                .renderingMode(.template)
                .resizable()
                .foregroundStyle(tint)
                .frame(width: 20, height: 20)
            if let count {
                Text(count)
                    .pondText(PondType.captionLarge)
                    .foregroundStyle(tint)
            }
        }
    }
}

private struct PillRow<Content: View>: View {
    let fill: Color
    @ViewBuilder let content: () -> Content

    var body: some View {
        HStack(spacing: 6) { content() }
            .padding(.horizontal, 12)
            .frame(height: 36)
            .background(PondShapes.rounded(PondShapes.pill).fill(fill))
            .contentShape(PondShapes.rounded(PondShapes.pill))
    }
}

/// Pond's own: the item a post links to, as the kit draws a chat row but on Greyscale/50 inside the
/// card: its photo 40 with radius 8, 12, the title in Body/medium/semibold over the price in
/// Body/small/regular and Greyscale/500, and a chevron.
private struct ItemRow: View {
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
                    .accessibilityIdentifier("feed_post_item_title")
                Text(price(item.price))
                    .pondText(PondType.bodySmall)
                    .foregroundStyle(PondColors.textSecondary)
                    .accessibilityIdentifier("feed_post_item_price")
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Spacer().frame(width: 8)
            Image(decorative: "ic_chevron_right")
                .renderingMode(.template)
                .resizable()
                .foregroundStyle(PondColors.textSecondary)
                .frame(width: 20, height: 20)
                .accessibilityHidden(true)
        }
        .padding(12)
        .frame(maxWidth: .infinity)
        .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surfaceMuted))
        .contentShape(PondShapes.rounded(PondShapes.control))
        .onTapGesture(perform: onClick)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default, onClick)
        .accessibilityIdentifier("feed_post_item")
    }
}

/// The caption: the author in semibold and the text in Body/Medium (13/20), shut to two lines that
/// end in "... more" (or just "more", the tag being hidden) in Greyscale/400; tapped, it opens to the
/// whole text and the topic's tag in blue. Under it, the time in Body/Small and Greyscale/400.
private struct Caption: View {
    let post: Post
    let open: Bool
    let onToggle: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if open {
                Button(action: onToggle) {
                    captionText(post.author.name, post.text)
                        .pondText(PondType.textMedium)
                        .foregroundStyle(PondColors.textPrimary)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(PondPressStyle())
                .accessibilityIdentifier("feed_post_caption")
                Text(tr("feed", "feed_tag", post.topic))
                    .pondText(PondType.textMedium)
                    .foregroundStyle(PondColors.link)
                    .accessibilityIdentifier("feed_post_tags")
            } else {
                ShutCaption(post: post, onToggle: onToggle)
            }
            Text(relativeTime(post.createdAt))
                .pondText(PondType.textSmall)
                .foregroundStyle(PondColors.textTertiary)
                .accessibilityIdentifier("feed_post_time")
        }
    }
}

private struct ShutCaption: View {
    let post: Post
    let onToggle: () -> Void

    @State private var width: CGFloat = 0

    var body: some View {
        Button(action: onToggle) {
            shutText()
                .pondText(PondType.textMedium)
                .foregroundStyle(PondColors.textPrimary)
                .multilineTextAlignment(.leading)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(PondPressStyle())
        .onGeometryChange(for: CGFloat.self, of: { $0.size.width }) { width = $0 }
        .accessibilityIdentifier("feed_post_caption")
    }

    /// The whole text when it fits in two lines with " more" after it; else the longest start of it,
    /// cut at a character, that fits with "... more" after it.
    private func shutText() -> Text {
        let name = post.author.name
        let text = post.text
        guard width > 0 else { return candidate(name, text, cut: false) }
        if fitsTwoLines(name, text, cut: false, width: width) { return candidate(name, text, cut: false) }
        var low = 0
        var high = text.count
        while low < high {
            let mid = (low + high + 1) / 2
            if fitsTwoLines(name, start(of: text, mid), cut: true, width: width) { low = mid } else { high = mid - 1 }
        }
        return candidate(name, start(of: text, low), cut: true)
    }

    /// The first [length] characters of [text], without the spaces they end in.
    private func start(of text: String, _ length: Int) -> String {
        var start = String(text.prefix(length))
        while start.last?.isWhitespace == true { start.removeLast() }
        return start
    }

    private func candidate(_ name: String, _ body: String, cut: Bool) -> Text {
        captionText(name, body)
            + Text(verbatim: cut ? tr("feed", "feed_caption_ellipsis") : "")
            + Text(verbatim: " ")
            + Text(tr("feed", "feed_caption_more")).foregroundStyle(PondColors.textTertiary)
    }

    /// Whether the candidate takes at most two lines at [width], laid out by TextKit in Body/Medium.
    private func fitsTwoLines(_ name: String, _ body: String, cut: Bool, width: CGFloat) -> Bool {
        let style = PondType.textMedium
        let regular = style.uiFont
        let semibold = style.withFont(PondFont.interSemiBold).uiFont
        let string = NSMutableAttributedString(string: name, attributes: [.font: semibold])
        let rest = " " + body + (cut ? tr("feed", "feed_caption_ellipsis") : "") + " " + tr("feed", "feed_caption_more")
        string.append(NSAttributedString(string: rest, attributes: [.font: regular]))
        let storage = NSTextStorage(attributedString: string)
        let layout = NSLayoutManager()
        let container = NSTextContainer(size: CGSize(width: width, height: .greatestFiniteMagnitude))
        container.lineFragmentPadding = 0
        layout.addTextContainer(container)
        storage.addLayoutManager(layout)
        var lines = 0
        layout.enumerateLineFragments(forGlyphRange: layout.glyphRange(for: container)) { _, _, _, _, stop in
            lines += 1
            if lines > 2 { stop.pointee = true }
        }
        return lines <= 2
    }
}

/// A name in semibold, then the text.
private func captionText(_ name: String, _ body: String) -> Text {
    Text(verbatim: name).font(PondType.textMedium.withFont(PondFont.interSemiBold).font)
        + Text(verbatim: " " + body)
}
