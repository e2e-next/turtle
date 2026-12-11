import SwiftUI
import UIKit

/// The Messages tab in UIKit, the kit's 4.11 Chat, so that turtle meets a UIKit tree as well as
/// SwiftUI ones, as Android's is in Views: its top bar, its search field and New square, Pond's three
/// top tabs in the kit's pills, then the chats. The ids are accessibilityIdentifiers, `messages_*`;
/// demo/TRAITS.md lists what is left without an id, or hidden, on purpose. It only draws
/// [MessagesState] and reports what a person does; the state lives in [MessagesViewModel].
final class MessagesPage: UIViewController, UITableViewDataSource, UITableViewDelegate, UITextFieldDelegate {
    var onHelp: () -> Void = {}
    var onTab: (MessagesTab) -> Void = { _ in }
    var onSearch: (String) -> Void = { _ in }
    var onOpen: (Conversation, _ reply: Bool) -> Void = { _, _ in }
    var onRetry: () -> Void = {}
    /// How far the list is scrolled, as a person scrolls it; [scrollOffset] puts it back.
    var onScroll: (CGFloat) -> Void = { _ in }
    var scrollOffset: CGFloat?
    /// Bumped by the screen when the times are to be drawn again.
    var clock = 0

    private let search = UITextField()
    private let tabAll = MessagesTabView(text: tr("messages", "messages_tab_all"), icon: "ic_chat", selectedIcon: "ic_chat_bold")
    private let tabUnread = MessagesTabView(text: tr("messages", "messages_tab_unread"), icon: "ic_message", selectedIcon: "ic_message_bold")
    private let tabToReply = MessagesTabView(text: tr("messages", "messages_tab_to_reply"), icon: "ic_send", selectedIcon: "ic_send_bold")
    private let list = UITableView(frame: .zero, style: .grouped)
    private let empty = UIView()
    private let emptyPicture = EmptyPictureView()
    private let emptyTitle = StyledLabel(PondType.heading3, color: UIColor(PondColors.textPrimary), alignment: .center, lines: 0)
    private let emptyText = StyledLabel(PondType.pictureBody, color: UIColor(PondColors.pictureText), alignment: .center, lines: 0)
    private let retry = UIButton(type: .custom)
    private let loading = UIActivityIndicatorView(style: .large)
    private var shown: [Conversation] = []
    private var searchShown: String?
    private var offsetRestored = false

