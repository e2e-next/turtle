package io.github.e2e_next.pond.ui.settings

import android.content.ActivityNotFoundException
import android.content.Intent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavController
import io.github.e2e_next.pond.BuildConfig
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.Me
import io.github.e2e_next.pond.data.NotificationSettings
import io.github.e2e_next.pond.ui.components.PageErrorState
import io.github.e2e_next.pond.ui.components.PondAvatar
import io.github.e2e_next.pond.ui.components.PondMenuRow
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.format.FormatStyle

/**
 * Settings, composed from the kit's 7.4 Edit Profile and 7.3 Profile - More on a white page under
 * the top bar with back: 7.4's photo (78) with the name and handle as 7. Profile sets them, its line,
 * then its label and value rows, the first group bare and "Private information" in Title/Large over
 * the second; the notification switches, the Developer actions (debug builds only), About and Sign
 * out as 7.3's menu rows, 20 icons and Body/Large text over the Greyscale/100 line, Sign out last in
 * coral. Groups go 32 apart, as 7.4's.
 */
@Composable
fun SettingsScreen(nav: NavController) {
    val container = appContainer()
    val vm: SettingsViewModel = viewModel { SettingsViewModel(container.api) }
    val state by vm.state.collectAsStateWithLifecycle()
    val colors = PondTheme.colors
    Column(Modifier.fillMaxSize().background(colors.background).screenRoot()) {
        PondTopBar(
            title = stringResource(R.string.settings_title),
            titleTestTag = "settings_title",
            onBack = { nav.popBackStack() },
            backTestTag = "settings_back",
        )
        val me = state.me
        val notifications = state.notifications
        when {
            me == null && state.loading -> LoadingRows()
            me == null || notifications == null -> PageErrorState(onRetry = vm::load, testTag = "settings_error", retryTestTag = "settings_retry")
            else -> SettingsContent(me, notifications, state, vm)
        }
    }
}

