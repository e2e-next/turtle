package io.github.e2e_next.pond.ui.components

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.drawable.Drawable
import android.util.AttributeSet
import android.view.View
import androidx.annotation.DrawableRes
import androidx.core.content.ContextCompat
import androidx.core.graphics.ColorUtils
import io.github.e2e_next.pond.R
import kotlin.math.cos
import kotlin.math.sin

/**
 * The picture of [EmptyState] for the Views pages, drawn the same way: the kit's Password Changed
 * picture in its 190 by 159 frame, a Primary/50 circle cutting off a white card whose screen holds a
 * tile with [setIcon] (where the kit has a lock), a speech bubble with four green stars, and three
 * sparkles. Decoration only: it is not in the accessibility tree.
 */
class EmptyPictureView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : View(context, attrs) {

    private val dp = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val path = Path()
    private val rect = RectF()
    private var icon: Drawable? = null

    private val primary = color(R.color.pond_primary)
    private val circle = color(R.color.pond_primary_container)
    private val surface = color(R.color.pond_surface)
    private val ornament = color(R.color.pond_grey_200)
    private val screenTop = color(R.color.pond_primary_300)
    private val screenBottom = color(R.color.pond_primary_500)
    private val line = color(R.color.pond_primary_600)
    private val green = color(R.color.pond_green)
    private val goldenrod = color(R.color.pond_goldenrod)
    private val shadowTint = color(R.color.pond_primary_900)

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        // Shadow layers on shapes need a software or hardware layer that keeps them; a layer of its own does.
        setLayerType(LAYER_TYPE_HARDWARE, null)
    }

    fun setIcon(@DrawableRes id: Int) {
        icon = ContextCompat.getDrawable(context, id)?.mutate()?.apply { setTint(primary) }
        invalidate()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        setMeasuredDimension((190 * dp).toInt(), (159 * dp).toInt())
    }

    override fun onDraw(canvas: Canvas) {
        // The circle, and inside it, cut off by it, the card.
        canvas.save()
        path.reset()
        path.addCircle(d(29f + 60f), d(26f + 60f), d(60f), Path.Direction.CW)
        canvas.clipPath(path)
        fill(circle)
        canvas.drawCircle(d(89f), d(86f), d(60f), paint)

        // The card at 27,32 of the circle (56,58 of the frame), 67 by 91, radius 10, the raised shadow.
        val cardX = 29f + 27f
        val cardY = 26f + 32f
        fill(surface)
        paint.setShadowLayer(d(20f), d(2f), d(10f), ColorUtils.setAlphaComponent(shadowTint, (0.08f * 255).toInt()))
        rect.set(d(cardX), d(cardY), d(cardX + 67f), d(cardY + 91f))
        canvas.drawRoundRect(rect, d(10f), d(10f), paint)
        paint.clearShadowLayer()

        // Its grabber, and its screen from Primary/300 at the top right to /500 at the bottom left.
        fill(ornament)
        rect.set(d(cardX + 24f), d(cardY + 9f), d(cardX + 42f), d(cardY + 11f))
        canvas.drawRoundRect(rect, d(1f), d(1f), paint)
        val sx = cardX + 4f
        val sy = cardY + 15f
        rect.set(d(sx), d(sy), d(sx + 58f), d(sy + 76f))
        paint.shader = LinearGradient(
            rect.right, rect.top - 1.1f * rect.height(), rect.left, rect.top + 1.2f * rect.height(),
            screenTop, screenBottom, Shader.TileMode.CLAMP,
        )
        canvas.drawRoundRect(rect, d(6f), d(6f), paint)
        paint.shader = null

        // The white tile with the icon, and the two lines under it.
        fill(surface)
        rect.set(d(sx + 4f), d(sy + 14f), d(sx + 25f), d(sy + 35f))
        canvas.drawRoundRect(rect, d(4f), d(4f), paint)
        icon?.let {
            it.setBounds(d(sx + 7f).toInt(), d(sy + 17f).toInt(), d(sx + 22f).toInt(), d(sy + 32f).toInt())
            it.draw(canvas)
        }
        fill(line)
        rect.set(d(sx + 4f), d(sy + 43f), d(sx + 41f), d(sy + 46f))
        canvas.drawRoundRect(rect, d(1.5f), d(1.5f), paint)
        rect.set(d(sx + 4f), d(sy + 49f), d(sx + 32f), d(sy + 52f))
        canvas.drawRoundRect(rect, d(1.5f), d(1.5f), paint)
        canvas.restore()

        // The bubble at 94,78: 62 by 26 with radius 2 and a tail under its left part down to 32.
        path.reset()
        rect.set(d(94f), d(78f), d(156f), d(104f))
        path.addRoundRect(rect, d(2f), d(2f), Path.Direction.CW)
        path.moveTo(d(94f + 9f), d(78f + 25f))
        path.lineTo(d(94f + 12.5f), d(78f + 32f))
        path.lineTo(d(94f + 20f), d(78f + 25f))
        path.close()
        fill(surface)
        paint.setShadowLayer(d(14f), d(-4f), d(-4f), ColorUtils.setAlphaComponent(shadowTint, (0.12f * 255).toInt()))
        canvas.drawPath(path, paint)
        paint.clearShadowLayer()
        fill(green)
        for (x in listOf(7f, 20f, 32f, 46f)) star(canvas, 94f + x + 4.5f, 78f + 13.5f, 4.5f)

        // The sparkles, each where the kit's is, as big as it shows and leaning as it does.
        sparkle(canvas, goldenrod, 7.25f, 7.5f, 13f, 25f)
        sparkle(canvas, ornament, 183.25f, 64.25f, 11f, 15f)
        sparkle(canvas, green, 10.75f, 148f, 17f, 20f)
    }

    /** An eight-pointed star of radius [r] around [cx], [cy], in dp. */
    private fun star(canvas: Canvas, cx: Float, cy: Float, r: Float) {
        path.reset()
        for (i in 0 until 16) {
            val radius = if (i % 2 == 0) r else r * 0.5f
            val angle = Math.PI * i / 8 - Math.PI / 2
            val x = d(cx + (radius * cos(angle)).toFloat())
            val y = d(cy + (radius * sin(angle)).toFloat())
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        path.close()
        canvas.drawPath(path, paint)
    }

    /** The sparkle outline of ic_sparkle, [size] across, centred on [cx], [cy] and turned by [degrees]. */
    private fun sparkle(canvas: Canvas, color: Int, cx: Float, cy: Float, size: Float, degrees: Float) {
        val drawable = ContextCompat.getDrawable(context, R.drawable.ic_sparkle)?.mutate() ?: return
        drawable.setTint(color)
        canvas.save()
        canvas.rotate(degrees, d(cx), d(cy))
        drawable.setBounds(d(cx - size / 2).toInt(), d(cy - size / 2).toInt(), d(cx + size / 2).toInt(), d(cy + size / 2).toInt())
        drawable.draw(canvas)
        canvas.restore()
    }

    private fun fill(color: Int) {
        paint.style = Paint.Style.FILL
        paint.color = color
    }

    private fun d(value: Float) = value * dp

    private fun color(id: Int) = ContextCompat.getColor(context, id)
}
