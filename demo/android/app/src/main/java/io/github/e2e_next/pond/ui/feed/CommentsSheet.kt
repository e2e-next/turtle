package io.github.e2e_next.pond.ui.feed

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.appContainer
import io.github.e2e_next.pond.data.ApiException
import io.github.e2e_next.pond.data.Comment
import io.github.e2e_next.pond.data.PondApi
import io.github.e2e_next.pond.data.Post
import io.github.e2e_next.pond.ui.components.ErrorState
import io.github.e2e_next.pond.ui.components.LoadingState
import io.github.e2e_next.pond.ui.components.PondAvatar
import io.github.e2e_next.pond.ui.components.PondBottomSheet
import io.github.e2e_next.pond.ui.theme.PondTheme
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException

data class CommentsState(
    val comments: List<Comment> = emptyList(),
    val loading: Boolean = true,
    /** The list failed: the server's text, or null for no answer at all. */
    val failed: Boolean = false,
    val failedMessage: String? = null,
    val text: String = "",
    val sending: Boolean = false,
    /** Under the field: what is missing, or that sending failed. */
    val inputError: InputError? = null,
    /** How many comments were added here. */
    val sent: Int = 0,
)

enum class InputError { Incomplete, Failed }

/** One post's comments: GET to read them, POST to add one, which then shows at the end. */
class CommentsViewModel(private val api: PondApi, private val postId: String) : ViewModel() {
    private val _state = MutableStateFlow(CommentsState())
    val state: StateFlow<CommentsState> = _state.asStateFlow()

    private var shown = false

    /** The sheet opened: it reads the comments, keeping those it read before in view meanwhile. */
    fun opened() {
        if (!shown || !_state.value.loading) load()
        shown = true
    }

    fun load() {
        _state.update { it.copy(loading = it.comments.isEmpty(), failed = false, failedMessage = null) }
        viewModelScope.launch {
            try {
                val comments = api.comments(postId)
                _state.update { it.copy(comments = comments, loading = false) }
            } catch (e: IOException) {
                _state.update { it.copy(loading = false, failed = true, failedMessage = (e as? ApiException)?.message) }
            }
        }
    }

    fun onText(value: String) = _state.update { it.copy(text = value, inputError = null) }

    /** "Reply": the field starts with the author's handle. */
    fun reply(handle: String) = _state.update { it.copy(text = "@$handle ", inputError = null) }

    fun addEmoji(emoji: String) = _state.update { it.copy(text = it.text + emoji, inputError = null) }

    fun send(onSent: (Comment) -> Unit) {
        val s = _state.value
        if (s.sending) return
        val text = s.text.trim()
        if (text.isEmpty()) {
            _state.update { it.copy(inputError = InputError.Incomplete) }
            return
        }
        _state.update { it.copy(sending = true, inputError = null) }
        viewModelScope.launch {
            try {
                val comment = api.addComment(postId, text)
                _state.update { it.copy(comments = it.comments + comment, text = "", sending = false, sent = it.sent + 1) }
                onSent(comment)
            } catch (_: IOException) {
                _state.update { it.copy(sending = false, inputError = InputError.Failed) }
            }
        }
    }
}

/**
 * The kit's Comments sheet (4.5, and 4.6 when there are many): the post's caption with its author's
 * avatar and its tag, a line, then each comment, a 32 avatar 16 from the name in semibold and the
 * text, and under them the time and Reply; at the bottom the kit's field with its send arrow and the
 * emoji button beside it. Pond's comments have no likes or replies of their own, so the kit's hearts
 * and "View 2 replies" are left out; Reply starts the field with the author's handle.
 */
