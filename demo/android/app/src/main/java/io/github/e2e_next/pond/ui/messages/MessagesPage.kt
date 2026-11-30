package io.github.e2e_next.pond.ui.messages

import android.content.Context
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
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
import io.github.e2e_next.pond.data.Conversation
import io.github.e2e_next.pond.ui.components.EmptyPictureView
import kotlin.math.roundToInt

/**
 * The Messages tab in Android Views (res/layout/messages_page.xml), so that turtle meets a View tree
 * as well as Compose ones. It only draws [MessagesState] and reports what a person does; the state
 * lives in [MessagesViewModel].
 */
class MessagesPage(
    context: Context,
    private val onHelp: () -> Unit,
    private val onTab: (MessagesTab) -> Unit,
    private val onSearch: (String) -> Unit,
    private val onOpen: (Conversation, reply: Boolean) -> Unit,
    private val onRetry: () -> Unit,
) {
    val root: View = LayoutInflater.from(context).inflate(R.layout.messages_page, null, false)

    private val search: EditText = root.findViewById(R.id.messages_search)
    private val tabAll: View = root.findViewById(R.id.messages_tab_all)
    private val tabUnread: View = root.findViewById(R.id.messages_tab_unread)
    private val tabToReply: View = root.findViewById(R.id.messages_tab_to_reply)
    private val list: RecyclerView = root.findViewById(R.id.messages_list)
    private val empty: LinearLayout = root.findViewById(R.id.messages_empty)
    private val emptyPicture: EmptyPictureView = root.findViewById(R.id.messages_empty_picture)
    private val emptyTitle: TextView = root.findViewById(R.id.messages_empty_title)
    private val emptyText: TextView = empty.getChildAt(3) as TextView
    private val retry: View = root.findViewById(R.id.messages_retry)
    private val loading: View = root.findViewById(R.id.messages_loading)
    private val adapter = ConversationAdapter()
    private var searchShown: String? = null

    init {
        // Starting a chat is a page still to come: New message is disabled (demo/TRAITS.md). Set here as
        // well, as the layout's android:enabled="false" comes out of inflation enabled.
        root.findViewById<View>(R.id.messages_new).isEnabled = false
        // The help button is the only ImageButton in the top bar without an id (demo/TRAITS.md).
        (root.findViewById<ViewGroup>(R.id.messages_top_bar).getChildAt(0) as ImageButton).setOnClickListener { onHelp() }
        // The kit's New square, without an id on purpose: it starts a search for whom to write to.
        val newSquare = (search.parent.parent as ViewGroup).getChildAt(1)
        newSquare.setOnClickListener {
            search.requestFocus()
            context.getSystemService(InputMethodManager::class.java).showSoftInput(search, 0)
        }
        search.doAfterTextChanged { text ->
            val query = text?.toString().orEmpty()
            if (query != searchShown) {
                searchShown = query
                onSearch(query)
            }
        }
        search.setOnEditorActionListener { view, action, _ ->
            if (action == EditorInfo.IME_ACTION_SEARCH) {
                context.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(view.windowToken, 0)
                true
            } else {
                false
            }
        }
        setUpTab(tabAll, R.string.messages_tab_all) { onTab(MessagesTab.All) }
        setUpTab(tabUnread, R.string.messages_tab_unread) { onTab(MessagesTab.Unread) }
        setUpTab(tabToReply, R.string.messages_tab_to_reply) { onTab(MessagesTab.ToReply) }
        retry.setOnClickListener { onRetry() }
        list.layoutManager = LinearLayoutManager(context)
        list.adapter = adapter
        list.itemAnimator = null
    }

    /** Room for Android's status bar above the top bar. */
    fun setTopInset(px: Int) {
        if (root.paddingTop != px) root.setPadding(0, px, 0, 0)
    }

    fun render(state: MessagesState) {
        if (searchShown != state.query) {
            searchShown = state.query
            search.setText(state.query)
        }
        // Each tab counts its chats; a tab with none has no count.
        renderTab(tabAll, state.tab == MessagesTab.All, R.drawable.ic_chat, R.drawable.ic_chat_bold, state.count(MessagesTab.All))
        renderTab(tabUnread, state.tab == MessagesTab.Unread, R.drawable.ic_message, R.drawable.ic_message_bold, state.count(MessagesTab.Unread))
        renderTab(tabToReply, state.tab == MessagesTab.ToReply, R.drawable.ic_send, R.drawable.ic_send_bold, state.count(MessagesTab.ToReply))

        val conversations = state.conversations
        val shown = state.shown
        adapter.submitList(shown)
        loading.isVisible = conversations == null && !state.failed
        val emptyShown = state.failed || (conversations != null && shown.isEmpty())
        // The empty state never leaves the tree: it stays VISIBLE at its full size, and hidden it is drawn
        // fully transparent, so Android reports it not visible to the user (demo/TRAITS.md).
        empty.alpha = if (emptyShown) 1f else 0f
        // The list goes while the empty state shows, so that it does not take the taps meant for Try again.
        list.isVisible = !emptyShown
        retry.isVisible = state.failed
        when {
            state.failed -> showEmpty(R.drawable.ic_wifi_off, R.string.common_error_title, R.string.common_error_network)
            state.query.isNotBlank() -> showEmpty(R.drawable.ic_search, R.string.messages_empty_search_title, R.string.messages_empty_search)
            state.tab == MessagesTab.Unread -> showEmpty(R.drawable.ic_message, R.string.messages_empty_unread_title, R.string.messages_empty_unread)
            state.tab == MessagesTab.ToReply -> showEmpty(R.drawable.ic_send, R.string.messages_empty_to_reply_title, R.string.messages_empty_to_reply)
            else -> showEmpty(R.drawable.ic_chat, R.string.messages_empty_all_title, R.string.messages_empty_all)
        }
    }

    /** Draws the times again, after Pond comes back to the front with maybe another clock setting. */
    fun refreshTimes() {
        adapter.notifyItemRangeChanged(0, adapter.itemCount)
    }

    private fun showEmpty(icon: Int, title: Int, text: Int) {
        emptyPicture.setIcon(icon)
        emptyTitle.setText(title)
        emptyText.setText(text)
    }

    private fun setUpTab(tab: View, text: Int, onClick: () -> Unit) {
        tab.findViewById<TextView>(R.id.messages_tab_text).setText(text)
        tab.setOnClickListener { onClick() }
    }

    /** A selected tab is the kit's selected pill: Primary, its icon the filled one (the kit's Love-Fill). */
    private fun renderTab(tab: View, selected: Boolean, icon: Int, selectedIcon: Int, chats: Int) {
        tab.isSelected = selected
        tab.findViewById<ImageView>(R.id.messages_tab_icon).setImageResource(if (selected) selectedIcon else icon)
        val badge = tab.findViewById<TextView>(R.id.messages_tab_badge)
        badge.isVisible = chats > 0
        badge.text = count(chats)
    }

    private inner class ConversationAdapter : ListAdapter<Conversation, RowHolder>(Diff) {
        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) =
            RowHolder(LayoutInflater.from(parent.context).inflate(R.layout.messages_row, parent, false))

        override fun onBindViewHolder(holder: RowHolder, position: Int) = holder.bind(getItem(position))
    }

    private inner class RowHolder(view: View) : RecyclerView.ViewHolder(view) {
        private val avatar: ImageView = view.findViewById(R.id.messages_row_avatar)
        private val name: TextView = view.findViewById(R.id.messages_row_name)
        private val preview: TextView = view.findViewById(R.id.messages_row_preview)
        private val badge: TextView = view.findViewById(R.id.messages_row_badge)
        private val time: TextView = view.findViewById(R.id.messages_row_time)
        private val reply: View = view.findViewById(R.id.messages_row_reply)
        private val bubble: TextView = (view as ViewGroup).getChildAt(1) as TextView
        private val text: View = name.parent as View

        init {
            bubble.background = PreviewBubbleDrawable(view.context)
        }

        fun bind(conversation: Conversation) {
            val context = itemView.context
            val dp = context.resources.displayMetrics.density
            val api = context.container.api
            avatar.setImageDrawable(null)
            SingletonImageLoader.get(context).enqueue(
                ImageRequest.Builder(context).data(api.imageUrl(conversation.peer.avatar)).target(avatar).build(),
            )
            name.text = conversation.peer.name
            preview.text = conversation.lastMessage.text
            time.text = MessageTimes.list(context, conversation.lastMessage.sentAt)
            val unread = conversation.unread > 0
            // As the kit draws a read chat: no count and no time, its name 9 under the top and right over
            // its message; an unread one's name 10 under the top, 2 over its message.
            (badge.parent as View).isVisible = unread
            badge.isVisible = unread
            badge.text = count(conversation.unread)
            time.isVisible = unread
            text.updateLayoutParams<LinearLayout.LayoutParams> {
                topMargin = ((if (unread) 10 else 9) * dp).roundToInt()
            }
            preview.updateLayoutParams<LinearLayout.LayoutParams> {
                topMargin = ((if (unread) 2 else 0) * dp).roundToInt()
            }
            bubble.isVisible = unread
            bubble.text = conversation.lastMessage.text
            itemView.setOnClickListener { onOpen(conversation, false) }
            reply.setOnClickListener { onOpen(conversation, true) }
        }
    }

    private object Diff : DiffUtil.ItemCallback<Conversation>() {
        override fun areItemsTheSame(old: Conversation, new: Conversation) = old.id == new.id
        override fun areContentsTheSame(old: Conversation, new: Conversation) = old == new
    }

    private fun count(n: Int) = if (n > 99) "99+" else n.toString()
}
