package io.github.e2e_next.pond.ui.item

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavController
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.Item
import io.github.e2e_next.pond.ui.components.ErrorState
import io.github.e2e_next.pond.ui.components.LoadingState
import io.github.e2e_next.pond.ui.components.PondAvatar
import io.github.e2e_next.pond.ui.components.PondCard
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.market.Topic
import io.github.e2e_next.pond.ui.market.price
import io.github.e2e_next.pond.ui.theme.PondPalette
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * An item, composed from the kit's 5.1 Explore - Post: its white top bar with back and the topic as
 * a tag, and the post card on Greyscale/50 (radius 20, 16 inside, parts 16 apart) holding the seller
 * as the card's author, the photos in its 16-radius square, turned sideways one by one with the
 * kit's video pill ("1/3") in the corner, the title, price, stock and description as its caption.
 * At the foot, on white: the quantity between minus and plus in the kit's 52 field squares, and
 * Add to cart as its Primary button. Adding sends the cart's quantity and the chosen one together
 * (PUT /cart/items/{id}) and sets the cart tab's badge from the answer.
 */
@Composable
fun ItemScreen(nav: NavController, itemId: String) {
    val container = appContainer()
    val vm: ItemViewModel = viewModel { ItemViewModel(container.api, itemId, onCart = { container.cartCount.value = it }) }
    val state by vm.state.collectAsStateWithLifecycle()
    val colors = PondTheme.colors
    val item = state.item

    Column(Modifier.fillMaxSize().background(colors.backgroundMuted).screenRoot()) {
        PondTopBar(
            title = item?.let { Topic.of(it.topic) }?.let { stringResource(R.string.item_tag, stringResource(it.label)) },
            titleTestTag = "item_topic",
            onBack = { nav.popBackStack() },
            backTestTag = "item_back",
            containerColor = colors.surface,
        )
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                state.loading -> LoadingState(testTag = "item_loading")
                state.error || item == null -> ErrorState(onRetry = vm::load, testTag = "item_error", retryTestTag = "item_retry")
                else -> ItemCard(item, state.inCart)
            }
        }
        if (item != null && !state.loading && !state.error) {
            AddBar(state, onLess = vm::less, onMore = vm::more, onAdd = vm::add)
        }
    }
}

@Composable
private fun ItemCard(item: Item, inCart: Int) {
    val colors = PondTheme.colors
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(PondSpacing.gutter),
    ) {
        PondCard(testTag = "item_card") {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(PondSpacing.s)) {
                PondAvatar(item.seller.avatar, size = 32.dp, testTag = "item_seller_avatar")
                Text(item.seller.name, style = PondTheme.type.captionLarge, color = colors.textPrimary, modifier = Modifier.testTag("item_seller"))
            }
            Carousel(item.images.ifEmpty { listOf(item.image) })
            Column(verticalArrangement = Arrangement.spacedBy(PondSpacing.s)) {
                Text(item.title, style = PondTheme.type.heading4, color = colors.textPrimary, modifier = Modifier.testTag("item_title"))
                Text(
                    price(LocalResources.current, item.price),
                    style = PondTheme.type.bodyLargeBold,
                    color = colors.primaryText,
                    modifier = Modifier.testTag("item_price"),
                )
                Text(item.description, style = PondTheme.type.textMedium, color = colors.textPrimary, modifier = Modifier.testTag("item_description"))
                Row(horizontalArrangement = Arrangement.spacedBy(PondSpacing.xs)) {
                    Text(
                        if (item.stock > 0) pluralStringResource(R.plurals.item_stock, item.stock, item.stock) else stringResource(R.string.item_sold_out),
                        style = PondTheme.type.textSmall,
                        color = if (item.stock > 0) colors.textTertiary else colors.error,
                        modifier = Modifier.testTag("item_stock"),
                    )
                    if (inCart > 0) {
                        Text("·", style = PondTheme.type.textSmall, color = colors.textTertiary)
                        Text(
                            stringResource(R.string.item_in_cart, inCart),
                            style = PondTheme.type.textSmall,
                            color = colors.textTertiary,
                            modifier = Modifier.testTag("item_in_cart"),
                        )
                    }
                }
            }
        }
    }
}

