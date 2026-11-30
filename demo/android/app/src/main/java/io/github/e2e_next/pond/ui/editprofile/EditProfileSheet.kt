package io.github.e2e_next.pond.ui.editprofile

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.Me
import io.github.e2e_next.pond.ui.components.ErrorState
import io.github.e2e_next.pond.ui.components.LoadingState
import io.github.e2e_next.pond.ui.components.PondBottomSheet
import io.github.e2e_next.pond.ui.components.PondChip
import io.github.e2e_next.pond.ui.components.PondMenuRow
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.SecondaryButton
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import java.time.format.DateTimeFormatter
import java.util.Locale

/** The topics a profile can have as interests, in the server's order (demo/server/API.md). */
private val TOPICS = listOf("film", "pottery", "succulents", "cycling", "coffee", "knitting")

/** From a row's label to its value, as the kit's Edit Profile sets them (32 and 124). */
private val LABEL_WIDTH = 92.dp

/**
 * Edit profile, as the kit's 7.4 ([session] counts the times it has opened): its sheet over the profile, whose top stays 104 under the status
 * bar, 24 from the handle to the content and 32 under it; the 78 photo with Change profile photo
 * centred under it in Primary Button/Small (and Pond's Remove after it), a line, then rows of a label
 * in Greyscale/500 and its value in Greyscale/900, both 14/24, a Greyscale/100 line 12 under each
 * value and the rows 12 below it, 48 apart; Private Information in 16/20 semibold 32 below. Pond's
 * rows: Name, Username, Bio, Interests (chips, up to five), the stall's switch; Phone and Birthday,
 * which opens a date dialog and has its own Remove. Cancel and Save stay at the bottom, the sheet's
 * 48 high buttons; what scrolls above them fades out at its edges rather than being cut.
 *
 * The photo is taken with the camera (asking for its permission first) or chosen in the system's
 * Photo Picker, and kept on this phone. The bio's clear button has no id, text or label, on purpose
 * (demo/TRAITS.md); each text field's label is a child of the field.
 */
