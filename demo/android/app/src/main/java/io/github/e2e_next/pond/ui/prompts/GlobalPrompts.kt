package io.github.e2e_next.pond.ui.prompts

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.core.content.ContextCompat
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavController
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.Prompts
import io.github.e2e_next.pond.ui.MarketRoute
import io.github.e2e_next.pond.ui.components.PondBottomSheet
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.SecondaryButton
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException

/**
 * Sign-in tells the tabs it just happened (ui/PondNavHost.kt), so the first arrival at the tabs
 * after it asks for the notification permission, and a cold start already signed in does not.
 */
object SignIn {
    @Volatile private var pending = false

    fun happened() {
        pending = true
    }

    /** Whether a sign-in came since the last call. */
    fun consume(): Boolean = pending.also { pending = false }
}

data class PromptsState(
    val prompts: Prompts? = null,
    /** Android's notification permission prompt is up, or about to be: the others wait for it. */
    val askingPermission: Boolean = false,
    val rateUsClosed: Boolean = false,
    val promoClosed: Boolean = false,
)

/**
 * What GET /prompts asks for, read once each time the tabs come after sign-in or a cold start: this
 * lives as long as the tabs' page, so going to a page above them and back reads nothing again.
 */
class PromptsViewModel(private val api: PondApi, askPermission: Boolean) : ViewModel() {
    private val _state = MutableStateFlow(PromptsState(askingPermission = askPermission))
    val state: StateFlow<PromptsState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            try {
                val prompts = api.prompts()
                _state.update { it.copy(prompts = prompts) }
            } catch (_: IOException) {
                // No prompt this time.
            }
        }
    }

    fun permissionAnswered() = _state.update { it.copy(askingPermission = false) }
    fun closeRateUs() = _state.update { it.copy(rateUsClosed = true) }
    fun closePromo() = _state.update { it.copy(promoClosed = true) }
}

/**
 * The prompts that can come over the tabs, one at a time: Android's notification permission
 * (Android 13 and up, on the first arrival at the tabs after signing in), then the rate-us sheet
 * when the server's `rate_us` is true, then the promotion sheet when it sends a `promo`.
 */
@Composable
fun GlobalPrompts(nav: NavController) {
    val container = appContainer()
    val context = LocalContext.current
    val vm: PromptsViewModel = viewModel {
        val ask = SignIn.consume() &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        PromptsViewModel(container.api, ask)
    }
    val state by vm.state.collectAsStateWithLifecycle()

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { vm.permissionAnswered() }
    LaunchedEffect(state.askingPermission) {
        if (state.askingPermission && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            permission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    val prompts = state.prompts ?: return
    if (state.askingPermission) return
    if (prompts.rateUs && !state.rateUsClosed) {
        // The kit's overlays are its floating sheets: 4.7 Share's title in Heading 4, the text in
        // Body/medium 16 under it, and the two buttons 48 high side by side 24 under that, the
        // second as the kit's (1.1 Onboarding's Greyscale/50 with Primary text).
        PondBottomSheet(
            onDismissRequest = vm::closeRateUs,
            testTag = "rate_us_dialog",
            title = stringResource(R.string.prompts_rate_title),
            titleTestTag = "rate_us_title",
        ) {
            Text(
                stringResource(R.string.prompts_rate_text),
                style = PondTheme.type.bodyMedium,
                color = PondTheme.colors.textSecondary,
                modifier = Modifier.testTag("rate_us_text"),
            )
            Spacer(Modifier.height(PondSpacing.xl))
            Row(horizontalArrangement = Arrangement.spacedBy(PondSpacing.m), modifier = Modifier.fillMaxWidth()) {
                SecondaryButton(
                    text = stringResource(R.string.prompts_rate_later),
                    onClick = vm::closeRateUs,
                    testTag = "rate_us_later",
                    height = PondSpacing.controlHeightSmall,
                    modifier = Modifier.weight(1f),
                )
                PrimaryButton(
                    text = stringResource(R.string.prompts_rate_confirm),
                    // Pond is in no store yet, so rating it only closes the sheet.
                    onClick = vm::closeRateUs,
                    testTag = "rate_us_confirm",
                    height = PondSpacing.controlHeightSmall,
                    modifier = Modifier.weight(1f),
                )
            }
        }
        return
    }
    val promo = prompts.promo
    if (promo != null && !state.promoClosed) {
        // 4.7 Share's sheet: the title in Heading 4, the photo, and the Primary button 48 high at the foot.
        PondBottomSheet(
            onDismissRequest = vm::closePromo,
            testTag = "promo_sheet",
            title = promo.title,
            titleTestTag = "promo_title",
        ) {
            AsyncImage(
                model = container.api.imageUrl(promo.image),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(PROMO_ASPECT)
                    .clip(PondTheme.shapes.image)
                    .testTag("promo_image"),
            )
            Spacer(Modifier.height(PondSpacing.xl))
            PrimaryButton(
                text = stringResource(R.string.prompts_promo_open),
                onClick = {
                    vm.closePromo()
                    nav.navigate(MarketRoute)
                },
                testTag = "promo_open",
                height = PondSpacing.controlHeightSmall,
            )
        }
    }
}

/** The photo at 327 by 200, the sheet's width between its 24 margins. */
private const val PROMO_ASPECT = 327f / 200f