@Composable
private fun SettingsContent(me: Me, notifications: NotificationSettings, state: SettingsState, vm: SettingsViewModel) {
    val store = appContainer().store
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    Column(
        verticalArrangement = Arrangement.spacedBy(PondSpacing.xxl),
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(start = PondSpacing.gutter, end = PondSpacing.gutter, top = PondSpacing.l, bottom = PondSpacing.xxl),
    ) {
        // 7.4's Profile: the photo, the line and the first rows, 24 apart.
        Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.xl)) {
            Header(me)
            Box(Modifier.fillMaxWidth().height(1.dp).background(PondTheme.colors.divider))
            InfoGroup(testTag = "settings_profile") {
                InfoRow(
                    label = stringResource(R.string.settings_name),
                    value = me.name,
                    testTag = "settings_name",
                    labelTestTag = "settings_name_label",
                    valueTestTag = "settings_name_value",
                )
                InfoRow(
                    label = stringResource(R.string.settings_handle),
                    value = me.handle,
                    testTag = "settings_handle",
                    labelTestTag = "settings_handle_label",
                    valueTestTag = "settings_handle_value",
                )
                InfoRow(
                    label = stringResource(R.string.settings_bio),
                    value = me.bio,
                    testTag = "settings_bio",
                    labelTestTag = "settings_bio_label",
                    valueTestTag = "settings_bio_value",
                )
            }
        }
        Section(stringResource(R.string.settings_private), titleTestTag = "settings_private_title") {
            InfoGroup(testTag = "settings_private") {
                InfoRow(
                    label = stringResource(R.string.settings_phone),
                    value = phone(me.phone),
                    testTag = "settings_phone",
                    labelTestTag = "settings_phone_label",
                    valueTestTag = "settings_phone_value",
                )
                InfoRow(
                    label = stringResource(R.string.settings_birthday),
                    value = birthday(me.birthday),
                    testTag = "settings_birthday",
                    labelTestTag = "settings_birthday_label",
                    valueTestTag = "settings_birthday_value",
                )
            }
        }
        Section(stringResource(R.string.settings_notifications), titleTestTag = "settings_notifications_title") {
            MenuColumn {
                SwitchRow(
                    icon = painterResource(R.drawable.ic_heart),
                    text = stringResource(R.string.settings_notify_likes),
                    checked = notifications.likes,
                    onCheckedChange = { vm.set(Notification.Likes, it) },
                    testTag = "settings_notify_likes",
                )
                SwitchRow(
                    icon = painterResource(R.drawable.ic_chat),
                    text = stringResource(R.string.settings_notify_comments),
                    checked = notifications.comments,
                    onCheckedChange = { vm.set(Notification.Comments, it) },
                    testTag = "settings_notify_comments",
                )
                SwitchRow(
                    icon = painterResource(R.drawable.ic_message),
                    text = stringResource(R.string.settings_notify_messages),
                    checked = notifications.messages,
                    onCheckedChange = { vm.set(Notification.Messages, it) },
                    testTag = "settings_notify_messages",
                )
                SwitchRow(
                    icon = painterResource(R.drawable.ic_bag),
                    text = stringResource(R.string.settings_notify_orders),
                    checked = notifications.orders,
                    onCheckedChange = { vm.set(Notification.Orders, it) },
                    testTag = "settings_notify_orders",
                    divider = false,
                )
                if (state.notificationFailed) {
                    Text(
                        state.notificationError ?: stringResource(R.string.settings_notify_error),
                        style = PondTheme.type.bodySmall,
                        color = PondTheme.colors.error,
                        modifier = Modifier.testTag("settings_notify_error"),
                    )
                }
            }
        }
        // Only a debug build has it: R8 drops it from any other.
        if (BuildConfig.DEBUG) {
            Section(stringResource(R.string.settings_developer), titleTestTag = "settings_developer_title") {
                MenuColumn(Modifier.testTag("settings_developer")) {
                    PondMenuRow(
                        icon = painterResource(R.drawable.ic_danger),
                        text = stringResource(R.string.settings_dev_crash),
                        onClick = { throw IllegalStateException("Crashed on purpose from Settings > Developer") },
                        testTag = "settings_dev_crash",
                    )
                    PondMenuRow(
                        icon = painterResource(R.drawable.ic_time_circle),
                        text = stringResource(R.string.settings_dev_freeze),
                        // The main thread blocked: Android says Pond isn't responding after 5 s of input.
                        onClick = { Thread.sleep(FREEZE_MILLIS) },
                        testTag = "settings_dev_freeze",
                    )
                    PondMenuRow(
                        icon = painterResource(R.drawable.ic_arrow_up_square),
                        text = stringResource(R.string.settings_dev_browser),
                        onClick = {
                            try {
                                context.startActivity(Intent(Intent.ACTION_VIEW, BROWSER_URL.toUri()))
                            } catch (_: ActivityNotFoundException) {
                                // No browser on the device: nothing to open.
                            }
                        },
                        testTag = "settings_dev_browser",
                        divider = false,
                    )
                }
            }
        }
        MenuColumn {
            AboutRow()
            PondMenuRow(
                icon = painterResource(R.drawable.ic_logout),
                text = stringResource(R.string.settings_sign_out),
                // The session going takes the App back to sign in (ui/PondNavHost.kt).
                onClick = { scope.launch { store.clear() } },
                testTag = "settings_sign_out",
                destructive = true,
                divider = false,
            )
        }
    }
}

/** 7.4's photo, 78, and under it, 16 down, the name and handle as 7. Profile sets them, 8 apart. */
@Composable
private fun Header(me: Me) {
    val colors = PondTheme.colors
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(PondSpacing.l),
        modifier = Modifier.fillMaxWidth(),
    ) {
        PondAvatar(me.avatar, size = 78.dp, testTag = "settings_avatar", contentDescription = stringResource(R.string.settings_avatar))
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(PondSpacing.s)) {
            Text(
                me.name,
                style = PondTheme.type.titleLarge,
                color = colors.textPrimary,
                textAlign = TextAlign.Center,
                modifier = Modifier.testTag("settings_header_name"),
            )
            Text(
                "@${me.handle}",
                style = PondTheme.type.textSmall,
                color = colors.textSecondary,
                textAlign = TextAlign.Center,
                modifier = Modifier.testTag("settings_header_handle"),
            )
        }
    }
}