    override func loadView() {
        let root = UIView()
        root.backgroundColor = UIColor(PondColors.background)
        root.accessibilityIdentifier = "messages_page"
        view = root

        // The kit's top bar, 64 high: help where the kit has back (a tab's page has none), the title, a new message.
        let topBar = UIView()
        topBar.accessibilityIdentifier = "messages_top_bar"
        root.addConstrained(topBar)
        // On purpose with no id: found by its label, "Help" (demo/TRAITS.md).
        let help = MessagesIconButton(icon: "ic_info_square", tint: UIColor(PondPalette.greyscale900), label: tr("messages", "messages_help"))
        help.addAction(UIAction { [weak self] _ in self?.onHelp() }, for: .touchUpInside)
        topBar.addConstrained(help)
        let title = StyledLabel(PondType.heading4, color: UIColor(PondColors.textPrimary))
        title.styledText = tr("messages", "messages_title")
        title.accessibilityIdentifier = "messages_title"
        title.accessibilityTraits.insert(.header)
        topBar.addConstrained(title)
        // Starting a chat is a page still to come: disabled, drawn as the kit draws an enabled one (demo/TRAITS.md).
        let newMessage = MessagesIconButton(icon: "ic_chat", tint: UIColor(PondPalette.greyscale900), label: tr("messages", "messages_new"))
        newMessage.accessibilityIdentifier = "messages_new"
        newMessage.isEnabled = false
        topBar.addConstrained(newMessage)

        // The kit's Search row, 16 under the bar: the field and its 48 New square, 16 apart.
        let field = UIView()
        field.backgroundColor = UIColor(PondColors.surfaceMuted)
        field.layer.cornerRadius = PondShapes.control
        field.layer.borderWidth = 1
        field.layer.borderColor = UIColor(PondColors.border).cgColor
        root.addConstrained(field)
        let searchIcon = IconView("ic_search", tint: UIColor(PondPalette.greyscale900))
        field.addConstrained(searchIcon)
        search.accessibilityIdentifier = "messages_search"
        search.defaultTextAttributes = PondType.textLarge.attributes(color: UIColor(PondColors.textPrimary))
        search.attributedPlaceholder = NSAttributedString(
            string: tr("messages", "messages_search"),
            attributes: PondType.textLarge.attributes(color: UIColor(PondColors.textTertiary))
        )
        search.returnKeyType = .search
        search.autocorrectionType = .no
        search.spellCheckingType = .no
        search.autocapitalizationType = .none
        search.tintColor = UIColor(PondColors.primary)
        search.delegate = self
        search.addAction(UIAction { [weak self] _ in self?.searchChanged() }, for: .editingChanged)
        field.addConstrained(search)
        // On purpose with no id, no text and no label (demo/TRAITS.md): it starts a search for whom to write to.
        let newSquare = MessagesIconButton(
            icon: "ic_edit",
            tint: UIColor(PondPalette.greyscale900),
            label: nil,
            fill: UIColor(PondColors.surfaceMuted),
            border: UIColor(PondColors.border)
        )
        newSquare.addAction(UIAction { [weak self] _ in self?.search.becomeFirstResponder() }, for: .touchUpInside)
        root.addConstrained(newSquare)

        // Pond's three top tabs, in the kit's pills 4 apart, 24 under the search; they scroll sideways
        // on a phone too narrow for all three. Each has the same child ids: a test chains
        // messages_tab_unread > messages_tab_badge.
        let tabs = UIScrollView()
        tabs.accessibilityIdentifier = "messages_tabs"
        tabs.showsHorizontalScrollIndicator = false
        tabs.bounces = false
        tabs.clipsToBounds = false
        tabs.contentInset = UIEdgeInsets(top: 0, left: PondSpacing.gutter, bottom: 0, right: PondSpacing.gutter)
        root.addConstrained(tabs)
        tabAll.accessibilityIdentifier = "messages_tab_all"
        tabUnread.accessibilityIdentifier = "messages_tab_unread"
        tabToReply.accessibilityIdentifier = "messages_tab_to_reply"
        tabAll.addAction(UIAction { [weak self] _ in self?.onTab(.all) }, for: .touchUpInside)
        tabUnread.addAction(UIAction { [weak self] _ in self?.onTab(.unread) }, for: .touchUpInside)
        tabToReply.addAction(UIAction { [weak self] _ in self?.onTab(.toReply) }, for: .touchUpInside)
        let tabRow = UIStackView(arrangedSubviews: [tabAll, tabUnread, tabToReply])
        tabRow.axis = .horizontal
        tabRow.spacing = 4
        tabs.addConstrained(tabRow)

        let body = UIView()
        body.clipsToBounds = true
        root.addConstrained(body)
        setUpEmpty(in: body)

        // 24 in from each side, as Android's RecyclerView pads its rows: a row's frame in the tree is
        // the list's whole row, so the list itself is inset, and draws outside itself (the bubble's
        // shadow), the page below the tabs clipping it.
        list.accessibilityIdentifier = "messages_list"
        list.clipsToBounds = false
        list.backgroundColor = .clear
        list.separatorStyle = .none
        list.contentInsetAdjustmentBehavior = .never
        list.contentInset = UIEdgeInsets(top: 12, left: 0, bottom: 24, right: 0)
        list.sectionHeaderTopPadding = 0
        list.tableHeaderView = UIView(frame: CGRect(x: 0, y: 0, width: 0, height: CGFloat.leastNonzeroMagnitude))
        list.tableFooterView = UIView(frame: CGRect(x: 0, y: 0, width: 0, height: CGFloat.leastNonzeroMagnitude))
        list.register(MessagesRowCell.self, forCellReuseIdentifier: MessagesRowCell.reuse)
        list.dataSource = self
        list.delegate = self
        body.addConstrained(list)

        loading.color = UIColor(PondColors.primary)
        loading.accessibilityIdentifier = "messages_loading"
        loading.accessibilityLabel = tr("common", "common_loading")
        loading.hidesWhenStopped = true
        body.addConstrained(loading)

        let gutter = PondSpacing.gutter
        NSLayoutConstraint.activate([
            topBar.topAnchor.constraint(equalTo: root.safeAreaLayoutGuide.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            topBar.heightAnchor.constraint(equalToConstant: PondSpacing.topBarHeight),
            help.leadingAnchor.constraint(equalTo: topBar.leadingAnchor, constant: 16),
            help.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),
            help.widthAnchor.constraint(equalToConstant: 40),
            help.heightAnchor.constraint(equalToConstant: 40),
            title.centerXAnchor.constraint(equalTo: topBar.centerXAnchor),
            title.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),
            newMessage.trailingAnchor.constraint(equalTo: topBar.trailingAnchor, constant: -16),
            newMessage.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),
            newMessage.widthAnchor.constraint(equalToConstant: 40),
            newMessage.heightAnchor.constraint(equalToConstant: 40),

            field.topAnchor.constraint(equalTo: topBar.bottomAnchor, constant: 16),
            field.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: gutter),
            field.heightAnchor.constraint(equalToConstant: 48),
            searchIcon.leadingAnchor.constraint(equalTo: field.leadingAnchor, constant: 16),
            searchIcon.centerYAnchor.constraint(equalTo: field.centerYAnchor),
            searchIcon.widthAnchor.constraint(equalToConstant: 24),
            searchIcon.heightAnchor.constraint(equalToConstant: 24),
            search.leadingAnchor.constraint(equalTo: searchIcon.trailingAnchor, constant: 16),
            search.trailingAnchor.constraint(equalTo: field.trailingAnchor, constant: -16),
            search.topAnchor.constraint(equalTo: field.topAnchor),
            search.bottomAnchor.constraint(equalTo: field.bottomAnchor),
            newSquare.leadingAnchor.constraint(equalTo: field.trailingAnchor, constant: 16),
            newSquare.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -gutter),
            newSquare.centerYAnchor.constraint(equalTo: field.centerYAnchor),
            newSquare.widthAnchor.constraint(equalToConstant: 48),
            newSquare.heightAnchor.constraint(equalToConstant: 48),

            tabs.topAnchor.constraint(equalTo: field.bottomAnchor, constant: 24),
            tabs.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            tabs.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            tabs.heightAnchor.constraint(equalToConstant: 36),
            tabRow.leadingAnchor.constraint(equalTo: tabs.contentLayoutGuide.leadingAnchor),
            tabRow.trailingAnchor.constraint(equalTo: tabs.contentLayoutGuide.trailingAnchor),
            tabRow.topAnchor.constraint(equalTo: tabs.contentLayoutGuide.topAnchor),
            tabRow.bottomAnchor.constraint(equalTo: tabs.contentLayoutGuide.bottomAnchor),
            tabRow.heightAnchor.constraint(equalTo: tabs.frameLayoutGuide.heightAnchor),

            body.topAnchor.constraint(equalTo: tabs.bottomAnchor),
            body.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            body.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            body.bottomAnchor.constraint(equalTo: root.safeAreaLayoutGuide.bottomAnchor),
            list.topAnchor.constraint(equalTo: body.topAnchor),
            list.leadingAnchor.constraint(equalTo: body.leadingAnchor, constant: gutter),
            list.trailingAnchor.constraint(equalTo: body.trailingAnchor, constant: -gutter),
            list.bottomAnchor.constraint(equalTo: body.bottomAnchor),
            loading.centerXAnchor.constraint(equalTo: body.centerXAnchor),
            loading.centerYAnchor.constraint(equalTo: body.centerYAnchor),
        ])
    }

    /// The empty state, the kit's Password Changed picture. It stays in the tree while there are
    /// chats, drawn fully transparent (demo/TRAITS.md). The room under the tabs is shared as the kit
    /// shares its page: 108 above the picture to 246 between the text and the button, which stands at
    /// the foot, 24 above the tab bar; its place is kept when there is no button.
    private func setUpEmpty(in body: UIView) {
        empty.accessibilityIdentifier = "messages_empty"
        empty.alpha = 0
        body.addConstrained(empty)
        emptyPicture.accessibilityIdentifier = "messages_empty_picture"
        emptyTitle.accessibilityIdentifier = "messages_empty_title"
        // emptyText: on purpose with no id (demo/TRAITS.md).
        let above = UIView()
        let below = UIView()
        let foot = UIView()
        retry.accessibilityIdentifier = "messages_retry"
        retry.backgroundColor = UIColor(PondColors.primary)
        retry.layer.cornerRadius = PondShapes.control
        retry.setAttributedTitle(
            NSAttributedString(string: tr("common", "common_retry"), attributes: PondType.bodyMediumBold.attributes(color: UIColor(PondColors.onPrimary))),
            for: .normal
        )
        retry.isHidden = true
        retry.addAction(UIAction { [weak self] _ in self?.onRetry() }, for: .touchUpInside)
        for part in [above, emptyPicture, emptyTitle, emptyText, below, foot] { empty.addConstrained(part) }
        foot.addConstrained(retry)
        let gutter = PondSpacing.gutter
        NSLayoutConstraint.activate([
            empty.topAnchor.constraint(equalTo: body.topAnchor),
            empty.leadingAnchor.constraint(equalTo: body.leadingAnchor),
            empty.trailingAnchor.constraint(equalTo: body.trailingAnchor),
            empty.bottomAnchor.constraint(equalTo: body.bottomAnchor),
            above.topAnchor.constraint(equalTo: empty.topAnchor),
            above.leadingAnchor.constraint(equalTo: empty.leadingAnchor),
            above.widthAnchor.constraint(equalToConstant: 1),
            emptyPicture.topAnchor.constraint(equalTo: above.bottomAnchor),
            emptyPicture.centerXAnchor.constraint(equalTo: empty.centerXAnchor),
            emptyTitle.topAnchor.constraint(equalTo: emptyPicture.bottomAnchor, constant: 48),
            emptyTitle.centerXAnchor.constraint(equalTo: empty.centerXAnchor),
            emptyTitle.widthAnchor.constraint(lessThanOrEqualToConstant: stateTextWidth),
            emptyTitle.widthAnchor.constraint(lessThanOrEqualTo: empty.widthAnchor, constant: -2 * gutter),
            emptyText.topAnchor.constraint(equalTo: emptyTitle.bottomAnchor, constant: 16),
            emptyText.centerXAnchor.constraint(equalTo: empty.centerXAnchor),
            emptyText.widthAnchor.constraint(lessThanOrEqualToConstant: stateTextWidth),
            emptyText.widthAnchor.constraint(lessThanOrEqualTo: empty.widthAnchor, constant: -2 * gutter),
            below.topAnchor.constraint(equalTo: emptyText.bottomAnchor),
            below.leadingAnchor.constraint(equalTo: empty.leadingAnchor),
            below.widthAnchor.constraint(equalToConstant: 1),
            above.heightAnchor.constraint(equalTo: below.heightAnchor, multiplier: 108.0 / 246.0),
            foot.topAnchor.constraint(equalTo: below.bottomAnchor),
            foot.leadingAnchor.constraint(equalTo: empty.leadingAnchor, constant: gutter),
            foot.trailingAnchor.constraint(equalTo: empty.trailingAnchor, constant: -gutter),
            foot.heightAnchor.constraint(equalToConstant: PondSpacing.controlHeight),
            retry.topAnchor.constraint(equalTo: foot.topAnchor),
            retry.leadingAnchor.constraint(equalTo: foot.leadingAnchor),
            retry.trailingAnchor.constraint(equalTo: foot.trailingAnchor),
            retry.bottomAnchor.constraint(equalTo: foot.bottomAnchor),
        ])
        // With too little room (the keyboard up), the parts keep their sizes and the foot runs off the
        // bottom, as in Android's page, which the keyboard covers.
        let foot24 = foot.bottomAnchor.constraint(equalTo: empty.bottomAnchor, constant: -gutter)
        foot24.priority = UILayoutPriority(700)
        foot24.isActive = true
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        // Back from another bottom tab: the list where it was left.
        if !offsetRestored && !shown.isEmpty && list.bounds.height > 0 {
            offsetRestored = true
            guard let scrollOffset else { return }
            list.layoutIfNeeded()
            let top = -list.adjustedContentInset.top
            let bottom = max(top, list.contentSize.height + list.adjustedContentInset.bottom - list.bounds.height)
            list.contentOffset.y = min(max(scrollOffset, top), bottom)
        }
    }

    func render(_ state: MessagesState) {
        if searchShown != state.query {
            searchShown = state.query
            search.text = state.query
        }
        // Each tab counts its chats; a tab with none has no count.
        tabAll.render(selected: state.tab == .all, chats: state.count(.all))
        tabUnread.render(selected: state.tab == .unread, chats: state.count(.unread))
        tabToReply.render(selected: state.tab == .toReply, chats: state.count(.toReply))

        let next = state.shown
        if next != shown {
            shown = next
            list.reloadData()
        }
        if state.conversations == nil && !state.failed {
            loading.startAnimating()
        } else {
            loading.stopAnimating()
        }
        let emptyShown = state.failed || (state.conversations != nil && next.isEmpty)
        // The empty state never leaves the tree: hidden, it is drawn fully transparent (demo/TRAITS.md).
        empty.alpha = emptyShown ? 1 : 0
        // The list goes while the empty state shows, so that it does not take the taps meant for Try again.
        list.isHidden = emptyShown
        retry.isHidden = !state.failed
        if state.failed {
            showEmpty("ic_wifi_off", tr("common", "common_error_title"), tr("common", "common_error_network"))
        } else if !state.query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            showEmpty("ic_search", tr("messages", "messages_empty_search_title"), tr("messages", "messages_empty_search"))
        } else if state.tab == .unread {
            showEmpty("ic_message", tr("messages", "messages_empty_unread_title"), tr("messages", "messages_empty_unread"))
        } else if state.tab == .toReply {
            showEmpty("ic_send", tr("messages", "messages_empty_to_reply_title"), tr("messages", "messages_empty_to_reply"))
        } else {
            showEmpty("ic_chat", tr("messages", "messages_empty_all_title"), tr("messages", "messages_empty_all"))
        }
    }

    /// Draws the times again, after Pond comes back to the front with maybe another clock setting.
    func refreshTimes() {
        list.reloadData()
    }

    private func showEmpty(_ icon: String, _ title: String, _ text: String) {
        emptyPicture.setIcon(icon)
        if emptyTitle.styledText != title { emptyTitle.styledText = title }
        if emptyText.styledText != text { emptyText.styledText = text }
    }

    private func searchChanged() {
        let query = search.text ?? ""
        if query != searchShown {
            searchShown = query
            onSearch(query)
        }
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        textField.resignFirstResponder()
        return false
    }

    // One section a chat, so that rows stand 12 apart as the kit's do, each row only its 62.

    func numberOfSections(in tableView: UITableView) -> Int { shown.count }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { 1 }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: MessagesRowCell.reuse, for: indexPath) as! MessagesRowCell
        let conversation = shown[indexPath.section]
        cell.bind(conversation, onReply: { [weak self] in self?.onOpen(conversation, true) })
        return cell
    }

    func tableView(_ tableView: UITableView, heightForRowAt indexPath: IndexPath) -> CGFloat { MessagesRowCell.height }

    func tableView(_ tableView: UITableView, heightForHeaderInSection section: Int) -> CGFloat { .leastNonzeroMagnitude }

    func tableView(_ tableView: UITableView, heightForFooterInSection section: Int) -> CGFloat { 12 }

    func tableView(_ tableView: UITableView, viewForHeaderInSection section: Int) -> UIView? { nil }

    func tableView(_ tableView: UITableView, viewForFooterInSection section: Int) -> UIView? { nil }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: false)
        onOpen(shown[indexPath.section], false)
    }

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        if offsetRestored { onScroll(scrollView.contentOffset.y) }
    }
}