/** The photos, one per page, with the kit's video pill counting them when there is more than one. */
@Composable
private fun Carousel(images: List<String>) {
    val api = appContainer().api
    val pager = rememberPagerState { images.size }
    Box(
        Modifier
            .fillMaxWidth()
            .aspectRatio(1f)
            .clip(PondTheme.shapes.image)
            .background(PondTheme.colors.imagePlaceholder),
    ) {
        HorizontalPager(state = pager, modifier = Modifier.fillMaxSize().testTag("item_carousel")) { page ->
            AsyncImage(
                model = api.imageUrl(images[page]),
                contentDescription = stringResource(R.string.item_photo, page + 1, images.size),
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize().testTag("item_photo"),
            )
        }
        if (images.size > 1) {
            // 5.1's "0:32" pill on a video: Greyscale/500, radius 12, 4 by 12 inside, Inter Medium 12/16 in Greyscale/300.
            Text(
                stringResource(R.string.item_photo_count, pager.currentPage + 1, images.size),
                style = PondTheme.type.captionSmall,
                color = PondPalette.Greyscale300,
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(PondSpacing.l)
                    .background(PondTheme.colors.textSecondary, PondTheme.shapes.control)
                    .padding(horizontal = PondSpacing.m, vertical = PondSpacing.xs)
                    .testTag("item_photo_count"),
            )
        }
    }
}

@Composable
private fun AddBar(state: ItemState, onLess: () -> Unit, onMore: () -> Unit, onAdd: () -> Unit) {
    val colors = PondTheme.colors
    val item = state.item ?: return
    val canAdd = state.available > 0
    Column(
        verticalArrangement = Arrangement.spacedBy(PondSpacing.m),
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.surface)
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(horizontal = PondSpacing.gutter, vertical = PondSpacing.l),
    ) {
        if (state.added) {
            Text(
                stringResource(R.string.item_added),
                style = PondTheme.type.bodySmall,
                color = colors.primaryText,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().testTag("item_added"),
            )
        } else if (state.addFailed) {
            Text(
                state.addError ?: stringResource(R.string.common_error_network),
                style = PondTheme.type.bodySmall,
                color = colors.error,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().testTag("item_add_error"),
            )
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(PondSpacing.m)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                StepButton(
                    painterResource(R.drawable.ic_minus),
                    stringResource(R.string.item_quantity_less),
                    enabled = canAdd && state.quantity > 1,
                    onClick = onLess,
                    testTag = "item_quantity_less",
                )
                Text(
                    state.quantity.toString(),
                    style = PondTheme.type.heading5,
                    color = if (canAdd) colors.textPrimary else colors.textTertiary,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.width(40.dp).testTag("item_quantity"),
                )
                StepButton(
                    painterResource(R.drawable.ic_plus_line),
                    stringResource(R.string.item_quantity_more),
                    enabled = canAdd && state.quantity < state.available,
                    onClick = onMore,
                    testTag = "item_quantity_more",
                )
            }
            PrimaryButton(
                text = when {
                    canAdd -> stringResource(R.string.item_add)
                    item.stock == 0 -> stringResource(R.string.item_sold_out)
                    else -> stringResource(R.string.item_all_in_cart)
                },
                onClick = onAdd,
                testTag = "item_add",
                enabled = canAdd,
                loading = state.adding,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

/** A 52 square as the kit's fields: Greyscale/50, a Greyscale/100 line, radius 12, a 24 icon. */
@Composable
private fun StepButton(icon: Painter, label: String, enabled: Boolean, onClick: () -> Unit, testTag: String) {
    val colors = PondTheme.colors
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(PondSpacing.controlHeight)
            .clip(PondTheme.shapes.control)
            .background(colors.surfaceMuted)
            .border(1.dp, colors.border, PondTheme.shapes.control)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .testTag(testTag),
    ) {
        Icon(icon, contentDescription = label, tint = if (enabled) colors.icon else colors.textTertiary, modifier = Modifier.size(24.dp))
    }
}
