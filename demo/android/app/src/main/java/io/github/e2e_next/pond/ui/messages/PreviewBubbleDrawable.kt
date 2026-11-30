package io.github.e2e_next.pond.ui.messages

import android.content.Context
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.Drawable
import androidx.core.content.ContextCompat
import androidx.core.graphics.ColorUtils
import io.github.e2e_next.pond.R

/**
 * The kit's "New Message" bubble under an unread chat's avatar: a white pill 20 high with a small
 * point up to the avatar in its middle, 24 high in all, and the kit's bubble shadow (0, 4, blur 8,
 * #121212 at 6 %), which falls outside the view: its parents do not clip it.
 */
class PreviewBubbleDrawable(context: Context) : Drawable() {
    private val dp = context.resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = ContextCompat.getColor(context, R.color.pond_surface)
        setShadowLayer(8 * dp, 0f, 4 * dp, ColorUtils.setAlphaComponent(ContextCompat.getColor(context, R.color.pond_grey_900), 15))
    }
    private val path = Path()
    private val rect = RectF()

    override fun draw(canvas: Canvas) {
        val b = bounds
        val tail = 4 * dp
        val mid = b.exactCenterX()
        path.reset()
        rect.set(b.left.toFloat(), b.top + tail, b.right.toFloat(), b.bottom.toFloat())
        path.addRoundRect(rect, rect.height() / 2, rect.height() / 2, Path.Direction.CW)
        path.moveTo(mid - 4 * dp, b.top + tail + 1)
        path.lineTo(mid, b.top.toFloat())
        path.lineTo(mid + 4 * dp, b.top + tail + 1)
        path.close()
        canvas.drawPath(path, paint)
    }

    override fun setAlpha(alpha: Int) {
        paint.alpha = alpha
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        paint.colorFilter = colorFilter
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
