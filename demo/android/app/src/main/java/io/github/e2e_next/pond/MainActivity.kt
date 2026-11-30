package io.github.e2e_next.pond

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import io.github.e2e_next.pond.ui.PondNavHost
import io.github.e2e_next.pond.ui.theme.PondTheme

// AppCompatActivity, not ComponentActivity, so the per-App language works on Android 12 and lower.
class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            PondTheme {
                PondNavHost()
            }
        }
    }
}
