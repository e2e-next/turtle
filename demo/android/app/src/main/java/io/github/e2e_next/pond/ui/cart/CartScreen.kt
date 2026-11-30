package io.github.e2e_next.pond.ui.cart

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavController
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.Cart
import io.github.e2e_next.pond.data.Coupon
import io.github.e2e_next.pond.data.Line
import io.github.e2e_next.pond.ui.CheckoutRoute
import io.github.e2e_next.pond.ui.MarketRoute
import io.github.e2e_next.pond.ui.components.PageEmptyState
import io.github.e2e_next.pond.ui.components.PageErrorState
import io.github.e2e_next.pond.ui.components.PondDialog
import io.github.e2e_next.pond.ui.components.PondTextField
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.SmallButton
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.market.price
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The Cart tab, composed from the kit's 6.4 Activity on white: under 4.11 Chat's top bar, sections
 * 24 apart, each named in Headline 4 and Greyscale/500, their rows 16 apart with a Greyscale/100 line
 * under each. A line is an Activity row: the item's photo in the Activity's 40 circle, its title in
 * Body/medium and price in Primary, the quantity between minus and plus in the kit's field squares,
 * and at the right, in the place of the Activity's 48 thumbnail, Remove (Iconly Delete) in 4.11's 48
 * field square, which asks first in the kit-style dialog. Coupons: 4.11's search row (the field with
 * its 24 icon, and the 48 square, here Apply), the server's error under the row, then each coupon as
 * an Activity row (a Primary/50 circle with Iconly Ticket, its code and what it takes off) ending in
 * the kit's small button, Use or Remove, the same width either way. The summary is 7.4 Edit
 * Profile's label and value rows, Subtotal, Discount and Total, and Checkout, the kit's Primary
 * button, 24 under them; the page ends on the kit's Bottom Tabs alone. Empty and failing as 3.4
 * Password Changed, with the button at the foot; loading as the item page, the lines' shapes in the
 * kit's Gray.
 */
@Composable
fun CartScreen(nav: NavController) {
    val container = appContainer()
    val vm: CartViewModel = viewModel { CartViewModel(container.api, onCart = { container.cartCount.value = it }) }
    val state by vm.state.collectAsStateWithLifecycle()
    // Each time the tab shows, and on coming back from the market, an item or checkout; checkout
    // leaves the line its order was short of.
    LaunchedEffect(Unit) {
        val saved = nav.currentBackStackEntry?.savedStateHandle
        val shortItem = saved?.remove<String>(SHORT_ITEM_KEY)
        val shortText = saved?.remove<String>(SHORT_TEXT_KEY)
        vm.load(if (shortItem != null && shortText != null) shortItem to shortText else null)
    }

    val cart = state.cart
    val focusManager = LocalFocusManager.current
    Column(
        Modifier
            .fillMaxSize()
            .background(PondTheme.colors.background)
            // A tap outside the coupon field puts the keyboard away.
            .pointerInput(Unit) { detectTapGestures { focusManager.clearFocus() } }
            .screenRoot(),
    ) {
        PondTopBar(title = stringResource(R.string.cart_title), titleTestTag = "cart_title")
        // The tab bar under this page keeps the navigation bar's room already.
        Box(Modifier.weight(1f).fillMaxWidth().consumeWindowInsets(WindowInsets.navigationBars)) {
            when {
                cart == null && state.loading -> LoadingLines()
                // A server that answered with an error is not a connection that failed.
                cart == null && state.error == LoadError.Server -> PageEmptyState(
                    icon = painterResource(R.drawable.ic_danger),
                    title = stringResource(R.string.common_error_title),
                    message = stringResource(R.string.cart_error_server),
                    testTag = "cart_error",
                    actionText = stringResource(R.string.common_retry),
                    onAction = { vm.load() },
                    actionTestTag = "cart_retry",
                )
                cart == null -> PageErrorState(onRetry = { vm.load() }, testTag = "cart_error", retryTestTag = "cart_retry")
                cart.items.isEmpty() -> PageEmptyState(
                    icon = painterResource(R.drawable.ic_buy),
                    title = stringResource(R.string.cart_empty_title),
                    message = stringResource(R.string.cart_empty_message),
                    testTag = "cart_empty",
                    actionText = stringResource(R.string.cart_start_shopping),
                    onAction = { nav.navigate(MarketRoute) },
                    actionTestTag = "cart_start_shopping",
                )
                else -> CartContent(cart, state, vm, onCheckout = { nav.navigate(CheckoutRoute(total = cart.total, count = cart.count)) })
            }
        }
    }

    state.confirmRemove?.let { line ->
        PondDialog(
            title = stringResource(R.string.cart_remove_title),
            text = stringResource(R.string.cart_remove_text, line.item.title),
            confirmText = stringResource(R.string.cart_remove),
            onConfirm = vm::remove,
            dismissText = stringResource(R.string.cart_remove_keep),
            onDismissRequest = vm::cancelRemove,
            destructive = true,
            testTag = "cart_remove_dialog",
            titleTestTag = "cart_remove_title",
            textTestTag = "cart_remove_text",
            confirmTestTag = "cart_remove_confirm",
            dismissTestTag = "cart_remove_keep",
        )
    }
}

