package io.github.e2e_next.pond.data

import io.github.e2e_next.pond.BuildConfig
import kotlinx.coroutines.runBlocking
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import java.util.concurrent.TimeUnit

const val API_BASE_URL = "https://api.pond.test"

/**
 * The one OkHttp client of the App, for the API and for Coil. It uses the system proxy (OkHttp's default),
 * so tunnel sees every request, and adds the headers API.md asks for.
 */
fun pondHttpClient(store: SessionStore): OkHttpClient = OkHttpClient.Builder()
    .addInterceptor(PondHeaders(store))
    .connectTimeout(15, TimeUnit.SECONDS)
    .readTimeout(20, TimeUnit.SECONDS)
    .build()

private class PondHeaders(private val store: SessionStore) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val builder = request.newBuilder()
            .header("x-app-version", BuildConfig.VERSION_NAME)
            // The App is in English only for now (Chinese comes later), so it asks the server for English
            .header("x-app-language", "en")
        // Only the API's own host gets the token. This runs on OkHttp's threads, never the main one.
        if (request.url.host == API_HOST && request.header("authorization") == null) {
            runBlocking { store.current() }?.let { builder.header("authorization", "Bearer ${it.token}") }
        }
        return chain.proceed(builder.build())
    }
}

private val API_HOST = API_BASE_URL.substringAfter("://")
