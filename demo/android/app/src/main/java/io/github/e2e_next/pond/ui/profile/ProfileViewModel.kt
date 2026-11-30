package io.github.e2e_next.pond.ui.profile

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.ApiException
import io.github.e2e_next.pond.data.ItemLite
import io.github.e2e_next.pond.data.Me
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.SessionStore
import io.github.e2e_next.pond.data.User
import io.github.e2e_next.pond.data.Work
import io.github.e2e_next.pond.ui.editprofile.LocalProfile
import io.github.e2e_next.pond.ui.editprofile.ProfilePhoto
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException

data class ProfileState(
    /** The person shown; null until the first answer. */
    val user: User? = null,
    /** Whether it is the signed-in user's own page. */
    val own: Boolean = false,
    val stall: List<ItemLite> = emptyList(),
    /** The user's own photo, kept on this phone when they chose one (an own page only). */
    val photo: ProfilePhoto = ProfilePhoto.Server,
    /** Whether the own page shows its stall: Edit profile's switch. Another's always does. */
    val showStall: Boolean = true,
    val works: List<Work> = emptyList(),
    /** The cursor of the next page of works; null once the last is in. */
    val nextCursor: String? = null,
    val loading: Boolean = true,
    /** The page failed: the server's text, or null for no answer at all. */
    val error: ProfileError? = null,
    val loadingMore: Boolean = false,
    val moreFailed: Boolean = false,
    /** Following just made the two follow each other: the dialog that says so is up. */
    val mutual: Boolean = false,
) {
    val canLoadMore: Boolean get() = user != null && nextCursor != null && !loadingMore && !moreFailed
}

data class ProfileError(val message: String?)

/**
 * A person's page: the user and their stall (GET /users/{id}) and their works fifteen a page (GET
 * /users/{id}/works, the first without a cursor, each next with the last page's), and following
 * them (POST /users/{id}/follow), which changes the button at once and then takes the server's
 * answer. [userId] null is the signed-in user's own page.
 */
class ProfileViewModel(
    private val api: PondApi,
    private val store: SessionStore,
    private val local: LocalProfile,
    private val userId: String?,
) : ViewModel() {
    private val _state = MutableStateFlow(ProfileState())
    val state: StateFlow<ProfileState> = _state.asStateFlow()
    private var id: String? = null

    init {
        load()
    }

    fun load() {
        _state.update { it.copy(loading = it.user == null, error = null, moreFailed = false) }
        viewModelScope.launch {
            try {
                val me = store.current()?.userId
                val target = userId ?: me ?: return@launch
                id = target
                val page = async { api.user(target) }
                val works = async { api.works(target) }
                val user = page.await()
                val first = works.await()
                val own = target == me
                _state.update {
                    it.copy(
                        user = user.user,
                        own = own,
                        stall = user.stall,
                        photo = if (own) local.photo(target) else ProfilePhoto.Server,
                        showStall = !own || local.showStall(target),
                        works = first.items,
                        nextCursor = first.nextCursor,
                        loading = false,
                    )
                }
            } catch (e: IOException) {
                _state.update { it.copy(loading = false, error = ProfileError((e as? ApiException)?.message)) }
            }
        }
    }

    /** The next fifteen works, as the grid nears its end. */
    fun loadMore() {
        val target = id ?: return
        val current = _state.value
        if (!current.canLoadMore) return
        _state.update { it.copy(loadingMore = true) }
        viewModelScope.launch {
            try {
                val page = api.works(target, current.nextCursor)
                _state.update { it.copy(works = it.works + page.items, nextCursor = page.nextCursor, loadingMore = false) }
            } catch (_: IOException) {
                _state.update { it.copy(loadingMore = false, moreFailed = true) }
            }
        }
    }

    fun retryMore() {
        _state.update { it.copy(moreFailed = false) }
        loadMore()
    }

    /** Follows or unfollows at once; the server's answer then sets the button and the count. */
    fun toggleFollow() {
        val user = _state.value.user ?: return
        val follow = !user.followedByMe
        _state.update { it.copy(user = user.copy(followedByMe = follow)) }
        viewModelScope.launch {
            try {
                val result = api.follow(user.id, follow)
                _state.update {
                    it.copy(
                        user = it.user?.copy(followedByMe = result.followedByMe, followsMe = result.followsMe, followers = result.followers),
                        mutual = follow && result.followedByMe && result.followsMe,
                    )
                }
            } catch (_: IOException) {
                _state.update { it.copy(user = it.user?.copy(followedByMe = user.followedByMe)) }
            }
        }
    }

    fun dismissMutual() = _state.update { it.copy(mutual = false) }

    /** Edit profile saved: its answer, and what it keeps on this phone. */
    fun edited(me: Me) {
        _state.update {
            it.copy(
                user = it.user?.copy(name = me.name, bio = me.bio, interests = me.interests),
                photo = local.photo(me.id),
                showStall = local.showStall(me.id),
            )
        }
    }
}
