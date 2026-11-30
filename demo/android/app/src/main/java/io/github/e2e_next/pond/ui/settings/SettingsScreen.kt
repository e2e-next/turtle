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
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.requiredSize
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Shape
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
import androidx.compose.ui.unit.Dp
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
import io.github.e2e_next.pond.ui.components.PageEmptyState
import io.github.e2e_next.pond.ui.components.PageErrorState
import io.github.e2e_next.pond.ui.components.PondAvatar
import io.github.e2e_next.pond.ui.components.PondBottomSheet
import io.github.e2e_next.pond.ui.components.PondMenuRow
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.PrimaryButton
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
            // A server that answered with an error is not a connection that failed, as the cart tells them apart.
            (me == null || notifications == null) && state.serverError -> PageEmptyState(
                icon = painterResource(R.drawable.ic_danger),
                title = stringResource(R.string.common_error_title),
                message = stringResource(R.string.settings_error_server),
                testTag = "settings_error",
                actionText = stringResource(R.string.common_retry),
                onAction = vm::load,
                actionTestTag = "settings_retry",
            )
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
    var about by rememberSaveable { mutableStateOf(false) }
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
            AboutRow(onClick = { about = true })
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
    if (about) {
        // 7.3's floating sheet with 4.7 Share's title and button at its foot.
        PondBottomSheet(
            onDismissRequest = { about = false },
            testTag = "settings_about_sheet",
            title = stringResource(R.string.settings_about),
            titleTestTag = "settings_about_title",
        ) {
            Text(
                stringResource(R.string.settings_about_text),
                style = PondTheme.type.bodyMedium,
                color = PondTheme.colors.textSecondary,
                modifier = Modifier.testTag("settings_about_text"),
            )
            Spacer(Modifier.height(PondSpacing.xl))
            PrimaryButton(
                text = stringResource(R.string.common_close),
                onClick = { about = false },
                testTag = "settings_about_close",
                height = PondSpacing.controlHeightSmall,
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
                // One line of 14/24, as every value of the kit's.
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.testTag(valueTestTag),
            )
            // The row 36 high with its line, as the kit's.
            Spacer(Modifier.height(11.dp))
            Box(Modifier.fillMaxWidth().height(1.dp).background(colors.divider))
        }
    }
}

/** 7.3's menu: rows 40 high with their line on the bottom edge, 16 apart, so 56 apart. */
@Composable
private fun MenuColumn(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.l), modifier = modifier.fillMaxWidth(), content = content)
}

/**
 * A notification switch on 7.3's menu row: the 20 icon, 16, the text in Body/Large, and at the right
 * the switch drawn in the kit's manner as the market's filters draw theirs (a 52 by 28 pill, Primary
 * on and Greyscale/200 off, a white 24 thumb 2 inside it). The row keeps 7.3's 24 high line, so the
 * 28 high switch reaches 2 over it at either side and these rows are 56 apart as the menu's. The whole
 * row is the switch, labelled by its text, so a tap anywhere on it turns it.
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
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.height(MENU_LINE)) {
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
            Spacer(Modifier.height(MENU_GAP))
            Box(Modifier.padding(start = 36.dp).fillMaxWidth().height(1.dp).background(colors.divider))
        }
    }
}

@Composable
private fun SwitchMark(checked: Boolean) {
    val colors = PondTheme.colors
    val track by animateColorAsState(if (checked) colors.primary else colors.ornament, label = "track")
    val thumbX by animateDpAsState(if (checked) SWITCH_WIDTH - SWITCH_HEIGHT + 2.dp else 2.dp, label = "thumb")
    Box(Modifier.requiredSize(width = SWITCH_WIDTH, height = SWITCH_HEIGHT).background(track, PondTheme.shapes.circle)) {
        Box(
            Modifier
                .offset(x = thumbX, y = 2.dp)
                .size(SWITCH_HEIGHT - 4.dp)
                .background(colors.surface, PondTheme.shapes.circle),
        )
    }
}

/**
 * 7.3's menu row with the version at its right in Body/Large and Greyscale/500; it opens About in
 * the kit's sheet. The version is a node of its own, so the row's click does not take it in.
 */
