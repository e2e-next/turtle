package io.github.e2e_next.pond.ui.chat

import android.content.Context
import android.view.Gravity
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import androidx.core.widget.doAfterTextChanged
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import coil3.SingletonImageLoader
import coil3.request.ImageRequest
import coil3.request.target
import io.github.e2e_next.pond.R
import io.github.e2e_next.pond.container
import io.github.e2e_next.pond.data.Message
import io.github.e2e_next.pond.ui.messages.MessageTimes
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * A chat in Android Views (res/layout/chat_page.xml), the kit's Chat - Detail. It draws [ChatState]
 * and reports what a person does; the state and the polling live in [ChatViewModel].
 */
class ChatPage(
    private val context: Context,
    private val route: ChatRoute,
    private val onBack: () -> Unit,
    private val onSearch: () -> Unit,
    private val onCall: () -> Unit,
    private val onInfo: () -> Unit,
    private val onSend: (String) -> Unit,
    private val onUnsentShown: () -> Unit,
) {
    val root: View = LayoutInflater.from(context).inflate(R.layout.chat_page, null, false)

    private val dp = context.resources.displayMetrics.density
    private val content: View = root.findViewById(R.id.chat_content)
    private val card: View = root.findViewById(R.id.chat_card)
    private val list: RecyclerView = root.findViewById(R.id.chat_messages)
    private val loading: View = root.findViewById(R.id.chat_loading)
    private val error: View = root.findViewById(R.id.chat_error)
    private val input: EditText = root.findViewById(R.id.chat_input)
    private val send: View = root.findViewById(R.id.chat_send)
    private val adapter = MessageAdapter()
    private var me: String? = null
    private var sending = false

    init {
        root.findViewById<TextView>(R.id.chat_name).text = route.peerName
        val avatar = root.findViewById<ImageView>(R.id.chat_avatar)
        SingletonImageLoader.get(context).enqueue(
            ImageRequest.Builder(context).data(context.container.api.imageUrl(route.peerAvatar)).target(avatar).build(),
        )
        root.findViewById<View>(R.id.chat_back).setOnClickListener { onBack() }
        root.findViewById<View>(R.id.chat_search).setOnClickListener { onSearch() }
        root.findViewById<View>(R.id.chat_call).setOnClickListener { onCall() }
        root.findViewById<View>(R.id.chat_info).setOnClickListener { onInfo() }
        input.doAfterTextChanged { updateSend() }
        // The keyboard's Send, and a hardware ENTER (as adb and turtle press it), send what is typed.
        input.setOnEditorActionListener { _, action, event ->
            val enter = event?.keyCode == KeyEvent.KEYCODE_ENTER
            if (action == EditorInfo.IME_ACTION_SEND || enter) {
                if (event?.action != KeyEvent.ACTION_UP) sendTyped()
                true
            } else {
                false
            }
        }
        send.setOnClickListener { sendTyped() }
        // The first message 30 under the card's top, as the kit has it; a long chat opens at its end.
        list.layoutManager = LinearLayoutManager(context)
        list.adapter = adapter
        list.itemAnimator = null
        // When the keyboard takes room, keep the last message in sight.
        list.addOnLayoutChangeListener { _, _, _, _, bottom, _, _, _, oldBottom ->
            if (bottom < oldBottom && adapter.itemCount > 0) list.scrollToPosition(adapter.itemCount - 1)
        }
    }

    /** Room for Android's status bar above the header, and under the card for its bar or the keyboard. */
    fun setInsets(top: Int, bottom: Int) {
        if (content.paddingTop != top) content.updatePadding(top = top)
        if (card.paddingBottom != bottom) card.updatePadding(bottom = bottom)
    }

    fun render(state: ChatState) {
        if (me != state.me) {
            me = state.me
            adapter.notifyItemRangeChanged(0, adapter.itemCount)
        }
        sending = state.sending
        val messages = state.messages
        loading.isVisible = messages == null && !state.failed
        error.isVisible = messages == null && state.failed
        val atEnd = !list.canScrollVertically(1)
        val before = adapter.itemCount
        if (messages != null && messages.size != before) {
            adapter.submitList(messages) {
                // The message that was last may no longer end its run: its avatar moves down.
                if (before > 0) adapter.notifyItemChanged(before - 1)
                if (atEnd || messages.lastOrNull()?.fromUserId == me) list.scrollToPosition(adapter.itemCount - 1)
            }
        }
        val unsent = state.unsent
        if (unsent != null) {
            if (input.text.isBlank()) {
                input.setText(unsent)
                input.setSelection(input.text.length)
            }
            Toast.makeText(context, R.string.chat_send_failed, Toast.LENGTH_LONG).show()
            onUnsentShown()
        }
        updateSend()
    }

    /** Draws the times again, after Pond comes back to the front with maybe another clock setting. */
    fun refreshTimes() {
        adapter.notifyItemRangeChanged(0, adapter.itemCount)
    }

    /** For Reply in the list: the input has the focus and the keyboard is up as the chat opens. */
    fun focusInput() {
        input.requestFocus()
        input.post { context.getSystemService(InputMethodManager::class.java).showSoftInput(input, 0) }
    }

    private fun sendTyped() {
        val text = input.text.toString()
        if (text.isBlank() || sending) return
        input.text.clear()
        onSend(text)
    }

    /** Send is disabled while the input holds nothing to send, or a message is on its way. */
    private fun updateSend() {
        send.isEnabled = input.text.isNotBlank() && !sending
    }

    private inner class MessageAdapter : ListAdapter<Message, MessageHolder>(Diff) {
        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) =
            MessageHolder(LayoutInflater.from(parent.context).inflate(R.layout.chat_message, parent, false))

        override fun onBindViewHolder(holder: MessageHolder, position: Int) {
            val message = getItem(position)
            val previous = if (position > 0) getItem(position - 1) else null
            val next = if (position < itemCount - 1) getItem(position + 1) else null
            holder.bind(message, previous, next)
        }
    }

    private inner class MessageHolder(view: View) : RecyclerView.ViewHolder(view) {
        private val avatar: ImageView = view.findViewById(R.id.chat_message_avatar)
        private val text: TextView = view.findViewById(R.id.chat_message_text)
        private val time: TextView = view.findViewById(R.id.chat_message_time)
        private var avatarLoaded = false

        fun bind(message: Message, previous: Message?, next: Message?) {
            val mine = message.fromUserId == me
            text.text = message.text
            time.text = MessageTimes.clock(context, message.sentAt)
            // The kit's runs: 8 between one person's messages, 16 when the other speaks.
            itemView.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                topMargin = when {
                    previous == null -> 0
                    previous.fromUserId == message.fromUserId -> (8 * dp).roundToInt()
                    else -> (16 * dp).roundToInt()
                }
            }
            // The time sits beside the bubble, 16 from it at least: the kit's 48 and 56 hold "14:20", not "12:20 PM".
            val timeWidth = time.paint.measureText(time.text.toString()).roundToInt()
            text.setBackgroundResource(if (mine) R.drawable.chat_bubble_own else R.drawable.chat_bubble_peer)
            text.updateLayoutParams<FrameLayout.LayoutParams> {
                gravity = if (mine) Gravity.END else Gravity.START
                marginStart = if (mine) max((56 * dp).roundToInt(), timeWidth + (24 * dp).roundToInt()) else (44 * dp).roundToInt()
                marginEnd = if (mine) 0 else max((48 * dp).roundToInt(), timeWidth + (16 * dp).roundToInt())
            }
            time.updateLayoutParams<FrameLayout.LayoutParams> {
                gravity = Gravity.CENTER_VERTICAL or if (mine) Gravity.START else Gravity.END
            }
            // The other person's avatar at the foot of each run of theirs.
            val lastOfRun = next == null || next.fromUserId != message.fromUserId
            avatar.isVisible = !mine && lastOfRun
            if (avatar.isVisible && !avatarLoaded) {
                avatarLoaded = true
                SingletonImageLoader.get(context).enqueue(
                    ImageRequest.Builder(context).data(context.container.api.imageUrl(route.peerAvatar)).target(avatar).build(),
                )
            }
        }
    }

    private object Diff : DiffUtil.ItemCallback<Message>() {
        override fun areItemsTheSame(old: Message, new: Message) = old.id == new.id
        override fun areContentsTheSame(old: Message, new: Message) = old == new
    }
}
