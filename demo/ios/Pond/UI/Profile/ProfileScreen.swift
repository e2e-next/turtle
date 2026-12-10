import SwiftUI
import UIKit

/// A person's page, as the kit's Profile (7, 7.1 scrolled, 7.2 another's): the top bar with the logo
/// in the middle; the photo, name and handle, the three counts, then Edit Profile on the user's own
/// page or Follow and Message on another's; the kit's row of tiles, here the person's interests; their
/// stall, "For sale", when it has something; and their works in the kit's grid, fifteen a page.
///
/// [userId] nil is the signed-in user's own page, the Me tab, with the kit's Profile More sheet
/// (Edit profile, Settings, Sign out). Another's page has a more button whose menu is over the page,
/// alone in the tree. Both have the kit's camera on the left. [aboveTabs] is set for a page opened above
/// the tabs (Route.user): it keeps the tab bar under it, as the kit's 7.2 does.
///
/// The top bar lies over the page, white; scrolled, it is the kit's 7.1 bar, white at 95 % with a
/// Greyscale/50 line under it, and the page passes beneath it.
struct ProfileScreen: View {
    let vm: ProfileViewModel
    let userId: String?
    var aboveTabs = false

    @Environment(AppContainer.self) private var container
    @State private var menu = false
    @State private var popup = false
    @State private var editing = false
    /// A new form each time Edit profile opens.
    @State private var editModel: EditProfileViewModel?
    @State private var dialog: ProfileDialog?
    /// What the Me menu's choice opens once the menu has gone: one sheet at a time.
    @State private var afterMenu: (() -> Void)?
    @State private var scrolled = false
    @State private var viewport: CGSize = .zero

    private enum ProfileDialog {
        case mutual
        case report
        case reported
    }

