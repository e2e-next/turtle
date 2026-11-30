# Traits kept on purpose

Pond is meant to be tested by turtle, so a few of its screens keep what real Apps get wrong or make hard. Each is listed here: the page, what it is, and what of turtle it shows. Do not "fix" one without moving what it shows somewhere else.

| Page | What | Shows |
|---|---|---|
| Feed | A long list read ten posts a page: the first `GET /feed` has no `cursor` at all, each next page the cursor the last one gave, asked for as the list nears its end. | Scrolling to load more; asserting a request's query, a cursor that is absent on the first page. |
| Feed | Following and Latest, two tabs over one list, send `tab=following` and `tab=latest`; each keeps its own list and place. | A query parameter that follows a tab; a selected tab. |
| Feed | Every post has the same ids (`feed_post`, `feed_post_author`, `feed_post_like`, `feed_post_comments`, `feed_post_time`, …), and the same status text under each, its time ("2 days ago"). | `nth` and chained locators; `toHaveTexts` over the time of every post shown. |
| Feed | Like is a toggle (checked when liked) that changes at once and then sends `PUT /posts/{id}/like` with `{liked}`, taking the server's count. | A request body; a toggled state. |
| Feed | Pulled down at its top, the list reads its first page again, with Material 3's indicator. | A drag from the top of a list, and the request it sends. |
| Feed | Comments, Share and a post's more menu are modal bottom sheets, windows of their own over the tab bar, each root with `testTagsAsResourceId`. | A tree with a second window; a sheet's field, `ENTER` to send. |

Onboarding's pager, whose page turned only past 60% of the width (swipe distance and duration), went when onboarding became the kit's single page; that trait wants a new home on a page that swipes sideways.