@Composable
private fun CartContent(cart: Cart, state: CartState, vm: CartViewModel, onCheckout: () -> Unit) {
    val scroll = rememberScrollState()
    LaunchedEffect(state.revealLines) {
        if (state.revealLines) {
            scroll.animateScrollTo(0)
            vm.linesRevealed()
        }
    }
    Column(
        verticalArrangement = Arrangement.spacedBy(PondSpacing.xl),
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(scroll)
            .padding(start = PondSpacing.gutter, end = PondSpacing.gutter, top = PondSpacing.s, bottom = PondSpacing.xl),
    ) {
        Section(pluralStringResource(R.plurals.cart_items, cart.count, cart.count), titleTestTag = "cart_count") {
            cart.items.forEach { line ->
                Rowed {
                    LineRow(
                        line = line,
                        busy = state.busyItem == line.item.id,
                        problem = state.lineProblem?.takeIf { it.first == line.item.id }?.second,
                        onLess = { vm.less(line) },
                        onMore = { vm.more(line) },
                        onRemove = { vm.askRemove(line) },
                    )
                }
            }
        }
        Section(stringResource(R.string.cart_coupons), titleTestTag = "cart_coupons_title") {
            CouponField(state, vm)
            cart.coupons.forEach { coupon ->
                Rowed {
                    CouponRow(
                        coupon,
                        applied = true,
                        enabled = !state.couponBusy,
                        onClick = { vm.removeCoupon(coupon.code) },
                        rowTestTag = "cart_coupon",
                        codeTestTag = "cart_coupon_code",
                        titleTestTag = "cart_coupon_title",
                        buttonTestTag = "cart_coupon_remove",
                    )
                }
            }
            cart.availableCoupons.forEach { coupon ->
                Rowed {
                    CouponRow(
                        coupon,
                        applied = false,
                        enabled = !state.couponBusy,
                        onClick = { vm.use(coupon.code) },
                        rowTestTag = "cart_offer",
                        codeTestTag = "cart_offer_code",
                        titleTestTag = "cart_offer_title",
                        buttonTestTag = "cart_offer_use",
                    )
                }
            }
        }
        Section(stringResource(R.string.cart_summary), titleTestTag = "cart_summary_title") {
            Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.m), modifier = Modifier.testTag("cart_summary")) {
                SummaryRow(stringResource(R.string.cart_subtotal), money(cart.subtotal), valueTestTag = "cart_subtotal")
                SummaryRow(
                    stringResource(R.string.cart_discount),
                    if (cart.discount > 0) stringResource(R.string.cart_discount_value, money(cart.discount)) else money(0),
                    valueTestTag = "cart_discount",
                )
                SummaryRow(stringResource(R.string.cart_total), money(cart.total), valueTestTag = "cart_total")
            }
        }
        PrimaryButton(text = stringResource(R.string.cart_checkout), onClick = onCheckout, testTag = "cart_checkout")
    }
}

