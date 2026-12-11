import SwiftUI
import UIKit

/// An item, composed from the kit's 5.1 Explore - Post: its white top bar with back and the topic as
/// a tag, and the post card on Greyscale/50, 16 under the bar (radius 20, 16 inside, parts 16 apart),
/// holding the seller as the card's author with More at the right, the photos in its 16-radius
/// square, turned sideways one by one with the kit's video pill ("1/3") in the corner, the title,
/// price, stock and description as its caption, and the last add's result under them. At the foot,
/// on white under the kit's 2 high Greyscale/100 line: the quantity between minus and plus in the
/// kit's 52 field squares, and Add to cart as its Primary button. Adding sends the cart's quantity and
/// the chosen one together (PUT /cart/items/{id}) and sets the cart tab's badge from the answer.
/// More opens the kit's Profile More sheet with Copy link.
///
/// A page above the tabs (Route.item) with a view model of its own, made as the page first shows.
struct ItemScreen: View {
    let itemId: String

    @Environment(AppContainer.self) private var container
    @State private var vm: ItemViewModel?

    var body: some View {
        Group {
            if let vm {
                ItemPage(vm: vm)
            } else {
                PondColors.backgroundMuted.ignoresSafeArea()
            }
        }
        .onAppear {
            if vm == nil {
                let container = container
                vm = ItemViewModel(api: container.api, itemId: itemId, onCart: { container.cartCount = $0 })
            }
        }
    }
}

private struct ItemPage: View {
    let vm: ItemViewModel

    @Environment(Navigator.self) private var navigator
    @State private var menu = false