/// One top tab: the kit's pill, 36 high with radius 10 and 12 inside, a 20 icon, the text in
/// Caption/Large and the count in the kit's circle, 6 apart. A container with its own id, whose
/// children have the same ids in every tab: messages_tab_icon, messages_tab_text, messages_tab_badge.
/// A selected tab is the kit's selected pill: Primary, its icon the filled one (the kit's Love-Fill).
final class MessagesTabView: UIControl {
    private let icon = IconView()
    private let label = StyledLabel(MessagesStyles.tab, color: UIColor(PondColors.textSecondary))
    private let badge = StyledLabel(MessagesStyles.badge, color: UIColor(PondColors.onBadge), alignment: .center)
    private let iconName: String
    private let selectedIconName: String

    init(text: String, icon iconName: String, selectedIcon: String) {
        self.iconName = iconName
        self.selectedIconName = selectedIcon
        super.init(frame: .zero)
        layer.cornerRadius = PondShapes.pill
        icon.accessibilityIdentifier = "messages_tab_icon"
        icon.isAccessibilityElement = true
        icon.accessibilityTraits = .image
        label.accessibilityIdentifier = "messages_tab_text"
        label.styledText = text
        badge.accessibilityIdentifier = "messages_tab_badge"
        badge.layer.cornerRadius = 10
        badge.clipsToBounds = true
        badge.insets = UIEdgeInsets(top: 0, left: 5, bottom: 0, right: 5)
        let row = UIStackView(arrangedSubviews: [icon, label, badge])
        row.axis = .horizontal
        row.alignment = .center
        row.spacing = 6
        row.isUserInteractionEnabled = false
        addConstrained(row)
        NSLayoutConstraint.activate([
            row.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            row.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            row.centerYAnchor.constraint(equalTo: centerYAnchor),
            icon.widthAnchor.constraint(equalToConstant: 20),
            icon.heightAnchor.constraint(equalToConstant: 20),
            badge.heightAnchor.constraint(equalToConstant: 20),
            badge.widthAnchor.constraint(greaterThanOrEqualToConstant: 20),
        ])
        isAccessibilityElement = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func render(selected: Bool, chats: Int) {
        isSelected = selected
        backgroundColor = UIColor(selected ? PondColors.primary : PondColors.surfaceMuted)
        let content = UIColor(selected ? PondColors.onPrimary : PondColors.textSecondary)
        icon.name = selected ? selectedIconName : iconName
        icon.tint = content
        label.color = content
        badge.backgroundColor = UIColor(selected ? PondPalette.white : PondColors.badge)
        badge.color = UIColor(selected ? PondColors.primary : PondColors.onBadge)
        badge.isHidden = chats == 0
        badge.styledText = messagesCount(chats)
        // Selected, as Android's is: the tab and its children.
        for part in [self, icon, label, badge] as [UIView] {
            if selected {
                part.accessibilityTraits.insert(.selected)
            } else {
                part.accessibilityTraits.remove(.selected)
            }
        }
    }
}

/// A count as the kit's circle shows it: 99 at most.
func messagesCount(_ n: Int) -> String { n > 99 ? "99+" : String(n) }

/// A chat, the kit's Chat row: white, radius 12, 62 high; the 40 avatar 12 in, the name in
/// Body/medium/semibold over the last message in Body/small, the count in the kit's circle over the
/// time on the right, and on an unread chat the kit's white bubble with the message's first words
/// over the avatar's foot; a read chat has no count and no time, as the kit draws it. Pond adds Reply
/// at the end. Every row has the same ids. Its children are laid out by hand, as Android's
/// LinearLayout places them.
final class MessagesRowCell: UITableViewCell {
    static let reuse = "messages_row"
    static let height: CGFloat = 62

