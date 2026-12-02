# Pond page audit

Plan step 2.8 (spec §2 items 4 and 5), done 2026-11-30 on the emulator `Pixel_8_API_35_B` (emulator-5556), project `android-emu-b`, in turtle sessions `d81431` (from the snapshot `u02`) and `efdf50` (the same, after the fix below). Commands are run in `demo/e2e` as `npx --no-install turtle …` with `-s <session>`; a line under **Result** is what turtle printed, cut to one line. u01 was signed in on the device (phone 5550101, code 246810) where a page needed u01's data. Pond's server was reset to the seed afterwards.

## A. `[needs a testID]` on every page

`turtle observe --full` on each page and state. Every mark left is one `../TRAITS.md` lists on purpose.

| Page / state | `[needs a testID]` seen | Verdict |
|---|---|---|
| Onboarding (after `pm clear`) | none | ok |
| Onboarding's guidelines dialog | none | ok |
| Sign in (phone) | none | ok |
| Code | none | ok |
| Discover (deck) | none | ok |
| Discover's tip (interrupt off) | none | ok |
| Discover's More sheet | the sheet's shadow strip, `view clickable` 1080×126 above the card | **fixed** (below) |
| Discover's "You follow each other" dialog | none | ok |
| A person's page (u05, u03) | none | ok |
| A person's More menu (popup) | none | ok |
| Profile's "You follow each other" dialog (u01 → u03) | none | ok |
| Me (u02) | none | ok |
| Me's menu sheet | shadow strip | **fixed** |
| Edit profile sheet | shadow strip; the bio's clear button | strip **fixed**; clear button listed (Edit profile, "no id, no text and no label") |
| Edit profile's photo menu sheet | shadow strip | **fixed** |
| Edit profile's date dialog | none | ok |
| Camera permission (system) | none | ok |
| Feed (Following, Latest) | none | ok |
| Comments sheet | shadow strip | **fixed** |
| Share sheet | shadow strip | **fixed** |
| A post's More sheet | shadow strip | **fixed** |
| Messages | the New square, `imagebutton clickable` | listed (Messages, "no id, no text and no contentDescription") |
| Chat (c01) | none | ok |
| Market | none | ok |
| Market's filter sheet | shadow strip; the close icon | strip **fixed**; close icon listed (Market, the sheet without ids) |
| Item (two items) | none | ok |
| Cart (with lines; empty) | none | ok |
| Cart's error state (500; no answer) | none | ok |
| Cart's remove dialog | none | ok |
| Checkout | none (City and Postcode found by placeholder) | ok |
| Checkout's error dialog (500; 409) | none | ok |
| Order placed | none | ok |
| Settings (top; scrolled to Developer) | none | ok |
| Settings' About sheet | shadow strip | **fixed** |
| Rate-us sheet | shadow strip | **fixed** |
| Promo sheet | shadow strip | **fixed** |
| Notifications permission (system) | none | ok |

**The fix.** Every `PondBottomSheet` (`android/…/ui/components/BottomSheet.kt`) kept a 32 dp strip above its card, for the card's shadow, as a `clickable` with no id, text or label, so that a tap there closes the sheet as the scrim does. It is now a tap gesture (`pointerInput` with `detectTapGestures`), not a clickable, so the tree no longer has the strip; a tap on it still closes the sheet. After rebuilding and installing on emulator-5556: Discover's More sheet observed with no mark (`e2 view label="Close sheet"`, then `e3 view id=discover_more`); `adb -s emulator-5556 shell input tap 540 1700` on the strip, then `expect hidden --id discover_more` passed.

## B. What each page shows of turtle

Spec §3.3's last column and the Shows column of `../TRAITS.md`, once each.