/** 7.4's "Private Information": its name in Title/Large, the rows 24 under it. */
@Composable
private fun Section(title: String, titleTestTag: String, content: @Composable ColumnScope.() -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.xl)) {
        Text(title, style = PondTheme.type.titleLarge, color = PondTheme.colors.textPrimary, modifier = Modifier.testTag(titleTestTag))
        content()
    }
}

/** 7.4's rows, 12 apart. */
@Composable
private fun InfoGroup(testTag: String, content: @Composable ColumnScope.() -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.m), modifier = Modifier.fillMaxWidth().testTag(testTag), content = content)
}

/**
 * 7.4's label and value: Body/Large (Inter 14/24), the label in Greyscale/500, the value 92 in and
 * Greyscale/900 with a Greyscale/100 line 12 under it from there to the right; an empty value is
 * the kit's "-" in Greyscale/500. Not clickable, so the label and the value stay nodes of their own.
 */
@Composable
private fun InfoRow(label: String, value: String, testTag: String, labelTestTag: String, valueTestTag: String) {
    val colors = PondTheme.colors
    val empty = value.isBlank()
    Row(Modifier.fillMaxWidth().testTag(testTag)) {
        Text(
            label,
            style = PondTheme.type.textLarge,
            color = colors.textSecondary,
            maxLines = 1,
            modifier = Modifier.width(VALUE_START).testTag(labelTestTag),
        )
        Column(Modifier.weight(1f)) {
            Text(
                if (empty) stringResource(R.string.settings_none) else value,
                style = PondTheme.type.textLarge,
                color = if (empty) colors.textSecondary else colors.textPrimary,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.testTag(valueTestTag),
            )
            // The row 36 high with its line, as the kit's.
            Spacer(Modifier.height(11.dp))
            Box(Modifier.fillMaxWidth().height(1.dp).background(colors.divider))
        }
    }
}

/** 7.3's menu: rows 16 apart. */
@Composable
private fun MenuColumn(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.l), modifier = modifier.fillMaxWidth(), content = content)
}

/**
 * A notification switch on 7.3's menu row: the 20 icon, 16, the text in Body/Large, and at the right
 * the switch drawn in the kit's manner as the market's filters draw theirs (a 52 by 28 pill, Primary
 * on and Greyscale/200 off, a white 24 thumb 2 inside it). The whole row is the switch, labelled by
 * its text, so a tap anywhere on it turns it.
 */
@Composable
private fun SwitchRow(
    icon: Painter,
    text: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    testTag: String,
    divider: Boolean = true,
) {
    val colors = PondTheme.colors
    Column(
        Modifier
            .fillMaxWidth()
            .toggleable(value = checked, role = Role.Switch, onValueChange = onCheckedChange)
            .testTag(testTag),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.height(SWITCH_HEIGHT)) {
            Icon(icon, contentDescription = null, tint = colors.icon, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(PondSpacing.l))
            Text(
                text,
                style = PondTheme.type.textLarge,
                color = colors.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(PondSpacing.l))
            SwitchMark(checked)
        }
        if (divider) {
            Spacer(Modifier.height(PondSpacing.l))
            Box(Modifier.padding(start = 36.dp).fillMaxWidth().height(1.dp).background(colors.divider))
        }
    }
}

@Composable
private fun SwitchMark(checked: Boolean) {
    val colors = PondTheme.colors
    val track by animateColorAsState(if (checked) colors.primary else colors.ornament, label = "track")
    val thumbX by animateDpAsState(if (checked) SWITCH_WIDTH - SWITCH_HEIGHT + 2.dp else 2.dp, label = "thumb")
    Box(Modifier.size(width = SWITCH_WIDTH, height = SWITCH_HEIGHT).background(track, PondTheme.shapes.circle)) {
        Box(
            Modifier
                .offset(x = thumbX, y = 2.dp)
                .size(SWITCH_HEIGHT - 4.dp)
                .background(colors.surface, PondTheme.shapes.circle),
        )
    }
}

