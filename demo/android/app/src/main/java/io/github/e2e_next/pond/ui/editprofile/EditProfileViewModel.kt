package io.github.e2e_next.pond.ui.editprofile

import android.content.ContentResolver
import android.graphics.Bitmap
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.ApiException
import io.github.e2e_next.pond.data.Me
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.ProfileChange
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException
import java.time.LocalDate

/** The most interests a profile takes, as the server allows. */
const val MAX_INTERESTS = 5

data class EditProfileState(
    /** The user as GET /me gave them; null until it answers. */
    val me: Me? = null,
    val loading: Boolean = true,
    /** GET /me failed: the server's text, or null for no answer at all. */
    val loadFailed: Boolean = false,
    val loadError: String? = null,
    val name: String = "",
    val bio: String = "",
    val interests: List<String> = emptyList(),
    val birthday: LocalDate? = null,
    val showStall: Boolean = true,
    val photo: ProfilePhoto = ProfilePhoto.Server,
    val nameMissing: Boolean = false,
    /** The camera was refused: the line under the photo says how to allow it. */
    val cameraDenied: Boolean = false,
    val saving: Boolean = false,
    /** Save failed: the server's text, or null for no answer at all. */
    val saveFailed: Boolean = false,
    val saveError: String? = null,
)

/**
 * Edit profile: the form starts from GET /me and what this phone keeps (the photo, the stall's
 * switch); Save sends name, bio, birthday (null once removed) and interests in one PUT /me/profile and
 * keeps the photo and the switch here.
 */
class EditProfileViewModel(private val api: PondApi, private val local: LocalProfile) : ViewModel() {
    private val _state = MutableStateFlow(EditProfileState())
    val state: StateFlow<EditProfileState> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        _state.update { it.copy(loading = true, loadFailed = false, loadError = null) }
        viewModelScope.launch {
            try {
                val me = api.me()
                _state.update {
                    it.copy(
                        me = me,
                        loading = false,
                        name = me.name,
                        bio = me.bio,
                        interests = me.interests,
                        birthday = me.birthday?.let(LocalDate::parse),
                        showStall = local.showStall(me.id),
                        photo = local.photo(me.id),
                    )
                }
            } catch (e: IOException) {
                _state.update { it.copy(loading = false, loadFailed = true, loadError = (e as? ApiException)?.message) }
            }
        }
    }

    fun setName(name: String) = _state.update { it.copy(name = name, nameMissing = false) }
    fun setBio(bio: String) = _state.update { it.copy(bio = bio) }
    fun setBirthday(birthday: LocalDate?) = _state.update { it.copy(birthday = birthday) }
    fun setShowStall(show: Boolean) = _state.update { it.copy(showStall = show) }
    fun removePhoto() = _state.update { it.copy(photo = ProfilePhoto.Removed) }
    fun cameraDenied() = _state.update { it.copy(cameraDenied = true) }

    /** Chooses or lets go of an interest; a sixth is not taken. */
    fun toggleInterest(topic: String) = _state.update {
        when {
            topic in it.interests -> it.copy(interests = it.interests - topic)
            it.interests.size < MAX_INTERESTS -> it.copy(interests = it.interests + topic)
            else -> it
        }
    }

    /** A photo just taken: kept aside until Save. */
    fun photoTaken(bitmap: Bitmap) {
        viewModelScope.launch {
            val file = local.stagedFile()
            withContext(Dispatchers.IO) { file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) } }
            _state.update { it.copy(photo = ProfilePhoto.Local(file), cameraDenied = false) }
        }
    }

    /** A photo chosen in the system's Photo Picker: copied aside until Save. */
    fun photoChosen(resolver: ContentResolver, uri: Uri) {
        viewModelScope.launch {
            val file = local.stagedFile()
            val copied = withContext(Dispatchers.IO) {
                runCatching { resolver.openInputStream(uri)?.use { input -> file.outputStream().use { input.copyTo(it) } } != null }.getOrDefault(false)
            }
            if (copied) _state.update { it.copy(photo = ProfilePhoto.Local(file)) }
        }
    }

    fun save(onSaved: (Me) -> Unit) {
        val current = _state.value
        val me = current.me ?: return
        if (current.saving) return
        if (current.name.isBlank()) {
            _state.update { it.copy(nameMissing = true) }
            return
        }
        _state.update { it.copy(saving = true, saveFailed = false, saveError = null) }
        viewModelScope.launch {
            try {
                val saved = api.replaceProfile(
                    ProfileChange(
                        name = current.name.trim(),
                        bio = current.bio.trim(),
                        birthday = current.birthday?.toString(),
                        interests = current.interests,
                    ),
                )
                withContext(Dispatchers.IO) {
                    local.savePhoto(me.id, current.photo)
                    local.setShowStall(me.id, current.showStall)
                }
                _state.update { it.copy(saving = false) }
                onSaved(saved)
            } catch (e: IOException) {
                _state.update { it.copy(saving = false, saveFailed = true, saveError = (e as? ApiException)?.message) }
            }
        }
    }
}
