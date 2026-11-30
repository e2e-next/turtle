package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/** One tab of [PondTabBar]. [testTag] is the tab's own id (`tab_cart`); its children share `tab_icon`, `tab_label`. */
class TabBarItem(
    val label: String,
    val icon: Painter,
    val selectedIcon: Painter,
    val testTag: String,
    /** Shows `tab_badge` with this count when it is above 0. */
    val badge: Int = 0,
)

/**
 * The bottom tab bar: a divider on top, then each tab's icon over its label, primary when selected and
 * Greyscale/400 when not. Every tab has the same child ids, so a test chains `tab_cart` > `tab_badge`.
 */
@Composable
fun PondTabBar(items: List<TabBarItem>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    val colors = PondTheme.colors
    Column(modifier.fillMaxWidth().background(colors.background).navigationBarsPadding()) {
        HorizontalDivider(thickness = 1.dp, color = colors.divider)
        Row(
            horizontalArrangement = Arrangement.SpaceEvenly,
            modifier = Modifier.fillMaxWidth().height(PondSpacing.tabBarHeight).selectableGroup(),
        ) {
            items.forEachIndexed { index, item ->
                val selected = index == selectedIndex
                val tint = if (selected) colors.primary else colors.textTertiary
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .selectable(selected = selected, role = Role.Tab, onClick = { onSelect(index) })
                        .testTag(item.testTag),
                ) {
                    Box {
                        Icon(
                            if (selected) item.selectedIcon else item.icon,
                            contentDescription = null,
                            tint = tint,
                            modifier = Modifier.size(24.dp).testTag("tab_icon"),
                        )
                        if (item.badge > 0) {
                            PondBadge(
                                count = item.badge,
                                testTag = "tab_badge",
                                modifier = Modifier.align(Alignment.TopEnd).offset(x = 10.dp, y = (-6).dp),
                            )
                        }
                    }
                    Spacer(Modifier.height(4.dp))
                    Text(
                        item.label,
                        style = if (selected) PondTheme.type.bodySmallSemibold else PondTheme.type.bodySmallMedium,
                        color = tint,
                        maxLines = 1,
                        modifier = Modifier.testTag("tab_label"),
                    )
                }
            }
        }
    }
}
