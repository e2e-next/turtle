package io.github.e2e_next.pond.ui.editprofile

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.components.PondIconButton
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.SecondaryButton
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.theme.PondShadows
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import io.github.e2e_next.pond.ui.theme.pondShadow
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle as DateTextStyle
import java.util.Locale

/** The first year a birthday can be in. */
private const val FIRST_YEAR = 1920

private val MONTH_FORMAT: DateTimeFormatter = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ENGLISH)
private val DAY_LABEL_FORMAT: DateTimeFormatter = DateTimeFormatter.ofPattern("EEEE, d MMMM yyyy", Locale.ENGLISH)

/** A week from Sunday, as an English calendar has it. */
private val WEEK = listOf(DayOfWeek.SUNDAY) + DayOfWeek.entries.filter { it != DayOfWeek.SUNDAY }

/**
 * The birthday's date dialog: a Dialog, a window with its own root, drawn as Pond's dialog (the kit's
 * sheet: white, radius 32, 24 inside, over the Greyscale/900 30 % scrim). The title in Heading 4, the
 * date chosen in Heading 2, a Greyscale/100 line inset by 24 as the kit's lines are; the month in
 * Body/large/semibold with a chevron that opens the years, and the kit's Iconly arrows to go a month
 * back or on; the days in the kit's 14/24, today in Primary, the chosen one on a Primary circle, days
 * after today in Greyscale/400 and not to be chosen; then Cancel and OK, the sheet's 48 high buttons.
 * A month takes as many rows as it has weeks. It is 8 from the screen's sides, as the kit's sheets are.
 */
@Composable
fun BirthdayDialog(initial: LocalDate?, onDismiss: () -> Unit, onConfirm: (LocalDate) -> Unit) {
    val today = remember { LocalDate.now(ZoneOffset.UTC) }
    var chosenDay by rememberSaveable { mutableLongStateOf(initial?.toEpochDay() ?: Long.MIN_VALUE) }
    val chosen = chosenDay.takeIf { it != Long.MIN_VALUE }?.let(LocalDate::ofEpochDay)
    var shownMonth by rememberSaveable { mutableLongStateOf(YearMonth.from(chosen ?: today).let { it.year * 12L + it.monthValue - 1 }) }
    val month = YearMonth.of((shownMonth / 12).toInt(), (shownMonth % 12).toInt() + 1)
    var years by rememberSaveable { mutableStateOf(false) }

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
                    .padding(PondSpacing.xl)
                    .testTag("edit_profile_birthday_dialog"),
            ) {
                Text(stringResource(R.string.edit_profile_birthday_title), style = PondTheme.type.heading4, color = colors.textPrimary)
                Text(
                    chosen?.format(BIRTHDAY_FORMAT) ?: stringResource(R.string.edit_profile_empty),
                    style = PondTheme.type.heading2,
                    color = colors.textPrimary,
                    modifier = Modifier.padding(top = 8.dp).testTag("edit_profile_birthday_date"),
                )
                Box(Modifier.padding(top = 16.dp, bottom = 16.dp).fillMaxWidth().height(1.dp).background(colors.divider))
                MonthBar(
                    month = month,
                    years = years,
                    onYears = { years = !years },
                    onPrevious = if (month.year > FIRST_YEAR || month.monthValue > 1) ({ shownMonth-- }) else null,
                    onNext = if (month < YearMonth.from(today)) ({ shownMonth++ }) else null,
                )
                Spacer(Modifier.height(8.dp))
                if (years) {
                    YearGrid(
                        shown = month.year,
                        last = today.year,
                        onYear = {
                            shownMonth = it * 12L + month.monthValue - 1
                            if (YearMonth.of(it, month.monthValue) > YearMonth.from(today)) shownMonth = today.year * 12L + today.monthValue - 1
                            years = false
                        },
                    )
                } else {
                    DayGrid(month = month, today = today, chosen = chosen, onDay = { chosenDay = it.toEpochDay() })
                }
                Row(
                    horizontalArrangement = Arrangement.spacedBy(PondSpacing.m),
                    modifier = Modifier.fillMaxWidth().padding(top = PondSpacing.xl),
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
                        onClick = { chosen?.let(onConfirm) ?: onDismiss() },
                        testTag = "edit_profile_birthday_ok",
                        height = PondSpacing.controlHeightSmall,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

/** The month shown, which opens the years, and the arrows to the month before and after. */
@Composable
private fun MonthBar(month: YearMonth, years: Boolean, onYears: () -> Unit, onPrevious: (() -> Unit)?, onNext: (() -> Unit)?) {
    val colors = PondTheme.colors
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier
                .clip(PondTheme.shapes.small)
                .clickable(role = Role.Button, onClick = onYears)
                .padding(vertical = 8.dp)
                .testTag("edit_profile_birthday_month"),
        ) {
            Text(month.format(MONTH_FORMAT), style = PondTheme.type.titleLarge, color = colors.textPrimary)
            Spacer(Modifier.width(8.dp))
            Icon(
                painterResource(R.drawable.ic_chevron_right),
                contentDescription = null,
                tint = colors.textPrimary,
                modifier = Modifier.size(16.dp).rotate(if (years) -90f else 90f),
            )
        }
        Spacer(Modifier.weight(1f))
        if (!years) {
            PondIconButton(
                icon = painterResource(R.drawable.ic_arrow_left),
                contentDescription = stringResource(R.string.edit_profile_birthday_previous),
                onClick = { onPrevious?.invoke() },
                enabled = onPrevious != null,
                tint = if (onPrevious != null) colors.icon else colors.textTertiary,
                testTag = "edit_profile_birthday_previous",
            )
            PondIconButton(
                icon = painterResource(R.drawable.ic_arrow_left),
                contentDescription = stringResource(R.string.edit_profile_birthday_next),
                onClick = { onNext?.invoke() },
                enabled = onNext != null,
                tint = if (onNext != null) colors.icon else colors.textTertiary,
                testTag = "edit_profile_birthday_next",
                modifier = Modifier.scale(scaleX = -1f, scaleY = 1f),
            )
        }
    }
}

