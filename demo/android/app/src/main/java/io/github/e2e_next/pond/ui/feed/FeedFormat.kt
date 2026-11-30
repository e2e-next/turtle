package io.github.e2e_next.pond.ui.feed

import android.content.res.Resources
import io.github.e2e_next.pond.R
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.util.Locale

/**
 * When a post or a comment was made, as the kit writes it under a caption: "Just now", "5 minutes
 * ago", "20 hours ago", "2 days ago", and the date from a week on ("Nov 20", with the year when it
 * is not this one).
 */
fun relativeTime(resources: Resources, iso: String, now: Instant = Instant.now()): String {
    val then = try {
        Instant.parse(iso)
    } catch (_: DateTimeParseException) {
        return iso
    }
    val ago = Duration.between(then, now)
    val minutes = ago.toMinutes()
    return when {
        minutes < 1 -> resources.getString(R.string.feed_time_now)
        minutes < 60 -> resources.getQuantityString(R.plurals.feed_time_minutes, minutes.toInt(), minutes.toInt())
        ago.toHours() < 24 -> ago.toHours().toInt().let { resources.getQuantityString(R.plurals.feed_time_hours, it, it) }
        ago.toDays() < 7 -> ago.toDays().toInt().let { resources.getQuantityString(R.plurals.feed_time_days, it, it) }
        else -> {
            val zone = ZoneId.systemDefault()
            val sameYear = then.atZone(zone).year == now.atZone(zone).year
            DateTimeFormatter.ofPattern(if (sameYear) "MMM d" else "MMM d, yyyy", Locale.ENGLISH).withZone(zone).format(then)
        }
    }
}

/** A count as the kit's pills show one: 845, 1.2K, 12K, 1.5M. */
fun compactCount(count: Int): String = when {
    count < 1_000 -> count.toString()
    count < 1_000_000 -> shortened(count / 1_000.0, "K")
    else -> shortened(count / 1_000_000.0, "M")
}

private fun shortened(value: Double, unit: String): String =
    if (value >= 10) "${value.toInt()}$unit"
    else String.format(Locale.ENGLISH, "%.1f", Math.floor(value * 10) / 10).removeSuffix(".0") + unit

/** Money in fen as yuan, "¥72.00". */
fun price(resources: Resources, fen: Long): String =
    resources.getString(R.string.feed_price, fen / 100, (fen % 100).toInt())
