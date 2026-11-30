package io.github.e2e_next.pond.ui.profile

import android.content.ClipData
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.ItemRoute
import io.github.e2e_next.pond.ui.SettingsRoute
import io.github.e2e_next.pond.ui.components.ErrorState
import io.github.e2e_next.pond.ui.components.LinkButton
import io.github.e2e_next.pond.ui.components.LoadingState
import io.github.e2e_next.pond.ui.components.PondBottomSheet
import io.github.e2e_next.pond.ui.components.PondDialog
import io.github.e2e_next.pond.ui.components.PondIconButton
import io.github.e2e_next.pond.ui.components.PondLogoTopBar
import io.github.e2e_next.pond.ui.components.PondMenuRow
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.editprofile.EditProfileSheet
import io.github.e2e_next.pond.ui.editprofile.LocalProfile
import io.github.e2e_next.pond.ui.main.TabBarAbove
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch

/**
 * A person's page, as the kit's Profile (7, 7.1 scrolled, 7.2 another's): the top bar with the logo
 * in the middle; the photo, name and handle, the three counts, then Edit Profile on the user's own
 * page or Follow and Message on another's; the kit's row of tiles, here the person's interests; their
 * stall, "For sale", when it has something; and their works in the kit's grid, fifteen a page.
 *
 * [userId] null is the signed-in user's own page, the Me tab, with the kit's Profile More sheet
 * (Edit profile, Settings, Sign out). Another's page has a more button whose menu is a Popup, a window
 * of its own over the page. Both have the kit's camera on the left. [aboveTabs] is set for a page
 * opened above the tabs (UserRoute): it keeps the tab bar under it, as the kit's 7.2 does.
 *
 * The top bar lies over the page, white; scrolled, it is the kit's 7.1 bar, white at 95 % with a
 * Greyscale/50 line under it, and the page passes beneath it.
 */
