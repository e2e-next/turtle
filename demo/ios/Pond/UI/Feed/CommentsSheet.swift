import Observation
import SwiftUI

struct CommentsState {
    var comments: [Comment] = []
    var loading = true
    /// The list failed: the server's text, or nil for no answer at all.
    var failed = false
    var failedMessage: String? = nil
    var text = ""
    var sending = false
    /// Under the field: what is missing, or that sending failed.
    var inputError: InputError? = nil
    /// How many comments were added here.
    var sent = 0
}

enum InputError {
    case incomplete
    case failed
}

/// One post's comments: GET to read them, POST to add one, which then shows at the end.
@Observable
@MainActor
final class CommentsViewModel {
    private(set) var state = CommentsState()
    private let api: PondApi
    private let postId: String
    @ObservationIgnored private var shown = false

    init(api: PondApi, postId: String) {
        self.api = api
        self.postId = postId
    }

    /// The sheet opened: it reads the comments, keeping those it read before in view meanwhile.
    func opened() {
        if !shown || !state.loading { load() }
        shown = true
    }

    func load() {
        state.loading = state.comments.isEmpty
        state.failed = false
        state.failedMessage = nil
        Task {
            do {
                let comments = try await api.comments(postId: postId)
                state.comments = comments
                state.loading = false
            } catch {
                state.loading = false
                state.failed = true
                state.failedMessage = (error as? ApiError)?.message
            }
        }
    }

    func onText(_ value: String) {
        state.text = value
        state.inputError = nil
    }

    /// "Reply": the field starts with the author's handle.
    func reply(_ handle: String) {
        state.text = "@\(handle) "
        state.inputError = nil
    }

    func addEmoji(_ emoji: String) {
        state.text += emoji
        state.inputError = nil
    }

    func send(onSent: @escaping (Comment) -> Void) {
        if state.sending { return }
        let text = state.text.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty {
            state.inputError = .incomplete
            return
        }
        state.sending = true
        state.inputError = nil
        Task {
            do {
                let comment = try await api.addComment(postId: postId, text: text)
                state.comments.append(comment)
                state.text = ""
                state.sending = false
                state.sent += 1
                onSent(comment)
            } catch {
                state.sending = false
                state.inputError = .failed
            }
        }
    }
}

/// The kit's Comments sheet (4.5, and 4.6 when there are many): the post's caption with its author's
/// avatar and its tag, a line, then each comment, a 32 avatar 16 from the name in semibold and the
/// text, and under them the time and Reply; at the bottom the kit's field with its send arrow and the
/// emoji button beside it. Pond's comments have no likes or replies of their own, so the kit's hearts
/// and "View 2 replies" are left out; Reply starts the field with the author's handle.
/// However many comments there are, the sheet stops 24 under the status bar and the list scrolls.
struct CommentsSheet: View {
    let post: Post
    let vm: CommentsViewModel
    let onDismiss: () -> Void
    let onCommented: () -> Void

    @FocusState private var fieldFocused: Bool
    @State private var listHeight: CGFloat?
    @State private var fieldHeight: CGFloat = PondSpacing.controlHeightSmall

    private static let contentTop: CGFloat = 24

    var body: some View {
        let state = vm.state
        let inputErrorText: String? = switch state.inputError {
        case .incomplete: tr("feed", "comments_incomplete")
        case .failed: tr("feed", "comments_send_failed")
        case nil: nil
        }
        let listMax = max(0, pondSheetMaxContentHeight(contentTop: Self.contentTop, contentBottom: PondSpacing.xl) - 24 - fieldHeight)
        PondBottomSheet(onDismissRequest: onDismiss, testTag: "comments_sheet", contentTop: Self.contentTop) {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 24) {
                        PostRow(post: post)
                        PondColors.divider
                            .frame(height: 1)
                            .accessibilityHidden(true)
                        if state.loading {
                            LoadingState(testTag: "comments_loading")
                                .frame(height: 160)
                        } else if state.failed {
                            ErrorState(onRetry: vm.load, testTag: "comments_error", retryTestTag: "comments_retry", message: state.failedMessage)
                        } else if state.comments.isEmpty {
                            Text(tr("feed", "comments_empty"))
                                .pondText(PondType.bodySmall)
                                .foregroundStyle(PondColors.textTertiary)
                                .multilineTextAlignment(.center)
                                .fixedSize(horizontal: false, vertical: true)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 16)
                                .accessibilityIdentifier("comments_empty")
                        } else {
                            ForEach(state.comments, id: \.id) { comment in
                                CommentRow(comment: comment) {
                                    vm.reply(comment.author.handle)
                                    fieldFocused = true
                                }
                                .id(comment.id)
                            }
                        }
                    }
                    .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { listHeight = $0 }
                }
                .frame(height: listHeight.map { min($0, listMax) })
                .scrollBounceBehavior(.basedOnSize)
                .accessibilityIdentifier("comments_list")
                .onChange(of: state.sent) { _, sent in
                    // A comment just added is the last one: bring it into view.
                    guard sent > 0, let last = vm.state.comments.last else { return }
                    withAnimation { proxy.scrollTo(last.id, anchor: .bottom) }
                }
            }
            Spacer().frame(height: 24)
            HStack(alignment: .top, spacing: 8) {
                CommentField(
                    text: state.text,
                    onText: vm.onText,
                    onSend: { vm.send { _ in onCommented() } },
                    error: inputErrorText,
                    focus: $fieldFocused
                )
                EmojiButton { vm.addEmoji("😍") }
            }
            .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { fieldHeight = $0 }
        }
        .onAppear { vm.opened() }
    }
}

