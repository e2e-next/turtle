import SwiftUI

/// How far a card is dragged, as a share of its width, before it is decided on when let go.
private let decideShare: CGFloat = 0.6

/// How far a card turns, in degrees, at a drag of its whole width.
private let tilt: Double = 8

/// How far a card is dragged, as a share of [decideShare], before its like pill or Skip box shows.
private let signShare: CGFloat = 0.2

/// Android's spring back: damping ratio 0.6, stiffness 400 (StiffnessMediumLow).
private let springBack = Animation.interpolatingSpring(mass: 1, stiffness: 400, damping: 24)

/// The top card's own state, for the card it was made for: a new top card starts afresh, as
/// Android's key(top.user.id) makes it.
private struct TopCard {
    var id: String
    var offset: CGSize = .zero
    var leaving = false
    var burst = false
    /// Where the drag under way started, and where the card was then: a card grabbed while it
    /// springs back goes on from where it is, as Android's snapTo(offset.value + drag).
    var drag: (start: CGPoint, from: CGSize)?
}

/// The offset the card is drawn at, mid-animation too, which its state does not say.
@MainActor
private final class DrawnOffset {
    var value: CGSize = .zero
}

/// Offsets the card and keeps in [drawn] where it is drawn, each frame of an animation.
private struct TrackedOffset: ViewModifier, Animatable {
    var offset: CGSize
    let drawn: DrawnOffset

    var animatableData: AnimatablePair<CGFloat, CGFloat> {
        get { AnimatablePair(offset.width, offset.height) }
        set { offset = CGSize(width: newValue.first, height: newValue.second) }
    }

    func body(content: Content) -> some View {
        drawn.value = offset
        return content.offset(offset)
    }
}

/// The deck's timed work, the double tap's wait and the fly-off's end, dropped when the deck goes, as
/// Android's rememberCoroutineScope is cancelled with it.
@MainActor
private final class DeckScope {
    private(set) var generation = 0
    var wait: Task<Void, Never>?

    func cancel() {
        generation += 1
        wait?.cancel()
        wait = nil
    }
}

/// The cards, the top one over the next. Dragged right past [decideShare] of its width and let go,
/// the top card is liked (followed); left, skipped. Short of that it springs back however fast it was
/// flung: only the distance counts. A double tap likes it too; a tap opens the person's page, once the
/// double-tap time has passed without a second tap; its More, in its middle, opens the kit's sheet
/// with the same choices.
struct DiscoverDeck: View {
    let deck: [Recommendation]
    let onDecide: (Recommendation, RecommendationAction) -> Void
    let onOpen: (User) -> Void
    let actionFailed: Bool

    @State private var topState = TopCard(id: "")
    @State private var width: CGFloat = 1
    @State private var moreShown = false
    /// What More's choice opens once the sheet has gone (the person's page).
    @State private var afterMore: (() -> Void)?
    @State private var drawn = DrawnOffset()
    @State private var scope = DeckScope()