/** An Activity section: its name in Headline 4 and Greyscale/500, the rows 16 under it and 16 apart. */
@Composable
private fun Section(title: String, titleTestTag: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.l)) {
        Text(title, style = PondTheme.type.heading4, color = PondTheme.colors.textSecondary, modifier = Modifier.testTag(titleTestTag))
        content()
    }
}

/** A row and the Activity's Greyscale/100 line 16 under it. */
@Composable
private fun Rowed(content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.l)) {
        content()
        Box(Modifier.fillMaxWidth().height(1.dp).background(PondTheme.colors.divider))
    }
}

@Composable
private fun LineRow(
    line: Line,
    busy: Boolean,
    problem: Problem?,
    onLess: () -> Unit,
    onMore: () -> Unit,
    onRemove: () -> Unit,
) {
    val colors = PondTheme.colors
    Row(horizontalArrangement = Arrangement.spacedBy(PondSpacing.l), modifier = Modifier.fillMaxWidth().testTag("cart_item")) {
        AsyncImage(
            model = appContainer().api.imageUrl(line.item.image),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier
                .size(40.dp)
                .clip(PondTheme.shapes.circle)
                .background(colors.imagePlaceholder)
                .testTag("cart_item_photo"),
        )
        Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.xs), modifier = Modifier.weight(1f)) {
            Text(
                line.item.title,
                style = PondTheme.type.bodyMedium,
                color = colors.textPrimary,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.testTag("cart_item_title"),
            )
            Text(money(line.item.price), style = PondTheme.type.bodyMediumBold, color = colors.primaryText, modifier = Modifier.testTag("cart_item_price"))
            // 8 between the squares and the count: Compose reports a square smaller than 48 with its
            // touch area (8 more each side), so the three stay apart for leftOf and rightOf.
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(PondSpacing.s),
                modifier = Modifier.padding(top = PondSpacing.xs),
            ) {
                StepButton(
                    painterResource(R.drawable.ic_minus),
                    stringResource(R.string.cart_quantity_less),
                    enabled = !busy && line.quantity > 1,
                    onClick = onLess,
                    testTag = "cart_item_less",
                )
                Text(
                    line.quantity.toString(),
                    style = PondTheme.type.heading5,
                    color = colors.textPrimary,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.width(32.dp).testTag("cart_item_quantity"),
                )
                StepButton(
                    painterResource(R.drawable.ic_plus_line),
                    stringResource(R.string.cart_quantity_more),
                    enabled = !busy,
                    onClick = onMore,
                    testTag = "cart_item_more",
                )
            }
            if (problem != null) {
                Text(
                    problem.text(),
                    style = PondTheme.type.textSmall,
                    color = colors.error,
                    modifier = Modifier.padding(top = PondSpacing.xs).testTag("cart_item_error"),
                )
            }
        }
        FieldSquare(
            icon = painterResource(R.drawable.ic_delete),
            label = stringResource(R.string.cart_remove),
            enabled = !busy,
            onClick = onRemove,
            testTag = "cart_item_remove",
        )
    }
}

/**
 * 4.11 Chat's square beside its search field: 48, radius 12, Greyscale/50 with a 1 Greyscale/100
 * line inside, a 24 icon in Greyscale/900. [label] is what TalkBack and turtle read; [loading] shows
 * the kit's Primary spinner in place of the icon.
 */
@Composable
private fun FieldSquare(icon: Painter, label: String, enabled: Boolean, onClick: () -> Unit, testTag: String, loading: Boolean = false) {
    val colors = PondTheme.colors
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(48.dp)
            .clip(PondTheme.shapes.control)
            .background(colors.surfaceMuted)
            .border(1.dp, colors.border, PondTheme.shapes.control)
            .clickable(enabled = enabled, role = Role.Button, onClick = { if (!loading) onClick() })
            .semantics { contentDescription = label }
            .testTag(testTag),
    ) {
        if (loading) {
            CircularProgressIndicator(color = colors.primary, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
        } else {
            Icon(icon, contentDescription = null, tint = colors.icon, modifier = Modifier.size(24.dp))
        }
    }
}

