package io.github.e2e_next.pond.ui.market

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Slider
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
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.ui.components.PondBottomSheet
import io.github.e2e_next.pond.ui.components.PondChip
import io.github.e2e_next.pond.ui.components.PondTextField
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.SecondaryButton
import io.github.e2e_next.pond.ui.theme.PondShadows
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme
import io.github.e2e_next.pond.ui.theme.pondShadow
import kotlin.math.roundToInt

/**
 * The market's filters, in the kit's floating sheet as 4.7 Share draws it, kept under half the
 * screen: the title in Headline 4 and a close icon, then each section a Headline 5 name with
 * "Clear" in 5.2 Search's See All style (Body/medium, blue): the topics as the kit's pills in one
 * row that scrolls, the highest price as a field ("Up to ¥" inside it) and a slider that follow
 * each other, In stock only with a switch in Primary, and Reset and Show items as the kit's
 * buttons side by side, 48 high as in its sheets. Nothing applies until Show items.
 *
 * Its root deliberately leaves out testTagsAsResourceId (demo/TRAITS.md): UiAutomator sees a sheet
 * with no ids at all, as many real Apps ship one. The testTags below are there for when it is set.
 */
@Composable
fun FilterSheet(initial: MarketFilters, onApply: (MarketFilters) -> Unit, onDismiss: () -> Unit) {
    var topic by rememberSaveable { mutableStateOf(initial.topic) }
    var maxPrice by rememberSaveable { mutableStateOf(initial.maxPrice) }
    var priceText by rememberSaveable { mutableStateOf(initial.maxPrice?.toString() ?: "") }
    var inStock by rememberSaveable { mutableStateOf(initial.inStockOnly) }
    val colors = PondTheme.colors

    PondBottomSheet(onDismissRequest = onDismiss, testTag = "market_filter_sheet", exposeTestTags = false) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text(
                stringResource(R.string.market_filters),
                style = PondTheme.type.heading4,
                color = colors.textPrimary,
                modifier = Modifier.weight(1f).testTag("market_filter_title"),
            )
            // No label on purpose (demo/TRAITS.md): an icon-only control nothing names.
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(32.dp)
                    .clip(PondTheme.shapes.small)
                    .clickable(onClick = onDismiss)
                    .testTag("market_filter_close"),
            ) {
                Icon(painterResource(R.drawable.ic_close), contentDescription = null, tint = colors.icon, modifier = Modifier.size(24.dp))
            }
        }
        Spacer(Modifier.height(PondSpacing.m))

        Section(R.string.market_filter_topic, onClear = { topic = null }, clearTestTag = "market_filter_topic_clear") {
            // One row that scrolls, to the sheet's edges, so the sheet stays under half the screen.
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(PondSpacing.s),
                contentPadding = PaddingValues(horizontal = PondSpacing.xl),
                modifier = Modifier.bleed(PondSpacing.xl),
            ) {
                items(Topic.entries) { t ->
                    PondChip(
                        text = stringResource(t.label),
                        selected = topic == t.id,
                        onSelectedChange = { on -> topic = if (on) t.id else null },
                        testTag = "market_filter_topic",
                    )
                }
            }
        }
        Spacer(Modifier.height(PondSpacing.l))

        Section(
            R.string.market_filter_price,
            onClear = {
                maxPrice = null
                priceText = ""
            },
            clearTestTag = "market_filter_price_clear",
        ) {
            PondTextField(
                value = priceText,
                onValueChange = { typed ->
                    val digits = typed.filter(Char::isDigit).take(4)
                    priceText = digits
                    maxPrice = digits.toIntOrNull()?.takeIf { it < MAX_PRICE_YUAN }
                },
                placeholder = stringResource(R.string.market_filter_price_any),
                testTag = "market_filter_price",
                height = PondSpacing.controlHeightSmall,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                leading = {
                    Text(stringResource(R.string.market_filter_price_prefix), style = PondTheme.type.textLarge, color = colors.textSecondary)
                },
            )
            PriceSlider(
                yuan = maxPrice ?: MAX_PRICE_YUAN,
                onChange = { yuan ->
                    if (yuan >= MAX_PRICE_YUAN) {
                        maxPrice = null
                        priceText = ""
                    } else {
                        maxPrice = yuan
                        priceText = yuan.toString()
                    }
                },
            )
        }
        Spacer(Modifier.height(PondSpacing.s)) // the slider has its own room under its track

        val inStockLabel = stringResource(R.string.market_filter_in_stock)
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text(inStockLabel, style = PondTheme.type.heading5, color = colors.textPrimary, modifier = Modifier.weight(1f))
            // The switch is one control named by the text beside it, checked when on.
            Box(
                Modifier
                    .semantics { contentDescription = inStockLabel }
                    .toggleable(value = inStock, role = Role.Switch, onValueChange = { inStock = it })
                    .testTag("market_filter_in_stock"),
            ) {
                Switch(
                    checked = inStock,
                    onCheckedChange = null,
                    thumbContent = {},
                    colors = SwitchDefaults.colors(
                        checkedThumbColor = colors.onPrimary,
                        checkedTrackColor = colors.primary,
                        checkedBorderColor = colors.primary,
                        uncheckedThumbColor = colors.onPrimary,
                        uncheckedTrackColor = colors.ornament,
                        uncheckedBorderColor = colors.ornament,
                    ),
                )
            }
        }
        Spacer(Modifier.height(PondSpacing.l))

        Row(horizontalArrangement = Arrangement.spacedBy(PondSpacing.m), modifier = Modifier.fillMaxWidth()) {
            SecondaryButton(
                text = stringResource(R.string.market_filter_reset),
                onClick = {
                    topic = null
                    maxPrice = null
                    priceText = ""
                    inStock = false
                },
                testTag = "market_filter_reset",
                height = PondSpacing.controlHeightSmall,
                modifier = Modifier.weight(1f),
            )
            PrimaryButton(
                text = stringResource(R.string.market_filter_apply),
                onClick = { onApply(MarketFilters(topic = topic, maxPrice = maxPrice, inStockOnly = inStock)) },
                testTag = "market_filter_apply",
                height = PondSpacing.controlHeightSmall,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

/** A section's name in Headline 5 and, at the right, "Clear" as the kit's See All: Body/medium in blue. */
@Composable
private fun Section(name: Int, onClear: () -> Unit, clearTestTag: String, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text(stringResource(name), style = PondTheme.type.heading5, color = PondTheme.colors.textPrimary, modifier = Modifier.weight(1f))
            Text(
                stringResource(R.string.market_filter_clear),
                style = PondTheme.type.bodyMedium,
                color = PondTheme.colors.link,
                modifier = Modifier
                    .clip(PondTheme.shapes.small)
                    .clickable(onClick = onClear)
                    .testTag(clearTestTag),
            )
        }
        Spacer(Modifier.height(PondSpacing.s))
        content()
    }
}