    var body: some View {
        let top = deck[0]
        let next = deck.count > 1 ? deck[1] : nil
        let card = current(top)
        let share = card.offset.width / (width * decideShare)
        ZStack {
            if let next {
                // The next card waits behind, a little smaller, and grows as the top one goes. Drawn,
                // but out of the tree, so there is one discover_card at a time.
                let grow = min(abs(share), 1)
                CardFace(card: next, controls: false)
                    .scaleEffect(0.94 + 0.06 * grow)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            CardFace(
                card: top,
                controls: true,
                likeShare: min(max(share, 0), 1),
                skipShare: min(max(-share, 0), 1),
                burst: card.burst,
                onMore: { moreShown = true },
                onLike: { decide(top, .like) },
                onSkip: { decide(top, .skip) },
                onTap: { if !current(top).leaving { onOpen(top.user) } },
                onDoubleTap: { doubleTap(top) }
            )
            .modifier(TrackedOffset(offset: card.offset, drawn: drawn))
            .rotationEffect(.degrees(Double(card.offset.width / width) * tilt))
            // Read in the screen's coordinates, not the card's, which move and turn with the drag.
            .simultaneousGesture(
                DragGesture(minimumDistance: 10, coordinateSpace: .global)
                    .onChanged { value in
                        if current(top).leaving { return }
                        update(top) {
                            if $0.drag?.start != value.startLocation { $0.drag = (value.startLocation, drawn.value) }
                            let from = $0.drag!.from
                            $0.offset = CGSize(width: from.width + value.translation.width, height: from.height + value.translation.height)
                        }
                    }
                    .onEnded { _ in
                        let state = current(top)
                        if state.leaving { return }
                        let x = state.offset.width
                        if x >= width * decideShare {
                            decide(top, .like)
                        } else if x <= -width * decideShare {
                            decide(top, .skip)
                        } else {
                            withAnimation(springBack) { update(top) { $0.offset = .zero } }
                        }
                    }
            )
            .accessibilityElement(children: .contain)
            .accessibilityAddTraits(.isButton)
            .accessibilityAction(.default) { onOpen(top.user) }
            .accessibilityIdentifier("discover_card")
            .id(top.user.id)
        }
        .onGeometryChange(for: CGFloat.self, of: { $0.size.width }) { width = max($0, 1) }
        .overlay(alignment: .top) {
            if actionFailed {
                Notice(text: tr("discover", "discover_failed"))
                    .padding(.top, 24)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("discover_deck")
        .onDisappear {
            // Gone (search, another tab, a page above, the deck emptied): nothing it started is decided,
            // and the card is back in place if it comes back.
            scope.cancel()
            topState = TopCard(id: "")
        }
        // Here, so that the tip's pointer is aimed at the card's middle.
        .modifier(FirstTimeTip())
        .pondBottomSheet(isPresented: $moreShown, onDismiss: {
            afterMore?()
            afterMore = nil
        }) {
            MoreSheet(
                onDismiss: { moreShown = false },
                onProfile: {
                    afterMore = { onOpen(top.user) }
                    moreShown = false
                },
                onLike: {
                    moreShown = false
                    decide(top, .like)
                },
                onSkip: {
                    moreShown = false
                    decide(top, .skip)
                }
            )
        }
    }

    private func current(_ top: Recommendation) -> TopCard {
        topState.id == top.user.id ? topState : TopCard(id: top.user.id)
    }

    private func update(_ top: Recommendation, _ change: (inout TopCard) -> Void) {
        if topState.id != top.user.id { topState = TopCard(id: top.user.id) }
        change(&topState)
    }

    /// The card flies off to its side, then is decided on.
    private func decide(_ top: Recommendation, _ action: RecommendationAction) {
        if current(top).leaving { return }
        update(top) { $0.leaving = true }
        let generation = scope.generation
        let side: CGFloat = action == .like ? 1 : -1
        withAnimation(.timingCurve(0.4, 0, 0.2, 1, duration: 0.26)) {
            update(top) { $0.offset.width = side * width * 1.4 }
        } completion: {
            guard scope.generation == generation else { return }
            onDecide(top, action)
            // A card put back after a failed call starts afresh.
            topState = TopCard(id: "")
        }
    }

    private func doubleTap(_ top: Recommendation) {
        if current(top).leaving { return }
        withAnimation(.spring(response: 0.162, dampingFraction: 0.5)) { update(top) { $0.burst = true } }
        scope.wait = Task {
            guard (try? await Task.sleep(for: .milliseconds(420))) != nil else { return }
            decide(top, .like)
        }
    }
}

/// A card, composed from the kit's 4.10 Live Memories and 5. Explore: the person's cover full bleed
/// with radius 20 and, behind the caption, 4.10's Shadow, #121212 from nothing to solid at the bottom
/// edge, starting 27 above the caption as 4.10's does. The caption, 24 from the card's left and bottom
/// as 4.10's sits in its frame: their 32 avatar and name in Caption/Large white, their bio in 13/20
/// white under it, and three of their works as Explore's 80 tiles with radius 12, 8 apart. On the
/// right, 24 in, 4.10's column of 48 boxes, 12 apart, with Pond's two actions, Like and Skip. In the
/// middle More, 4.10's comment box, 255 wide with its text first and the icon at its end. Every box is
/// 4.10's: Greyscale/900 at 50 % over the cover blurred by 8, radius 12. Dragged, the card shows 5.1's
/// solid coral like pill, or a Skip box, at its top once [likeShare] or [skipShare] passes
/// [signShare]; [burst] is the heart of a double tap.
private struct CardFace: View {
    let card: Recommendation
    let controls: Bool
    var likeShare: CGFloat = 0
    var skipShare: CGFloat = 0
    var burst = false
    var onMore: () -> Void = {}
    var onLike: () -> Void = {}
    var onSkip: () -> Void = {}
    var onTap: () -> Void = {}
    var onDoubleTap: () -> Void = {}

    @State private var size: CGSize = .zero
    @State private var shadeHeight: CGFloat = 0

    var body: some View {
        let user = card.user
        let white = PondColors.onPrimary
        let backdrop = Backdrop(cover: card.cover, card: size, shadeHeight: shadeHeight)
        let showLike = likeShare > signShare
        let showSkip = skipShare > signShare
        ZStack {
            // The card's own taps are on the cover and caption alone, under its boxes: around them, they
            // would take the boxes' taps. A single tap waits until a second one can no longer come.
            ZStack {
                RemoteImage(path: card.cover)
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 8) {
                        PondAvatar(imagePath: user.avatar, size: 32)
                        CardText(text: user.name, style: PondType.captionLarge, lines: 1, top: controls, testTag: "discover_card_name")
                    }
                    if !user.bio.isEmpty {
                        CardText(text: user.bio, style: PondType.textMedium, lines: 2, top: controls, testTag: "discover_card_bio")
                            .padding(.top, 8)
                    }
                    if !card.works.isEmpty {
                        let works = Array(card.works.prefix(3))
                        HStack(spacing: 8) {
                            ForEach(works.indices, id: \.self) { i in
                                Color.clear
                                    .aspectRatio(1, contentMode: .fit)
                                    .overlay { RemoteImage(path: works[i]) }
                                    .clipShape(PondShapes.rounded(PondShapes.control))
                                    .accessibilityElement(children: .ignore)
                                    .accessibilityAddTraits(.isImage)
                                    .cardTag(controls, testTag: "discover_card_work")
                            }
                            ForEach(works.count..<3, id: \.self) { _ in
                                Color.clear.aspectRatio(1, contentMode: .fit)
                            }
                        }
                        .frame(maxWidth: 256)
                        .padding(.top, 24)
                    }
                }
                .padding(EdgeInsets(top: 27, leading: 24, bottom: 24, trailing: controls ? 24 + 48 + 24 : 24))
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(LinearGradient(colors: [PondColors.shadow.opacity(0), PondColors.shadow], startPoint: .top, endPoint: .bottom))
                .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { shadeHeight = $0 }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
            }
            .contentShape(Rectangle())
            .gesture(TapGesture(count: 2).onEnded(onDoubleTap).exclusively(before: TapGesture().onEnded(onTap)))
            if controls {
                VStack(spacing: 12) {
                    SideButton(backdrop: backdrop, icon: "ic_heart", label: tr("discover", "discover_like"), onClick: onLike, testTag: "discover_card_like")
                    SideButton(backdrop: backdrop, icon: "ic_close", label: tr("discover", "discover_skip"), onClick: onSkip, testTag: "discover_card_skip")
                }
                .padding(.trailing, 24)
                .padding(.bottom, 24)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
            }
            if controls && !burst {
                HStack(spacing: 16) {
                    Text(tr("discover", "discover_more"))
                        .pondText(PondType.textLarge)
                        .foregroundStyle(white)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Image(decorative: "ic_more_horizontal")
                        .renderingMode(.template)
                        .resizable()
                        .foregroundStyle(white)
                        .frame(width: 24, height: 24)
                }
                .padding(.horizontal, 16)
                .frame(width: 255, height: 48)
                .background(Frost(backdrop: backdrop))
                .clipShape(PondShapes.rounded(PondShapes.control))
                .boxButton(label: tr("discover", "discover_more"), onClick: onMore)
                .accessibilityIdentifier("discover_card_more")
            }
            if showLike {
                HStack(spacing: 6) {
                    Image(decorative: "ic_heart_filled")
                        .renderingMode(.template)
                        .resizable()
                        .foregroundStyle(white)
                        .frame(width: 20, height: 20)
                    Text(tr("discover", "discover_like"))
                        .pondText(PondType.captionLarge)
                        .foregroundStyle(white)
                }
                .padding(.horizontal, 12)
                .frame(height: 36)
                .background(PondShapes.rounded(PondShapes.pill).fill(PondColors.like))
                .padding(24)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .transition(.opacity)
            }
            if showSkip {
                HStack(spacing: 6) {
                    Image(decorative: "ic_close")
                        .renderingMode(.template)
                        .resizable()
                        .foregroundStyle(white)
                        .frame(width: 20, height: 20)
                    Text(tr("discover", "discover_skip"))
                        .pondText(PondType.captionLarge)
                        .foregroundStyle(white)
                }
                .padding(.horizontal, 12)
                .frame(height: 36)
                .background(Frost(backdrop: backdrop, radius: PondShapes.pill))
                .clipShape(PondShapes.rounded(PondShapes.pill))
                .padding(24)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                .transition(.opacity)
            }
            Image(decorative: "ic_heart_filled")
                .renderingMode(.template)
                .resizable()
                .foregroundStyle(PondColors.like)
                .frame(width: 96, height: 96)
                .scaleEffect(burst ? 1 : 0.001)
                .opacity(burst ? 1 : 0)
                .allowsHitTesting(false)
        }
        .animation(.linear(duration: 0.12), value: showLike)
        .animation(.linear(duration: 0.12), value: showSkip)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(PondColors.imagePlaceholder)
        .clipShape(PondShapes.rounded(PondShapes.card))
        .contentShape(PondShapes.rounded(PondShapes.card))
        .coordinateSpace(.named(cardSpace))
        .onGeometryChange(for: CGSize.self, of: { $0.size }) { size = $0 }
    }
}

/// A box of the card that is a button, one element labelled [label], its tap over the card's own.
private struct BoxButton: ViewModifier {
    let label: String
    let onClick: () -> Void