/** The item page's quantity square at the kit's small size: 32, radius 8, Greyscale/50 with a Greyscale/100 line. */
@Composable
private fun StepButton(icon: Painter, label: String, enabled: Boolean, onClick: () -> Unit, testTag: String) {
    val colors = PondTheme.colors
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(32.dp)
            .clip(PondTheme.shapes.small)
            .background(colors.surfaceMuted)
            .border(1.dp, colors.border, PondTheme.shapes.small)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .testTag(testTag),
    ) {
        Icon(icon, contentDescription = label, tint = if (enabled) colors.icon else colors.textTertiary, modifier = Modifier.size(16.dp))
    }
}

/**
 * 4.11 Chat's search row: the field (48 high, its 24 icon 16 in, here Iconly Ticket, the text 56 in)
 * and, 16 to its right, the 48 square, here Apply. A refusal turns the field's line coral and shows
 * under the whole row, from the page's margin; tapped with nothing typed, it says so there.
 */
@Composable
private fun CouponField(state: CartState, vm: CartViewModel) {
    val colors = PondTheme.colors
    val problem = state.couponProblem
    Column {
        Row(horizontalArrangement = Arrangement.spacedBy(PondSpacing.l), verticalAlignment = Alignment.CenterVertically) {
            PondTextField(
                value = state.couponCode,
                onValueChange = vm::onCouponCodeChange,
                placeholder = stringResource(R.string.cart_coupon_placeholder),
                testTag = "cart_coupon_field",
                height = PondSpacing.controlHeightSmall,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, imeAction = ImeAction.Done),
                onEnter = vm::applyTyped,
                leading = {
                    Icon(painterResource(R.drawable.ic_ticket), contentDescription = null, tint = colors.icon, modifier = Modifier.size(24.dp))
                },
                // The field's own error would sit 4 inside the margin and wrap at the field's width:
                // only its coral line is drawn here, over the field's.
                modifier = Modifier
                    .weight(1f)
                    .then(if (problem != null) Modifier.border(1.dp, colors.error, PondTheme.shapes.control) else Modifier),
            )
            FieldSquare(
                icon = painterResource(R.drawable.ic_check),
                label = stringResource(R.string.cart_coupon_apply),
                enabled = true,
                onClick = vm::applyTyped,
                testTag = "cart_coupon_apply",
                loading = state.couponBusy && state.couponCode.isNotBlank(),
            )
        }
        if (problem != null) {
            Text(
                problem.text(),
                style = PondTheme.type.bodySmall,
                color = colors.error,
                modifier = Modifier.padding(top = PondSpacing.s).testTag("cart_coupon_error"),
            )
        }
    }
}

/**
 * An Activity row: the 40 circle with Iconly Ticket (Primary/50, filled Primary once applied, as the kit's
 * selected pill), the code over what it takes off, and the kit's small button: Use, or Remove in its tonal style,
 * both as wide as Remove is.
 */
@Composable
private fun CouponRow(
    coupon: Coupon,
    applied: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
    rowTestTag: String,
    codeTestTag: String,
    titleTestTag: String,
    buttonTestTag: String,
) {
    val colors = PondTheme.colors
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(PondSpacing.l),
        modifier = Modifier.fillMaxWidth().testTag(rowTestTag),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.size(40.dp).background(if (applied) colors.primary else colors.primaryContainer, PondTheme.shapes.circle),
        ) {
            Icon(
                painterResource(R.drawable.ic_ticket),
                contentDescription = null,
                tint = if (applied) colors.onPrimary else colors.primary,
                modifier = Modifier.size(20.dp),
            )
        }
        Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.xs), modifier = Modifier.weight(1f)) {
            Text(
                coupon.code,
                style = PondTheme.type.bodyMediumSemibold,
                color = colors.textPrimary,
                modifier = Modifier.testTag(codeTestTag),
            )
            Text(
                coupon.title,
                style = PondTheme.type.textSmall,
                color = colors.textTertiary,
                modifier = Modifier.testTag(titleTestTag),
            )
        }
        SmallButton(
            text = stringResource(if (applied) R.string.cart_coupon_remove else R.string.cart_coupon_use),
            onClick = onClick,
            testTag = buttonTestTag,
            tonal = applied,
            enabled = enabled,
            // Use as wide as Remove, so the buttons and the text beside them keep one edge.
            modifier = Modifier.widthIn(min = COUPON_BUTTON_WIDTH),
        )
    }
}

