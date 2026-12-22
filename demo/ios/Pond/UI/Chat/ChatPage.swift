import SwiftUI
import UIKit

/// A chat in UIKit, the kit's 4.12 Chat - Detail: a Primary page with a faint pattern, Back and Search
/// in white at 70 %, the person's avatar, name, Call and Information; then the white card with the
/// messages and the input with Send. The ids are accessibilityIdentifiers, `chat_*`. It draws
/// [ChatState] and reports what a person does; the state and the polling live in [ChatViewModel].
final class ChatPage: UIViewController, UITableViewDataSource, UITableViewDelegate, UITextFieldDelegate {
    var onBack: () -> Void = {}
    var onSearch: () -> Void = {}
    var onCall: () -> Void = {}
    var onInfo: () -> Void = {}
    var onSend: (String) -> Void = { _ in }
    var onUnsentShown: () -> Void = {}
    /// Bumped by the screen when the times are to be drawn again.
    var clock = 0
    /// For Reply in the list: the input has the focus and the keyboard is up as the chat opens.
    var focusOnOpen = false

    private let route: ChatRoute
    private let list = ChatList(frame: .zero, style: .plain)
    private let loading = UIActivityIndicatorView(style: .large)
    private let error = StyledLabel(PondType.pictureBody, color: UIColor(PondColors.pictureText), alignment: .center, lines: 0)
    private let input = UITextField()
    private let send = messagesTextButton(
        tr("chat", "chat_send"),
        style: PondType.buttonLarge,
        color: UIColor(PondColors.primary),
        disabledColor: UIColor(PondPalette.greyscale400)
    )
    private var messages: [Message] = []
    private var me: String?
    private var sending = false
    private var unsentShown = false