@Composable
fun EditProfileSheet(session: Int, onDismiss: () -> Unit, onSaved: (Me) -> Unit) {
    val container = appContainer()
    val context = LocalContext.current
    // A form of its own each time the sheet opens: what a cancelled one held does not come back.
    val vm: EditProfileViewModel = viewModel(key = "edit_profile_$session") { EditProfileViewModel(container.api, LocalProfile(context)) }
    val state by vm.state.collectAsStateWithLifecycle()
    var photoMenu by rememberSaveable { mutableStateOf(false) }
    var birthdayDialog by rememberSaveable { mutableStateOf(false) }

    val takePhoto = rememberLauncherForActivityResult(ActivityResultContracts.TakePicturePreview()) { bitmap ->
        if (bitmap != null) vm.photoTaken(bitmap)
    }
    val cameraPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) takePhoto.launch(null) else vm.cameraDenied()
    }
    val pickPhoto = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) vm.photoChosen(context.contentResolver, uri)
    }

    // The kit's sheet starts 104 under the status bar; its content takes the rest, less the handle
    // (21), the sheet's 8 above the navigation bar, its 24 inside at the top and 32 at the bottom.
    val density = LocalDensity.current
    val window = with(density) { LocalWindowInfo.current.containerSize.height.toDp() }
    val height = window - WindowInsets.statusBars.asPaddingValues().calculateTopPadding() - 104.dp - 21.dp - 8.dp -
        WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() - 56.dp

    PondBottomSheet(onDismissRequest = onDismiss, testTag = "edit_profile", contentTop = 24.dp, contentBottom = 32.dp) {
        Column(Modifier.height(height)) {
            val me = state.me
            when {
                me == null && state.loading -> LoadingState(testTag = "edit_profile_loading", modifier = Modifier.weight(1f))
                me == null -> ErrorState(
                    onRetry = vm::load,
                    testTag = "edit_profile_load_error",
                    retryTestTag = "edit_profile_retry",
                    message = state.loadError,
                    modifier = Modifier.weight(1f),
                )
                else -> {
                    val scroll = rememberScrollState()
                    Column(Modifier.weight(1f).imePadding().fadingEdges(scroll).verticalScroll(scroll)) {
                        PhotoBlock(
                            state = state,
                            serverAvatar = me.avatar,
                            onChange = { photoMenu = true },
                            onRemove = vm::removePhoto,
                        )
                        Spacer(Modifier.height(24.dp))
                        Line()
                        Spacer(Modifier.height(24.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            FieldRow(
                                label = stringResource(R.string.edit_profile_name),
                                value = state.name,
                                onValueChange = vm::setName,
                                placeholder = stringResource(R.string.edit_profile_empty),
                                testTag = "edit_profile_name",
                                error = if (state.nameMissing) stringResource(R.string.edit_profile_name_missing) else null,
                                errorTestTag = "edit_profile_name_error",
                            )
                            ValueRow(stringResource(R.string.edit_profile_username), me.handle, testTag = "edit_profile_username")
                            FieldRow(
                                label = stringResource(R.string.edit_profile_bio),
                                value = state.bio,
                                onValueChange = vm::setBio,
                                placeholder = stringResource(R.string.edit_profile_empty),
                                testTag = "edit_profile_bio",
                                singleLine = false,
                                trailing = if (state.bio.isNotEmpty()) ({ ClearButton(onClick = { vm.setBio("") }) }) else null,
                            )
                            InterestsRow(state.interests, vm::toggleInterest)
                            StallRow(state.showStall, vm::setShowStall)
                        }
                        Spacer(Modifier.height(32.dp))
                        Text(
                            stringResource(R.string.edit_profile_private),
                            style = PondTheme.type.titleLarge,
                            color = PondTheme.colors.textPrimary,
                            modifier = Modifier.testTag("edit_profile_private"),
                        )
                        Spacer(Modifier.height(24.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            ValueRow(stringResource(R.string.edit_profile_phone), phoneText(me.phone), testTag = "edit_profile_phone")
                            BirthdayRow(
                                birthday = state.birthday?.format(BIRTHDAY_FORMAT),
                                onOpen = { birthdayDialog = true },
                                onRemove = { vm.setBirthday(null) },
                            )
                        }
                        if (state.saveFailed) {
                            Text(
                                state.saveError ?: stringResource(R.string.common_error_network),
                                style = PondTheme.type.bodySmall,
                                color = PondTheme.colors.error,
                                modifier = Modifier.padding(top = 16.dp).testTag("edit_profile_error"),
                            )
                        }
                    }
                    Spacer(Modifier.height(24.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(PondSpacing.m), modifier = Modifier.fillMaxWidth()) {
                        SecondaryButton(
                            text = stringResource(R.string.common_cancel),
                            onClick = onDismiss,
                            testTag = "edit_profile_cancel",
                            height = PondSpacing.controlHeightSmall,
                            modifier = Modifier.weight(1f),
                        )
                        PrimaryButton(
                            text = stringResource(R.string.edit_profile_save),
                            onClick = { vm.save(onSaved) },
                            testTag = "edit_profile_save",
                            loading = state.saving,
                            height = PondSpacing.controlHeightSmall,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        }
    }

    if (photoMenu) {
        PondBottomSheet(onDismissRequest = { photoMenu = false }, testTag = "edit_profile_photo_menu", contentTop = 32.dp, contentBottom = 32.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                PondMenuRow(
                    icon = painterResource(R.drawable.ic_camera),
                    text = stringResource(R.string.edit_profile_take_photo),
                    onClick = {
                        photoMenu = false
                        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                        if (granted) takePhoto.launch(null) else cameraPermission.launch(Manifest.permission.CAMERA)
                    },
                    testTag = "edit_profile_take_photo",
                )
                PondMenuRow(
                    icon = painterResource(R.drawable.ic_image),
                    text = stringResource(R.string.edit_profile_choose_photo),
                    onClick = {
                        photoMenu = false
                        pickPhoto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                    },
                    testTag = "edit_profile_choose_photo",
                    divider = false,
                )
            }
        }
    }
    if (birthdayDialog) {
        BirthdayDialog(
            initial = state.birthday,
            onDismiss = { birthdayDialog = false },
            onConfirm = {
                birthdayDialog = false
                vm.setBirthday(it)
            },
        )
    }
}

/** A birthday as "12 April 1996". */
internal val BIRTHDAY_FORMAT: DateTimeFormatter = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.ENGLISH)

/** The seed's phones are seven digits, shown as 555-0101. */
private fun phoneText(phone: String): String = if (phone.length == 7) "${phone.take(3)}-${phone.drop(3)}" else phone

@Composable
private fun PhotoBlock(state: EditProfileState, serverAvatar: String, onChange: () -> Unit, onRemove: () -> Unit) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
        ProfileAvatar(
            photo = state.photo,
            serverPath = serverAvatar,
            size = 78.dp,
            contentDescription = stringResource(R.string.edit_profile_photo),
            modifier = Modifier.testTag("edit_profile_photo"),
        )
        Spacer(Modifier.height(16.dp))
        // Change profile photo in the middle, as the kit has it alone; Remove 24 after it.
        Layout(
            content = {
                TextLink(stringResource(R.string.edit_profile_change_photo), onChange, testTag = "edit_profile_change_photo", PondTheme.colors.primaryText)
                if (state.photo != ProfilePhoto.Removed) {
                    TextLink(stringResource(R.string.edit_profile_remove), onRemove, testTag = "edit_profile_remove_photo", PondTheme.colors.error)
                }
            },
            modifier = Modifier.fillMaxWidth(),
        ) { measurables, constraints ->
            val loose = constraints.copy(minWidth = 0)
            val change = measurables[0].measure(loose)
            val remove = measurables.getOrNull(1)?.measure(loose)
            layout(constraints.maxWidth, maxOf(change.height, remove?.height ?: 0)) {
                val x = (constraints.maxWidth - change.width) / 2
                change.place(x, 0)
                remove?.place(x + change.width + 24.dp.roundToPx(), 0)
            }
        }
        if (state.cameraDenied) {
            Text(
                stringResource(R.string.edit_profile_camera_denied),
                style = PondTheme.type.bodySmall,
                color = PondTheme.colors.error,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 8.dp).testTag("edit_profile_camera_denied"),
            )
        }
    }
}

/** A link in the kit's Button/Small (Inter Bold 13/20), as its "Change profile photo". */
@Composable
private fun TextLink(text: String, onClick: () -> Unit, testTag: String, color: Color, style: TextStyle = PondTheme.type.buttonSmall) {
    Text(
        text,
        style = style,
        color = color,
        modifier = Modifier
            .clip(PondTheme.shapes.small)
            .clickable(role = Role.Button, onClick = onClick)
            .testTag(testTag),
    )
}

@Composable
private fun Line(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(1.dp).background(PondTheme.colors.divider))
}