/**
 * 7.4 Edit Profile's label and value: Body/Large (Inter 14/24), the label in Greyscale/500, the value
 * 92 in and Greyscale/900 with a Greyscale/100 line 12 under it from there to the right; 48 apart
 * with the column's 12.
 */
@Composable
private fun SummaryRow(label: String, value: String, valueTestTag: String) {
    val colors = PondTheme.colors
    Row(Modifier.fillMaxWidth()) {
        Text(label, style = PondTheme.type.textLarge, color = colors.textSecondary, modifier = Modifier.width(SUMMARY_VALUE_START))
        Column(Modifier.weight(1f)) {
            Text(value, style = PondTheme.type.textLarge, color = colors.textPrimary, modifier = Modifier.testTag(valueTestTag))
            // The row 36 high with its line, as the kit's.
            Spacer(Modifier.height(11.dp))
            Box(Modifier.fillMaxWidth().height(1.dp).background(colors.divider))
        }
    }
}

/** Where 7.4 Edit Profile's values start, from the label's left. */
private val SUMMARY_VALUE_START = 92.dp

/** Remove, the wider of the two coupon buttons: its text in Button/Small and the kit's 40 each side. */
private val COUPON_BUTTON_WIDTH = 132.dp

/**
 * The cart on its way, as the item page and the market show theirs (the kit has no loader): the
 * section's name and two lines as they will stand, their photo and text in the kit's Gray at 50 %,
 * breathing slowly.
 */
@Composable
private fun LoadingLines() {
    val label = stringResource(R.string.common_loading)
    val pulse = rememberInfiniteTransition(label = "cart")
    val alpha by pulse.animateFloat(
        initialValue = 1f,
        targetValue = 0.5f,
        animationSpec = infiniteRepeatable(tween(800), RepeatMode.Reverse),
        label = "alpha",
    )
    val placeholder = PondTheme.colors.imagePlaceholder
    val fade = Modifier.graphicsLayer { this.alpha = alpha }
    Column(
        verticalArrangement = Arrangement.spacedBy(PondSpacing.l),
        modifier = Modifier
            .fillMaxSize()
            .padding(start = PondSpacing.gutter, end = PondSpacing.gutter, top = PondSpacing.s)
            .semantics { contentDescription = label }
            .testTag("cart_loading"),
    ) {
        Box(fade.size(width = 88.dp, height = 25.dp).background(placeholder, PondTheme.shapes.circle))
        repeat(2) {
            Rowed {
                Row(horizontalArrangement = Arrangement.spacedBy(PondSpacing.l)) {
                    Box(fade.size(40.dp).background(placeholder, PondTheme.shapes.circle))
                    Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.s), modifier = Modifier.weight(1f)) {
                        Box(fade.fillMaxWidth(0.8f).height(14.dp).background(placeholder, PondTheme.shapes.circle))
                        Box(fade.fillMaxWidth(0.3f).height(14.dp).background(placeholder, PondTheme.shapes.circle))
                        Box(fade.size(width = 104.dp, height = 32.dp).background(placeholder, PondTheme.shapes.small))
                    }
                    Box(fade.size(48.dp).background(placeholder, PondTheme.shapes.control))
                }
            }
        }
    }
}

@Composable
private fun money(fen: Long): String = price(LocalResources.current, fen)

@Composable
private fun Problem.text(): String = when (this) {
    is Problem.Server -> text
    Problem.Network -> stringResource(R.string.common_error_network)
    Problem.NoCode -> stringResource(R.string.cart_coupon_missing)
}