    init(route: ChatRoute) {
        self.route = route
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func loadView() {
        let root = UIView()
        root.backgroundColor = UIColor(PondColors.primary)
        root.accessibilityIdentifier = "chat_page"
        view = root

        let pattern = ChatPatternView()
        root.addConstrained(pattern)

        let content = UIView()
        content.accessibilityIdentifier = "chat_content"
        root.addConstrained(content)

        // The kit's top bar, 64 high: Back and Search as text, 24 from the edges.
        let header = UIColor(PondPalette.white).withAlphaComponent(0.7)
        let back = messagesTextButton(tr("chat", "chat_back"), style: PondType.buttonLarge, color: header)
        back.accessibilityIdentifier = "chat_back"
        back.addAction(UIAction { [weak self] _ in self?.onBack() }, for: .touchUpInside)
        content.addConstrained(back)
        let search = messagesTextButton(tr("chat", "chat_search"), style: PondType.buttonLarge, color: header)
        search.accessibilityIdentifier = "chat_search"
        search.addAction(UIAction { [weak self] _ in self?.onSearch() }, for: .touchUpInside)
        content.addConstrained(search)

        // The kit's Profile row, 8 under the bar: 48 high, 24 inside, 12 apart.
        let avatar = UIImageView()
        avatar.accessibilityIdentifier = "chat_avatar"
        avatar.backgroundColor = UIColor(PondPalette.primary300)
        avatar.contentMode = .scaleAspectFill
        avatar.clipsToBounds = true
        avatar.layer.cornerRadius = 16
        content.addConstrained(avatar)
        let path = route.peerAvatar
        Task { avatar.image = await ImageLoader.shared.image(Http.imageURL(path)) }
        let name = StyledLabel(MessagesStyles.chatName, color: UIColor(PondPalette.white))
        name.accessibilityIdentifier = "chat_name"
        name.accessibilityTraits.insert(.header)
        name.styledText = route.peerName
        content.addConstrained(name)
        let actionFill = UIColor(PondPalette.primaryShades.opacity(0.5))
        let call = MessagesIconButton(icon: "ic_call_bold", tint: UIColor(PondPalette.white), label: tr("chat", "chat_call"), fill: actionFill, pressed: actionFill)
        call.accessibilityIdentifier = "chat_call"
        call.addAction(UIAction { [weak self] _ in self?.onCall() }, for: .touchUpInside)
        content.addConstrained(call)
        let info = MessagesIconButton(icon: "ic_info_square_bold", tint: UIColor(PondPalette.white), label: tr("chat", "chat_info"), fill: actionFill, pressed: actionFill)
        info.accessibilityIdentifier = "chat_info"
        info.addAction(UIAction { [weak self] _ in self?.onInfo() }, for: .touchUpInside)
        content.addConstrained(info)

        // The card, 11 under the row: 30 above the first message, 24 at the sides, the input 24 under
        // the last message and 24 above the home indicator or the keyboard.
        let card = UIView()
        card.accessibilityIdentifier = "chat_card"
        card.backgroundColor = UIColor(PondColors.surface)
        card.layer.cornerRadius = 24
        card.layer.maskedCorners = [.layerMinXMinYCorner, .layerMaxXMinYCorner]
        content.addConstrained(card)
        let area = UIView()
        area.clipsToBounds = true
        card.addConstrained(area)

        // 24 in from each side, the list itself, as on Messages: a row's frame in the tree is the
        // list's whole row.
        list.accessibilityIdentifier = "chat_messages"
        list.backgroundColor = .clear
        list.separatorStyle = .none
        list.allowsSelection = false
        list.contentInsetAdjustmentBehavior = .never
        list.contentInset = UIEdgeInsets(top: 30, left: 0, bottom: 0, right: 0)
        // heightForRowAt has every row's height: an estimate can leave scrollToEnd short of the end
        list.estimatedRowHeight = 0
        list.register(ChatMessageCell.self, forCellReuseIdentifier: ChatMessageCell.reuse)
        list.dataSource = self
        list.delegate = self
        // When the keyboard takes room, keep the last message in sight.
        list.onShrink = { [weak self] in DispatchQueue.main.async { self?.scrollToEnd() } }
        area.addConstrained(list)

        loading.color = UIColor(PondColors.primary)
        loading.accessibilityIdentifier = "chat_loading"
        loading.accessibilityLabel = tr("common", "common_loading")
        loading.hidesWhenStopped = true
        area.addConstrained(loading)

        // No answer yet: the chat keeps asking every 2 s, and this goes once one comes.
        error.accessibilityIdentifier = "chat_error"
        error.styledText = tr("common", "common_error_network")
        error.isHidden = true
        area.addConstrained(error)

        let composer = UIView()
        composer.accessibilityIdentifier = "chat_composer"
        composer.backgroundColor = UIColor(PondColors.surfaceMuted)
        composer.layer.cornerRadius = PondShapes.control
        card.addConstrained(composer)
        input.accessibilityIdentifier = "chat_input"
        input.defaultTextAttributes = PondType.textLarge.attributes(color: UIColor(PondColors.textPrimary))
        input.attributedPlaceholder = NSAttributedString(
            string: tr("chat", "chat_input_hint"),
            attributes: PondType.textLarge.attributes(color: UIColor(PondColors.textTertiary))
        )
        input.returnKeyType = .send
        input.autocapitalizationType = .sentences
        input.autocorrectionType = .no
        input.spellCheckingType = .no
        input.keyboardAppearance = .light
        input.tintColor = UIColor(PondColors.primary)
        input.delegate = self
        input.addAction(UIAction { [weak self] _ in self?.updateSend() }, for: .editingChanged)
        composer.addConstrained(input)
        // Disabled while there is nothing to send (demo/TRAITS.md).
        send.accessibilityIdentifier = "chat_send"
        send.isEnabled = false
        send.addAction(UIAction { [weak self] _ in self?.sendTyped() }, for: .touchUpInside)
        send.setContentHuggingPriority(.required, for: .horizontal)
        send.setContentCompressionResistancePriority(.required, for: .horizontal)
        composer.addConstrained(send)

        let gutter = PondSpacing.gutter
        NSLayoutConstraint.activate([
            pattern.topAnchor.constraint(equalTo: root.topAnchor),
            pattern.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            pattern.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            pattern.heightAnchor.constraint(equalToConstant: 220),

            content.topAnchor.constraint(equalTo: root.safeAreaLayoutGuide.topAnchor),
            content.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            content.bottomAnchor.constraint(equalTo: root.bottomAnchor),

            back.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: gutter),
            back.centerYAnchor.constraint(equalTo: content.topAnchor, constant: PondSpacing.topBarHeight / 2),
            back.heightAnchor.constraint(equalToConstant: 40),
            search.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -gutter),
            search.centerYAnchor.constraint(equalTo: back.centerYAnchor),
            search.heightAnchor.constraint(equalToConstant: 40),

            avatar.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: gutter),
            avatar.centerYAnchor.constraint(equalTo: content.topAnchor, constant: PondSpacing.topBarHeight + 8 + 24),
            avatar.widthAnchor.constraint(equalToConstant: 32),
            avatar.heightAnchor.constraint(equalToConstant: 32),
            name.leadingAnchor.constraint(equalTo: avatar.trailingAnchor, constant: 12),
            name.centerYAnchor.constraint(equalTo: avatar.centerYAnchor),
            name.trailingAnchor.constraint(equalTo: call.leadingAnchor, constant: -12),
            call.centerYAnchor.constraint(equalTo: avatar.centerYAnchor),
            call.widthAnchor.constraint(equalToConstant: 40),
            call.heightAnchor.constraint(equalToConstant: 40),
            info.leadingAnchor.constraint(equalTo: call.trailingAnchor, constant: 12),
            info.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -gutter),
            info.centerYAnchor.constraint(equalTo: avatar.centerYAnchor),
            info.widthAnchor.constraint(equalToConstant: 40),
            info.heightAnchor.constraint(equalToConstant: 40),