    var body: some View {
        let state = vm.state
        let item = state.item
        VStack(spacing: 0) {
            PondTopBar(
                title: item.flatMap { Topic.of($0.topic) }.map { tr("item", "item_tag", $0.label) },
                titleTestTag: "item_topic",
                onBack: { navigator.pop() },
                backTestTag: "item_back",
                containerColor: PondColors.surface
            )
            ZStack {
                if state.loading {
                    LoadingCard()
                } else if state.error || item == nil {
                    PageErrorState(onRetry: { vm.load() }, testTag: "item_error", retryTestTag: "item_retry")
                } else if let item {
                    ItemCard(item: item, state: state, onMore: { menu = true })
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            if item != nil && !state.loading && !state.error {
                AddBar(state: state, onLess: { vm.less() }, onMore: { vm.more() }, onAdd: { vm.add() })
            }
        }
        .background(PondColors.backgroundMuted.ignoresSafeArea())
        .pondBottomSheet(isPresented: $menu) {
            if let item {
                PondBottomSheet(onDismissRequest: { menu = false }, testTag: "item_menu_sheet", contentTop: 32, contentBottom: 32) {
                    PondMenuRow(
                        icon: Image(decorative: "ic_paper"),
                        text: tr("item", "item_copy_link"),
                        onClick: {
                            UIPasteboard.general.string = tr("item", "item_link", item.id)
                            menu = false
                        },
                        testTag: "item_copy_link",
                        divider: false
                    )
                }
            }
        }
    }
}

private struct ItemCard: View {
    let item: Item
    let state: ItemState
    let onMore: () -> Void

    var body: some View {
        let inCart = state.inCart
        ScrollView {
            PondCard(testTag: "item_card") {
                HStack(spacing: PondSpacing.s) {
                    PondAvatar(imagePath: item.seller.avatar, size: 32, testTag: "item_seller_avatar")
                    Text(item.seller.name)
                        .pondText(PondType.captionLarge)
                        .foregroundStyle(PondColors.textPrimary)
                        .lineLimit(1)
                        .truncationMode(.tail)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityIdentifier("item_seller")
                    // 5.1's More Horizontal in every author row: 24, Greyscale/900.
                    Button(action: onMore) {
                        Image(decorative: "ic_more_horizontal")
                            .renderingMode(.template)
                            .resizable()
                            .foregroundStyle(PondColors.icon)
                            .frame(width: 24, height: 24)
                            .contentShape(PondShapes.rounded(PondShapes.small))
                    }
                    .buttonStyle(PondPressStyle())
                    .accessibilityLabel(tr("item", "item_more"))
                    .accessibilityIdentifier("item_more")
                }
                Carousel(images: item.images.isEmpty ? [item.image] : item.images)
                VStack(alignment: .leading, spacing: PondSpacing.s) {
                    Text(item.title)
                        .pondText(PondType.heading4)
                        .foregroundStyle(PondColors.textPrimary)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("item_title")
                    Text(marketPrice(item.price))
                        .pondText(PondType.bodyLargeBold)
                        .foregroundStyle(PondColors.primaryText)
                        .accessibilityIdentifier("item_price")
                    Text(item.description)
                        .pondText(PondType.textMedium)
                        .foregroundStyle(PondColors.textPrimary)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("item_description")
                    HStack(spacing: PondSpacing.xs) {
                        Text(item.stock > 0 ? trPlural("item", "item_stock", item.stock) : tr("item", "item_sold_out"))
                            .pondText(PondType.textSmall)
                            .foregroundStyle(item.stock > 0 ? PondColors.textTertiary : PondColors.error)
                            .accessibilityIdentifier("item_stock")
                        if inCart > 0 {
                            Text(verbatim: "·")
                                .pondText(PondType.textSmall)
                                .foregroundStyle(PondColors.textTertiary)
                            Text(tr("item", "item_in_cart", inCart))
                                .pondText(PondType.textSmall)
                                .foregroundStyle(PondColors.textTertiary)
                                .accessibilityIdentifier("item_in_cart")
                        }
                    }
                    // The last add's result, in the caption's small line, where the bar under the card does not move.
                    if state.added {
                        Text(tr("item", "item_added"))
                            .pondText(PondType.textSmall)
                            .foregroundStyle(PondColors.primaryText)
                            .accessibilityIdentifier("item_added")
                    } else if state.addFailed {
                        Text(state.addError ?? tr("common", "common_error_network"))
                            .pondText(PondType.textSmall)
                            .foregroundStyle(PondColors.error)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("item_add_error")
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(EdgeInsets(top: PondSpacing.l, leading: PondSpacing.gutter, bottom: PondSpacing.gutter, trailing: PondSpacing.gutter))
        }
    }
}

/// The photos, one per page, with the kit's video pill counting them when there is more than one.
private struct Carousel: View {
    let images: [String]

    @State private var page: Int? = 0

    var body: some View {
        PondColors.imagePlaceholder
            .aspectRatio(1, contentMode: .fit)
            .overlay {
                ScrollView(.horizontal, showsIndicators: false) {
                    LazyHStack(spacing: 0) {
                        ForEach(Array(images.enumerated()), id: \.offset) { index, path in
                            RemoteImage(path: path, contentDescription: tr("item", "item_photo", index + 1, images.count))
                                .accessibilityIdentifier("item_photo")
                                .containerRelativeFrame([.horizontal, .vertical])
                                .id(index)
                        }
                    }
                    .scrollTargetLayout()
                }
                .scrollTargetBehavior(.paging)
                .scrollPosition(id: $page)
                .accessibilityIdentifier("item_carousel")
            }
            .overlay(alignment: .bottomTrailing) {
                if images.count > 1 {
                    // 5.1's "0:32" pill on a video: Greyscale/500, radius 12, 4 by 12 inside, a white 16 icon
                    // 8 before Inter Medium 12/16 in Greyscale/300; here the Image icon where it has sound.
                    HStack(spacing: PondSpacing.s) {
                        Image(decorative: "ic_image")
                            .renderingMode(.template)
                            .resizable()
                            .foregroundStyle(PondColors.onPrimary)
                            .frame(width: 16, height: 16)
                        Text(tr("item", "item_photo_count", (page ?? 0) + 1, images.count))
                            .pondText(PondType.captionSmall)
                            .foregroundStyle(PondPalette.greyscale300)
                            .accessibilityIdentifier("item_photo_count")
                    }
                    .padding(.horizontal, PondSpacing.m)
                    .padding(.vertical, PondSpacing.xs)
                    .background(PondShapes.rounded(PondShapes.control).fill(PondColors.textSecondary))
                    .padding(PondSpacing.l)
                }
            }
            .clipShape(PondShapes.rounded(PondShapes.image))
    }
}

private struct AddBar: View {
    let state: ItemState
    let onLess: () -> Void
    let onMore: () -> Void
    let onAdd: () -> Void

    var body: some View {
        if let item = state.item {
            let canAdd = state.available > 0
            VStack(spacing: 0) {
                // The kit's bottom bars begin with a 2 high Greyscale/100 line.
                PondColors.divider.frame(height: 2)
                HStack(spacing: PondSpacing.m) {
                    HStack(spacing: 0) {
                        StepButton(
                            icon: "ic_minus",
                            label: tr("item", "item_quantity_less"),
                            enabled: canAdd && state.quantity > 1,
                            onClick: onLess,
                            testTag: "item_quantity_less"
                        )
                        Text(String(state.quantity))
                            .pondText(PondType.heading5)
                            .foregroundStyle(canAdd ? PondColors.textPrimary : PondColors.textTertiary)
                            .multilineTextAlignment(.center)
                            .frame(width: 40)
                            .accessibilityIdentifier("item_quantity")
                        StepButton(
                            icon: "ic_plus_line",
                            label: tr("item", "item_quantity_more"),
                            enabled: canAdd && state.quantity < state.available,
                            onClick: onMore,
                            testTag: "item_quantity_more"
                        )
                    }
                    PrimaryButton(
                        text: canAdd ? tr("item", "item_add")
                            : item.stock == 0 ? tr("item", "item_sold_out") : tr("item", "item_all_in_cart"),
                        onClick: onAdd,
                        testTag: "item_add",
                        enabled: canAdd,
                        loading: state.adding
                    )
                }
                .padding(.horizontal, PondSpacing.gutter)
                .padding(.vertical, PondSpacing.l)
            }
            .background(PondColors.surface.ignoresSafeArea(edges: .bottom))
        }
    }
}

/// A 52 square as the kit's fields: Greyscale/50, a Greyscale/100 line, radius 12, a 24 icon.
private struct StepButton: View {
    let icon: String
    let label: String
    let enabled: Bool
    let onClick: () -> Void
    let testTag: String

    var body: some View {
        Button(action: onClick) {
            Image(decorative: icon)
                .renderingMode(.template)
                .resizable()
                .foregroundStyle(enabled ? PondColors.icon : PondColors.textTertiary)
                .frame(width: 24, height: 24)
                .frame(width: PondSpacing.controlHeight, height: PondSpacing.controlHeight)
                .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surfaceMuted))
                .overlay(PondShapes.rounded(PondShapes.control).strokeBorder(PondColors.border, lineWidth: 1))
                .contentShape(PondShapes.rounded(PondShapes.control))
        }
        .buttonStyle(PondPressStyle())
        .disabled(!enabled)
        .accessibilityLabel(label)
        .accessibilityIdentifier(testTag)
    }
}

/// The item on its way: the white post card as it is before anything has come, its avatar, name,
/// photo and caption lines in the kit's Gray at 50 %, where a photo waits, breathing slowly.
private struct LoadingCard: View {
    @State private var dim = false

    var body: some View {
        let placeholder = PondColors.imagePlaceholder
        let alpha = dim ? 0.5 : 1
        VStack(spacing: 0) {
            PondCard(testTag: "item_loading_card") {
                HStack(spacing: PondSpacing.s) {
                    Circle().fill(placeholder).frame(width: 32, height: 32).opacity(alpha)
                    Capsule().fill(placeholder).frame(width: 96, height: 12).opacity(alpha)
                }
                PondShapes.rounded(PondShapes.image).fill(placeholder)
                    .aspectRatio(1, contentMode: .fit)
                    .opacity(alpha)
                VStack(alignment: .leading, spacing: PondSpacing.s) {
                    FractionLine(fraction: 0.7, height: 18, alpha: alpha)
                    FractionLine(fraction: 0.3, height: 14, alpha: alpha)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, PondSpacing.gutter)
        .padding(.top, PondSpacing.l)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(tr("common", "common_loading"))
        .accessibilityIdentifier("item_loading")
        .onAppear {
            withAnimation(.easeInOut(duration: 0.8).repeatForever(autoreverses: true)) { dim = true }
        }
    }
}

/// A caption line on its way: [fraction] of the width, in the placeholder's grey.
private struct FractionLine: View {
    let fraction: CGFloat
    let height: CGFloat
    let alpha: Double

    var body: some View {
        GeometryReader { proxy in
            Capsule().fill(PondColors.imagePlaceholder)
                .frame(width: proxy.size.width * fraction, height: height)
                .opacity(alpha)
        }
        .frame(height: height)
    }
}
