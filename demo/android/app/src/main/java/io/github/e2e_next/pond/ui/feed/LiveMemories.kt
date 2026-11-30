package io.github.e2e_next.pond.ui.feed

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.ui.components.PondAvatar
import io.github.e2e_next.pond.ui.theme.PondTheme

/**
 * The kit's Live Memories row: tiles 100 by 178 with radius 20, 8 apart from the page's 24 margin,
 * each with its name 8 under it in Body/small/regular. The first is the kit's Your Story, Gray at
 * 50 % with a plus, here a new post; then the people the user follows, each on the first photo of
 * their newest post, softly blurred, with their 30 avatar in the middle in a 1.5 Primary/Shades ring.
 */
@Composable
fun LiveMemories(
    memories: List<Memory>,
    onNew: () -> Unit,
    onOpen: (Memory) -> Unit,
    modifier: Modifier = Modifier,
) {
    val label = stringResource(R.string.feed_memories)
    LazyRow(
        contentPadding = PaddingValues(horizontal = 24.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = modifier.fillMaxWidth().semantics { contentDescription = label }.testTag("feed_memories"),
    ) {
        item(key = "new") {
            Tile(name = stringResource(R.string.feed_new_post), onClick = onNew, testTag = "feed_memory_new") {
                Box(Modifier.fillMaxSize().background(PondTheme.colors.imagePlaceholder), contentAlignment = Alignment.Center) {
                    Icon(
                        painterResource(R.drawable.ic_plus_large),
                        contentDescription = null,
                        tint = PondTheme.colors.textSecondary,
                        modifier = Modifier.size(40.dp),
                    )
                }
            }
        }
        items(memories, key = { it.author.id }) { memory ->
            Tile(name = memory.author.name, onClick = { onOpen(memory) }, testTag = "feed_memory") {
                Box(Modifier.fillMaxSize().background(PondTheme.colors.imagePlaceholder), contentAlignment = Alignment.Center) {
                    if (memory.cover != null) {
                        AsyncImage(
                            model = appContainer().api.imageUrl(memory.cover),
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize().blur(2.dp),
                        )
                    }
                    Box(
                        Modifier
                            .size(35.dp)
                            .border(1.5.dp, PondTheme.colors.ringSoft, PondTheme.shapes.circle)
                            .padding(2.5.dp),
                    ) {
                        PondAvatar(memory.author.avatar, size = 30.dp)
                    }
                }
            }
        }
    }
}

@Composable
private fun Tile(name: String, onClick: () -> Unit, testTag: String, picture: @Composable () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier
            .width(100.dp)
            .clip(PondTheme.shapes.card)
            .clickable(role = Role.Button, onClick = onClick)
            .testTag(testTag),
    ) {
        Box(Modifier.size(width = 100.dp, height = 178.dp).clip(PondTheme.shapes.card)) { picture() }
        Text(
            name,
            style = PondTheme.type.bodySmall,
            color = PondTheme.colors.textPrimary,
            textAlign = TextAlign.Center,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.fillMaxWidth().testTag("feed_memory_name"),
        )
    }
}