            card.topAnchor.constraint(equalTo: content.topAnchor, constant: PondSpacing.topBarHeight + 8 + 48 + 11),
            card.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            card.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            card.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            area.topAnchor.constraint(equalTo: card.topAnchor),
            area.leadingAnchor.constraint(equalTo: card.leadingAnchor),
            area.trailingAnchor.constraint(equalTo: card.trailingAnchor),
            area.bottomAnchor.constraint(equalTo: composer.topAnchor, constant: -gutter),
            list.topAnchor.constraint(equalTo: area.topAnchor),
            list.leadingAnchor.constraint(equalTo: area.leadingAnchor, constant: gutter),
            list.trailingAnchor.constraint(equalTo: area.trailingAnchor, constant: -gutter),
            list.bottomAnchor.constraint(equalTo: area.bottomAnchor),
            loading.centerXAnchor.constraint(equalTo: area.centerXAnchor),
            loading.centerYAnchor.constraint(equalTo: area.centerYAnchor),
            error.centerXAnchor.constraint(equalTo: area.centerXAnchor),
            error.centerYAnchor.constraint(equalTo: area.centerYAnchor),
            error.widthAnchor.constraint(lessThanOrEqualToConstant: stateTextWidth),

            composer.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: gutter),
            composer.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -gutter),
            composer.heightAnchor.constraint(equalToConstant: 48),
            composer.bottomAnchor.constraint(equalTo: root.keyboardLayoutGuide.topAnchor, constant: -gutter),
            input.leadingAnchor.constraint(equalTo: composer.leadingAnchor, constant: 16),
            input.topAnchor.constraint(equalTo: composer.topAnchor),
            input.bottomAnchor.constraint(equalTo: composer.bottomAnchor),
            send.leadingAnchor.constraint(equalTo: input.trailingAnchor, constant: 16),
            send.trailingAnchor.constraint(equalTo: composer.trailingAnchor, constant: -16),
            send.topAnchor.constraint(equalTo: composer.topAnchor),
            send.bottomAnchor.constraint(equalTo: composer.bottomAnchor),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if focusOnOpen {
            focusOnOpen = false
            // After the push has settled: a field focused during it gets its caret but no keyboard.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.input.becomeFirstResponder() }
        }
    }

    func render(_ state: ChatState) {
        if me != state.me {
            me = state.me
            list.reloadData()
        }
        sending = state.sending
        if state.messages == nil && !state.failed {
            loading.startAnimating()
        } else {
            loading.stopAnimating()
        }
        error.isHidden = !(state.messages == nil && state.failed)
        if let next = state.messages, next.count != messages.count {
            let atEnd = list.contentOffset.y + list.bounds.height >= list.contentSize.height + list.adjustedContentInset.bottom - 1
            messages = next
            // The message that was last may no longer end its run: its avatar moves down. All are drawn again.
            list.reloadData()
            if atEnd || next.last?.fromUserId == me { scrollToEnd() }
        }
        if state.unsent == nil { unsentShown = false }
        if let unsent = state.unsent, !unsentShown {
            unsentShown = true
            if (input.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                input.text = unsent
            }
            showToast(tr("chat", "chat_send_failed"))
            DispatchQueue.main.async { self.onUnsentShown() }
        }
        updateSend()
    }

    /// Draws the times again, after Pond comes back to the front with maybe another clock setting.
    func refreshTimes() {
        list.reloadData()
    }

    private func scrollToEnd() {
        guard !messages.isEmpty else { return }
        list.layoutIfNeeded()
        list.scrollToRow(at: IndexPath(row: messages.count - 1, section: 0), at: .bottom, animated: false)
    }

    private func sendTyped() {
        let text = input.text ?? ""
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || sending { return }
        input.text = ""
        onSend(text)
    }

    /// Send is disabled while the input holds nothing to send, or a message is on its way.
    private func updateSend() {
        send.isEnabled = !(input.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !sending
    }

    // The keyboard's Send, and a hardware ENTER (as turtle types "\n"), send what is typed.
    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        sendTyped()
        return false
    }

    /// Android's Toast, which iOS has not: a dark pill over the input for 3.5 s, then gone.
    private func showToast(_ text: String) {
        let toast = StyledLabel(PondType.bodyMedium, color: UIColor(PondPalette.white), alignment: .center, lines: 0)
        toast.styledText = text
        toast.insets = UIEdgeInsets(top: 12, left: 16, bottom: 12, right: 16)
        toast.backgroundColor = UIColor(PondPalette.greyscale800)
        toast.layer.cornerRadius = PondShapes.control
        toast.clipsToBounds = true
        view.addConstrained(toast)
        NSLayoutConstraint.activate([
            toast.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            toast.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -2 * PondSpacing.gutter),
            toast.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor, constant: -(PondSpacing.gutter + 48 + 16)),
        ])
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.5) { toast.removeFromSuperview() }
    }

    func numberOfSections(in tableView: UITableView) -> Int { 1 }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { messages.count }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: ChatMessageCell.reuse, for: indexPath) as! ChatMessageCell
        cell.bind(layout(indexPath.row, width: tableView.bounds.width), avatar: route.peerAvatar)
        return cell
    }

    func tableView(_ tableView: UITableView, heightForRowAt indexPath: IndexPath) -> CGFloat {
        layout(indexPath.row, width: tableView.bounds.width).height
    }

    private func layout(_ row: Int, width: CGFloat) -> ChatMessageLayout {
        ChatMessageLayout(
            message: messages[row],
            previous: row > 0 ? messages[row - 1] : nil,
            next: row < messages.count - 1 ? messages[row + 1] : nil,
            me: me,
            width: width
        )
    }
}

