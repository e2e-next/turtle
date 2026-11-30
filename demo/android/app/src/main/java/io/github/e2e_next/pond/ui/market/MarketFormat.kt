package io.github.e2e_next.pond.ui.market

import android.content.res.Resources
import androidx.annotation.StringRes
import io.github.e2e_next.pond.R

/** The six interests of API.md, in its order, with their names on screen. */
enum class Topic(val id: String, @StringRes val label: Int) {
    Film("film", R.string.market_topic_film),
    Pottery("pottery", R.string.market_topic_pottery),
    Succulents("succulents", R.string.market_topic_succulents),
    Cycling("cycling", R.string.market_topic_cycling),
    Coffee("coffee", R.string.market_topic_coffee),
    Knitting("knitting", R.string.market_topic_knitting);

    companion object {
        fun of(id: String): Topic? = entries.firstOrNull { it.id == id }
    }
}

/** Money in fen as yuan, its thousands grouped: "¥128.00", "¥1,800.00". */
fun price(resources: Resources, fen: Long): String =
    resources.getString(R.string.market_price, fen / 100, (fen % 100).toInt())
