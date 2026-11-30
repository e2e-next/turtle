package io.github.e2e_next.pond.ui.discover

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.User
import io.github.e2e_next.pond.ui.UserRoute
import io.github.e2e_next.pond.ui.components.EmptyState
import io.github.e2e_next.pond.ui.components.ErrorState
import io.github.e2e_next.pond.ui.components.LoadingState
import io.github.e2e_next.pond.ui.components.PondAvatar
import io.github.e2e_next.pond.ui.components.PondDialog
import io.github.e2e_next.pond.ui.components.PondSearchField
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The Discover tab, composed from the kit's 5. Explore and 4.10 Live Memories: Explore's Greyscale/50
 * page and its search field 24 under the status bar, no title; 24 under it the deck of cards to drag
 * (DiscoverDeck), the people the user does not follow yet from GET /recommendations, 24 from the
 * page's sides and above the tab bar. Tapped, the search is 5.2 Search's: a white page, the field
 * shorter with the coral Cancel 24 after it, and under it the people suggested, as 5.2 lists its
 * Recent people, under "Suggested for you"; typing narrows them, a row opens their page. Cancel or
 * the system back leaves the search for the deck.
 */
@Composable
fun DiscoverScreen(nav: NavController) {
    val api = appContainer().api
    val vm: DiscoverViewModel = viewModel { DiscoverViewModel(api) }
    val state by vm.state.collectAsStateWithLifecycle()
    var query by rememberSaveable { mutableStateOf("") }
    var focused by remember { mutableStateOf(false) }
    val searching = focused || query.isNotEmpty()
    val focusManager = LocalFocusManager.current
    val cancel = {
        query = ""
        focusManager.clearFocus()
    }
    BackHandler(enabled = searching, onBack = cancel)
    val colors = PondTheme.colors
    val open = { user: User -> nav.navigate(UserRoute(user.id)) }
    Column(
        Modifier
            .fillMaxSize()
            .background(if (searching) colors.background else colors.backgroundMuted)
            .statusBarsPadding()
            .screenRoot(),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(start = PondSpacing.gutter, end = PondSpacing.gutter, top = 24.dp),
        ) {
            PondSearchField(
                value = query,
                onValueChange = { query = it },
                placeholder = stringResource(R.string.discover_search),
                testTag = "discover_search",
                modifier = Modifier
                    .weight(1f)
                    .onFocusChanged { focused = it.hasFocus }
                    // Only a tap (or a request for it) puts the focus here. Focus that Android hands
                    // to the first field by itself, as it does after a hardware ENTER on the page
                    // before, would open the keyboard on a page the person did not ask to type in.
                    .focusProperties { onEnter = { if (requestedFocusDirection != FocusDirection.Enter) cancelFocusChange() } }
                    .focusGroup(),
            )
            if (searching) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .padding(start = 24.dp)
                        .height(PondSpacing.controlHeightSmall)
                        .clip(PondTheme.shapes.small)
                        .clickable(role = Role.Button, onClick = cancel)
                        .testTag("discover_search_cancel"),
                ) {
                    Text(stringResource(R.string.discover_search_cancel), style = PondTheme.type.bodyMediumMedium, color = colors.error)
                }
            }
        }
        val deck = state.deck
        val body = Modifier.weight(1f).fillMaxWidth()
        when {
            deck == null && state.failed -> ErrorState(onRetry = vm::load, testTag = "discover_error", retryTestTag = "discover_retry", modifier = body)
            deck == null -> LoadingState(testTag = "discover_loading", modifier = body)
            searching -> People(state.people, query.trim(), onOpen = open, modifier = body)
            deck.isEmpty() -> EmptyState(
                icon = painterResource(R.drawable.ic_discovery),
                title = stringResource(R.string.discover_empty_title),
                message = stringResource(R.string.discover_empty_text),
                actionText = stringResource(R.string.discover_empty_again),
                onAction = vm::load,
                actionTestTag = "discover_again",
                testTag = "discover_empty",
                modifier = body,
            )
            else -> DiscoverDeck(deck, onDecide = vm::decide, onOpen = open, actionFailed = state.actionFailed, modifier = body.padding(PondSpacing.gutter))
        }
    }
    state.mutual?.let { user ->
        PondDialog(
            title = stringResource(R.string.discover_mutual_title),
            text = stringResource(R.string.discover_mutual_text, user.name),
            confirmText = stringResource(R.string.discover_more_profile),
            onConfirm = {
                vm.dismissMutual()
                open(user)
            },
            onDismissRequest = vm::dismissMutual,
            dismissText = stringResource(R.string.discover_mutual_later),
            testTag = "discover_mutual",
            titleTestTag = "discover_mutual_title",
            textTestTag = "discover_mutual_text",
            confirmTestTag = "discover_mutual_profile",
            dismissTestTag = "discover_mutual_later",
        )
    }
}

/**
 * The people suggested, under "Suggested for you": all of them while nothing is typed, else those
 * whose name or handle has [query]; one line when no one matches. A tap beside the rows puts the
 * keyboard away and keeps what was typed.
 */
@Composable
private fun People(people: List<User>, query: String, onOpen: (User) -> Unit, modifier: Modifier) {
    val colors = PondTheme.colors
    val focusManager = LocalFocusManager.current
    val shown = people.filter { it.name.contains(query, ignoreCase = true) || it.handle.contains(query, ignoreCase = true) }
    LazyColumn(
        contentPadding = PaddingValues(start = PondSpacing.gutter, end = PondSpacing.gutter, top = 24.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = modifier
            .pointerInput(Unit) { detectTapGestures { focusManager.clearFocus() } }
            .testTag("discover_people"),
    ) {
        item(key = "title") {
            Text(
                stringResource(R.string.discover_suggested),
                style = PondTheme.type.heading4,
                color = colors.textPrimary,
                modifier = Modifier.padding(bottom = 4.dp).testTag("discover_suggested"),
            )
        }
        if (shown.isEmpty()) {
            item(key = "none") {
                Text(
                    stringResource(R.string.discover_no_one),
                    style = PondTheme.type.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.testTag("discover_no_one"),
                )
            }
        }
        items(shown, key = { it.id }) { user ->
            PersonRow(user, onClick = { onOpen(user) })
        }
    }
}

/** 5.2 Search's row: the 32 avatar, 12, the name in Body/medium/regular. */
@Composable
private fun PersonRow(user: User, onClick: () -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .clip(PondTheme.shapes.small)
            .clickable(role = Role.Button, onClick = onClick)
            .testTag("discover_person"),
    ) {
        PondAvatar(imagePath = user.avatar, size = 32.dp)
        Spacer(Modifier.width(12.dp))
        Text(
            user.name,
            style = PondTheme.type.bodyMedium,
            color = PondTheme.colors.textPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.testTag("discover_person_name"),
        )
    }
}