/// The messages' list, which says when it grows shorter (the keyboard came up).
final class ChatList: UITableView {
    var onShrink: () -> Void = {}
    private var height: CGFloat = 0

    override func layoutSubviews() {
        super.layoutSubviews()
        let shrunk = bounds.height < height
        height = bounds.height
        if shrunk { onShrink() }
    }
}

/// Where one message's parts go, as the kit lays them out: the other person's on the left after their
/// 32 avatar (shown at the foot of a run), the time at the right; one's own on the right, the time at
/// the left. The time sits beside the bubble, 16 from it at least: the kit's 48 and 56 hold "14:20",
/// not "12:20 PM". 8 between one person's messages, 16 when the other speaks.
struct ChatMessageLayout {
    let text: String
    let time: String
    let mine: Bool
    let avatar: Bool
    let bubble: CGRect
    let timeFrame: CGRect
    let height: CGFloat

    static let textStyle = PondType.bodyMedium

    /// Measures a bubble as the cell's label will draw it.
    @MainActor private static let measure = ChatMessageCell.bubbleLabel()

    @MainActor
    init(message: Message, previous: Message?, next: Message?, me: String?, width: CGFloat) {
        text = message.text
        time = MessageTimes.clock(message.sentAt)
        mine = message.fromUserId == me
        avatar = !mine && (next == nil || next?.fromUserId != message.fromUserId)
        let top: CGFloat = previous == nil ? 0 : previous?.fromUserId == message.fromUserId ? 8 : 16
        let timeStyle = MessagesStyles.chatTime
        let timeWidth = ceil(NSAttributedString(string: time, attributes: timeStyle.attributes(color: UIColor(PondColors.textTertiary))).size().width)
        let start: CGFloat = mine ? max(56, timeWidth + 24) : 44
        let end: CGFloat = mine ? 0 : max(48, timeWidth + 16)
        let room = max(0, width - start - end)
        Self.measure.styledText = text
        let fitted = Self.measure.sizeThatFits(CGSize(width: room, height: .greatestFiniteMagnitude))
        let size = CGSize(width: min(room, ceil(fitted.width)), height: ceil(fitted.height))
        bubble = CGRect(x: mine ? width - size.width : start, y: top, width: size.width, height: size.height)
        let timeHeight = timeStyle.lineHeight
        timeFrame = CGRect(x: mine ? 0 : width - timeWidth, y: bubble.midY - timeHeight / 2, width: timeWidth, height: timeHeight)
        height = top + max(size.height, 32)
    }
}

