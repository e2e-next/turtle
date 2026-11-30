package io.github.e2e_next.pond.ui.login

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.components.LinkButton
import io.github.e2e_next.pond.ui.components.PondTextField
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.PondWordmark
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * Sign in with a phone number, then the code sent to it. Follows the kit's Sign In (4:107), OTP phone
 * (4:113) and Verification code (32:659). Each button stays disabled until its field is filled, and
 * ENTER in a field does what its button does.
 */
@Composable
fun LoginScreen(onBack: (() -> Unit)?, onSignedIn: () -> Unit) {
    val container = appContainer()
    val vm: LoginViewModel = viewModel { LoginViewModel(container.api, container.store) }
    val state by vm.state.collectAsStateWithLifecycle()

    LaunchedEffect(state.signedIn) { if (state.signedIn) onSignedIn() }
    BackHandler(enabled = state.step == LoginStep.Code) { vm.backToPhone() }

    val back: (() -> Unit)? = if (state.step == LoginStep.Code) vm::backToPhone else onBack
    val errorText = when (val e = state.error) {
        is LoginError.Server -> e.message
        LoginError.Network -> stringResource(R.string.common_error_network)
        null -> null
    }

    val focusManager = LocalFocusManager.current
    Column(
        Modifier
            .fillMaxSize()
            .background(PondTheme.colors.background)
            // A tap on the page outside the field puts the keyboard away.
            .pointerInput(Unit) { detectTapGestures { focusManager.clearFocus() } }
            .screenRoot(),
    ) {
        if (back != null) {
            PondTopBar(title = null, onBack = back, backTestTag = "login_back")
        } else {
            Spacer(Modifier.statusBarsPadding().height(PondSpacing.topBarHeight))
        }
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = PondSpacing.gutter)
                .navigationBarsPadding()
                .imePadding(),
        ) {
            Spacer(Modifier.height(PondSpacing.xl))
            when (state.step) {
                LoginStep.Phone -> PhoneStep(state, errorText, vm)
                LoginStep.Code -> CodeStep(state, errorText, vm)
            }
        }
    }
}

@Composable
private fun PhoneStep(state: LoginState, errorText: String?, vm: LoginViewModel) {
    PondWordmark(testTag = "login_logo")
    Spacer(Modifier.height(PondSpacing.s))
    Text(
        stringResource(R.string.login_subtitle),
        style = PondTheme.type.bodyMedium,
        color = PondTheme.colors.textSecondary,
        modifier = Modifier.testTag("login_subtitle"),
    )
    Spacer(Modifier.height(28.dp))
    PondTextField(
        value = state.phone,
        onValueChange = vm::onPhoneChange,
        placeholder = stringResource(R.string.login_phone_placeholder),
        testTag = "login_phone",
        error = errorText,
        errorTestTag = "login_error",
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Go),
        onEnter = vm::requestCode,
    )
    Spacer(Modifier.height(PondSpacing.xl))
    PrimaryButton(
        text = stringResource(R.string.login_get_code),
        onClick = vm::requestCode,
        testTag = "login_get_code",
        enabled = state.canRequestCode || state.busy,
        loading = state.busy,
    )
    Spacer(Modifier.height(PondSpacing.xl))
    Text(
        stringResource(R.string.login_phone_hint),
        style = PondTheme.type.bodySmall,
        color = PondTheme.colors.textTertiary,
        modifier = Modifier.fillMaxWidth().testTag("login_phone_hint"),
    )
}

@Composable
private fun CodeStep(state: LoginState, errorText: String?, vm: LoginViewModel) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    Text(
        stringResource(R.string.login_code_title),
        style = PondTheme.type.heading2,
        color = PondTheme.colors.textPrimary,
        modifier = Modifier.testTag("login_code_title"),
    )
    Spacer(Modifier.height(PondSpacing.s))
    Text(
        stringResource(R.string.login_code_subtitle, formatPhone(state.phoneDigits)),
        style = PondTheme.type.bodyMedium,
        color = PondTheme.colors.textSecondary,
        modifier = Modifier.testTag("login_code_subtitle"),
    )
    Spacer(Modifier.height(28.dp))
    PondTextField(
        value = state.code,
        onValueChange = vm::onCodeChange,
        placeholder = stringResource(R.string.login_code_placeholder),
        testTag = "login_code",
        error = errorText,
        errorTestTag = "login_error",
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
        onEnter = vm::signIn,
        modifier = Modifier.focusRequester(focus),
    )
    Spacer(Modifier.height(PondSpacing.xl))
    PrimaryButton(
        text = stringResource(R.string.login_submit),
        onClick = vm::signIn,
        testTag = "login_submit",
        enabled = state.canSignIn || state.busy,
        loading = state.busy,
    )
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
        modifier = Modifier.fillMaxWidth().padding(top = PondSpacing.l),
    ) {
        Text(
            stringResource(R.string.login_no_code),
            style = PondTheme.type.bodyMedium,
            color = PondTheme.colors.textSecondary,
        )
        LinkButton(
            text = stringResource(R.string.login_resend),
            onClick = vm::resend,
            testTag = "login_resend",
            enabled = !state.busy,
        )
    }
}

/** 5550101 as 555-0101, the way the seed's numbers are written. */
private fun formatPhone(digits: String): String =
    if (digits.length == 7) "${digits.take(3)}-${digits.drop(3)}" else digits
