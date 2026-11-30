package io.github.e2e_next.pond.ui.components

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondSpacing
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * One tab of [PondTabBar]. [label] is not drawn: the kit's tabs are icons only, and the label is the
 * tab's contentDescription, what TalkBack and turtle read. [testTag] is the tab's own id (`tab_cart`).
 * [selectedIcon] is drawn as it is (Primary with white details), [icon] is tinted Greyscale/900.
 * [avatarPath] makes the tab the kit's avatar tab instead (the Me tab).
 */
class TabBarItem(
    val label: String,
    val testTag: String,
    val icon: Painter? = null,
    val selectedIcon: Painter? = null,
    /** Shows `tab_badge` with this count when it is above 0. */
    val badge: Int = 0,
    val avatar: Boolean = false,
    val avatarPath: String? = null,
)

/**
 * The kit's Bottom Tabs: a white bar with a 2 high Greyscale/100 line on top, the tabs in 72 wide
 * cells, 24 icons 26 below the line. The selected tab's icon is filled in Primary (an avatar gets a
 * Primary/400 ring) and a 24 by 2 Primary bar sits on the line above it. 61 high above Android's
 * navigation bar, whose height it adds below.
 * Every tab has the same child ids, `tab_icon` and `tab_badge`, so a test chains `tab_cart` > `tab_badge`.
 */
@Composable
fun PondTabBar(items: List<TabBarItem>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    val colors = PondTheme.colors
    Box(
        modifier
            .fillMaxWidth()
            .background(colors.surface)
            .navigationBarsPadding()
            .height(PondSpacing.tabBarHeight),
    ) {
        // The line on top; the selected tab's bar is drawn over it.
        Box(Modifier.fillMaxWidth().height(2.dp).background(colors.divider))
        Row(Modifier.fillMaxWidth().fillMaxHeight().padding(horizontal = 8.dp).selectableGroup()) {
            items.forEachIndexed { index, item ->
                val selected = index == selectedIndex
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .selectable(selected = selected, role = Role.Tab, onClick = { onSelect(index) })
                        .semantics { contentDescription = item.label }
                        .testTag(item.testTag),
                ) {
                    Box(Modifier.align(Alignment.TopCenter).padding(top = 26.dp)) {
                        TabIcon(item, selected)
                        if (item.badge > 0) {
                            PondBadge(
                                count = item.badge,
                                testTag = "tab_badge",
                                modifier = Modifier.align(Alignment.TopEnd).offset(x = 10.dp, y = (-10).dp),
                            )
                        }
                    }
                    if (selected) {
                        Box(Modifier.align(Alignment.TopCenter).size(width = 24.dp, height = 2.dp).background(colors.primary))
                    }
                }
            }
        }
    }
}

@Composable
private fun TabIcon(item: TabBarItem, selected: Boolean) {
    val iconModifier = Modifier.size(24.dp).testTag("tab_icon")
    when {
        // The ring goes outside the 24 circle, so a selected avatar does not move.
        item.avatar -> Box(iconModifier, contentAlignment = Alignment.Center) {
            PondAvatar(
                imagePath = item.avatarPath,
                size = 24.dp,
                ring = if (selected) PondTheme.colors.ring else null,
                modifier = Modifier.wrapContentSize(unbounded = true),
            )
        }
        selected && item.selectedIcon != null -> Image(item.selectedIcon, contentDescription = null, modifier = iconModifier)
        item.icon != null -> Icon(item.icon, contentDescription = null, tint = PondTheme.colors.icon, modifier = iconModifier)
    }
}