    var body: some View {
        let state = vm.state
        let user = state.user
        let own = userId == nil || state.own
        // Read here, not only in the dialog's closure: a cover's content sees the page's state as the
        // page's body last read it.
        let shownDialog: ProfileDialog? = state.mutual && user != nil ? .mutual : dialog
        let editModel = editModel
        VStack(spacing: 0) {
            ZStack(alignment: .top) {
                Group {
                    if let user {
                        list(state, user)
                    } else if state.loading {
                        LoadingState(testTag: "profile_loading")
                            .padding(.top, PondSpacing.topBarHeight)
                    } else {
                        ErrorState(
                            onRetry: vm.load,
                            testTag: "profile_error",
                            retryTestTag: "profile_retry",
                            message: state.error?.message
                        )
                        .frame(maxHeight: .infinity)
                        .padding(.top, PondSpacing.topBarHeight)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                TopBar(
                    own: own,
                    scrolled: scrolled,
                    moreEnabled: user != nil,
                    onMenu: { menu = true },
                    onMore: { popup = true }
                )
            }
            if aboveTabs { TabBarAbove() }
        }
        .background(PondColors.background.ignoresSafeArea())
        .overlay {
            if popup, let user {
                ProfileMenuPopup(
                    followed: user.followedByMe,
                    onDismiss: { popup = false },
                    onFollow: {
                        popup = false
                        vm.toggleFollow()
                    },
                    onCopyLink: {
                        popup = false
                        UIPasteboard.general.string = tr("profile", "profile_link", user.handle)
                    },
                    onReport: {
                        popup = false
                        dialog = .report
                    }
                )
            }
        }
        .onAppear { vm.start() }
        .pondBottomSheet(isPresented: $menu, onDismiss: {
            afterMenu?()
            afterMenu = nil
        }) {
            PondBottomSheet(onDismissRequest: { menu = false }, testTag: "me_menu_sheet", contentTop: 32, contentBottom: 32) {
                VStack(alignment: .leading, spacing: 16) {
                    PondMenuRow(
                        icon: Image(decorative: "ic_edit"),
                        text: tr("me", "me_edit_profile"),
                        onClick: { closeMenu(then: openEdit) },
                        testTag: "me_edit_profile"
                    )
                    PondMenuRow(
                        icon: Image(decorative: "ic_setting"),
                        text: tr("me", "me_settings"),
                        // TODO(Settings): the settings page comes with ui/settings/ in a later stage.
                        onClick: { closeMenu(then: {}) },
                        testTag: "me_settings"
                    )
                    PondMenuRow(
                        icon: Image(decorative: "ic_logout"),
                        text: tr("me", "me_sign_out"),
                        // The session going takes the App back to sign in (App/RootView.swift).
                        onClick: { closeMenu(then: { container.store.clear() }) },
                        testTag: "me_sign_out",
                        destructive: true,
                        divider: false
                    )
                }
            }
        }
        .pondBottomSheet(isPresented: $editing) {
            if let editModel {
                EditProfileSheet(
                    vm: editModel,
                    onDismiss: { editing = false },
                    onSaved: {
                        editing = false
                        vm.edited($0)
                    }
                )
            }
        }
        .pondDialog(isPresented: Binding(
            get: { shownDialog != nil },
            set: { shown in
                if !shown {
                    dialog = nil
                    vm.dismissMutual()
                }
            }
        )) {
            if let shownDialog, let user {
                dialogView(shownDialog, user)
            }
        }
    }

    @ViewBuilder
    private func list(_ state: ProfileState, _ user: User) -> some View {
        let parts = GridPart.parts(state.works)
        // A small square's side: three across between the page's 24 margins, 8 apart.
        let tile = max(0, (viewport.width - 48 - 16) / 3)
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 0) {
                    ProfileHeader(
                        user: user,
                        photo: state.photo,
                        own: state.own,
                        onEdit: openEdit,
                        onFollow: vm.toggleFollow,
                        // Chats start from Messages; a new one from here waits for the chat page.
                        onMessage: {}
                    )
                    .id("header")
                    if !user.interests.isEmpty {
                        InterestTiles(interests: user.interests, covers: state.works.map(\.image))
                            .padding(.top, 24)
                            .id("interests")
                    }
                    if state.showStall && !state.stall.isEmpty {
                        Text(tr("profile", "profile_for_sale"))
                            .pondText(PondType.titleLarge)
                            .foregroundStyle(PondColors.textPrimary)
                            .accessibilityIdentifier("profile_stall_title")
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(EdgeInsets(top: 24, leading: 24, bottom: 4, trailing: 24))
                            .id("stall_title")
                        ForEach(state.stall, id: \.id) { item in
                            // TODO(Item): the item's page comes with ui/item/ in a later stage.
                            StallRow(item: item, onClick: {})
                                .padding(.horizontal, 24)
                                .padding(.top, 12)
                        }
                    }
                    if state.works.isEmpty && state.nextCursor == nil {
                        Text(tr("profile", "profile_works_empty"))
                            .pondText(PondType.bodySmall)
                            .foregroundStyle(PondColors.textTertiary)
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 32)
                            .accessibilityIdentifier("profile_works_empty")
                            .id("works_empty")
                    } else {
                        ForEach(parts) { part in
                            WorksGridPart(part: part, tile: tile)
                                .padding(.horizontal, 24)
                                .padding(.top, part.index == 0 ? 24 : 8)
                                .modifier(LoadMoreWhenInSight(
                                    active: part.index >= parts.count - 2,
                                    viewportHeight: viewport.height,
                                    loadMore: vm.loadMore
                                ))
                        }
                    }
                    Footer(loadingMore: state.loadingMore, moreFailed: state.moreFailed, onRetry: vm.retryMore)
                        .id("footer")
                }
                .scrollTargetLayout()
                .padding(.top, PondSpacing.topBarHeight)
                .onGeometryChange(for: Bool.self, of: { $0.frame(in: .scrollView).minY < 0 }) { scrolled = $0 }
            }
            .scrollPosition(id: Binding(get: { vm.scroll }, set: { vm.scroll = $0 }))
            .onGeometryChange(for: CGSize.self, of: { $0.size }) { viewport = $0 }
            .accessibilityIdentifier("profile_list")
            .onAppear {
                // scrollPosition brings a kept row back only when it is out of sight from the top; one on
                // the first screen (the interests) stays where it is, so scrollTo puts it at the top.
                guard let id = vm.scroll else { return }
                DispatchQueue.main.async { proxy.scrollTo(id, anchor: .top) }
            }
        }
    }

    @ViewBuilder
    private func dialogView(_ kind: ProfileDialog, _ user: User) -> some View {
        switch kind {
        case .mutual:
            PondDialog(
                title: tr("profile", "profile_mutual_title"),
                confirmText: tr("common", "common_ok"),
                onConfirm: vm.dismissMutual,
                onDismissRequest: vm.dismissMutual,
                testTag: "profile_mutual",
                confirmTestTag: "profile_mutual_ok",
                text: tr("profile", "profile_mutual_text", user.name),
                titleTestTag: "profile_mutual_title",
                textTestTag: "profile_mutual_text"
            )
        case .report:
            PondDialog(
                title: tr("profile", "profile_report_title", user.name),
                confirmText: tr("profile", "profile_report"),
                // Pond's server takes no reports: the page only says it was sent.
                onConfirm: { dialog = .reported },
                onDismissRequest: { dialog = nil },
                testTag: "profile_report",
                confirmTestTag: "profile_report_confirm",
                text: tr("profile", "profile_report_text"),
                titleTestTag: "profile_report_title",
                textTestTag: "profile_report_text",
                dismissText: tr("common", "common_cancel"),
                dismissTestTag: "profile_report_cancel",
                destructive: true
            )
        case .reported:
            PondDialog(
                title: tr("profile", "profile_reported_title"),
                confirmText: tr("common", "common_ok"),
                onConfirm: { dialog = nil },
                onDismissRequest: { dialog = nil },
                testTag: "profile_reported",
                confirmTestTag: "profile_reported_ok",
                text: tr("profile", "profile_reported_text"),
                titleTestTag: "profile_reported_title",
                textTestTag: "profile_reported_text"
            )
        }
    }

    private func openEdit() {
        editModel = EditProfileViewModel(api: container.api, local: LocalProfile())
        editing = true
    }

    private func closeMenu(then next: @escaping () -> Void) {
        afterMenu = next
        menu = false
    }
}

