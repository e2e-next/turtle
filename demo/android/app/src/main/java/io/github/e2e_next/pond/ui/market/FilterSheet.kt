package io.github.e2e_next.pond.ui.market

import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.widget.Switch
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.progressSemantics
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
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
 * screen: the title in Headline 4 36 under the sheet's top, a close icon at its right; then each
 * section as 5.2 Search's "Recent", its name in Headline 4 and "Clear" as its See All (Body/medium,
 * blue), its content 16 under it: the topics as the kit's pills, wrapping inside the sheet; the
 * highest price as a field ("Up to ¥" inside it) beside a slider, which follow each other; In stock
 * only with a switch; and Reset and Show items as the kit's buttons side by side, 48 high as in its
 * sheets. Sections go 16 apart. Nothing applies until Show items.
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

    PondBottomSheet(
        onDismissRequest = onDismiss,
        testTag = "market_filter_sheet",
        contentTop = 15.dp, // the title 36 under the sheet's top, as Share's
        exposeTestTags = false,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text(
                stringResource(R.string.market_filters),
                style = PondTheme.type.heading4,
                color = colors.textPrimary,
                modifier = Modifier.weight(1f).testTag("market_filter_title"),
            )
            // No label on purpose (demo/TRAITS.md): an icon-only control nothing names. Its 32 square
            // is centred on the title's line without making the line taller.
            Box(Modifier.height(TITLE_LINE).wrapContentHeight(unbounded = true)) {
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
        }
        Spacer(Modifier.height(PondSpacing.l))

        Section(R.string.market_filter_topic, onClear = { topic = null }, clearTestTag = "market_filter_topic_clear") {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(PondSpacing.s),
                verticalArrangement = Arrangement.spacedBy(PondSpacing.s),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Topic.entries.forEach { t ->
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
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(PondSpacing.l)) {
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
                    modifier = Modifier.width(PRICE_FIELD_WIDTH),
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
                    modifier = Modifier.weight(1f),
                )
            }
        }
        Spacer(Modifier.height(PondSpacing.l))

        val inStockLabel = stringResource(R.string.market_filter_in_stock)
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text(inStockLabel, style = PondTheme.type.heading4, color = colors.textPrimary, modifier = Modifier.weight(1f))
            InStockSwitch(checked = inStock, onCheckedChange = { inStock = it }, label = inStockLabel)
        }
        Spacer(Modifier.height(PondSpacing.xl))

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

/** Headline 4's line: 18/25.2. */
private val TITLE_LINE = 25.2.dp

/** Room for "Up to ¥" and four digits. */
private val PRICE_FIELD_WIDTH = 144.dp

/** A section as 5.2 Search's "Recent": the name in Headline 4, "Clear" at the right as its See All (Body/medium in blue), the content 16 under. */
@Composable
private fun Section(name: Int, onClear: () -> Unit, clearTestTag: String, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text(stringResource(name), style = PondTheme.type.heading4, color = PondTheme.colors.textPrimary, modifier = Modifier.weight(1f))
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
        Spacer(Modifier.height(PondSpacing.l))
        content()
    }
}

/**
 * The highest price, 0 to [MAX_PRICE_YUAN] in whole yuan. The kit has no slider, so it is drawn in
 * its manner: a 4 high Greyscale/100 line across its whole width, filled in Primary up to a white 24
 * thumb with a Primary ring and the kit's bubble shadow, which stays inside the line's ends. Its value
 * is the yuan (a SeekBar to UiAutomator), so turtle reads 40 for ¥40.
 */
@Composable
private fun PriceSlider(yuan: Int, onChange: (Int) -> Unit, modifier: Modifier = Modifier) {
    val colors = PondTheme.colors
    val change by rememberUpdatedState(onChange)
    val thumb = 24.dp
    val thumbPx = with(LocalDensity.current) { thumb.toPx() }
    BoxWithConstraints(
        modifier
            .height(thumb)
            .progressSemantics(yuan.toFloat(), 0f..MAX_PRICE_YUAN.toFloat())
            .semantics {
                setProgress { value ->
                    change(value.roundToInt().coerceIn(0, MAX_PRICE_YUAN))
                    true
                }
            }
            .testTag("market_filter_price_slider"),
    ) {
        val widthPx = constraints.maxWidth.toFloat()
        val toYuan = { x: Float -> (((x - thumbPx / 2) / (widthPx - thumbPx)).coerceIn(0f, 1f) * MAX_PRICE_YUAN).roundToInt() }
        val fraction = (yuan.toFloat() / MAX_PRICE_YUAN).coerceIn(0f, 1f)
        Canvas(
            Modifier
                .matchParentSize()
                .pointerInput(widthPx) { detectTapGestures { change(toYuan(it.x)) } }
                .pointerInput(widthPx) { detectHorizontalDragGestures { pointer, _ -> change(toYuan(pointer.position.x)) } },
        ) {
            val track = 4.dp.toPx()
            val top = (size.height - track) / 2
            val r = CornerRadius(track / 2)
            drawRoundRect(colors.border, topLeft = Offset(0f, top), size = Size(size.width, track), cornerRadius = r)
            drawRoundRect(colors.primary, topLeft = Offset(0f, top), size = Size(thumbPx / 2 + fraction * (size.width - thumbPx), track), cornerRadius = r)
        }
        Box(
            Modifier
                .offset(x = (maxWidth - thumb) * fraction)
                .size(thumb)
                .pondShadow(PondShadows.bubble, PondTheme.shapes.circle)
                .background(colors.surface, PondTheme.shapes.circle)
                .border(2.dp, colors.primary, PondTheme.shapes.circle),
        )
    }
}

/**
 * In stock only: a real android.widget.Switch, so that UiAutomator and turtle read it as a switch,
 * labelled "In stock only" and checked when on. The kit has no switch, so it is drawn in its manner
 * and in step with the slider: a 52 by 28 pill, Primary when on and Greyscale/200 when off, with a
 * white 24 thumb 2 inside it, the same size either way.
 */
@Composable
private fun InStockSwitch(checked: Boolean, onCheckedChange: (Boolean) -> Unit, label: String) {
    val colors = PondTheme.colors
    val on = colors.primary.toArgb()
    val off = colors.ornament.toArgb()
    val thumb = colors.surface.toArgb()
    val changed by rememberUpdatedState(onCheckedChange)
    AndroidView(
        factory = { context ->
            Switch(context).apply {
                val dp = resources.displayMetrics.density
                fun px(v: Int) = (v * dp).roundToInt()
                background = null
                showText = false
                switchMinWidth = 0
                minHeight = 0
                minimumHeight = 0
                setPadding(0, 0, 0, 0)
                trackDrawable = GradientDrawable().apply {
                    cornerRadius = px(14).toFloat()
                    color = ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(on, off))
                    setSize(px(52), px(28))
                    setPadding(px(2), 0, px(2), 0)
                }
                thumbDrawable = LayerDrawable(
                    arrayOf(
                        GradientDrawable().apply {
                            shape = GradientDrawable.OVAL
                            setColor(thumb)
                            setSize(px(24), px(24))
                        },
                    ),
                ).apply { setLayerInset(0, 0, px(2), 0, px(2)) }
                trackTintList = null
                thumbTintList = null
                setOnCheckedChangeListener { _, isChecked -> changed(isChecked) }
            }
        },
        update = { switch ->
            if (switch.isChecked != checked) switch.isChecked = checked
            switch.contentDescription = label
        },
    )
}
