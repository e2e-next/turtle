package io.github.e2e_next.pond.ui.theme

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp

/** Corner radii measured on the kit: 14 on fields and buttons, 20 on image cards, 24 on sheets. */
@Immutable
data class PondShapes(
    val small: Shape = RoundedCornerShape(8.dp),
    val control: Shape = RoundedCornerShape(14.dp),
    val card: Shape = RoundedCornerShape(20.dp),
    val sheet: Shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
    val dialog: Shape = RoundedCornerShape(24.dp),
    val pill: Shape = CircleShape,
)

/** The kit's spacing, in dp from its pt one to one. */
object PondSpacing {
    val gutter = 24.dp
    val xs = 4.dp
    val s = 8.dp
    val m = 12.dp
    val l = 16.dp
    val xl = 24.dp
    val xxl = 32.dp
    val controlHeight = 52.dp
    val topBarHeight = 56.dp
    val tabBarHeight = 64.dp
}
