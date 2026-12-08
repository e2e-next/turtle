import SwiftUI

/// The kit's Live Memories row: tiles 100 by 178 with radius 20, 8 apart from the page's 24 margin,
/// each with its name 8 under it in Body/small/regular. The first is the kit's Your Story, Gray at
/// 50 % with a plus, here a new post; then the people the user follows, each on the first photo of
/// their newest post, softly blurred, with their 30 avatar in the middle in a 1.5 Primary/Shades ring.
struct LiveMemories: View {
    let memories: [Memory]
    let onNew: () -> Void
    let onOpen: (Memory) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            LazyHStack(spacing: 8) {
                Tile(name: tr("feed", "feed_new_post"), onClick: onNew, testTag: "feed_memory_new") {
                    ZStack {
                        PondColors.imagePlaceholder
                        Image(decorative: "ic_plus_large")
                            .renderingMode(.template)
                            .resizable()
                            .foregroundStyle(PondColors.textSubtle)
                            .frame(width: 40, height: 40)
                            .accessibilityHidden(true)
                    }
                }
                ForEach(memories, id: \.author.id) { memory in
                    Tile(name: memory.author.name, onClick: { onOpen(memory) }, testTag: "feed_memory") {
                        ZStack {
                            PondColors.imagePlaceholder
                            if let cover = memory.cover {
                                RemoteImage(path: cover)
                                    .blur(radius: 2)
                            }
                            PondAvatar(imagePath: memory.author.avatar, size: 30)
                                .padding(2.5)
                                .overlay(Circle().strokeBorder(PondColors.ringSoft, lineWidth: 1.5))
                        }
                    }
                }
            }
            .padding(.horizontal, 24)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(tr("feed", "feed_memories"))
        .accessibilityIdentifier("feed_memories")
    }
}

/// A tile and its name under it; a button as a whole, its name keeping its own id.
private struct Tile<Picture: View>: View {
    let name: String
    let onClick: () -> Void
    let testTag: String
    @ViewBuilder let picture: () -> Picture

    var body: some View {
        VStack(spacing: 8) {
            picture()
                .frame(width: 100, height: 178)
                .clipShape(PondShapes.rounded(PondShapes.card))
            Text(name)
                .pondText(PondType.bodySmall)
                .foregroundStyle(PondColors.textPrimary)
                .multilineTextAlignment(.center)
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(maxWidth: .infinity)
                .accessibilityIdentifier("feed_memory_name")
        }
        .frame(width: 100)
        .contentShape(Rectangle())
        .onTapGesture(perform: onClick)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default, onClick)
        .accessibilityIdentifier(testTag)
    }
}