/// The post at the top: its author's avatar, the caption with the name in semibold, and its tag.
private struct PostRow: View {
    let post: Post

    var body: some View {
        HStack(alignment: .top, spacing: 16) {
            PondAvatar(imagePath: post.author.avatar, size: 32)
            VStack(alignment: .leading, spacing: 8) {
                byline(post.author.name, post.text)
                    .pondText(PondType.captionLarge.withFont(PondFont.interRegular))
                    .foregroundStyle(PondColors.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("comments_post")
                Text(tr("feed", "feed_tag", post.topic))
                    .pondText(PondType.textSmall)
                    .foregroundStyle(PondColors.link)
                    .accessibilityIdentifier("comments_post_tags")
            }
        }
    }
}

/// A comment: a 32 avatar 16 from the name in semibold and the text, and under them the time and Reply.
private struct CommentRow: View {
    let comment: Comment
    let onReply: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 16) {
            PondAvatar(imagePath: comment.author.avatar, size: 32)
            VStack(alignment: .leading, spacing: 8) {
                byline(comment.author.name, comment.text)
                    .pondText(PondType.captionLarge.withFont(PondFont.interRegular))
                    .foregroundStyle(PondColors.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("comments_row_text")
                HStack(spacing: 8) {
                    Text(relativeTime(comment.createdAt))
                        .pondText(PondType.textSmall)
                        .foregroundStyle(PondColors.textTertiary)
                        .accessibilityIdentifier("comments_row_time")
                    Button(action: onReply) {
                        Text(tr("feed", "comments_reply"))
                            .pondText(PondType.titleSmall)
                            .foregroundStyle(PondColors.textSecondary)
                    }
                    .buttonStyle(PondPressStyle())
                    .accessibilityIdentifier("comments_row_reply")
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("comments_row")
    }
}

/// The kit's comment field (4.5's Input): 48 high, radius 12, Greyscale/50 with a Greyscale/100 border,
/// Primary while focused and coral with [error] under it; 16 inside, the placeholder in Body/Large and
/// Greyscale/400, the send arrow at the end. The keyboard's send key, or a hardware return, sends.
private struct CommentField: View {
    let text: String
    let onText: (String) -> Void
    let onSend: () -> Void
    let error: String?
    let focus: FocusState<Bool>.Binding

    var body: some View {
        PondTextField(
            value: text,
            onValueChange: onText,
            placeholder: tr("feed", "comments_placeholder"),
            testTag: "comments_input",
            error: error,
            errorTestTag: "comments_input_error",
            height: PondSpacing.controlHeightSmall,
            submitLabel: .send,
            onEnter: onSend,
            trailing: AnyView(
                Button(action: onSend) {
                    Image(decorative: "ic_arrow_up_square")
                        .renderingMode(.template)
                        .resizable()
                        .foregroundStyle(PondColors.textTertiary)
                        .frame(width: 24, height: 24)
                }
                .buttonStyle(PondPressStyle())
                .accessibilityLabel(tr("feed", "comments_send"))
                .accessibilityIdentifier("comments_send")
            ),
            focus: focus
        )
    }
}

/// The emoji button beside the field: 48 square, Greyscale/50 with a Greyscale/100 border, radius 12.
private struct EmojiButton: View {
    let onClick: () -> Void

    var body: some View {
        Button(action: onClick) {
            Text(verbatim: "😍")
                .pondText(PondType.heading2)
                .frame(width: 48, height: 48)
                .background(PondShapes.rounded(PondShapes.control).fill(PondColors.surfaceMuted))
                .overlay(PondShapes.rounded(PondShapes.control).strokeBorder(PondColors.border, lineWidth: 1))
                .contentShape(PondShapes.rounded(PondShapes.control))
        }
        .buttonStyle(PondPressStyle())
        .accessibilityHint(tr("feed", "comments_emoji"))
        .accessibilityIdentifier("comments_emoji")
    }
}

/// A name in semibold, then the text.
private func byline(_ name: String, _ text: String) -> Text {
    Text(verbatim: name).font(PondType.captionLarge.font) + Text(verbatim: " " + text)
}