@Composable
fun ProfileScreen(nav: NavController, userId: String?, aboveTabs: Boolean = false) {
    val container = appContainer()
    val context = LocalContext.current
    val vm: ProfileViewModel = viewModel(key = "profile_${userId ?: "me"}") {
        ProfileViewModel(container.api, container.store, LocalProfile(context), userId)
    }
    val state by vm.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboard.current
    var menu by rememberSaveable { mutableStateOf(false) }
    var popup by rememberSaveable { mutableStateOf(false) }
    var editing by rememberSaveable { mutableStateOf(false) }
    var editSession by rememberSaveable { mutableIntStateOf(0) }
    var reporting by rememberSaveable { mutableStateOf(false) }
    var reported by rememberSaveable { mutableStateOf(false) }
    val user = state.user
    val listState = rememberLazyListState()
    val scrolled by remember { derivedStateOf { listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > 0 } }
    val barHeight = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + PondSpacing.topBarHeight

    val sheetOpen = menu || editing
    Column(
        Modifier
            .fillMaxSize()
            .background(PondTheme.colors.background)
            .screenRoot()
            // While a sheet is up, nothing behind it takes the focus, as on the Feed: a hardware key
            // takes the display out of touch mode and this window would otherwise focus its first button.
            .focusProperties { onEnter = { if (sheetOpen) cancelFocusChange() } }
            .focusGroup(),
    ) {
      Box(Modifier.weight(1f).fillMaxWidth()) {
        when {
            user == null && state.loading -> LoadingState(testTag = "profile_loading", modifier = Modifier.fillMaxSize().padding(top = barHeight))
            user == null -> ErrorState(
                onRetry = vm::load,
                testTag = "profile_error",
                retryTestTag = "profile_retry",
                message = state.error?.message,
                modifier = Modifier.fillMaxSize().padding(top = barHeight),
            )
            else -> {
                LoadMoreWhenNearEnd(listState, state.canLoadMore, vm::loadMore)
                LazyColumn(
                    state = listState,
                    contentPadding = PaddingValues(top = barHeight),
                    modifier = Modifier.fillMaxSize().testTag("profile_list"),
                ) {
                    item(key = "header") {
                        ProfileHeader(
                            user = user,
                            photo = state.photo,
                            own = state.own,
                            onEdit = {
                                editSession++
                                editing = true
                            },
                            onFollow = vm::toggleFollow,
                            // Chats start from Messages; a new one from here waits for the chat page.
                            onMessage = {},
                        )
                    }
                    if (user.interests.isNotEmpty()) {
                        item(key = "interests") {
                            InterestTiles(
                                interests = user.interests,
                                covers = state.works.map { it.image },
                                modifier = Modifier.padding(top = 24.dp),
                            )
                        }
                    }
                    if (state.showStall && state.stall.isNotEmpty()) {
                        item(key = "stall_title") {
                            Text(
                                stringResource(R.string.profile_for_sale),
                                style = PondTheme.type.titleLarge,
                                color = PondTheme.colors.textPrimary,
                                modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 24.dp, bottom = 4.dp).testTag("profile_stall_title"),
                            )
                        }
                        items(state.stall, key = { "stall_${it.id}" }) { item ->
                            StallRow(
                                item = item,
                                onClick = { nav.navigate(ItemRoute(item.id)) },
                                modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 12.dp),
                            )
                        }
                    }
                    if (state.works.isEmpty() && state.nextCursor == null) {
                        item(key = "works_empty") {
                            Text(
                                stringResource(R.string.profile_works_empty),
                                style = PondTheme.type.bodySmall,
                                color = PondTheme.colors.textTertiary,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.fillMaxWidth().padding(vertical = 32.dp).testTag("profile_works_empty"),
                            )
                        }
                    } else {
                        worksGrid(state.works, top = 24.dp)
                    }
                    item(key = "footer") {
                        Footer(state.loadingMore, state.moreFailed, onRetry = vm::retryMore)
                    }
                }
            }
        }
        TopBar(
            own = userId == null || state.own,
            scrolled = scrolled,
            moreEnabled = user != null,
            onMenu = { menu = true },
            onMore = { popup = true },
            popup = {
                if (popup && user != null) {
                    ProfileMenuPopup(
                        followed = user.followedByMe,
                        onDismiss = { popup = false },
                        onFollow = {
                            popup = false
                            vm.toggleFollow()
                        },
                        onCopyLink = {
                            popup = false
                            val link = context.getString(R.string.profile_link, user.handle)
                            scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText(link, link))) }
                        },
                        onReport = {
                            popup = false
                            reporting = true
                        },
                    )
                }
            },
        )
      }
        if (aboveTabs) TabBarAbove(nav)
    }
    if (menu) {
        PondBottomSheet(onDismissRequest = { menu = false }, testTag = "me_menu_sheet", contentTop = 32.dp, contentBottom = 32.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                PondMenuRow(
                    icon = painterResource(R.drawable.ic_edit),
                    text = stringResource(R.string.me_edit_profile),
                    onClick = {
                        menu = false
                        editSession++
                        editing = true
                    },
                    testTag = "me_edit_profile",
                )
                PondMenuRow(
                    icon = painterResource(R.drawable.ic_setting),
                    text = stringResource(R.string.me_settings),
                    onClick = {
                        menu = false
                        nav.navigate(SettingsRoute)
                    },
                    testTag = "me_settings",
                )
                PondMenuRow(
                    icon = painterResource(R.drawable.ic_logout),
                    text = stringResource(R.string.me_sign_out),
                    onClick = {
                        menu = false
                        // The session going takes the App back to sign in (ui/PondNavHost.kt).
                        scope.launch { container.store.clear() }
                    },
                    testTag = "me_sign_out",
                    destructive = true,
                    divider = false,
                )
            }
        }
    }
    if (editing) {
        EditProfileSheet(
            session = editSession,
            onDismiss = { editing = false },
            onSaved = {
                editing = false
                vm.edited(it)
            },
        )
    }
    if (state.mutual && user != null) {
        PondDialog(
            title = stringResource(R.string.profile_mutual_title),
            text = stringResource(R.string.profile_mutual_text, user.name),
            confirmText = stringResource(R.string.common_ok),
            onConfirm = vm::dismissMutual,
            onDismissRequest = vm::dismissMutual,
            testTag = "profile_mutual",
            titleTestTag = "profile_mutual_title",
            textTestTag = "profile_mutual_text",
            confirmTestTag = "profile_mutual_ok",
        )
    }
    if (reported) {
        PondDialog(
            title = stringResource(R.string.profile_reported_title),
            text = stringResource(R.string.profile_reported_text),
            confirmText = stringResource(R.string.common_ok),
            onConfirm = { reported = false },
            onDismissRequest = { reported = false },
            testTag = "profile_reported",
            titleTestTag = "profile_reported_title",
            textTestTag = "profile_reported_text",
            confirmTestTag = "profile_reported_ok",
        )
    }
    if (reporting && user != null) {
        PondDialog(
            title = stringResource(R.string.profile_report_title, user.name),
            text = stringResource(R.string.profile_report_text),
            confirmText = stringResource(R.string.profile_report),
            onConfirm = {
                // Pond's server takes no reports: the page only says it was sent.
                reporting = false
                reported = true
            },
            onDismissRequest = { reporting = false },
            testTag = "profile_report",
            titleTestTag = "profile_report_title",
            textTestTag = "profile_report_text",
            confirmTestTag = "profile_report_confirm",
            dismissText = stringResource(R.string.common_cancel),
            dismissTestTag = "profile_report_cancel",
            destructive = true,
        )
    }
}

