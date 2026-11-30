package io.github.e2e_next.pond.ui.discover

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
 * page's sides and above the tab bar. Typing in the search swaps the deck for the people it finds,
 * as 5.2 Search lists its Recent people under "Suggested for you"; a row opens their page.
 */
@Composable
fun DiscoverScreen(nav: NavController) {
    val api = appContainer().api
    val vm: DiscoverViewModel = viewModel { DiscoverViewModel(api) }
    val state by vm.state.collectAsStateWithLifecycle()
    var query by rememberSaveable { mutableStateOf("") }
    val colors = PondTheme.colors
    val open = { user: User -> nav.navigate(UserRoute(user.id)) }
    Column(Modifier.fillMaxSize().background(colors.backgroundMuted).statusBarsPadding().screenRoot()) {
        PondSearchField(
            value = query,
            onValueChange = { query = it },
            placeholder = stringResource(R.string.discover_search),
            testTag = "discover_search",
            modifier = Modifier.padding(start = PondSpacing.gutter, end = PondSpacing.gutter, top = 24.dp),
        )
        val deck = state.deck
        val body = Modifier.weight(1f).fillMaxWidth()
        when {
            deck == null && state.failed -> ErrorState(onRetry = vm::load, testTag = "discover_error", retryTestTag = "discover_retry", modifier = body)
            deck == null -> LoadingState(testTag = "discover_loading", modifier = body)
            query.isNotBlank() -> People(deck.map { it.user }, query.trim(), onOpen = open, modifier = body)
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
            else -> DiscoverDeck(deck, onDecide = vm::decide, onOpen = open, modifier = body.padding(PondSpacing.gutter))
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

/** The people the search finds by name or handle, under "Suggested for you"; one line when no one matches. */
@Composable
private fun People(people: List<User>, query: String, onOpen: (User) -> Unit, modifier: Modifier) {
    val colors = PondTheme.colors
    val shown = people.filter { it.name.contains(query, ignoreCase = true) || it.handle.contains(query, ignoreCase = true) }
    LazyColumn(
        contentPadding = PaddingValues(start = PondSpacing.gutter, end = PondSpacing.gutter, top = 24.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = modifier.testTag("discover_people"),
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
