package io.github.e2e_next.pond.ui.messages

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.Conversation
import io.github.e2e_next.pond.data.PondApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException

/** The top tabs: every chat, the ones with something unread, and the ones whose last message is theirs. */
enum class MessagesTab { All, Unread, ToReply }

/**
 * The Messages tab: the conversations as the server last gave them ([conversations] is null until the
 * first answer), which top tab is selected and what the search field holds.
 */
data class MessagesState(
    val conversations: List<Conversation>? = null,
    val failed: Boolean = false,
    val tab: MessagesTab = MessagesTab.All,
    val query: String = "",
) {
    /** How many chats [tab] holds, for its count. */
    fun count(tab: MessagesTab): Int = conversations.orEmpty().count { it.isIn(tab) }

    /** What the list shows: the tab's chats whose name has the search in it. */
    val shown: List<Conversation>
        get() = conversations.orEmpty()
            .filter { it.isIn(tab) }
            .filter { query.isBlank() || it.peer.name.contains(query.trim(), ignoreCase = true) }

    private fun Conversation.isIn(tab: MessagesTab): Boolean = when (tab) {
        MessagesTab.All -> true
        MessagesTab.Unread -> unread > 0
        MessagesTab.ToReply -> lastMessage.fromUserId == peer.id
    }
}

class MessagesViewModel(private val api: PondApi) : ViewModel() {
    private val _state = MutableStateFlow(MessagesState())
    val state: StateFlow<MessagesState> = _state.asStateFlow()
    private var loading: Job? = null

    /** Reads the conversations again: when the page shows, and whenever Pond comes back to the front. */
    fun refresh() {
        if (loading?.isActive == true) return
        loading = viewModelScope.launch {
            _state.update { it.copy(failed = false) }
            try {
                val conversations = api.conversations()
                _state.update { it.copy(conversations = conversations) }
            } catch (_: IOException) {
                // With a list already shown, keep it; with none, the page says what went wrong.
                _state.update { it.copy(failed = it.conversations == null) }
            }
        }
    }

    fun select(tab: MessagesTab) = _state.update { it.copy(tab = tab) }

    fun search(query: String) = _state.update { it.copy(query = query) }
}