| Item | Page | How | Result |
|---|---|---|---|
| A signed-in snapshot | Discover | `session open --project android-emu-b --snapshot u02` | `session d81431: android-emu-b on Pixel_8_API_35_B (emulator-5556)`; Discover showed signed in as u02 |
| Swipe too short and fast does nothing | Discover | `act swipe --id discover_card right --distance 0.3 --duration 80`; `expect text --id discover_card_name "Nora Whitfield"` | passed: the card sprang back, no `POST …/action` |
| Swipe far enough, held, decides | Discover | `act swipe --id discover_card right --distance 0.8 --duration 600`; `expect json 'POST:api.pond.test/recommendations/*/action' '{"action":"like"}'` | passed; seq 2088 `POST …/recommendations/u01/action 200` |
| A dialog that comes from an answer | Discover | after the like (u01 follows u02): `observe` | `discover_mutual` "You follow each other", a window of its own with its scrim |
| Double tap | Discover | `act tap --id discover_card --at 0.5,0.2 --times 2` (three times, two sessions) | **failed (turtle)**: each time a single tap, opening the person's page (`GET /users/u05`), no like |
| A tap that waits for a second | Discover | `act tap --id discover_card --at 0.5,0.2` | the person's page opened after the double-tap time |
| `covered:` | Discover | `act tap --id discover_card` | `covered: the center of getByTestId('discover_card') is on id=discover_card_more …, a clickable child, which took the tap: --at x,y taps another part of the element` |
| `--at` taps another part | Discover | `act tap --id discover_card --at 0.5,0.2` | opened the person's page, not More |
| A network fault and the message it leaves | Discover (u01) | `fault 'POST:api.pond.test/recommendations/*/action' status --status 500`; `act tap --id discover_card_skip`; `expect visible --id discover_failed --timeout 3000`; `expect text --id discover_card_name "Clara Bennett"` | passed; the card came back on top |
| First-run tip as an interrupt | Discover | `observe` on the first Discover of the session | `interrupted: discover-tip` |
| A popup alone in the tree | Discover (fresh sign-in) | `interrupts off discover-tip`; `observe` | only `discover_tip`; `popup: the screen's tree has a window of 693x191 at (194,953) alone, a popup's …` |
| Overflow menu pushes the screen out of the tree | Profile (u05) | `act tap --id profile_more`; `observe --full` | only `profile_menu`; `popup: … a window of 693x567 at (366,279) alone …` |
| Follow's request body | Profile (u05) | `act tap --id profile_follow`; `expect json 'POST:api.pond.test/users/u05/follow' '{"follow":true}'` | passed |
| Mutual follow dialog | Profile (u01 → u03) | `act tap --id profile_follow`; `observe` | `profile_mutual` "You follow each other", its own window |
| `toHaveTexts` over a staggered grid, two pages | Profile (u01 → u03) | `expect texts --id profile_list '[…30 titles…]' --item id=profile_work` | first in API order: `item 10 is "Peach egg", "The cup I make …" expected` (the grid reads in screen order); in screen order: passed, 30 items |
| A cursor absent on the first page | Profile (u03) | `expect query 2287 '{"cursor":null}'`; second page 2288 | passed; 2288 has `{"cursor":"YXQ6MTU"}` |
| `tab=` and no cursor on the first page | Feed | `expect query 'GET:api.pond.test/feed' '{"tab":"following","cursor":null}'`; after `act tap --id feed_tab_latest`: `… '{"tab":"latest","cursor":null}'` | passed both |
| A selected tab | Feed | `observe` | `feed_tab_following selected` |
| Paging by scrolling | Feed (Latest) | `act swipe --id feed_list up` ×12; `expect query 2148 '{"tab":"latest","cursor":"YXQ6MTA"}'` | passed (the first page's `next_cursor`) |
| Pull to refresh | Feed | at the top, `act swipe --id feed_list down --distance 0.6 --duration 800` | a new `GET /feed` (2131, 2132) |
| Like: a toggled state and a body | Feed | `act tap e13`; `expect checked e13`; `expect json 'PUT:api.pond.test/posts/*/like' '{"liked":true}'` | passed |
| `toHaveTexts` over every post's time | Feed | `expect texts --id feed_list '["x"]' --item id=feed_post_time` (Following and Latest, from the top and from the middle) | **failed (turtle)**: `two screens in a row showed no item both, after 0 items: the order cannot be told` |
| A second window; a sheet's field, ENTER to send | Feed's Comments | `act fill --id comments_input "Lovely colour"`; `act press ENTER`; `expect json 'POST:api.pond.test/posts/*/comments' '{"text":"Lovely colour"}'` | passed, `POST …/posts/p54/comments 201` |
| `android:id`s next to testTags | Messages | `observe` | `messages_*` ids (Views) above `tab_*` (Compose) |
| An icon-only control by its label | Messages | `expect visible e5` | `getByRole('button', { name: 'Help' })` passed |
| A disabled button that looks enabled | Messages | `expect disabled --id messages_new`; `act tap --id messages_new` | passed; the tap: `the element is not enabled after 5000 ms` |
| `nth` | Messages | `act tap e27` | `getByTestId('messages_row').nth(0).tap()` and `ambiguous: nth() picks it …` |
| Ambiguous name on every row | Messages | `act tap --text Reply` | `AMBIGUOUS_LOCATOR: getByText('Reply') matches 2 visible elements` |
| Chained ids | Messages | `expect text e17 1` | `getByTestId('messages_tab_unread').getByTestId('messages_tab_badge')` passed |
| Selected tab | Messages | `expect selected e10` | `messages_tab_all` passed |
| A hidden view | Messages | `expect hidden --id messages_empty --timeout 2000` | **failed (turtle, known)**: `got visible after 2000 ms` (TRAITS: mobilecli gives no visibility) |
| Send disabled, then enabled as one types | Chat | `expect disabled --id chat_send`; `act fill --id chat_input "Bringing beans"`; `expect enabled --id chat_send` | passed |
| Send disabled while a message is on its way | Chat | `fault 'POST:api.pond.test/conversations/*/messages' delay --ms 6000`; `act tap --id chat_send`; `act fill … "and a cake"`; `expect disabled --id chat_send --timeout 1000` | passed; but the delayed POST answered **404** (turtle issue: `fault … delay`) |
| Text that arrives by itself | Chat | u01 sends "The kiln is cool now" by the API; `expect visible --text "The kiln is cool now" --timeout 5000` | passed |
| The same path with and without a query | Chat | `expect query 'GET:api.pond.test/conversations/c01/messages' '{"after":"m030"}'` | passed (seq 2200 of 38) |
| 12- and 24-hour times | Chat | `adb -s emulator-5556 shell settings put system time_12_24 24`, `act press HOME`, `act launch --resume`, `expect text e14 "10:15"`; then `… 12 …`, `expect containText --id chat_messages "10:15 AM"`; `settings delete system time_12_24` | passed both |
| U+FE0F | Chat | `expect text e29 "Deal, see you then ❤️"`; then without U+FE0F | passed (`'Deal, see you then ❤️'`); without it: `got "Deal, see you then ❤️"` |
| ModalBottomSheet, a page with no ids | Market's filters | `act tap --id market_filter`; `observe --full` | no id inside; only the scrim and the close icon unnamed |
| A field named by a child | Market's filters | `act fill e20 40` | `getByRole('textfield', { name: 'Up to ¥ Any' }).fill('40')` |
| A slider's value | Market's filters | `expect value e22 40` | passed (`getByText('40', { exact: true }).nth(1)`); the ref taken before the fill, `getByText('2000')`, no longer matched (turtle note) |
| A checked switch | Market's filters | `act tap e25`; `expect checked e25` | `getByRole('switch', { name: 'In stock only' })` passed |
| Two buttons with one name | Market's filters | `act tap --text Clear` | `AMBIGUOUS_LOCATOR: getByText('Clear') matches 2 visible elements` |
| A button wrapped in a View | Market's filters | `act tap e28` | `getByRole('button', { name: 'Show items' }).tap()` |
| Query parameters, present and absent | Market | `expect query 'GET:api.pond.test/items' '{"topic":null,"cursor":null,"max_price":null,"in_stock":null}'`; after the sheet `'{"max_price":"4000","in_stock":"true"}'`; page 2 `expect query 2237 '{"cursor":"YXQ6MjA","topic":null}'` | passed all |
| A checked pill | Market | `observe` | `market_topic clickable checked` "All" |
| Sideways swipe changes a text | Item | `act swipe --id item_carousel left --distance 0.8 --duration 150`; `expect text --id item_photo_count "2/2"` | passed |
| Quantity, disabled at an end, PUT `{quantity}` | Item | `observe` (`item_quantity_less disabled`); `act tap --id item_quantity_more`; `act tap --id item_add`; `expect json 'PUT:api.pond.test/cart/items/*' '{"quantity":2}'` | passed |
| A badge another page changes | Cart tab | back to the cart; `expect containText --id tab_cart 2` | passed |
| Above, below, leftOf, rightOf | Cart | `expect leftOf --id cart_item_photo id=cart_item_title`; `rightOf --id cart_item_remove id=cart_item_title`; `below --id cart_item_price id=cart_item_title`; `above --id cart_subtotal id=cart_discount`; `leftOf --text Subtotal id=cart_subtotal` | passed all |
| A button below the fold | Cart | `act swipe up`; `expect below --id cart_checkout id=cart_total`; `expect above --id cart_checkout id=tab_cart` | passed |
| Disabled at 1 | Cart | `expect disabled --id cart_item_less` | passed |
| Remove dialog, its own window | Cart | `act tap --id cart_item_remove`; `observe`; `act tap --id cart_remove_keep`; later `cart_remove_confirm`, `expect status 'DELETE:api.pond.test/cart/items/*' 200` | dialog alone with its scrim; Keep left the line; Remove sent the DELETE |
| Empty state and Start shopping | Cart | `observe`; `act tap --id cart_start_shopping` | `cart_empty`; the market opened |
| Coupon errors | Cart | `act tap --id cart_coupon_apply` (empty); `act fill --id cart_coupon_field pond30`, apply; `expect status 'POST:api.pond.test/cart/coupons' 422`; `expect json … '{"code":"pond30"}'` | "Type a coupon code first."; 422; body as typed |
| 500 and no answer told apart | Cart | `fault 'GET:api.pond.test/cart' status --status 500`, `act launch`, cart tab; `fault … close`, `act tap --id cart_retry`; `fault … clear`, retry | "Pond had a problem on its side…"; "Can't reach Pond…"; then the line back |
| Focus, a disabled submit, placeholders | Checkout | `expect focused --id checkout_name`; `expect disabled --id checkout_submit`; fills (`getByPlaceholder('City', { exact: true })`, `getByPlaceholder('Postcode', …)`); `expect enabled --id checkout_submit` | passed |
| ENTER to submit | Checkout | in Postcode, `act press ENTER` | the order sent |
| 500: an error dialog | Checkout | `fault 'POST:api.pond.test/orders' status --status 500`; tap; `expect text --id checkout_error_title "Your order didn't go through"` | passed |
| Loading state, disabled fields | Checkout | `tunnel --base http://127.0.0.1:8102 set POST api.pond.test/orders --target http://127.0.0.1:8787 --delay 4`; Try again; `expect visible --id checkout_placing --timeout 2000`; `expect disabled --id checkout_name` | passed (with `turtle fault … delay` the order was answered 500, then 404: turtle issue) |
| Success | Checkout | `expect visible --id checkout_success --timeout 10000`; `expect status 'POST:api.pond.test/orders' 201` | passed; "Order o1001, ¥176.00, is with the sellers now." |
| Request body | Checkout | `expect json 'POST:api.pond.test/orders' '{"address":{"name":"Ivy Marsh","phone":"5550102","line1":"8 Willow Lane","city":"Harbour Town","postcode":"29928"}}'` | passed |
| 409 handled apart from 500 | Checkout | `fault 'POST:api.pond.test/orders' status --status 409 --body '{"error":"out_of_stock","message":"Only 0 left of Stoneware succulent pots, set of three.","item_id":"i11"}'`; ENTER; `act tap --id checkout_error_confirm`; `expect visible --id cart_item_error` | "Not enough in stock", one button Back to cart; the error under the line |
| Label and value rows | Settings | `expect text --id settings_phone_value "555-0102"`; `expect inside --id settings_name_value id=settings_profile` | passed |
| A nested request body | Settings | `act tap --id settings_notify_likes`; `expect json 'PUT:api.pond.test/me/settings' '{"notifications":{"likes":false}}'`; `expect checked --id settings_notify_likes` | body passed; checked: `got unchecked` (the row, an `android.view.View`, reads its state) |
| Crash | Settings, Developer | `act tap --id settings_dev_crash`; `observe`; `session close` | observe: the launcher's tree, nothing about the App; close: `the App crashed in the session: logs.txt has FATAL EXCEPTION（java.lang.IllegalStateException: Crashed on purpose from Settings > Developer）`; `logs --grep "FATAL"` has the stack |
| Freeze (ANR) | Settings, Developer | `act tap --id settings_dev_freeze` (twice) | **turtle issue**: an uncaught `RpcError: failed to tap on device Pixel_8_API_35_B: agent timed out on port 52821 after 10s` with Node's stack; no ANR dialog seen |
| Leaving for another App | Settings, Developer | `act tap --id settings_dev_browser`; `observe`; `act launch --resume` | observe: Chrome's welcome tree (`fre_pager`, `signin_fre_dismiss_button`), nothing about another App in front; `--resume` brought Pond back on Settings |
| Text fields, a field cleared by its place | Edit profile | `act tap --id edit_profile_bio --at 0.966,0.43`; `expect text --id edit_profile_bio ""` | passed |
| Checked and disabled chips | Edit profile | three more chips; `expect text --id edit_profile_interests_count "5 of 5 chosen"`; `expect disabled e24` | `getByRole('button', { name: 'Knitting' })` disabled; `edit_profile_show_stall checked` |
| A Dialog with its own root | Edit profile | `act tap --id edit_profile_birthday`; `observe` | `edit_profile_birthday_dialog` alone with its scrim, every control with an id |
| Two controls named "Remove" | Edit profile (u01) | scrolled so both show; `expect visible --text Remove` | `AMBIGUOUS_LOCATOR: … getByText('Remove') … 2 visible elements match` (with one scrolled away, `act tap --text Remove` took the photo's) |
| A null in a request body | Edit profile (u01) | `act tap --id edit_profile_remove_birthday`; `act tap --id edit_profile_save`; `expect json 'PUT:api.pond.test/me/profile' '{"birthday":null}'` | passed |
| A permission dialog; the state after a refusal | Edit profile | Change profile photo → Take a photo; `observe`; `act tap --id permission_deny_button` | "Allow Pond to take pictures and record video?" alone; then `edit_profile_camera_denied` |
| Forms, an error before a request | Sign in | `act tap --id login_get_code` empty | `login_error` "Enter your phone number, 7 digits or more." |
| ENTER submits | Sign in, Code | `act fill --id login_phone 5550101`; `act press ENTER`; `expect json 'POST:api.pond.test/auth/code' '{"phone":"5550101"}'`; code the same | passed |
| A disabled button | Code | `expect disabled --id login_resend` | passed ("Resend code 00:59") |
| Request bodies redacted | Code | `requests 2275` | `access_token` `[REDACTED]`; **`code` shown as `246810`** (turtle issue) |
| Interrupt: notifications permission | after sign-in | `observe` | `interrupted: notifications-permission` |
| Interrupt: rate-us (server switch) | Tabs | `GET api.pond.test/prompts` turned on (a rule on tunnel b, then a scenario: `scenario prompts-on.json`, `act launch`); `observe` | `interrupted: rate-us` |
| Interrupt: promo, closed by BACK | Tabs | `observe` after rate-us | `interrupted: promo` |
| BACK closes the promo | Tabs | `interrupts off promo`; `act launch`; `expect visible --id promo_sheet`; `act back`; `expect hidden --id promo_sheet`; `interrupts on promo` | passed |
| A scenario's rules go back | — | `session close` | `put back the rules of its scenario`; tunnel b left with the four base rules |

## Issues found in turtle

Left as they are: the turtle source was not changed.

1. **A double tap is two slow taps.** `act tap … --times 2` sends two `device.io.tap` calls with no interval; on the emulator each takes long enough that Compose's `detectTapGestures` (300 ms double-tap time) sees two single taps. Discover's double tap opened the person's page each of three times.
2. **`toHaveTexts` fails on a list whose first screen shows no item.** On the Feed the first post's time is below the fold, so `read` starts empty and the next screen shares nothing with it: `two screens in a row showed no item both, after 0 items: the order cannot be told`. From the middle, with one tall post per screen, it stopped the same way after 2 items.
3. **`fault <key> delay` does not let the request through.** On a fresh key it writes a `replay` rule with no target, so in Pond's live setup the delayed request answers `404` (chat's POST, the order); on a key that has a `status 500` fault it keeps the 500 (`tunnel set` changes only the fields passed). TRAITS' way, `tunnel set … --target … --delay`, works.
4. **The freeze tap throws a raw RpcError.** `act tap --id settings_dev_freeze` ends Node with an uncaught `RpcError: failed to tap on device Pixel_8_API_35_B: agent timed out on port 52821 after 10s` and its stack, not a turtle error with a code and hint; nothing says the App is not responding.
5. **A crash and another App are not said where they happen.** After the crash, and with Chrome in front, `observe` prints the launcher's or Chrome's tree with no word that Pond is gone or not in front; only `session close` says the App crashed.
6. **`code` is not redacted.** `POST /auth/login`'s body shows the verification code; turtle's rules redact `auth_code` and the like but not a bare `code`, and only `redact_headers` can be added (from tunnel's config), no JSON keys.
7. **A slider's ref is its value as text.** The SeekBar got `getByText('2000')`; once the value moved it matched nothing, and with the field showing the same number it is ambiguous (`nth(1)`).
8. **A hidden view reads as visible** (known, in TRAITS): `messages_empty`, drawn at alpha 0, fails `toBeHidden`.
9. **Minor:** the crash line at close uses full-width parentheses, `FATAL EXCEPTION（…）`, in English output.
