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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.e2e_next.pond.ui.theme.PondTheme

/** One tab of [PondSegmentedTabs]: its text and its id (`feed_tab_latest`), a literal at the call site. */
class SegmentedTab(val label: String, val testTag: String)

/**
 * The kit's segmented control (2.3 OTP Verification's Email / Phone): equal tabs across the width,
 * 44 high, the text in Tittle/Large 11 from the top, Primary when selected and Text/Secondary when
 * not, and 12 under it a 1 high line, Primary under the selected tab and Greyscale/100 under the others
 * (the kit's Gray #E4E4E4, a shade apart).
 * Each tab is selectable, so TalkBack and turtle read which one is.
 */
@Composable
fun PondSegmentedTabs(
    tabs: List<SegmentedTab>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = PondTheme.colors
    Row(
        horizontalArrangement = Arrangement.spacedBy(1.dp),
        modifier = modifier.fillMaxWidth().height(44.dp).selectableGroup(),
    ) {
        tabs.forEachIndexed { index, tab ->
            val selected = index == selectedIndex
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .selectable(selected = selected, role = Role.Tab, onClick = { onSelect(index) })
                    .testTag(tab.testTag),
            ) {
                Spacer(Modifier.height(11.dp))
                Text(
                    tab.label,
                    style = PondTheme.type.titleLarge,
                    color = if (selected) colors.primaryText else colors.textSecondary,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    modifier = Modifier.padding(horizontal = 8.dp),
                )
                Spacer(Modifier.weight(1f))
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(1.dp)
                        .background(if (selected) colors.primary else colors.divider, PondTheme.shapes.small),
                )
            }
        }
    }
}
