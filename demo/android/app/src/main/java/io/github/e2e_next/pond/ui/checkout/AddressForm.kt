package io.github.e2e_next.pond.ui.checkout

import android.os.Build
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.LinearLayout
import androidx.compose.foundation.layout.WindowInsets as ComposeInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.res.ResourcesCompat
import androidx.core.widget.doAfterTextChanged
import io.github.e2e_next.pond.R

/** Where the address form's focus goes when the page asks, for a tap outside the fields. */
class AddressFormFocus {
    internal var root: LinearLayout? = null

    /** The focus leaves the fields for the form, which draws nothing for it, and the keyboard goes. */
    fun clear() {
        val root = root ?: return
        val focused = root.findFocus() as? EditText ?: return
        root.requestFocus()
        hideKeyboard(focused)
    }
}

/**
 * The address form, Android EditTexts from `res/layout/checkout_form.xml` drawn as the kit's Input:
 * each placeholder is the field's Android hint, which stays in the tree once the field is filled
 * (Compose has no hint to give a text field; demo/TRAITS.md). Typed text is Inter Medium, as Pond's
 * Compose fields have it, the hint Inter Regular. Full name has the focus and the keyboard as the
 * page first opens. Postcode's Done and a hardware ENTER in it place the order. While the order is
 * on its way the fields are disabled and faded, and the focus waits on the form itself, so that it
 * comes back to the field it left rather than moving to another control. The page scrolls so that the
 * field with the focus and the one after it are above Place order, as the focus moves and as the
 * keyboard comes up: the page's scroll does not follow the focus of an Android View by itself.
 */
@Composable
fun AddressForm(state: CheckoutState, vm: CheckoutViewModel, focus: AddressFormFocus, modifier: Modifier = Modifier) {
    val values = listOf(state.name, state.phone, state.line1, state.city, state.postcode)
    var opened by rememberSaveable { mutableStateOf(false) }
    var form by remember { mutableStateOf<LinearLayout?>(null) }
    var focused by remember { mutableIntStateOf(-1) }
    val inView = remember { BringIntoViewRequester() }
    val keyboard = ComposeInsets.ime.getBottom(LocalDensity.current)
    LaunchedEffect(focused, keyboard) {
        val fields = form?.fields() ?: return@LaunchedEffect
        val field = fields.getOrNull(focused) ?: return@LaunchedEffect
        val next = fields.getOrElse(focused + 1) { field }
        inView.bringIntoView(Rect(0f, field.top.toFloat(), field.width.toFloat(), next.bottom.toFloat()))
    }
    AndroidView(
        modifier = modifier.fillMaxWidth().bringIntoViewRequester(inView),
        factory = { context ->
            val root = LayoutInflater.from(context).inflate(R.layout.checkout_form, null, false) as LinearLayout
            val regular = ResourcesCompat.getFont(context, R.font.inter_regular)
            val medium = ResourcesCompat.getFont(context, R.font.inter_medium)
            val setters = listOf(vm::onName, vm::onPhone, vm::onLine1, vm::onCity, vm::onPostcode)
            root.fields().forEachIndexed { index, field ->
                field.typeface = regular
                field.setOnFocusChangeListener { _, has ->
                    if (has) focused = index else if (focused == index) focused = -1
                }
                field.doAfterTextChanged { text ->
                    field.typeface = if (text.isNullOrEmpty()) regular else medium
                    setters[index](text?.toString().orEmpty())
                }
            }
            val postcode = root.fields().last()
            postcode.setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_DONE) {
                    vm.place()
                    true
                } else {
                    false
                }
            }
            postcode.setOnKeyListener { _, keyCode, event ->
                if (keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER) {
                    if (event.action == KeyEvent.ACTION_UP) vm.place()
                    true
                } else {
                    false
                }
            }
            focus.root = root
            form = root
            if (!opened) {
                opened = true
                val name = root.fields().first()
                name.post {
                    name.requestFocus()
                    showKeyboard(name)
                }
            }
            root
        },
        update = { root ->
            val fields = root.fields()
            fields.forEachIndexed { index, field -> if (field.text.toString() != values[index]) field.setText(values[index]) }
            val placing = state.placing
            if (placing) {
                (root.findFocus() as? EditText)?.let { field ->
                    root.tag = field
                    root.requestFocus()
                    hideKeyboard(field)
                }
            }
            fields.forEach { it.isEnabled = !placing }
            root.alpha = if (placing) DISABLED_ALPHA else 1f
            if (!placing) {
                (root.tag as? EditText)?.requestFocus()
                root.tag = null
            }
        },
    )
}

private fun LinearLayout.fields(): List<EditText> = (0 until childCount).map { getChildAt(it) as EditText }

private fun showKeyboard(view: View) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        view.windowInsetsController?.show(WindowInsets.Type.ime())
    } else {
        view.context.getSystemService(InputMethodManager::class.java).showSoftInput(view, 0)
    }
}

private fun hideKeyboard(view: View) {
    view.context.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(view.windowToken, 0)
}

/** The faded look of a disabled control, as the kit's button fades to Primary/200. */
private const val DISABLED_ALPHA = 0.5f