    func body(content: Content) -> some View {
        content
            .contentShape(PondShapes.rounded(PondShapes.control))
            .onTapGesture(perform: onClick)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(label)
            .accessibilityAddTraits(.isButton)
            .accessibilityAction(.default, onClick)
    }
}

extension View {
    fileprivate func boxButton(label: String, onClick: @escaping () -> Void) -> some View {
        modifier(BoxButton(label: label, onClick: onClick))
    }
}

extension View {
    /// [testTag] on the top card. The card behind sets no id, to be left out of the tree: on this
    /// page, with no ScrollView, accessibilityHidden leaves an element with an id in it.
    @ViewBuilder
    fileprivate func cardTag(_ top: Bool, testTag: String) -> some View {
        if top {
            accessibilityIdentifier(testTag)
        } else {
            accessibilityHidden(true)
        }
    }
}

/// A text of the card's caption. On the top card, a text in the tree with [testTag]. On the card
/// behind, the same text drawn in a Canvas, which is no element: on this page, with no
/// ScrollView, mobilecli's tree keeps a text that accessibilityHidden hides, so only drawing it
/// keeps the card behind out of the tree.
private struct CardText: View {
    let text: String
    let style: PondTextStyle
    let lines: Int
    let top: Bool
    let testTag: String

    var body: some View {
        let shown = Text(text)
            .pondText(style)
            .foregroundStyle(PondColors.onPrimary)
            .lineLimit(lines)
            .truncationMode(.tail)
        if top {
            shown.accessibilityIdentifier(testTag)
        } else {
            let extra = max(0, style.lineHeight - style.naturalLineHeight)
            shown.hidden().overlay {
                Canvas { context, size in
                    let drawn = Text(text).font(style.font).tracking(style.letterSpacing).foregroundColor(PondColors.onPrimary)
                    context.draw(drawn, in: CGRect(x: 0, y: extra / 2, width: size.width, height: size.height - extra))
                }
            }
        }
    }
}

/// The card's own coordinates, for a box over it to find what is under it.
private let cardSpace = "discover_card_space"

/// 4.10's side box: 48 square, radius 12, a white 24 icon.
private struct SideButton: View {
    let backdrop: Backdrop
    let icon: String
    let label: String
    let onClick: () -> Void
    let testTag: String