@Composable
fun CommentsSheet(post: Post, onDismiss: () -> Unit, onCommented: () -> Unit) {
    val api = appContainer().api
    val vm: CommentsViewModel = viewModel(key = "comments-${post.id}") { CommentsViewModel(api, post.id) }
    val state by vm.state.collectAsStateWithLifecycle()
    val colors = PondTheme.colors
    val resources = LocalContext.current.resources
    val field = remember { FocusRequester() }
    val list = rememberLazyListState()
    LaunchedEffect(Unit) { vm.opened() }
    LaunchedEffect(state.sent) {
        // A comment just added is the last one: bring it into view.
        if (state.sent > 0) list.animateScrollToItem(state.comments.size + 1)
    }

    PondBottomSheet(onDismissRequest = onDismiss, testTag = "comments_sheet", contentTop = 24.dp) {
        LazyColumn(
            state = list,
            verticalArrangement = Arrangement.spacedBy(24.dp),
            modifier = Modifier.weight(1f, fill = false).testTag("comments_list"),
        ) {
            item(key = "post") {
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    PondAvatar(post.author.avatar, size = 32.dp)
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            byline(post.author.name, post.text),
                            style = PondTheme.type.captionLarge.copy(fontWeight = FontWeight.Normal),
                            color = colors.textPrimary,
                            modifier = Modifier.testTag("comments_post"),
                        )
                        Text(
                            stringResource(R.string.feed_tag, post.topic),
                            style = PondTheme.type.textSmall,
                            color = colors.link,
                            modifier = Modifier.testTag("comments_post_tags"),
                        )
                    }
                }
            }
            item(key = "line") { Box(Modifier.fillMaxWidth().height(1.dp).background(colors.divider)) }
            when {
                state.loading -> item(key = "loading") { Box(Modifier.height(160.dp)) { LoadingState(testTag = "comments_loading") } }
                state.failed -> item(key = "error") {
                    ErrorState(onRetry = vm::load, testTag = "comments_error", retryTestTag = "comments_retry", message = state.failedMessage)
                }
                state.comments.isEmpty() -> item(key = "empty") {
                    Text(
                        stringResource(R.string.comments_empty),
                        style = PondTheme.type.bodySmall,
                        color = colors.textTertiary,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth().padding(vertical = 16.dp).testTag("comments_empty"),
                    )
                }
                else -> items(state.comments, key = { it.id }) { comment ->
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp), modifier = Modifier.testTag("comments_row")) {
                        PondAvatar(comment.author.avatar, size = 32.dp)
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                byline(comment.author.name, comment.text),
                                style = PondTheme.type.captionLarge.copy(fontWeight = FontWeight.Normal),
                                color = colors.textPrimary,
                                modifier = Modifier.testTag("comments_row_text"),
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    relativeTime(resources, comment.createdAt),
                                    style = PondTheme.type.textSmall,
                                    color = colors.textTertiary,
                                    modifier = Modifier.testTag("comments_row_time"),
                                )
                                Text(
                                    stringResource(R.string.comments_reply),
                                    style = PondTheme.type.titleSmall,
                                    color = colors.textSecondary,
                                    modifier = Modifier
                                        .clickable(role = Role.Button) {
                                            vm.reply(comment.author.handle)
                                            field.requestFocus()
                                        }
                                        .testTag("comments_row_reply"),
                                )
                            }
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(24.dp))
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.Top,
            modifier = Modifier.imePadding(),
        ) {
            CommentField(
                text = state.text,
                onText = vm::onText,
                onSend = { vm.send { onCommented() } },
                error = when (state.inputError) {
                    InputError.Incomplete -> stringResource(R.string.comments_incomplete)
                    InputError.Failed -> stringResource(R.string.comments_send_failed)
                    null -> null
                },
                modifier = Modifier.weight(1f).focusRequester(field),
            )
            val emoji = "😍"
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(48.dp)
                    .background(colors.surfaceMuted, PondTheme.shapes.control)
                    .border(1.dp, colors.border, PondTheme.shapes.control)
                    .clickable(role = Role.Button, onClickLabel = stringResource(R.string.comments_emoji)) { vm.addEmoji(emoji) }
                    .testTag("comments_emoji"),
            ) {
                Text(emoji, style = PondTheme.type.heading2)
            }
        }
    }
}

/**
 * The kit's comment field (4.5's Input): 48 high, radius 12, Greyscale/50 with a Greyscale/100 border,
 * Primary while focused and coral with [error] under it; 16 inside, the placeholder in Body/Large and
 * Greyscale/400, the send arrow at the end. Set from outside (Reply, the emoji), the caret goes to the end.
 */
@Composable
private fun CommentField(text: String, onText: (String) -> Unit, onSend: () -> Unit, error: String?, modifier: Modifier) {
    val colors = PondTheme.colors
    var value by remember { mutableStateOf(TextFieldValue(text, TextRange(text.length))) }
    if (value.text != text) value = TextFieldValue(text, TextRange(text.length))
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    Column(modifier) {
        BasicTextField(
            value = value,
            onValueChange = {
                value = it
                if (it.text != text) onText(it.text)
            },
            singleLine = true,
            textStyle = PondTheme.type.titleMedium.copy(color = colors.textPrimary),
            cursorBrush = SolidColor(colors.primary),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Send),
            keyboardActions = KeyboardActions(onAny = { onSend() }),
            interactionSource = interaction,
            modifier = Modifier
                .fillMaxWidth()
                .onPreviewKeyEvent { event ->
                    val enter = event.key == Key.Enter || event.key == Key.NumPadEnter
                    if (enter && event.type == KeyEventType.KeyUp) onSend()
                    enter
                }
                .testTag("comments_input"),
            decorationBox = { inner ->
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .background(colors.surfaceMuted, PondTheme.shapes.control)
                        .border(
                            1.dp,
                            when {
                                error != null -> colors.error
                                focused -> colors.primary
                                else -> colors.border
                            },
                            PondTheme.shapes.control,
                        )
                        .padding(horizontal = 16.dp),
                ) {
                    Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                        if (value.text.isEmpty()) {
                            Text(stringResource(R.string.comments_placeholder), style = PondTheme.type.textLarge, color = colors.textTertiary, maxLines = 1)
                        }
                        inner()
                    }
                    Spacer(Modifier.width(16.dp))
                    Icon(
                        painterResource(R.drawable.ic_arrow_up_square),
                        contentDescription = stringResource(R.string.comments_send),
                        tint = colors.textSecondary,
                        modifier = Modifier
                            .size(24.dp)
                            .clickable(role = Role.Button, onClick = onSend)
                            .testTag("comments_send"),
                    )
                }
            },
        )
        if (error != null) {
            Text(
                error,
                style = PondTheme.type.bodySmall,
                color = colors.error,
                modifier = Modifier.padding(top = 8.dp, start = 4.dp).testTag("comments_input_error"),
            )
        }
    }
}

/** A name in semibold, then the text. */
private fun byline(name: String, text: String) = buildAnnotatedString {
    withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(name) }
    append(" ")
    append(text)
}