/// Another person's page above the tabs (Route.user), with a view model of its own, as Android keys
/// one to each UserRoute on the back stack.
struct UserProfileScreen: View {
    let userId: String

    @Environment(AppContainer.self) private var container
    @State private var vm: ProfileViewModel?

    var body: some View {
        Group {
            if let vm {
                ProfileScreen(vm: vm, userId: userId, aboveTabs: true)
            } else {
                PondColors.background.ignoresSafeArea()
            }
        }
        .onAppear {
            if vm == nil {
                vm = ProfileViewModel(api: container.api, store: container.store, local: LocalProfile(), userId: userId)
            }
        }
    }
}

/// The kit's Profile bar over the page: the camera (a new post, waiting for the composer), the logo
/// labelled with the page's name, and the menu, the Me menu's sheet on one's own page or [onMore]'s
/// menu on another's.
private struct TopBar: View {
    let own: Bool
    let scrolled: Bool
    let moreEnabled: Bool
    let onMenu: () -> Void
    let onMore: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            PondLogoTopBar(
                logoLabel: tr(own ? "me" : "profile", own ? "me_title" : "profile_title"),
                logoTestTag: own ? "me_title" : "profile_title",
                containerColor: scrolled ? PondColors.surface.opacity(0.95) : PondColors.surface,
                start: AnyView(
                    PondIconButton(
                        icon: Image(decorative: "ic_camera"),
                        contentDescription: tr("me", "me_new_post"),
                        // The composer is a page still to come.
                        onClick: {},
                        testTag: own ? "me_new_post" : "profile_new_post"
                    )
                ),
                end: AnyView(
                    Group {
                        if own {
                            PondIconButton(
                                icon: Image(decorative: "ic_menu"),
                                contentDescription: tr("me", "me_menu"),
                                onClick: onMenu,
                                testTag: "me_menu"
                            )
                        } else {
                            PondIconButton(
                                icon: Image(decorative: "ic_menu"),
                                contentDescription: tr("profile", "profile_more"),
                                onClick: onMore,
                                testTag: "profile_more",
                                enabled: moreEnabled
                            )
                        }
                    }
                )
            )
            if scrolled {
                PondColors.surfaceMuted.frame(height: 1).accessibilityHidden(true)
            }
        }
    }
}

/// Asks for the next works as the grid's last rows come into sight: [active] on the last two rows, as
/// Android asks once one of the list's last three items (those rows and the footer) shows.
private struct LoadMoreWhenInSight: ViewModifier {
    let active: Bool
    let viewportHeight: CGFloat
    let loadMore: () -> Void

    func body(content: Content) -> some View {
        if active {
            content.onGeometryChange(for: Bool.self, of: { $0.frame(in: .scrollView).minY < viewportHeight }) { inSight in
                if inSight { loadMore() }
            }
        } else {
            content
        }
    }
}

/// Under the works: a spinner while the next come, or what to do when they did not.
private struct Footer: View {
    let loadingMore: Bool
    let moreFailed: Bool
    let onRetry: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            if loadingMore {
                ProgressView()
                    .progressViewStyle(.circular)
                    .tint(PondColors.primary)
                    .frame(width: 24, height: 24)
                    .accessibilityIdentifier("profile_loading_more")
            } else if moreFailed {
                Text(tr("profile", "profile_more_failed"))
                    .pondText(PondType.bodySmall)
                    .foregroundStyle(PondColors.textSecondary)
                    .multilineTextAlignment(.center)
                LinkButton(text: tr("common", "common_retry"), onClick: onRetry, testTag: "profile_more_retry")
                    .padding(.top, 4)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
    }
}