/**
 * The highest price, 0 to [MAX_PRICE_YUAN] in whole yuan: the kit has no slider, so it is drawn in
 * its manner, a 4 high Greyscale/100 line filled in Primary up to a white 24 thumb with a Primary
 * ring and the kit's bubble shadow. Its value is the yuan, so turtle reads 40 for ¥40.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PriceSlider(yuan: Int, onChange: (Int) -> Unit) {
    val colors = PondTheme.colors
    Slider(
        value = yuan.toFloat(),
        onValueChange = { onChange(it.roundToInt()) },
        valueRange = 0f..MAX_PRICE_YUAN.toFloat(),
        thumb = {
            Box(
                Modifier
                    .size(24.dp)
                    .pondShadow(PondShadows.bubble, PondTheme.shapes.circle)
                    .background(colors.surface, PondTheme.shapes.circle)
                    .border(2.dp, colors.primary, PondTheme.shapes.circle),
            )
        },
        track = { state ->
            val range = state.valueRange
            val fraction = ((state.value - range.start) / (range.endInclusive - range.start)).coerceIn(0f, 1f)
            Canvas(Modifier.fillMaxWidth().height(4.dp)) {
                val r = CornerRadius(size.height / 2)
                drawRoundRect(colors.border, cornerRadius = r)
                drawRoundRect(colors.primary, size = Size(size.width * fraction, size.height), topLeft = Offset.Zero, cornerRadius = r)
            }
        },
        modifier = Modifier.fillMaxWidth().testTag("market_filter_price_slider"),
    )
}

/** Lays the content out [side] wider on both sides than its parent, over the parent's padding. */
private fun Modifier.bleed(side: Dp): Modifier = layout { measurable, constraints ->
    val extra = (side * 2).roundToPx()
    val placeable = measurable.measure(constraints.copy(maxWidth = constraints.maxWidth + extra, minWidth = constraints.minWidth + extra))
    layout(placeable.width - extra, placeable.height) { placeable.place(-extra / 2, 0) }
}
