package io.github.e2e_next.pond.ui.discover

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.Recommendation
import io.github.e2e_next.pond.data.RecommendationAction
import io.github.e2e_next.pond.data.User
import java.io.IOException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * [deck] is the cards still to decide on, the top one first (null until GET /recommendations
 * answers); [mutual] the person a like has just made mutual, for the dialog.
 */
data class DiscoverState(
    val deck: List<Recommendation>? = null,
    val failed: Boolean = false,
    val mutual: User? = null,
)

class DiscoverViewModel(private val api: PondApi) : ViewModel() {
    private val _state = MutableStateFlow(DiscoverState())
    val state: StateFlow<DiscoverState> = _state

    init {
        load()
    }

    /** Reads the deck again from the start: the people skipped come back, as the server still suggests them. */
    fun load() {
        _state.update { it.copy(deck = null, failed = false) }
        viewModelScope.launch {
            try {
                val deck = api.recommendations()
                _state.update { it.copy(deck = deck) }
            } catch (_: IOException) {
                _state.update { it.copy(failed = true) }
            }
        }
    }

    /**
     * The card leaves the deck at once; then POST /recommendations/{id}/action. A like the server
     * says is mutual opens the dialog; a call that fails puts the card back on top.
     */
    fun decide(card: Recommendation, action: RecommendationAction) {
        _state.update { s -> s.copy(deck = s.deck?.filterNot { it.user.id == card.user.id }) }
        viewModelScope.launch {
            try {
                val result = api.recommendationAction(card.user.id, action)
                if (result.mutual) _state.update { it.copy(mutual = card.user) }
            } catch (_: IOException) {
                _state.update { s -> s.copy(deck = listOf(card) + s.deck.orEmpty()) }
            }
        }
    }

    fun dismissMutual() {
        _state.update { it.copy(mutual = null) }
    }
}
