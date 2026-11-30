package io.github.e2e_next.pond.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.ApiException
import io.github.e2e_next.pond.data.Me
import io.github.e2e_next.pond.data.NotificationChange
import io.github.e2e_next.pond.data.NotificationSettings
import io.github.e2e_next.pond.data.PondApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException

/** The four notification switches, as `settings.notifications` names them. */
enum class Notification { Likes, Comments, Messages, Orders }

data class SettingsState(
    val me: Me? = null,
    val loading: Boolean = true,
    val error: Boolean = false,
    /** The failed read was answered with an error, not left without an answer. */
    val serverError: Boolean = false,
    /** The switches as shown: a change shows at once and goes back if the server refuses it. */
    val notifications: NotificationSettings? = null,
    /** The last change that failed: the server's text, or null for no answer at all. */
    val notificationError: String? = null,
    val notificationFailed: Boolean = false,
)

/**
 * The signed-in user (GET /me) for the info rows and the switches. A switch sends PUT /me/settings
 * with only its own key, `{notifications: {likes: false}}`, which the server merges.
 */
class SettingsViewModel(private val api: PondApi) : ViewModel() {
    private val _state = MutableStateFlow(SettingsState())
    val state: StateFlow<SettingsState> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        _state.update { it.copy(loading = true, error = false, serverError = false) }
        viewModelScope.launch {
            try {
                val me = api.me()
                _state.update { it.copy(me = me, notifications = me.settings.notifications, loading = false) }
            } catch (e: IOException) {
                _state.update { it.copy(loading = false, error = true, serverError = e is ApiException) }
            }
        }
    }

    fun set(which: Notification, on: Boolean) {
        val before = _state.value.notifications ?: return
        _state.update { it.copy(notifications = before.with(which, on), notificationError = null, notificationFailed = false) }
        viewModelScope.launch {
            val change = when (which) {
                Notification.Likes -> NotificationChange(likes = on)
                Notification.Comments -> NotificationChange(comments = on)
                Notification.Messages -> NotificationChange(messages = on)
                Notification.Orders -> NotificationChange(orders = on)
            }
            try {
                val me = api.updateNotifications(change)
                _state.update { it.copy(me = me, notifications = me.settings.notifications) }
            } catch (e: IOException) {
                _state.update {
                    it.copy(
                        // Only this switch goes back: another changed meanwhile keeps its new place.
                        notifications = it.notifications?.with(which, before.of(which)),
                        notificationError = (e as? ApiException)?.message,
                        notificationFailed = true,
                    )
                }
            }
        }
    }
}

fun NotificationSettings.of(which: Notification): Boolean = when (which) {
    Notification.Likes -> likes
    Notification.Comments -> comments
    Notification.Messages -> messages
    Notification.Orders -> orders
}

private fun NotificationSettings.with(which: Notification, on: Boolean): NotificationSettings = when (which) {
    Notification.Likes -> copy(likes = on)
    Notification.Comments -> copy(comments = on)
    Notification.Messages -> copy(messages = on)
    Notification.Orders -> copy(orders = on)
}
