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
| Profile | Another person's works in the kit's grid, read fifteen a page: the first `GET /users/{id}/works` has no `cursor`, the next the cursor the first gave, asked for as the grid's last rows come into sight; `u03` has thirty. Every tile is `profile_work`, labelled with the work's title, and every nine start with a square two tiles wide beside two small ones, its side turning each time. | `toHaveTexts` over a grid whose items are not in plain rows (top to bottom, then left to right), across two pages; a cursor absent on the first page. |
| Profile | Follow changes at once, then sends `POST /users/{id}/follow` with `{follow}` and takes the server's counts. Following someone who follows you back (`u03` for `u01`) opens a dialog, a window of its own over the whole screen, root with `testTagsAsResourceId`. | A request body; a dialog that comes from an answer. |
| Profile | Another person's more button opens its menu as a Popup that takes the focus: a window of its own, so while it is up the tree has the menu and nothing of the page behind. Its root sets `testTagsAsResourceId`. | An overflow menu that pushes the screen out of the tree. |
| Edit profile | Each text field (Name, Bio) draws its label inside itself, so the label is a child of the field node, the field's own text being what was typed. | A text field found by a child that labels it. |
| Edit profile | The bio's clear button, the × at the end of its row, has no id, no text and no label. | A control found only by where it is. |
| Edit profile | Two buttons both named "Remove", one under the photo and one on the birthday's row, both shown while the user has a photo and a birthday (`u01` does). | A name that matches twice; `nth` or a chained locator. |
| Edit profile | The birthday opens a date dialog, a Dialog with its own root (`testTagsAsResourceId` again); Save sends `"birthday": null` once Remove has taken it away. | A second window; a null in a request body. |
| Edit profile | Interests are six chips, checkable, at most five checked: the sixth is disabled once five are. The stall's switch is checked to start with. | Checked and disabled states. |
| Edit profile | Take a photo asks for the camera permission first (the system's dialog, another App's window), and says under the photo how to allow it when refused. | A permission dialog to handle; the state after a refusal. |

Onboarding's pager, whose page turned only past 60% of the width (swipe distance and duration), went when onboarding became the kit's single page; that trait wants a new home on a page that swipes sideways.
