package io.github.e2e_next.pond.ui.feed

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.Conversation
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.Post
import io.github.e2e_next.pond.ui.components.ErrorState
import io.github.e2e_next.pond.ui.components.LoadingState
import io.github.e2e_next.pond.ui.components.PondAvatar
import io.github.e2e_next.pond.ui.components.PondBottomSheet
import io.github.e2e_next.pond.ui.components.PondSearchField
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException

data class ShareState(
    val people: List<Conversation> = emptyList(),
    val loading: Boolean = true,
    val failed: Boolean = false,
    val query: String = "",
    /** The conversations chosen. */
    val chosen: Set<String> = emptySet(),
    val sending: Boolean = false,
    val error: ShareError? = null,
    val sent: Boolean = false,
) {
    val shown: List<Conversation>
        get() = if (query.isBlank()) people else people.filter { it.peer.name.contains(query.trim(), ignoreCase = true) }
}

enum class ShareError { Incomplete, Failed }

/** Sharing a post: the people the user chats with, and a message to each one chosen. */
class ShareViewModel(private val api: PondApi) : ViewModel() {
    private val _state = MutableStateFlow(ShareState())
    val state: StateFlow<ShareState> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        _state.update { it.copy(loading = true, failed = false) }
        viewModelScope.launch {
            try {
                val people = api.conversations()
                _state.update { it.copy(people = people, loading = false) }
            } catch (_: IOException) {
                _state.update { it.copy(loading = false, failed = true) }
            }
        }
    }

    fun onQuery(value: String) = _state.update { it.copy(query = value) }

    fun toggle(conversationId: String) = _state.update {
        val chosen = if (conversationId in it.chosen) it.chosen - conversationId else it.chosen + conversationId
        it.copy(chosen = chosen, error = null)
    }

    fun send(message: String) {
        val s = _state.value
        if (s.sending) return
        if (s.chosen.isEmpty()) {
            _state.update { it.copy(error = ShareError.Incomplete) }
            return
        }
        _state.update { it.copy(sending = true, error = null) }
        viewModelScope.launch {
            try {
                s.chosen.map { id -> async { api.sendMessage(id, message) } }.awaitAll()
                _state.update { it.copy(sending = false, sent = true) }
            } catch (_: IOException) {
                _state.update { it.copy(sending = false, error = ShareError.Failed) }
            }
        }
    }
}

/**
 * The kit's Share sheet (4.7): Share in Heading 4, the search field, the people four to a row (a 56
 * avatar and the name 12 under it in Body/Small, rows 24 apart) and the Share button. Pond's people
 * are those the user chats with; tapping one chooses them (a Primary ring and a tick), and Share
 * sends each a message with the post.
 */
@Composable
fun ShareSheet(post: Post, opening: Int, onDismiss: () -> Unit) {
    val api = appContainer().api
    // A fresh one each time the sheet opens ([opening] counts them), so nobody stays chosen.
    val vm: ShareViewModel = viewModel(key = "share-$opening") { ShareViewModel(api) }
    val state by vm.state.collectAsStateWithLifecycle()
    val colors = PondTheme.colors
    val message = LocalContext.current.resources.getString(R.string.share_message, post.author.name, post.text)
    LaunchedEffect(state.sent) { if (state.sent) onDismiss() }

    PondBottomSheet(
        onDismissRequest = onDismiss,
        testTag = "share_sheet",
        title = stringResource(R.string.share_title),
        titleTestTag = "share_title",
    ) {
        PondSearchField(
            value = state.query,
            onValueChange = vm::onQuery,
            placeholder = stringResource(R.string.share_search),
            testTag = "share_search",
        )
        Spacer(Modifier.height(24.dp))
        when {
            state.loading -> Box(Modifier.fillMaxWidth().height(192.dp)) { LoadingState(testTag = "share_loading") }
            state.failed -> ErrorState(onRetry = vm::load, testTag = "share_error", retryTestTag = "share_retry")
            state.shown.isEmpty() -> Text(
                stringResource(if (state.people.isEmpty()) R.string.share_no_one else R.string.share_none_found),
                style = PondTheme.type.bodySmall,
                color = colors.textTertiary,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(vertical = 16.dp).testTag("share_empty"),
            )
            else -> Column(verticalArrangement = Arrangement.spacedBy(24.dp)) {
                state.shown.chunked(PER_ROW).forEach { row ->
                    // The kit's avatars 29 apart from the content's start, however wide the sheet: each
                    // column is wider than its avatar, so the row starts that much before the content.
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(AVATAR_GAP - (CELL - AVATAR)),
                        modifier = Modifier.offset(x = -(CELL - AVATAR) / 2),
                    ) {
                        row.forEach { person -> Person(person, person.id in state.chosen) { vm.toggle(person.id) } }
                    }
                }
            }
        }
        Spacer(Modifier.height(24.dp))
        PrimaryButton(
            text = stringResource(R.string.share_submit),
            onClick = { vm.send(message) },
            testTag = "share_submit",
            loading = state.sending,
            height = 48.dp,
        )
        state.error?.let { error ->
            Text(
                stringResource(if (error == ShareError.Incomplete) R.string.share_incomplete else R.string.share_failed),
                style = PondTheme.type.bodySmall,
                color = colors.error,
                modifier = Modifier.padding(top = 8.dp, start = 4.dp).testTag("share_error_text"),
            )
        }
    }
}

private const val PER_ROW = 4

/** A person's column: as wide as the kit's 56 avatar and a little more, so that a name has room. */
private val CELL = 72.dp
private val AVATAR = 56.dp

/** The kit's gap between two avatars of a row. */
private val AVATAR_GAP = 29.dp

@Composable
private fun Person(person: Conversation, chosen: Boolean, onToggle: () -> Unit) {
    val colors = PondTheme.colors
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier
            .width(CELL)
            .clip(PondTheme.shapes.control)
            .toggleable(value = chosen, role = Role.Checkbox, onValueChange = { onToggle() })
            .testTag("share_person"),
    ) {
        Box {
            Box(
                Modifier
                    .size(56.dp)
                    .then(if (chosen) Modifier.border(2.dp, colors.primary, PondTheme.shapes.circle).padding(4.dp) else Modifier),
            ) {
                PondAvatar(person.peer.avatar, size = if (chosen) 48.dp else 56.dp)
            }
            if (chosen) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .offset(x = 2.dp, y = 2.dp)
                        .size(20.dp)
                        .border(2.dp, colors.surface, PondTheme.shapes.circle)
                        .background(colors.primary, PondTheme.shapes.circle),
                ) {
                    Icon(painterResource(R.drawable.ic_check), contentDescription = null, tint = colors.onPrimary, modifier = Modifier.size(12.dp))
                }
            }
        }
        Text(
            person.peer.name,
            style = PondTheme.type.textSmall,
            color = colors.textPrimary,
            textAlign = TextAlign.Center,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.fillMaxWidth().testTag("share_person_name"),
        )
    }
}
