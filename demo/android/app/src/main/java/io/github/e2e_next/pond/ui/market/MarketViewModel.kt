package io.github.e2e_next.pond.ui.market

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.e2e_next.pond.data.Item
import io.github.e2e_next.pond.data.PondApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException

/** The highest price the filter's slider reaches, in yuan; at it, there is no limit. */
const val MAX_PRICE_YUAN = 2000

/**
 * What the market lists: [topic] (a [Topic] id), [maxPrice] in whole yuan and [inStockOnly], sent as
 * `topic`, `max_price` (in fen) and `in_stock=true` on GET /items; null and false leave them out.
 */
data class MarketFilters(
    val topic: String? = null,
    val maxPrice: Int? = null,
    val inStockOnly: Boolean = false,
) {
    /** The filters only the sheet shows, for the count on its button. */
    val sheetOnlyCount: Int get() = (if (maxPrice != null) 1 else 0) + (if (inStockOnly) 1 else 0)
    val isEmpty: Boolean get() = this == MarketFilters()
}

data class MarketState(
    val filters: MarketFilters = MarketFilters(),
    val query: String = "",
    val items: List<Item> = emptyList(),
    val nextCursor: String? = null,
    /** The first page is on its way. */
    val loading: Boolean = true,
    val loadingMore: Boolean = false,
    /** The first page failed. */
    val error: Boolean = false,
    /** The next page failed; scrolling or Try again asks for it again. */
    val moreFailed: Boolean = false,
    /** How many times the first page has been asked for: each new list starts a new grid. */
    val reloads: Int = 0,
) {
    /** What is shown: the items read so far whose title holds [query]. */
    val shown: List<Item>
        get() = if (query.isBlank()) items else items.filter { it.title.contains(query.trim(), ignoreCase = true) }
}

class MarketViewModel(private val api: PondApi) : ViewModel() {
    private val _state = MutableStateFlow(MarketState())
    val state: StateFlow<MarketState> = _state.asStateFlow()
    private var job: Job? = null

    init {
        reload()
    }

    fun setTopic(topic: String?) = setFilters(_state.value.filters.copy(topic = topic))

    fun setFilters(filters: MarketFilters) {
        if (filters == _state.value.filters && !_state.value.error) return
        _state.update { it.copy(filters = filters) }
        reload()
    }

    fun setQuery(query: String) = _state.update { it.copy(query = query) }

    /** The first page again, with the filters as they are now. */
    fun reload() {
        job?.cancel()
        _state.update {
            it.copy(items = emptyList(), nextCursor = null, loading = true, loadingMore = false, error = false, moreFailed = false, reloads = it.reloads + 1)
        }
        job = viewModelScope.launch {
            try {
                val page = fetch(cursor = null)
                _state.update { it.copy(items = page.items, nextCursor = page.nextCursor, loading = false) }
            } catch (_: IOException) {
                _state.update { it.copy(loading = false, error = true) }
            }
        }
    }

    /** The next page, when there is one and none is on its way. */
    fun loadMore() {
        val s = _state.value
        val cursor = s.nextCursor ?: return
        if (s.loading || s.loadingMore) return
        _state.update { it.copy(loadingMore = true, moreFailed = false) }
        job = viewModelScope.launch {
            try {
                val page = fetch(cursor)
                _state.update { it.copy(items = it.items + page.items, nextCursor = page.nextCursor, loadingMore = false) }
            } catch (_: IOException) {
                _state.update { it.copy(loadingMore = false, moreFailed = true) }
            }
        }
    }

    private suspend fun fetch(cursor: String?) = _state.value.filters.let { f ->
        api.items(
            cursor = cursor,
            topic = f.topic,
            maxPrice = f.maxPrice?.let { it * 100L },
            inStockOnly = f.inStockOnly,
        )
    }
}
