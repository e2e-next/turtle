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
    private val list: RecyclerView = root.findViewById(R.id.messages_list)
    private val empty: LinearLayout = root.findViewById(R.id.messages_empty)
    private val emptyPicture: EmptyPictureView = root.findViewById(R.id.messages_empty_picture)
    private val emptyTitle: TextView = root.findViewById(R.id.messages_empty_title)
    private val emptyText: TextView = empty.getChildAt(2) as TextView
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
        setUpTab(tabAll, R.drawable.ic_chat, R.string.messages_tab_all) { onTab(MessagesTab.All) }
        setUpTab(tabUnread, R.drawable.ic_message, R.string.messages_tab_unread) { onTab(MessagesTab.Unread) }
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
        tabAll.isSelected = state.tab == MessagesTab.All
        tabUnread.isSelected = state.tab == MessagesTab.Unread
        // Only Unread has a count: the chats with something new.
        val badge = tabUnread.findViewById<TextView>(R.id.messages_tab_badge)
        badge.isVisible = state.unreadChats > 0
        badge.text = count(state.unreadChats)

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

    private fun setUpTab(tab: View, icon: Int, text: Int, onClick: () -> Unit) {
        tab.findViewById<ImageView>(R.id.messages_tab_icon).setImageResource(icon)
        tab.findViewById<TextView>(R.id.messages_tab_text).setText(text)
        tab.setOnClickListener { onClick() }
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

        init {
            bubble.background = PreviewBubbleDrawable(view.context)
        }

        fun bind(conversation: Conversation) {
            val context = itemView.context
            val api = context.container.api
            avatar.setImageDrawable(null)
            SingletonImageLoader.get(context).enqueue(
                ImageRequest.Builder(context).data(api.imageUrl(conversation.peer.avatar)).target(avatar).build(),
            )
            name.text = conversation.peer.name
            preview.text = conversation.lastMessage.text
            time.text = MessageTimes.list(context, conversation.lastMessage.sentAt)
            val unread = conversation.unread > 0
            // Kept in its place when there is no count, so the time stays at the foot.
            badge.visibility = if (unread) View.VISIBLE else View.INVISIBLE
            badge.text = count(conversation.unread)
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
