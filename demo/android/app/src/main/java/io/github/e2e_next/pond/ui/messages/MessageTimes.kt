package io.github.e2e_next.pond.ui.messages

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.text.format.DateFormat
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import io.github.e2e_next.pond.R
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * The times of messages, in the device's time zone and its 12- or 24-hour setting, read each time a
 * time is shown, so a change in Settings shows as soon as Pond is back in front.
 */
object MessageTimes {

    /** A message's time of day: "14:20", or "2:20 PM" under the 12-hour setting. */
    fun clock(context: Context, iso: String): String = clockFormat(context).format(at(iso))

    /**
     * A chat's time in the list: the time of day for today, "Yesterday", the day of the week within
     * the week, else the date ("Nov 20", with the year when it is not this one).
     */
    fun list(context: Context, iso: String): String {
        val time = at(iso)
        val today = LocalDate.now(time.zone)
        val day = time.toLocalDate()
        val locale = locale(context)
        return when {
            day == today -> clockFormat(context).format(time)
            day == today.minusDays(1) -> context.getString(R.string.messages_yesterday)
            day.isAfter(today.minusDays(7)) -> pattern(locale, "EEE").format(time)
            day.year == today.year -> pattern(locale, "MMMd").format(time)
            else -> pattern(locale, "yMMMd").format(time)
        }
    }

    private fun at(iso: String): ZonedDateTime = Instant.parse(iso).atZone(ZoneId.systemDefault())

    private fun clockFormat(context: Context): DateTimeFormatter =
        pattern(locale(context), if (DateFormat.is24HourFormat(context)) "Hm" else "hm")

    private fun pattern(locale: Locale, skeleton: String): DateTimeFormatter =
        DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, skeleton), locale)

    private fun locale(context: Context): Locale = context.resources.configuration.locales[0]
}

/**
 * Calls [onChange] when the device's time zone or clock setting changes while the page shows, as when
 * a phone crosses into another time zone; a change made in Settings shows anyway as Pond comes back.
 */
@Composable
fun OnClockChange(onChange: () -> Unit) {
    val context = LocalContext.current
    val current by rememberUpdatedState(onChange)
    DisposableEffect(context) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) = current()
        }
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_TIMEZONE_CHANGED)
            addAction(Intent.ACTION_TIME_CHANGED)
        }
        ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        onDispose { context.unregisterReceiver(receiver) }
    }
}
