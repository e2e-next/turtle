package io.github.e2e_next.pond.ui.components

import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId

/**
 * Every screen's root, and the root of each Dialog, Popup and ModalBottomSheet (they are windows of
 * their own), sets this so the testTags under it show as resource ids to UiAutomator and turtle.
 */
fun Modifier.screenRoot(): Modifier = semantics { testTagsAsResourceId = true }

/** The testTag when there is one. */
internal fun Modifier.tagIf(tag: String?): Modifier = if (tag != null) testTag(tag) else this