/** A row's label, 92 wide in Greyscale/500 14/24. */
@Composable
private fun Label(text: String) {
    Text(text, style = PondTheme.type.textLarge, color = PondTheme.colors.textSecondary, modifier = Modifier.width(LABEL_WIDTH))
}

/** The value's side of a row: [content], and the Greyscale/100 line 12 under it, on the row's bottom edge as the kit's 36 high rows have it. */
@Composable
private fun ValueColumn(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Column(modifier) {
        Box(Modifier.defaultMinSize(minHeight = 24.dp), contentAlignment = Alignment.CenterStart) { content() }
        Spacer(Modifier.height(11.dp))
        Line()
    }
}

/** Fades what scrolls out at the top and bottom over 24, where there is more to scroll to. */
private fun Modifier.fadingEdges(scroll: ScrollState): Modifier = this
    .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
    .drawWithContent {
        drawContent()
        val edge = 24.dp.toPx()
        // Only the mask's alpha counts.
        if (scroll.value > 0) {
            drawRect(Brush.verticalGradient(listOf(Color.Black, Color.Transparent), startY = 0f, endY = edge), blendMode = BlendMode.DstOut)
        }
        if (scroll.value < scroll.maxValue) {
            drawRect(
                Brush.verticalGradient(listOf(Color.Transparent, Color.Black), startY = size.height - edge, endY = size.height),
                topLeft = Offset(0f, size.height - edge),
                blendMode = BlendMode.DstOut,
            )
        }
    }

/**
 * A row that is a text field: the label and the line are drawn inside the field, so the field's
 * label is its own child, as in many Apps.
 */
@Composable
private fun FieldRow(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    testTag: String,
    singleLine: Boolean = true,
    error: String? = null,
    errorTestTag: String? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val colors = PondTheme.colors
    Column {
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            singleLine = singleLine,
            maxLines = if (singleLine) 1 else 4,
            textStyle = PondTheme.type.textLarge.copy(color = colors.textPrimary),
            cursorBrush = SolidColor(colors.primary),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            modifier = Modifier.fillMaxWidth().testTag(testTag),
            decorationBox = { inner ->
                Row {
                    Label(label)
                    ValueColumn(Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.weight(1f)) {
                                if (value.isEmpty()) Text(placeholder, style = PondTheme.type.textLarge, color = colors.textSecondary)
                                inner()
                            }
                            if (trailing != null) {
                                Spacer(Modifier.width(8.dp))
                                trailing()
                            }
                        }
                    }
                }
            },
        )
        if (error != null) {
            Text(
                error,
                style = PondTheme.type.bodySmall,
                color = colors.error,
                modifier = Modifier.padding(start = LABEL_WIDTH, top = 4.dp).let { if (errorTestTag != null) it.testTag(errorTestTag) else it },
            )
        }
    }
}