/// One message. Every message has the same ids: chat_message with chat_message_avatar,
/// chat_message_text and chat_message_time. The text is Body/medium, 16 inside; the time Inter 12/16
/// in Greyscale/400, level with the bubble's middle.
final class ChatMessageCell: UITableViewCell {
    static let reuse = "chat_message"

    private let avatar = UIImageView()
    private let text = ChatMessageCell.bubbleLabel()
    private let time = StyledLabel(MessagesStyles.chatTime, color: UIColor(PondColors.textTertiary))
    private var layout: ChatMessageLayout?
    private var avatarPath: String?

    override init(style: UITableViewCell.CellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        accessibilityIdentifier = "chat_message"
        isAccessibilityElement = false
        selectionStyle = .none
        backgroundColor = .clear
        avatar.accessibilityIdentifier = "chat_message_avatar"
        avatar.backgroundColor = UIColor(PondColors.border)
        avatar.contentMode = .scaleAspectFill
        avatar.clipsToBounds = true
        avatar.layer.cornerRadius = 16
        text.accessibilityIdentifier = "chat_message_text"
        text.layer.cornerRadius = 20
        text.clipsToBounds = true
        time.accessibilityIdentifier = "chat_message_time"
        for view in [avatar, text, time] as [UIView] { contentView.addSubview(view) }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    /// A message's text in its bubble, 16 inside.
    static func bubbleLabel() -> StyledLabel {
        let label = StyledLabel(ChatMessageLayout.textStyle, color: UIColor(PondColors.textPrimary), lines: 0)
        label.insets = UIEdgeInsets(top: 16, left: 16, bottom: 16, right: 16)
        return label
    }

    func bind(_ layout: ChatMessageLayout, avatar path: String) {
        self.layout = layout
        text.styledText = layout.text
        time.styledText = layout.time
        // One's own bubble: Greyscale/50, square at the bottom right; the other person's: Primary at
        // 5 %, square at the bottom left, by the avatar.
        text.backgroundColor = UIColor(layout.mine ? PondColors.surfaceMuted : PondPalette.primary500.opacity(0.05))
        text.layer.maskedCorners = layout.mine
            ? [.layerMinXMinYCorner, .layerMaxXMinYCorner, .layerMinXMaxYCorner]
            : [.layerMinXMinYCorner, .layerMaxXMinYCorner, .layerMaxXMaxYCorner]
        avatar.isHidden = !layout.avatar
        if layout.avatar && avatarPath != path {
            avatarPath = path
            Task { [weak self] in
                let image = await ImageLoader.shared.image(Http.imageURL(path))
                if self?.avatarPath == path { self?.avatar.image = image }
            }
        }
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard let layout else { return }
        text.frame = layout.bubble
        time.frame = layout.timeFrame
        avatar.frame = CGRect(x: 0, y: layout.height - 32, width: 32, height: 32)
    }
}

/// Pond's own pattern behind a chat's header, where the kit has an image pattern at 3 %: ripples
/// spreading from three drops, in thin black lines, drawn at the kit's 3 %, cropped to fill as
/// Android's 375 by 220 drawable is.
final class ChatPatternView: UIView {
    private static let drops: [(center: CGPoint, radii: [CGFloat])] = [
        (CGPoint(x: 48, y: 36), [26, 56, 86, 116]),
        (CGPoint(x: 318, y: 176), [26, 56, 86, 116, 146]),
        (CGPoint(x: 356, y: 8), [34, 64]),
    ]

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        alpha = 0.03
        isAccessibilityElement = false
        isUserInteractionEnabled = false
        contentMode = .redraw
        clipsToBounds = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func draw(_ rect: CGRect) {
        let scale = max(bounds.width / 375, bounds.height / 220)
        let dx = (bounds.width - 375 * scale) / 2
        let dy = (bounds.height - 220 * scale) / 2
        UIColor.black.setStroke() // Android's @android:color/black
        for drop in Self.drops {
            for radius in drop.radii {
                let center = CGPoint(x: dx + drop.center.x * scale, y: dy + drop.center.y * scale)
                let ring = UIBezierPath(arcCenter: center, radius: radius * scale, startAngle: 0, endAngle: 2 * .pi, clockwise: true)
                ring.lineWidth = 3 * scale
                ring.stroke()
            }
        }
    }
}
