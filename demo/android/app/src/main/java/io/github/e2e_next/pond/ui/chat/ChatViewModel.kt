package io.github.e2e_next.pond.ui.chat

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.Message
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.SessionStore
import kotlinx.coroutines.Job
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import java.io.IOException

/**
 * A chat: its messages oldest first ([messages] is null until the first answer), who "I" am, and the
 * message being sent. [unsent] is a text that did not go, given back to the input once.
 */
data class ChatState(
    val messages: List<Message>? = null,
    val me: String? = null,
    val failed: Boolean = false,
    val sending: Boolean = false,
    val unsent: String? = null,
)

/** How often an open chat asks for new messages. */
private const val POLL_MILLIS = 2_000L

/**
 * How long one read may take before the chat says it cannot reach Pond and asks again: offline, a
 * request can hang for the client's whole timeout, and the chat would show only its spinner till then.
 */
private const val READ_LIMIT_MILLIS = 4_000L

class ChatViewModel(
    private val api: PondApi,
    private val store: SessionStore,
    private val conversationId: String,
) : ViewModel() {
    private val _state = MutableStateFlow(ChatState())
    val state: StateFlow<ChatState> = _state.asStateFlow()
    private var polling: Job? = null

    init {
        viewModelScope.launch {
            _state.update { it.copy(me = store.current()?.userId) }
        }
    }

    /**
     * While the chat is open and in front: reads all of it once (which marks it read), then every 2 s
     * only what came after the last message, `GET /conversations/{id}/messages?after=`.
     */
    fun startPolling() {
        if (polling?.isActive == true) return
        polling = viewModelScope.launch {
            while (isActive) {
                try {
                    val last = _state.value.messages?.lastOrNull()?.id
                    if (_state.value.messages == null || last == null) {
                        val all = withTimeout(READ_LIMIT_MILLIS) { api.messages(conversationId) }
                        _state.update { it.copy(messages = all, failed = false) }
                    } else {
                        val newer = withTimeout(READ_LIMIT_MILLIS) { api.messages(conversationId, after = last) }
                        if (newer.isNotEmpty()) _state.update { it.copy(messages = merge(it.messages, newer)) }
                    }
                } catch (_: IOException) {
                    _state.update { it.copy(failed = it.messages == null) }
                } catch (_: TimeoutCancellationException) {
                    _state.update { it.copy(failed = it.messages == null) }
                }
                delay(POLL_MILLIS)
            }
        }
    }

    fun stopPolling() {
        polling?.cancel()
        polling = null
    }

    /** `POST /conversations/{id}/messages`; the message joins the list as the server answers it. */
    fun send(text: String) {
        if (text.isBlank() || _state.value.sending) return
        _state.update { it.copy(sending = true, unsent = null) }
        viewModelScope.launch {
            try {
                val sent = api.sendMessage(conversationId, text.trim())
                _state.update { it.copy(messages = merge(it.messages, listOf(sent)), sending = false) }
            } catch (_: IOException) {
                _state.update { it.copy(sending = false, unsent = text) }
            }
        }
    }

    fun unsentShown() = _state.update { it.copy(unsent = null) }

    /** Adds [newer] after [old], once each: a poll and a send can both bring the same message. */
    private fun merge(old: List<Message>?, newer: List<Message>): List<Message> {
        val list = old.orEmpty()
        val known = list.mapTo(HashSet()) { it.id }
        return list + newer.filter { it.id !in known }
    }
}