/** A row that cannot be changed here: the handle, the phone. */
@Composable
private fun ValueRow(label: String, value: String, testTag: String) {
    Row {
        Label(label)
        ValueColumn(Modifier.weight(1f)) {
            Text(value, style = PondTheme.type.textLarge, color = PondTheme.colors.textPrimary, modifier = Modifier.testTag(testTag))
        }
    }
}

/** Clears the bio: an icon alone, with no id, text or label (demo/TRAITS.md). */
@Composable
private fun ClearButton(onClick: () -> Unit) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier.size(24.dp).clip(PondTheme.shapes.circle).clickable(role = Role.Button, onClick = onClick),
    ) {
        Icon(painterResource(R.drawable.ic_close), contentDescription = null, tint = PondTheme.colors.textTertiary, modifier = Modifier.size(16.dp))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun InterestsRow(selected: List<String>, onToggle: (String) -> Unit) {
    Row {
        Label(stringResource(R.string.edit_profile_interests))
        ValueColumn(Modifier.weight(1f)) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.testTag("edit_profile_interests"),
                ) {
                    TOPICS.forEach { topic ->
                        val on = topic in selected
                        PondChip(
                            text = topicName(topic),
                            selected = on,
                            onSelectedChange = { onToggle(topic) },
                            testTag = "edit_profile_interest",
                            enabled = on || selected.size < MAX_INTERESTS,
                        )
                    }
                }
                Text(
                    stringResource(R.string.edit_profile_interests_count, selected.size, MAX_INTERESTS),
                    style = PondTheme.type.bodySmall,
                    color = PondTheme.colors.textTertiary,
                    modifier = Modifier.testTag("edit_profile_interests_count"),
                )
            }
        }
    }
}

@Composable
private fun topicName(topic: String): String = when (topic) {
    "film" -> stringResource(R.string.edit_profile_topic_film)
    "pottery" -> stringResource(R.string.edit_profile_topic_pottery)
    "succulents" -> stringResource(R.string.edit_profile_topic_succulents)
    "cycling" -> stringResource(R.string.edit_profile_topic_cycling)
    "coffee" -> stringResource(R.string.edit_profile_topic_coffee)
    "knitting" -> stringResource(R.string.edit_profile_topic_knitting)
    else -> topic
}

/** Whether the user's own page shows their stall: a switch in Primary, kept on this phone. */
@Composable
private fun StallRow(checked: Boolean, onChange: (Boolean) -> Unit) {
    val colors = PondTheme.colors
    Row {
        Label(stringResource(R.string.edit_profile_stall))
        ValueColumn(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    stringResource(R.string.edit_profile_stall_show),
                    style = PondTheme.type.textLarge,
                    color = colors.textPrimary,
                    modifier = Modifier.weight(1f),
                )
                // Material's switch at three quarters, 39 by 24, so the row keeps the kit's 24 high line.
                Box(Modifier.size(width = 40.dp, height = 24.dp), contentAlignment = Alignment.Center) {
                Switch(
                    checked = checked,
                    onCheckedChange = onChange,
                    colors = SwitchDefaults.colors(
                        checkedThumbColor = colors.onPrimary,
                        checkedTrackColor = colors.primary,
                        checkedBorderColor = colors.primary,
                        uncheckedThumbColor = colors.onPrimary,
                        uncheckedTrackColor = colors.ornament,
                        uncheckedBorderColor = colors.ornament,
                    ),
                    modifier = Modifier.scale(0.75f).testTag("edit_profile_show_stall"),
                )
                }
            }
        }
    }
}

@Composable
private fun BirthdayRow(birthday: String?, onOpen: () -> Unit, onRemove: () -> Unit) {
    Row {
        Label(stringResource(R.string.edit_profile_birthday))
        ValueColumn(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    birthday ?: stringResource(R.string.edit_profile_empty),
                    style = PondTheme.type.textLarge,
                    color = if (birthday != null) PondTheme.colors.textPrimary else PondTheme.colors.textSecondary,
                    modifier = Modifier
                        .weight(1f)
                        .clip(PondTheme.shapes.small)
                        .clickable(role = Role.Button, onClick = onOpen)
                        .testTag("edit_profile_birthday"),
                )
                if (birthday != null) {
                    TextLink(stringResource(R.string.edit_profile_remove), onRemove, testTag = "edit_profile_remove_birthday", PondTheme.colors.error)
                }
            }
        }
    }
}
