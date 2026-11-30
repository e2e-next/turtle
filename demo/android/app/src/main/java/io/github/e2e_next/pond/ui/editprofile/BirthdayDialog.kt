package io.github.e2e_next.pond.ui.editprofile

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.SecondaryButton
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondShadows
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import io.github.e2e_next.pond.ui.theme.pondShadow
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/**
 * The birthday's date dialog: a Dialog, a window with its own root, in the style of Pond's dialog
 * (the kit's sheet: white, radius 32, over the Greyscale/900 30 % scrim) holding Material 3's
 * calendar in Pond's colours, the title in Heading 4 and the date in Heading 2, then Cancel and OK,
 * the sheet's 48 high buttons. It is 8 from the screen's sides, as the kit's sheets are, so the
 * calendar keeps its width. Days after today cannot be chosen.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BirthdayDialog(initial: LocalDate?, onDismiss: () -> Unit, onConfirm: (LocalDate) -> Unit) {
    val today = remember { LocalDate.now(ZoneOffset.UTC) }
    val state = rememberDatePickerState(
        initialSelectedDateMillis = initial?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli(),
        yearRange = 1920..today.year,
        selectableDates = object : SelectableDates {
            override fun isSelectableDate(utcTimeMillis: Long): Boolean = toDate(utcTimeMillis) <= today
            override fun isSelectableYear(year: Int): Boolean = year <= today.year
        },
    )
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        // The platform's dim is black; the kit's scrim is drawn below instead.
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect { window?.setDimAmount(0f) }
        val colors = PondTheme.colors
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .fillMaxSize()
                .background(colors.scrim)
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onDismiss)
                .screenRoot(),
        ) {
            Column(
                modifier = Modifier
                    .padding(horizontal = 8.dp)
                    .widthIn(max = 420.dp)
                    .fillMaxWidth()
                    .pondShadow(PondShadows.sheet, PondTheme.shapes.sheet)
                    .clip(PondTheme.shapes.sheet)
                    .background(colors.surface)
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = {})
                    .padding(top = 8.dp, bottom = PondSpacing.xl)
                    .testTag("edit_profile_birthday_dialog"),
            ) {
                DatePicker(
                    state = state,
                    showModeToggle = false,
                    title = {
                        Text(
                            stringResource(R.string.edit_profile_birthday_title),
                            style = PondTheme.type.heading4,
                            color = colors.textPrimary,
                            modifier = Modifier.padding(start = 24.dp, top = 16.dp),
                        )
                    },
                    headline = {
                        Text(
                            state.selectedDateMillis?.let { toDate(it).format(BIRTHDAY_FORMAT) }
                                ?: stringResource(R.string.edit_profile_empty),
                            style = PondTheme.type.heading2,
                            color = colors.textPrimary,
                            modifier = Modifier.padding(start = 24.dp, bottom = 12.dp).testTag("edit_profile_birthday_date"),
                        )
                    },
                    colors = DatePickerDefaults.colors(
                        containerColor = colors.surface,
                        titleContentColor = colors.textPrimary,
                        headlineContentColor = colors.textPrimary,
                        weekdayContentColor = colors.textSecondary,
                        subheadContentColor = colors.textSecondary,
                        navigationContentColor = colors.icon,
                        yearContentColor = colors.textPrimary,
                        currentYearContentColor = colors.primaryText,
                        selectedYearContentColor = colors.onPrimary,
                        selectedYearContainerColor = colors.primary,
                        dayContentColor = colors.textPrimary,
                        disabledDayContentColor = colors.textTertiary,
                        selectedDayContentColor = colors.onPrimary,
                        selectedDayContainerColor = colors.primary,
                        todayContentColor = colors.primaryText,
                        todayDateBorderColor = colors.primary,
                        dividerColor = colors.divider,
                        dateTextFieldColors = null,
                    ),
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(PondSpacing.m),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = PondSpacing.xl),
                ) {
                    SecondaryButton(
                        text = stringResource(R.string.common_cancel),
                        onClick = onDismiss,
                        testTag = "edit_profile_birthday_cancel",
                        height = PondSpacing.controlHeightSmall,
                        modifier = Modifier.weight(1f),
                    )
                    PrimaryButton(
                        text = stringResource(R.string.common_ok),
                        onClick = { state.selectedDateMillis?.let { onConfirm(toDate(it)) } ?: onDismiss() },
                        testTag = "edit_profile_birthday_ok",
                        height = PondSpacing.controlHeightSmall,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

private fun toDate(utcMillis: Long): LocalDate = Instant.ofEpochMilli(utcMillis).atZone(ZoneOffset.UTC).toLocalDate()
