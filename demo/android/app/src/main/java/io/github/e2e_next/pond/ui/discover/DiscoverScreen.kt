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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.User
import io.github.e2e_next.pond.ui.UserRoute
import io.github.e2e_next.pond.ui.components.ErrorState
import io.github.e2e_next.pond.ui.components.LoadingState
import io.github.e2e_next.pond.ui.components.PondAvatar
import io.github.e2e_next.pond.ui.components.PondSearchField
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import java.io.IOException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * The Discover tab, on the kit's Explore: Greyscale/50 behind, no title, the search field 24 under
 * the status bar. Under it, as 5.2 Search lists its Recent people, "Suggested for you" in Heading 4
 * and the people the user does not follow yet (GET /recommendations), each a 32 avatar and the name
 * in Body/medium/regular, 12 apart; a row opens the person's page (UserRoute). The search narrows
 * them by name or handle. The cards to swipe are a page still to come.
 */
@Composable
fun DiscoverScreen(nav: NavController) {
    val api = appContainer().api
    val vm: DiscoverViewModel = viewModel { DiscoverViewModel(api) }
    val state by vm.state.collectAsStateWithLifecycle()
    var query by rememberSaveable { mutableStateOf("") }
    val colors = PondTheme.colors
    Column(Modifier.fillMaxSize().background(colors.backgroundMuted).statusBarsPadding().screenRoot()) {
        PondSearchField(
            value = query,
            onValueChange = { query = it },
            placeholder = stringResource(R.string.discover_search),
            testTag = "discover_search",
            modifier = Modifier.padding(start = PondSpacing.gutter, end = PondSpacing.gutter, top = 24.dp),
        )
        val people = state.people
        when {
            people == null && state.failed -> ErrorState(onRetry = vm::load, testTag = "discover_error", retryTestTag = "discover_retry", modifier = Modifier.weight(1f))
            people == null -> LoadingState(testTag = "discover_loading", modifier = Modifier.weight(1f))
            else -> {
                val q = query.trim()
                val shown = if (q.isEmpty()) people else people.filter { it.name.contains(q, ignoreCase = true) || it.handle.contains(q, ignoreCase = true) }
                LazyColumn(
                    contentPadding = PaddingValues(start = PondSpacing.gutter, end = PondSpacing.gutter, top = 24.dp, bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.weight(1f).fillMaxWidth().testTag("discover_people"),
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
                        PersonRow(user, onClick = { nav.navigate(UserRoute(user.id)) })
                    }
                }
            }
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

data class DiscoverState(val people: List<User>? = null, val failed: Boolean = false)

class DiscoverViewModel(private val api: PondApi) : ViewModel() {
    private val _state = MutableStateFlow(DiscoverState())
    val state: StateFlow<DiscoverState> = _state

    init {
        load()
    }

    fun load() {
        _state.value = _state.value.copy(failed = false)
        viewModelScope.launch {
            _state.value = try {
                DiscoverState(people = api.recommendations().map { it.user })
            } catch (_: IOException) {
                _state.value.copy(failed = true)
            }
        }
    }
}