@Composable
private fun AboutRow(onClick: () -> Unit) {
    val colors = PondTheme.colors
    Column(Modifier.fillMaxWidth().clickable(onClick = onClick).testTag("settings_about")) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.height(MENU_LINE)) {
            Icon(painterResource(R.drawable.ic_info_square), contentDescription = null, tint = colors.icon, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(PondSpacing.l))
            Text(stringResource(R.string.settings_about), style = PondTheme.type.textLarge, color = colors.textPrimary, modifier = Modifier.weight(1f))
            Text(
                stringResource(R.string.settings_version, BuildConfig.VERSION_NAME),
                style = PondTheme.type.textLarge,
                color = colors.textSecondary,
                modifier = Modifier.semantics(mergeDescendants = true) {}.testTag("settings_version"),
            )
        }
        Spacer(Modifier.height(MENU_GAP))
        Box(Modifier.padding(start = 36.dp).fillMaxWidth().height(1.dp).background(colors.divider))
    }
}

/**
 * The page on its way, as the cart and the item page show theirs (the kit has no loader): the page's
 * outline as it will stand, the photo, the name and the handle, the label and value rows with their
 * lines, each section's name and the menu rows with theirs, the shapes in the kit's Gray at 50 %,
 * breathing slowly, the lines in Greyscale/100 as the loaded page draws them.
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
    val fade = Modifier.graphicsLayer { this.alpha = alpha }
    Column(
        verticalArrangement = Arrangement.spacedBy(PondSpacing.xxl),
        modifier = Modifier
            .fillMaxSize()
            .clipToBounds()
            .padding(start = PondSpacing.gutter, end = PondSpacing.gutter, top = PondSpacing.l)
            .semantics { contentDescription = label }
            .testTag("settings_loading"),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.xl)) {
            // The photo, then the name and the handle where they will stand.
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                Bone(fade.size(78.dp), PondTheme.shapes.circle)
                Spacer(Modifier.height(18.dp))
                Bone(fade.size(width = 120.dp, height = 16.dp))
                Spacer(Modifier.height(12.dp))
                Bone(fade.size(width = 96.dp, height = 12.dp))
                Spacer(Modifier.height(2.dp))
            }
            Box(Modifier.fillMaxWidth().height(1.dp).background(PondTheme.colors.divider))
            BoneRows(fade, 3)
        }
        Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.xl)) {
            BoneTitle(fade, 160.dp)
            BoneRows(fade, 2)
        }
        Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.xl)) {
            BoneTitle(fade, 120.dp)
            Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.l)) {
                repeat(4) { index ->
                    Column {
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.height(MENU_LINE)) {
                            Bone(fade.size(20.dp), PondTheme.shapes.small)
                            Spacer(Modifier.width(PondSpacing.l))
                            Bone(fade.width(if (index % 2 == 0) 160.dp else 112.dp).height(14.dp))
                        }
                        Spacer(Modifier.height(MENU_GAP))
                        Box(Modifier.padding(start = 36.dp).fillMaxWidth().height(1.dp).background(PondTheme.colors.divider))
                    }
                }
            }
        }
    }
}

/** A section's name in Title/Large: a 16 high bar on its 20 high line. */
@Composable
private fun BoneTitle(fade: Modifier, width: Dp) {
    Box(Modifier.height(20.dp), contentAlignment = Alignment.CenterStart) {
        Bone(fade.size(width = width, height = 16.dp))
    }
}

/** 7.4's rows, 12 apart: a 14 high bar on each 24 high line, the value's line 11 under it from 92 in. */
@Composable
private fun BoneRows(fade: Modifier, count: Int) {
    Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.m)) {
        repeat(count) { index ->
            Row(Modifier.fillMaxWidth()) {
                Box(Modifier.width(VALUE_START).height(MENU_LINE), contentAlignment = Alignment.CenterStart) {
                    Bone(fade.size(width = 56.dp, height = 14.dp))
                }
                Column(Modifier.weight(1f)) {
                    Box(Modifier.fillMaxWidth().height(MENU_LINE), contentAlignment = Alignment.CenterStart) {
                        Bone(fade.fillMaxWidth(if (index % 2 == 0) 0.7f else 0.5f).height(14.dp))
                    }
                    Spacer(Modifier.height(11.dp))
                    Box(Modifier.fillMaxWidth().height(1.dp).background(PondTheme.colors.divider))
                }
            }
        }
    }
}

@Composable
private fun Bone(modifier: Modifier, shape: Shape = PondTheme.shapes.circle) {
    Box(modifier.background(PondTheme.colors.imagePlaceholder, shape))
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
/** 7.3's menu row: its 24 high line, and the line 15 under it on the row's bottom edge. */
private val MENU_LINE = 24.dp
private val MENU_GAP = 15.dp
private const val FREEZE_MILLIS = 10_000L
private const val BROWSER_URL = "https://example.com"
