package io.github.e2e_next.pond.ui.theme

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp

/** Corner radii as the kit's frames draw them. */
@Immutable
data class PondShapes(
    /** Small buttons (Edit Profile, Follow). */
    val small: Shape = RoundedCornerShape(8.dp),
    /** The like, comment and share pills, and chips. */
    val pill: Shape = RoundedCornerShape(10.dp),
    /** Buttons, text fields, code boxes, icon buttons, list rows. */
    val control: Shape = RoundedCornerShape(12.dp),
    /** A photo inside a card. */
    val image: Shape = RoundedCornerShape(16.dp),
    /** Cards and story tiles. */
    val card: Shape = RoundedCornerShape(20.dp),
    /** Bottom sheets and dialogs float with every corner at 32. */
    val sheet: Shape = RoundedCornerShape(32.dp),
    val circle: Shape = CircleShape,
)

/** A drop shadow as Figma gives it: offset, blur, spread and colour. */
@Immutable
data class PondShadow(val offset: DpOffset, val blur: Dp, val spread: Dp, val color: Color)

/** The kit's shadows. */
object PondShadows {
    /** A small white bubble over a photo or a row (the chat list's last message). */
    val bubble = PondShadow(DpOffset(0.dp, 4.dp), 8.dp, 0.dp, PondPalette.Shadow.copy(alpha = 0.06f))

    /** A bottom sheet, cast upwards. */
    val sheet = PondShadow(DpOffset(0.dp, (-4).dp), 32.dp, 4.dp, PondPalette.Shadow.copy(alpha = 0.04f))

    /** A card lifted off its circle in an illustration. */
    val raised = PondShadow(DpOffset(2.dp, 10.dp), 20.dp, 0.dp, PondPalette.Primary900.copy(alpha = 0.08f))

    /** The speech bubble over an illustration's card, cast up and to the left. */
    val callout = PondShadow(DpOffset((-4).dp, (-4).dp), 14.dp, 0.dp, PondPalette.Primary900.copy(alpha = 0.12f))
}

/** The kit's spacing, in dp from its pt one to one. */
object PondSpacing {
    /** The page's side margin. */
    val gutter = 24.dp
    val xs = 4.dp
    val s = 8.dp
    val m = 12.dp
    val l = 16.dp
    val xl = 24.dp
    val xxl = 32.dp
    /** Buttons and text fields. */
    val controlHeight = 52.dp
    /** Search fields and the sheet's buttons. */
    val controlHeightSmall = 48.dp
    /** Under the status bar: the kit's 108 less its 44-high status bar. */
    val topBarHeight = 64.dp
    /** Above the navigation bar: the kit's 97 less its 36-high home indicator. */
    val tabBarHeight = 61.dp
}
