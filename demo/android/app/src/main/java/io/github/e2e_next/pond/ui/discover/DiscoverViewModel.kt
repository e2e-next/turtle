package io.github.e2e_next.pond.ui.discover

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.Recommendation
import io.github.e2e_next.pond.data.RecommendationAction
import io.github.e2e_next.pond.data.User
import java.io.IOException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * [deck] is the cards still to decide on, the top one first (null until GET /recommendations
 * answers); [people] everyone GET /recommendations suggested and the user has not liked since, the
 * people skipped too, as the server still suggests them: what the search looks through. [mutual] is
 * the person a like has just made mutual, for the dialog. [actionFailed] is true for [NOTICE_MS]
 * after a like or skip did not go through, while the deck says so.
 */
data class DiscoverState(
    val deck: List<Recommendation>? = null,
    val people: List<User> = emptyList(),
    val failed: Boolean = false,
    val mutual: User? = null,
    val actionFailed: Boolean = false,
)

/** How long the deck says that a like or skip did not go through. */
private const val NOTICE_MS = 4000L

class DiscoverViewModel(private val api: PondApi) : ViewModel() {
    private val _state = MutableStateFlow(DiscoverState())
    val state: StateFlow<DiscoverState> = _state
    private var notice: Job? = null

    init {
        load()
    }

    /** Reads the deck again from the start: the people skipped come back, as the server still suggests them. */
    fun load() {
        _state.update { it.copy(deck = null, failed = false) }
        viewModelScope.launch {
            try {
                val deck = api.recommendations()
                _state.update { it.copy(deck = deck, people = deck.map(Recommendation::user)) }
            } catch (_: IOException) {
                _state.update { it.copy(failed = true) }
            }
        }
    }

    /**
     * The card leaves the deck at once; then POST /recommendations/{id}/action. A like the server
     * says is mutual opens the dialog, and a liked person leaves the search too; a call that fails
     * puts the card back on top and says so.
     */
    fun decide(card: Recommendation, action: RecommendationAction) {
        _state.update { s -> s.copy(deck = s.deck?.filterNot { it.user.id == card.user.id }) }
        viewModelScope.launch {
            try {
                val result = api.recommendationAction(card.user.id, action)
                _state.update { s ->
                    s.copy(
                        people = if (action == RecommendationAction.Like) s.people.filterNot { it.id == card.user.id } else s.people,
                        mutual = if (result.mutual) card.user else s.mutual,
                    )
                }
            } catch (_: IOException) {
                _state.update { s -> s.copy(deck = listOf(card) + s.deck.orEmpty(), actionFailed = true) }
                notice?.cancel()
                notice = viewModelScope.launch {
                    delay(NOTICE_MS)
                    _state.update { it.copy(actionFailed = false) }
                }
            }
        }
    }

    fun dismissMutual() {
        _state.update { it.copy(mutual = null) }
    }
}
