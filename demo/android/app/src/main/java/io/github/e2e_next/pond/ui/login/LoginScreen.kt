package io.github.e2e_next.pond.ui.login

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.components.PondCodeField
import io.github.e2e_next.pond.ui.components.PondTextField
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * Sign in with a phone number, then the code sent to it. The phone follows the kit's OTP Verification
 * - Phone Number (4:113), its field and button the kit's Sign In (4:107, 33442:7067); the code
 * follows its Verification Code (32:659). The field has the focus and the keyboard up as each step
 * opens, as the kit draws them. Each button is the kit's full Primary from the start, as the kit never
 * draws a faded one: tapped before its field is filled, it says what is missing under the field.
 * ENTER in a field does what its button does. Android's own keyboard stands in for the kit's keypad.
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
        LoginError.Incomplete -> when (state.step) {
            LoginStep.Phone -> stringResource(R.string.login_phone_incomplete)
            LoginStep.Code -> stringResource(R.string.login_code_incomplete)
        }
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
        PondTopBar(title = null, onBack = back, backTestTag = "login_back")
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = PondSpacing.gutter)
                .navigationBarsPadding()
                .imePadding(),
        ) {
            Spacer(Modifier.height(PondSpacing.l))
            when (state.step) {
                LoginStep.Phone -> PhoneStep(state, errorText, vm)
                LoginStep.Code -> CodeStep(state, errorText, vm)
            }
        }
    }
}

@Composable
private fun PhoneStep(state: LoginState, errorText: String?, vm: LoginViewModel) {
    val colors = PondTheme.colors
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    Text(
        stringResource(R.string.login_phone_title),
        style = PondTheme.type.heading2,
        color = colors.textPrimary,
        modifier = Modifier.testTag("login_phone_title"),
    )
    Spacer(Modifier.height(8.dp))
    Text(
        stringResource(R.string.login_phone_subtitle),
        style = PondTheme.type.bodyMedium,
        color = colors.textSecondary,
        modifier = Modifier.testTag("login_phone_subtitle"),
    )
    Spacer(Modifier.height(32.dp))
    PondTextField(
        value = state.phone,
        onValueChange = vm::onPhoneChange,
        placeholder = stringResource(R.string.login_phone_placeholder),
        testTag = "login_phone",
        error = errorText,
        errorTestTag = "login_error",
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Go),
        onEnter = vm::requestCode,
        modifier = Modifier.focusRequester(focus),
        leading = {
            // The kit's country code and the line after it.
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.login_phone_prefix), style = PondTheme.type.titleMedium, color = colors.primaryText)
                Spacer(Modifier.width(16.dp))
                Box(Modifier.size(width = 1.dp, height = 32.dp).background(colors.border))
            }
        },
    )
    Spacer(Modifier.height(37.dp))
    PrimaryButton(
        text = stringResource(R.string.login_get_code),
        onClick = vm::requestCode,
        testTag = "login_get_code",
        loading = state.busy,
    )
}

@Composable
private fun CodeStep(state: LoginState, errorText: String?, vm: LoginViewModel) {
    val colors = PondTheme.colors
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    Text(
        stringResource(R.string.login_code_title),
        style = PondTheme.type.heading3,
        color = colors.textPrimary,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().testTag("login_code_title"),
    )
    Spacer(Modifier.height(12.dp))
    val subtitle = stringResource(R.string.login_code_subtitle)
    Text(
        buildAnnotatedString {
            append(subtitle)
            append(' ')
            withStyle(SpanStyle(fontWeight = PondTheme.type.bodyMediumBold.fontWeight, color = colors.textPrimary)) {
                append(formatPhone(state.phoneDigits))
            }
            append('.')
        },
        style = PondTheme.type.bodyMedium,
        color = colors.textSecondary,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().testTag("login_code_subtitle"),
    )
    Spacer(Modifier.height(32.dp))
    PondCodeField(
        value = state.code,
        onValueChange = vm::onCodeChange,
        length = CODE_LENGTH,
        testTag = "login_code",
        error = errorText != null,
        onEnter = vm::signIn,
        modifier = Modifier.focusRequester(focus),
    )
    if (errorText != null) {
        Text(
            errorText,
            style = PondTheme.type.bodySmall,
            color = colors.error,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("login_error"),
        )
    }
    Spacer(Modifier.height(24.dp))
    Resend(state, vm)
    Spacer(Modifier.height(57.dp))
    PrimaryButton(
        text = stringResource(R.string.login_submit),
        onClick = vm::signIn,
        testTag = "login_submit",
        loading = state.busy,
    )
}

/** "Resend code 00:58" as the kit has it; once the count is out, the words become the link. */
@Composable
private fun Resend(state: LoginState, vm: LoginViewModel) {
    val colors = PondTheme.colors
    val ready = state.resendIn == 0 && !state.busy
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        Row(
            horizontalArrangement = Arrangement.Center,
            modifier = Modifier
                .clip(PondTheme.shapes.small)
                .clickable(enabled = ready, role = Role.Button, onClick = vm::resend)
                .testTag("login_resend"),
        ) {
            val words = stringResource(R.string.login_resend)
            if (state.resendIn > 0) {
                Text(
                    buildAnnotatedString {
                        append(words)
                        append(' ')
                        withStyle(SpanStyle(fontWeight = PondTheme.type.bodyMediumBold.fontWeight, color = colors.primaryText)) {
                            append("%02d:%02d".format(state.resendIn / 60, state.resendIn % 60))
                        }
                    },
                    style = PondTheme.type.bodyMedium,
                    color = colors.textPrimary,
                )
            } else {
                Text(words, style = PondTheme.type.bodyMediumBold, color = if (ready) colors.primaryText else colors.textTertiary)
            }
        }
    }
}

/** 5550101 as 555-0101, the way the seed's numbers are written. */
private fun formatPhone(digits: String): String =
    if (digits.length == 7) "${digits.take(3)}-${digits.drop(3)}" else digits