    var body: some View {
        Image(decorative: icon)
            .renderingMode(.template)
            .resizable()
            .foregroundStyle(PondColors.onPrimary)
            .frame(width: 24, height: 24)
            .frame(width: 48, height: 48)
            .background(Frost(backdrop: backdrop))
            .clipShape(PondShapes.rounded(PondShapes.control))
            .boxButton(label: label, onClick: onClick)
            .accessibilityIdentifier(testTag)
    }
}

/// The card's cover, its size and its shadow's height, for the boxes over it to blur what is under them.
private struct Backdrop {
    let cover: String
    let card: CGSize
    let shadeHeight: CGFloat
}

/// The fill of 4.10's boxes: the part of the card under the box, its cover cropped as the cover is
/// and the shadow over it, blurred by the kit's 8, and over that Greyscale/900 at 50 %.
private struct Frost: View {
    let backdrop: Backdrop
    var radius: CGFloat = PondShapes.control

    var body: some View {
        GeometryReader { box in
            let at = box.frame(in: .named(cardSpace)).origin
            ZStack(alignment: .bottom) {
                RemoteImage(path: backdrop.cover)
                LinearGradient(colors: [PondColors.shadow.opacity(0), PondColors.shadow], startPoint: .top, endPoint: .bottom)
                    .frame(height: backdrop.shadeHeight)
            }
            .frame(width: backdrop.card.width, height: backdrop.card.height)
            .offset(x: -at.x, y: -at.y)
            .blur(radius: 8)
        }
        .clipShape(PondShapes.rounded(radius))
        .overlay(PondShapes.rounded(radius).fill(PondColors.textPrimary.opacity(0.50)))
        .accessibilityHidden(true)
    }
}

/// A line about something that did not go through: the tip's bubble, Greyscale/900 with radius 12, 13/20 white.
private struct Notice: View {
    let text: String

