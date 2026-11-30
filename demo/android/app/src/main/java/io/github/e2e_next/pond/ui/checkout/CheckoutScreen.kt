package io.github.e2e_next.pond.ui.checkout

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavController
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.CheckoutRoute
import io.github.e2e_next.pond.ui.cart.SHORT_ITEM_KEY
import io.github.e2e_next.pond.ui.cart.SHORT_TEXT_KEY
import io.github.e2e_next.pond.ui.components.PageEmptyState
import io.github.e2e_next.pond.ui.components.PondDialog
import io.github.e2e_next.pond.ui.components.PondTopBar
import io.github.e2e_next.pond.ui.components.PrimaryButton
import io.github.e2e_next.pond.ui.components.screenRoot
import io.github.e2e_next.pond.ui.market.price
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * Checkout, composed from the kit's 2.2 Sign Up and 3.3 New Password: back in the top bar, the title
 * in Heading 2 16 under it and the text in Body/medium 8 under that, the five fields 32 lower and 12
 * apart, and Place order, the kit's Primary button, at the foot 24 above the navigation bar (above
 * the keyboard while it is up). The fields are Android EditTexts ([AddressForm]). Name has the focus
 * and the keyboard as the page opens. Place order stays faded until every field has something in it;
 * while the order is on its way it turns, the fields fade and wait and back waits too. 409
 * out_of_stock and any other failure show in the kit-style dialog; out of stock goes back to the
 * cart with the short line marked. The order placed is the whole of 3.4 Password Changed, its
 * picture with Iconly Buy, and Done at the foot.
 */
@Composable
fun CheckoutScreen(nav: NavController, route: CheckoutRoute) {
    val container = appContainer()
    val vm: CheckoutViewModel = viewModel {
        CheckoutViewModel(container.api, onCart = { container.cartCount.value = it }, count = route.count, total = route.total)
    }
    val state by vm.state.collectAsStateWithLifecycle()
    val resources = LocalResources.current

    val order = state.order
    if (order != null) {
        BackHandler { nav.popBackStack() }
        Column(Modifier.fillMaxSize().background(PondTheme.colors.background).statusBarsPadding().screenRoot()) {
            PageEmptyState(
                icon = painterResource(R.drawable.ic_buy),
                title = stringResource(R.string.checkout_done_title),
                message = stringResource(R.string.checkout_done_message, order.id, price(resources, order.total)),
                testTag = "checkout_success",
                actionText = stringResource(R.string.checkout_done),
                onAction = { nav.popBackStack() },
                actionTestTag = "checkout_done",
            )
        }
        return
    }

    val formFocus = remember { AddressFormFocus() }
    // Leaving while the order is on its way would cancel it halfway: back waits for the answer.
    BackHandler(enabled = state.placing) {}
    Column(
        Modifier
            .fillMaxSize()
            .background(PondTheme.colors.background)
            // A tap on the page outside the fields puts the keyboard away.
            .pointerInput(Unit) { detectTapGestures { formFocus.clear() } }
            .screenRoot(),
    ) {
        PondTopBar(title = null, onBack = { if (!state.placing) nav.popBackStack() }, backTestTag = "checkout_back")
        Column(
            Modifier
                .weight(1f)
                .navigationBarsPadding()
                .imePadding(),
        ) {
            Column(
                Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = PondSpacing.gutter),
            ) {
                Spacer(Modifier.height(PondSpacing.l))
                Text(
                    stringResource(R.string.checkout_title),
                    style = PondTheme.type.heading2,
                    color = PondTheme.colors.textPrimary,
                    modifier = Modifier.testTag("checkout_title"),
                )
                Spacer(Modifier.height(PondSpacing.s))
                Text(
                    pluralStringResource(R.plurals.checkout_subtitle, state.count, state.count, price(resources, state.total)),
                    style = PondTheme.type.bodyMedium,
                    color = PondTheme.colors.textSecondary,
                    modifier = Modifier.testTag("checkout_subtitle"),
                )
                Spacer(Modifier.height(PondSpacing.xxl))
                AddressForm(state, vm, formFocus)
                Spacer(Modifier.height(PondSpacing.xl))
            }
            Column(Modifier.padding(start = PondSpacing.gutter, end = PondSpacing.gutter, bottom = PondSpacing.xl)) {
                if (state.placing) {
                    Text(
                        stringResource(R.string.checkout_placing),
                        style = PondTheme.type.bodySmall,
                        color = PondTheme.colors.textSecondary,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth().padding(bottom = PondSpacing.m).testTag("checkout_placing"),
                    )
                }
                PrimaryButton(
                    text = stringResource(R.string.checkout_submit),
                    onClick = vm::place,
                    testTag = "checkout_submit",
                    enabled = state.complete,
                    loading = state.placing,
                )
            }
        }
    }

    state.problem?.let { problem ->
        ProblemDialog(
            problem,
            onRetry = vm::place,
            onDismiss = vm::dismissProblem,
            onBackToCart = {
                // The cart marks the line the order was short of.
                if (problem is OrderProblem.OutOfStock && problem.itemId != null) {
                    nav.previousBackStackEntry?.savedStateHandle?.let {
                        it[SHORT_ITEM_KEY] = problem.itemId
                        it[SHORT_TEXT_KEY] = problem.text
                    }
                }
                nav.popBackStack()
            },
        )
    }
}

/** The kit-style dialog: out of stock goes back to the cart; anything else offers to try again. */
@Composable
private fun ProblemDialog(problem: OrderProblem, onRetry: () -> Unit, onDismiss: () -> Unit, onBackToCart: () -> Unit) {
    if (problem is OrderProblem.OutOfStock) {
        PondDialog(
            title = stringResource(R.string.checkout_stock_title),
            text = problem.text,
            confirmText = stringResource(R.string.checkout_back_to_cart),
            onConfirm = onBackToCart,
            onDismissRequest = onDismiss,
            testTag = "checkout_error",
            titleTestTag = "checkout_error_title",
            textTestTag = "checkout_error_text",
            confirmTestTag = "checkout_error_confirm",
        )
    } else {
        val text = when (problem) {
            is OrderProblem.Server -> problem.text ?: stringResource(R.string.checkout_failed_server)
            else -> stringResource(R.string.common_error_network)
        }
        PondDialog(
            title = stringResource(R.string.checkout_failed_title),
            text = text,
            confirmText = stringResource(R.string.common_retry),
            onConfirm = onRetry,
            dismissText = stringResource(R.string.common_cancel),
            onDismissRequest = onDismiss,
            testTag = "checkout_error",
            titleTestTag = "checkout_error_title",
            textTestTag = "checkout_error_text",
            confirmTestTag = "checkout_error_confirm",
            dismissTestTag = "checkout_error_cancel",
        )
    }
}