    private let avatar = UIImageView()
    private let name = StyledLabel(MessagesStyles.name, color: UIColor(PondColors.textPrimary))
    private let preview = StyledLabel(PondType.bodySmall, color: UIColor(PondColors.textSecondary))
    private let badge = StyledLabel(MessagesStyles.badge, color: UIColor(PondColors.onBadge), alignment: .center)
    private let time = StyledLabel(PondType.bodySmall, color: UIColor(PondColors.textSecondary))
    private let reply = MessagesIconButton(icon: "ic_send", tint: UIColor(PondPalette.greyscale900), label: tr("messages", "messages_reply"))
    private let bubble = PreviewBubbleView()
    private var unread = false
    private var onReply: () -> Void = {}
    private var avatarPath: String?

    override init(style: UITableViewCell.CellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        accessibilityIdentifier = "messages_row"
        isAccessibilityElement = false
        selectionStyle = .none
        backgroundColor = UIColor(PondColors.surface)
        layer.cornerRadius = PondShapes.control
        clipsToBounds = false
        contentView.clipsToBounds = false
        avatar.accessibilityIdentifier = "messages_row_avatar"
        avatar.backgroundColor = UIColor(PondColors.border)
        avatar.contentMode = .scaleAspectFill
        avatar.clipsToBounds = true
        avatar.layer.cornerRadius = 20
        name.accessibilityIdentifier = "messages_row_name"
        preview.accessibilityIdentifier = "messages_row_preview"
        badge.accessibilityIdentifier = "messages_row_badge"
        badge.backgroundColor = UIColor(PondColors.badge)
        badge.layer.cornerRadius = 10
        badge.clipsToBounds = true
        badge.insets = UIEdgeInsets(top: 0, left: 5, bottom: 0, right: 5)
        time.accessibilityIdentifier = "messages_row_time"
        reply.accessibilityIdentifier = "messages_row_reply"
        reply.addAction(UIAction { [weak self] _ in self?.onReply() }, for: .touchUpInside)
        // On purpose with no id (demo/TRAITS.md): the kit's bubble, 64 by 24 at the row's foot.
        for view in [avatar, name, preview, badge, time, reply, bubble] as [UIView] { contentView.addSubview(view) }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func setHighlighted(_ highlighted: Bool, animated: Bool) {
        super.setHighlighted(highlighted, animated: animated)
        backgroundColor = UIColor(highlighted ? PondPalette.greyscale100 : PondColors.surface)
    }

    func bind(_ conversation: Conversation, onReply: @escaping () -> Void) {
        self.onReply = onReply
        let path = conversation.peer.avatar
        if path != avatarPath {
            avatarPath = path
            avatar.image = nil
            Task { [weak self] in
                let image = await ImageLoader.shared.image(Http.imageURL(path))
                if self?.avatarPath == path { self?.avatar.image = image }
            }
        }
        name.styledText = conversation.peer.name
        preview.styledText = conversation.lastMessage.text
        time.styledText = MessageTimes.list(conversation.lastMessage.sentAt)
        unread = conversation.unread > 0
        // As the kit draws a read chat: no count and no time, its name 9 under the top and right over
        // its message; an unread one's name 10 under the top, 2 over its message.
        badge.isHidden = !unread
        badge.styledText = messagesCount(conversation.unread)
        time.isHidden = !unread
        bubble.isHidden = !unread
        bubble.label.styledText = conversation.lastMessage.text
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let width = contentView.bounds.width
        let height = Self.height
        avatar.frame = CGRect(x: 12, y: (height - 40) / 2, width: 40, height: 40)
        reply.frame = CGRect(x: width - 4 - 40, y: (height - 40) / 2, width: 40, height: 40)
        var textEnd = reply.frame.minX - 4
        if unread {
            let badgeWidth = max(20, badge.textWidth)
            let timeWidth = time.textWidth
            let timeHeight = time.style.lineHeight
            let columnWidth = max(badgeWidth, timeWidth)
            let columnHeight = 20 + 4 + timeHeight
            let columnEnd = reply.frame.minX - 4
            let top = (height - columnHeight) / 2
            badge.frame = CGRect(x: columnEnd - badgeWidth, y: top, width: badgeWidth, height: 20)
            time.frame = CGRect(x: columnEnd - timeWidth, y: top + 24, width: timeWidth, height: timeHeight)
            textEnd = columnEnd - columnWidth - 8
        }
        let textStart = avatar.frame.maxX + 12
        let room = max(0, textEnd - textStart)
        let nameTop: CGFloat = unread ? 10 : 9
        let nameHeight = name.style.lineHeight
        name.frame = CGRect(x: textStart, y: nameTop, width: min(name.textWidth, room), height: nameHeight)
        preview.frame = CGRect(
            x: textStart,
            y: name.frame.maxY + (unread ? 2 : 0),
            width: min(preview.textWidth, room),
            height: preview.style.lineHeight
        )
        bubble.frame = CGRect(x: 0, y: 38, width: 64, height: 24)
    }
}
