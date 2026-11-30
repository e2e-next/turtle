package io.github.e2e_next.pond.ui.editprofile

import android.content.Context
import java.io.File

/** The user's profile photo: the server's avatar, one taken or chosen on this phone, or none. */
sealed interface ProfilePhoto {
    data object Server : ProfilePhoto
    /** [stamp] tells two photos written to the same file apart. */
    data class Local(val file: File, val stamp: Long = System.nanoTime()) : ProfilePhoto
    data object Removed : ProfilePhoto
}

/**
 * What Edit profile keeps on this phone, as the API has no place for it: the profile photo (Pond's
 * server takes no uploads) and whether the user's own page shows their stall. Kept per user.
 */
class LocalProfile(context: Context) {
    private val app = context.applicationContext
    private val prefs = app.getSharedPreferences("profile", Context.MODE_PRIVATE)

    fun photo(userId: String): ProfilePhoto {
        val file = photoFile(userId)
        return when {
            prefs.getBoolean("photo_removed_$userId", false) -> ProfilePhoto.Removed
            file.exists() -> ProfilePhoto.Local(file, file.lastModified())
            else -> ProfilePhoto.Server
        }
    }

    /** Keeps [photo] as the user's: a staged file is copied to the user's own, which is then the one shown. */
    fun savePhoto(userId: String, photo: ProfilePhoto) {
        val file = photoFile(userId)
        when (photo) {
            ProfilePhoto.Server -> Unit
            ProfilePhoto.Removed -> {
                file.delete()
                prefs.edit().putBoolean("photo_removed_$userId", true).apply()
            }
            is ProfilePhoto.Local -> {
                if (photo.file != file) photo.file.copyTo(file, overwrite = true)
                prefs.edit().putBoolean("photo_removed_$userId", false).apply()
            }
        }
    }

    fun showStall(userId: String): Boolean = prefs.getBoolean("show_stall_$userId", true)

    fun setShowStall(userId: String, show: Boolean) = prefs.edit().putBoolean("show_stall_$userId", show).apply()

    /** Where a photo just taken or chosen waits until Save. */
    fun stagedFile(): File = File(app.cacheDir, "profile_photo_staged.jpg")

    private fun photoFile(userId: String) = File(app.filesDir, "profile_photo_$userId.jpg")
}
