# Traits kept on purpose

Pond is meant to be tested by turtle, so a few of its screens keep what real Apps get wrong or make hard. Each is listed here: the page, what it is, and what of turtle it shows. Do not "fix" one without moving what it shows somewhere else.

| Page | What | Shows |
|---|---|---|
| Messages, Chat | Both pages are Android Views (RecyclerView and XML layouts, `res/layout/messages_*.xml` and `chat_*.xml`) inside the Compose App, by `AndroidView`; their ids are `android:id`s, `io.github.e2e_next.pond:id/messages_row`. | A View tree with resource ids next to Compose's testTags in the same screen (the tab bar under Messages is Compose). |
| Messages | The help button, top left, has no `android:id`: only its contentDescription, "Help". | Finding an icon-only control by its label. |
| Messages | The kit's New square beside the search field is an `ImageButton` with no id, no text and no contentDescription. | A control nothing names: only its place, its class or its parent finds it. |
| Messages | New message (`messages_new`, top right) is disabled, as starting a chat is still to come, and is drawn as the kit draws an enabled one. | A disabled button that looks enabled: `toBeDisabled`, and a tap on it doing nothing. |
| Messages | Every chat row has the same ids, `messages_row` with `messages_row_avatar`, `_name`, `_preview`, `_badge` (only when unread), `_time`, and the same button, `messages_row_reply`, labelled "Reply". | `nth` and chained locators; a locator by the text or label "Reply" matches every row and is ambiguous. |
| Messages | The white bubble under an unread chat's avatar (its last message, cut short) and the empty state's message are `TextView`s with no id. | Texts found only by their text. |
| Messages | The top tabs `messages_tab_all` and `messages_tab_unread` have the same child ids, `messages_tab_icon`, `messages_tab_text` and `messages_tab_badge`; one is selected (it and its children); only Unread has a count, the chats with something unread. | Chained ids (`messages_tab_unread` > `messages_tab_badge`), the selected state, a child id that only one of two siblings has. |
| Messages | The empty state `messages_empty` (with `messages_empty_title`) never leaves the tree: while there are chats it stays VISIBLE at its full size behind the list, drawn at alpha 0, so Android reports it not visible to the user (UiAutomator's dump leaves it out). | A hidden view in the tree, `toBeHidden`. mobilecli 1.0.22 lists it with its rect and no visibility, so turtle reads it as visible for now. |
| Chat | Send (`chat_send`) is disabled while the input (`chat_input`) holds nothing to send, and while a message is on its way. | A disabled button that turns enabled as one types; `POST /conversations/{id}/messages` with `{text}`. |
| Chat | An open chat in front reads all of it once (`GET …/messages`, which marks it read), then every 2 s only what came after its last message (`GET …/messages?after=m…`); polling stops when the chat leaves the front. The list reads `GET /conversations` again whenever it shows and when Pond comes back to the front. | Waiting for text that arrives by itself; the same path with and without a query; two devices on one conversation (u01 and u02 share `c01`). |
| Chat | Times (`chat_message_time`, `messages_row_time`) follow the device's 12- or 24-hour setting and time zone, drawn again when Pond comes back to the front and when the time zone changes. | Texts that depend on device settings: `14:20` or `2:20 PM`. |
| Chat | The seed's "Deal, see you then ❤️" ends in U+2764 U+FE0F. | Matching text that carries a variation selector. |

Onboarding's pager, whose page turned only past 60% of the width (swipe distance and duration), went when onboarding became the kit's single page; that trait wants a new home on a page that swipes sideways.
