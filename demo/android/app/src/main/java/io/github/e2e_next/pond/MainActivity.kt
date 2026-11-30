package io.github.e2e_next.pond

import android.graphics.Color
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import io.github.e2e_next.pond.ui.PondNavHost
import io.github.e2e_next.pond.ui.theme.PondTheme

// AppCompatActivity, not ComponentActivity, so the per-App language works on Android 12 and lower.
class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Dark icons on both bars whatever the system's dark mode says, as Pond is light only: the
        // default (SystemBarStyle.auto) would turn them white under a dark system.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        setContent {
            PondTheme {
                PondNavHost()
            }
        }
    }
}