    var body: some View {
        Text(text)
            .pondText(PondType.textMedium)
            .foregroundStyle(PondColors.onPrimary)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: 264 - 32)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(PondShapes.rounded(PondShapes.control).fill(PondColors.textPrimary))
            .accessibilityIdentifier("discover_failed")
    }
}

/// More's sheet: the kit's Profile More rows, 56 apart (as the Feed's post menu).
private struct MoreSheet: View {
    let onDismiss: () -> Void
    let onProfile: () -> Void
    let onLike: () -> Void
    let onSkip: () -> Void

    var body: some View {
        PondBottomSheet(onDismissRequest: onDismiss, testTag: "discover_more", contentTop: 32, contentBottom: 32) {
            VStack(spacing: 16) {
                PondMenuRow(
                    icon: Image(decorative: "ic_user"),
                    text: tr("discover", "discover_more_profile"),
                    onClick: onProfile,
                    testTag: "discover_more_profile"
                )
                PondMenuRow(
                    icon: Image(decorative: "ic_heart"),
                    text: tr("discover", "discover_more_like"),
                    onClick: onLike,
                    testTag: "discover_more_like"
                )
                PondMenuRow(
                    icon: Image(decorative: "ic_close"),
                    text: tr("discover", "discover_skip"),
                    onClick: onSkip,
                    testTag: "discover_more_skip",
                    divider: false
                )
            }
        }
    }
}
