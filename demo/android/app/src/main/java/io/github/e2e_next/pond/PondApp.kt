package io.github.e2e_next.pond

import android.app.Application
import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.SessionStore
import io.github.e2e_next.pond.data.pondHttpClient
import kotlinx.coroutines.flow.MutableStateFlow

/** What every page shares: the API, the session and the cart tab's badge. */
class AppContainer(context: Context) {
    val store = SessionStore(context)
    val http = pondHttpClient(store)
    val api = PondApi(http, store)

    /** The cart tab's badge: pages that change the cart set it from [io.github.e2e_next.pond.data.Cart.count]. */
    val cartCount = MutableStateFlow(0)
}

class PondApp : Application(), SingletonImageLoader.Factory {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }

    // Coil fetches through the App's one OkHttp client, so images go through the system proxy too.
    override fun newImageLoader(context: PlatformContext): ImageLoader = ImageLoader.Builder(context)
        .components { add(OkHttpNetworkFetcherFactory(callFactory = { container.http })) }
        .crossfade(true)
        .build()
}

val Context.container: AppContainer get() = (applicationContext as PondApp).container

@Composable
fun appContainer(): AppContainer = LocalContext.current.container