/** The weekdays over the month's days, 40 high a row, Sunday first. */
@Composable
private fun DayGrid(month: YearMonth, today: LocalDate, chosen: LocalDate?, onDay: (LocalDate) -> Unit) {
    val colors = PondTheme.colors
    val lead = WEEK.indexOf(month.atDay(1).dayOfWeek)
    val cells: List<LocalDate?> = List(lead) { null } + (1..month.lengthOfMonth()).map(month::atDay)
    Column {
        Row(Modifier.fillMaxWidth()) {
            WEEK.forEach { day ->
                Text(
                    day.getDisplayName(DateTextStyle.NARROW, Locale.ENGLISH),
                    style = PondTheme.type.bodySmall,
                    color = colors.textSecondary,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f).padding(vertical = 8.dp),
                )
            }
        }
        cells.chunked(7).forEach { week ->
            Row(Modifier.fillMaxWidth()) {
                (0 until 7).forEach { i ->
                    Box(Modifier.weight(1f).height(40.dp), contentAlignment = Alignment.Center) {
                        val date = week.getOrNull(i)
                        if (date != null) DayCell(date, today, chosen == date, onDay)
                    }
                }
            }
        }
    }
}

@Composable
private fun DayCell(date: LocalDate, today: LocalDate, selected: Boolean, onDay: (LocalDate) -> Unit) {
    val colors = PondTheme.colors
    val enabled = date <= today
    val label = date.format(DAY_LABEL_FORMAT)
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(36.dp)
            .clip(PondTheme.shapes.circle)
            .background(if (selected) colors.primary else colors.surface)
            .clickable(enabled = enabled, role = Role.Button) { onDay(date) }
            .semantics {
                contentDescription = label
                this.selected = selected
            }
            .testTag("edit_profile_birthday_day"),
    ) {
        Text(
            date.dayOfMonth.toString(),
            style = if (selected || date == today) PondTheme.type.bodyMediumSemibold else PondTheme.type.textLarge,
            color = when {
                selected -> colors.onPrimary
                !enabled -> colors.textTertiary
                date == today -> colors.primaryText
                else -> colors.textPrimary
            },
        )
    }
}

/** The years, three across in the kit's 10 radius pills, the newest last; six rows show at once. */
@Composable
private fun YearGrid(shown: Int, last: Int, onYear: (Int) -> Unit) {
    val colors = PondTheme.colors
    val all = (FIRST_YEAR..last).toList()
    val state = rememberLazyGridState(initialFirstVisibleItemIndex = (all.indexOf(shown) - 6).coerceAtLeast(0))
    LazyVerticalGrid(
        columns = GridCells.Fixed(3),
        state = state,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.fillMaxWidth().height(36.dp * 6 + 8.dp * 5).testTag("edit_profile_birthday_years"),
    ) {
        items(all, key = { it }) { year ->
            val selected = year == shown
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .height(36.dp)
                    .clip(PondTheme.shapes.pill)
                    .background(if (selected) colors.primary else colors.surfaceMuted)
                    .clickable(role = Role.Button) { onYear(year) }
                    .semantics { this.selected = selected }
                    .testTag("edit_profile_birthday_year"),
            ) {
                Text(
                    year.toString(),
                    style = PondTheme.type.bodyMediumSemibold,
                    color = if (selected) colors.onPrimary else colors.textPrimary,
                )
            }
        }
    }
}