/** 7.3's menu row with the version at its right in Body/Large and Greyscale/500. */
@Composable
private fun AboutRow() {
    val colors = PondTheme.colors
    Column(Modifier.fillMaxWidth().testTag("settings_about")) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.height(24.dp)) {
            Icon(painterResource(R.drawable.ic_info_square), contentDescription = null, tint = colors.icon, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(PondSpacing.l))
            Text(stringResource(R.string.settings_about), style = PondTheme.type.textLarge, color = colors.textPrimary, modifier = Modifier.weight(1f))
            Text(
                stringResource(R.string.settings_version, BuildConfig.VERSION_NAME),
                style = PondTheme.type.textLarge,
                color = colors.textSecondary,
                modifier = Modifier.testTag("settings_version"),
            )
        }
        Spacer(Modifier.height(PondSpacing.l))
        Box(Modifier.padding(start = 36.dp).fillMaxWidth().height(1.dp).background(colors.divider))
    }
}

/**
 * The page on its way, as the cart and the item page show theirs (the kit has no loader): the photo,
 * the name and the first rows as shapes in the kit's Gray at 50 %, breathing slowly.
 */
@Composable
private fun LoadingRows() {
    val label = stringResource(R.string.common_loading)
    val pulse = rememberInfiniteTransition(label = "settings")
    val alpha by pulse.animateFloat(
        initialValue = 1f,
        targetValue = 0.5f,
        animationSpec = infiniteRepeatable(tween(800), RepeatMode.Reverse),
        label = "alpha",
    )
    val placeholder = PondTheme.colors.imagePlaceholder
    val fade = Modifier.graphicsLayer { this.alpha = alpha }
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(PondSpacing.xl),
        modifier = Modifier
            .fillMaxSize()
            .padding(start = PondSpacing.gutter, end = PondSpacing.gutter, top = PondSpacing.l)
            .semantics { contentDescription = label }
            .testTag("settings_loading"),
    ) {
        // The photo, then the name and the handle where they will stand.
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(fade.size(78.dp).background(placeholder, PondTheme.shapes.circle))
            Spacer(Modifier.height(18.dp))
            Box(fade.size(width = 120.dp, height = 16.dp).background(placeholder, PondTheme.shapes.circle))
            Spacer(Modifier.height(12.dp))
            Box(fade.size(width = 96.dp, height = 12.dp).background(placeholder, PondTheme.shapes.circle))
            Spacer(Modifier.height(2.dp))
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(PondTheme.colors.divider))
        // 14 high bars in the middle of 7.4's rows, 48 apart.
        Column(verticalArrangement = Arrangement.spacedBy(34.dp), modifier = Modifier.padding(top = 5.dp)) {
            repeat(3) {
                Row(Modifier.fillMaxWidth()) {
                    Box(fade.size(width = 56.dp, height = 14.dp).background(placeholder, PondTheme.shapes.circle))
                    Spacer(Modifier.width(VALUE_START - 56.dp))
                    Box(fade.weight(1f).height(14.dp).background(placeholder, PondTheme.shapes.circle))
                }
            }
        }
    }
}

/** The seed's seven digits as Pond shows a phone, 555-0101. */
private fun phone(digits: String): String =
    if (digits.length == 7 && digits.all { it.isDigit() }) "${digits.take(3)}-${digits.drop(3)}" else digits

private fun birthday(date: String?): String {
    if (date == null) return ""
    return try {
        LocalDate.parse(date).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG))
    } catch (_: DateTimeParseException) {
        date
    }
}

/** Where 7.4's values start, from the label's left. */
private val VALUE_START = 92.dp
private val SWITCH_WIDTH = 52.dp
private val SWITCH_HEIGHT = 28.dp
private const val FREEZE_MILLIS = 10_000L
private const val BROWSER_URL = "https://example.com"
