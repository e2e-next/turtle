package io.github.e2e_next.pond.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

data class Session(val token: String, val userId: String)

private val Context.pondStore: DataStore<Preferences> by preferencesDataStore(name = "pond")

/**
 * The signed-in session and the App's own flags, in DataStore and not encrypted, so a snapshot of the
 * App's data works on any emulator of the same image.
 */
class SessionStore(context: Context) {
    private val store = context.applicationContext.pondStore

    val session: Flow<Session?> = store.data.map { prefs ->
        val token = prefs[TOKEN]
        val userId = prefs[USER_ID]
        if (token != null && userId != null) Session(token, userId) else null
    }

    val onboardingSeen: Flow<Boolean> = store.data.map { it[ONBOARDING_SEEN] ?: false }

    suspend fun current(): Session? = session.first()

    suspend fun save(session: Session) {
        store.edit {
            it[TOKEN] = session.token
            it[USER_ID] = session.userId
        }
    }

    suspend fun clear() {
        store.edit {
            it.remove(TOKEN)
            it.remove(USER_ID)
        }
    }

    suspend fun markOnboardingSeen() {
        store.edit { it[ONBOARDING_SEEN] = true }
    }

    private companion object {
        val TOKEN = stringPreferencesKey("access_token")
        val USER_ID = stringPreferencesKey("user_id")
        val ONBOARDING_SEEN = booleanPreferencesKey("onboarding_seen")
    }
}
