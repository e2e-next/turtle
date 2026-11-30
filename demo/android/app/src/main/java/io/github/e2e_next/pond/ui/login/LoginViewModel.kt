package io.github.e2e_next.pond.ui.login

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.ApiException
import io.github.e2e_next.pond.data.NetworkException
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.Session
import io.github.e2e_next.pond.data.SessionStore
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class LoginStep { Phone, Code }

/**
 * What went wrong: the server's own text (already in the App's language), no answer at all, or the
 * button tapped before its field was filled.
 */
sealed interface LoginError {
    data class Server(val message: String) : LoginError
    data object Network : LoginError
    data object Incomplete : LoginError
}

data class LoginState(
    val step: LoginStep = LoginStep.Phone,
    val phone: String = "",
    val code: String = "",
    val busy: Boolean = false,
    val error: LoginError? = null,
    val signedIn: Boolean = false,
    /** Seconds until the code can be sent again; 0 when it can. */
    val resendIn: Int = 0,
) {
    val phoneDigits: String get() = phone.filter(Char::isDigit)
    val canRequestCode: Boolean get() = phoneDigits.length >= PHONE_MIN_DIGITS && !busy
    val canSignIn: Boolean get() = code.length == CODE_LENGTH && !busy
}

const val PHONE_MIN_DIGITS = 7
const val CODE_LENGTH = 6

/** A code can be sent again this long after the last one, as the kit's "Resend code 00:58" counts down. */
const val RESEND_SECONDS = 60

class LoginViewModel(private val api: PondApi, private val store: SessionStore) : ViewModel() {
    private val _state = MutableStateFlow(LoginState())
    val state: StateFlow<LoginState> = _state.asStateFlow()
    private var countdown: Job? = null

    fun onPhoneChange(value: String) = _state.update {
        it.copy(phone = value.filter { c -> c.isDigit() || c == '-' || c == ' ' }.take(16), error = null)
    }

    fun onCodeChange(value: String) = _state.update {
        it.copy(code = value.filter(Char::isDigit).take(CODE_LENGTH), error = null)
    }

    fun requestCode() {
        val s = _state.value
        if (s.busy) return
        if (!s.canRequestCode) {
            _state.update { it.copy(error = LoginError.Incomplete) }
            return
        }
        run {
            api.requestCode(s.phoneDigits)
            _state.update { it.copy(step = LoginStep.Code, code = "") }
            startCountdown()
        }
    }

    fun signIn() {
        val s = _state.value
        if (s.busy) return
        if (!s.canSignIn) {
            _state.update { it.copy(error = LoginError.Incomplete) }
            return
        }
        run {
            val result = api.login(s.phoneDigits, s.code)
            store.save(Session(result.accessToken, result.user.id))
            _state.update { it.copy(signedIn = true) }
        }
    }

    fun resend() {
        val s = _state.value
        if (s.busy || s.resendIn > 0) return
        run {
            api.requestCode(s.phoneDigits)
            startCountdown()
        }
    }

    /** Back from the code to the phone number. */
    fun backToPhone() {
        countdown?.cancel()
        _state.update { it.copy(step = LoginStep.Phone, code = "", error = null, resendIn = 0) }
    }

    private fun startCountdown() {
        countdown?.cancel()
        countdown = viewModelScope.launch {
            for (left in RESEND_SECONDS downTo 0) {
                _state.update { it.copy(resendIn = left) }
                if (left > 0) delay(1_000)
            }
        }
    }

    private fun run(block: suspend () -> Unit) {
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            val error = try {
                block()
                null
            } catch (e: ApiException) {
                LoginError.Server(e.message ?: e.code)
            } catch (_: NetworkException) {
                LoginError.Network
            }
            _state.update { it.copy(busy = false, error = error) }
        }
    }
}