/**
 * The kit's Profile bar over the page: the camera (a new post, waiting for the composer), the logo
 * labelled with the page's name, and the menu, the Me menu's sheet on one's own page or [onMore]'s
 * Popup on another's ([popup] is drawn under that button).
 */
@Composable
private fun TopBar(
    own: Boolean,
    scrolled: Boolean,
    moreEnabled: Boolean,
    onMenu: () -> Unit,
    onMore: () -> Unit,
    popup: @Composable () -> Unit,
) {
    val colors = PondTheme.colors
    Column {
        PondLogoTopBar(
            logoLabel = stringResource(if (own) R.string.me_title else R.string.profile_title),
            logoTestTag = if (own) "me_title" else "profile_title",
            containerColor = if (scrolled) colors.surface.copy(alpha = 0.95f) else colors.surface,
            start = {
                PondIconButton(
                    icon = painterResource(R.drawable.ic_camera),
                    contentDescription = stringResource(R.string.me_new_post),
                    // The composer is a page still to come.
                    onClick = {},
                    testTag = if (own) "me_new_post" else "profile_new_post",
                )
            },
            end = {
                if (own) {
                    PondIconButton(
                        icon = painterResource(R.drawable.ic_menu),
                        contentDescription = stringResource(R.string.me_menu),
                        onClick = onMenu,
                        testTag = "me_menu",
                    )
                } else {
                    Box {
                        PondIconButton(
                            icon = painterResource(R.drawable.ic_menu),
                            contentDescription = stringResource(R.string.profile_more),
                            onClick = onMore,
                            testTag = "profile_more",
                            enabled = moreEnabled,
                        )
                        popup()
                    }
                }
            },
        )
        if (scrolled) Box(Modifier.fillMaxWidth().height(1.dp).background(colors.surfaceMuted))
    }
}

/** Asks for the next works as the grid's last rows come into sight. */
@Composable
private fun LoadMoreWhenNearEnd(listState: LazyListState, canLoadMore: Boolean, loadMore: () -> Unit) {
    LaunchedEffect(listState, canLoadMore) {
        if (!canLoadMore) return@LaunchedEffect
        snapshotFlow {
            val info = listState.layoutInfo
            val last = info.visibleItemsInfo.lastOrNull()?.index ?: 0
            info.totalItemsCount > 0 && last >= info.totalItemsCount - 3
        }
            .distinctUntilChanged()
            .filter { it }
            .collect { loadMore() }
    }
}

@Composable
private fun Footer(loadingMore: Boolean, moreFailed: Boolean, onRetry: () -> Unit) {
    Box(Modifier.fillMaxWidth().padding(vertical = 24.dp), contentAlignment = Alignment.Center) {
        when {
            loadingMore -> CircularProgressIndicator(
                color = PondTheme.colors.primary,
                trackColor = PondTheme.colors.primaryContainer,
                strokeWidth = 3.dp,
                modifier = Modifier.size(24.dp).testTag("profile_loading_more"),
            )
            moreFailed -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    stringResource(R.string.profile_more_failed),
                    style = PondTheme.type.bodySmall,
                    color = PondTheme.colors.textSecondary,
                    textAlign = TextAlign.Center,
                )
                LinkButton(
                    text = stringResource(R.string.common_retry),
                    onClick = onRetry,
                    testTag = "profile_more_retry",
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
        }
    }
}
