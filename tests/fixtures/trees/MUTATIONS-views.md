# The tests moved from views.json to conversations.json, and the mutations that bite them

Plan 3.2: the tests that read `views.json` read `conversations.json` now, Pond's Messages page (`SOURCES.md`): `tests/expect.test.ts`, `tests/engine/mobilewright.test.ts`, `tests/session/commands.test.ts` and `tests/support/session-call.ts`, which a test of `commands.test.ts` runs. Each test checks the kind of thing it checked; its texts, ids, coordinates and refs are the new tree's.

To show that a test whose expectation changed still bites, its basis was broken in a temporary copy of `conversations.json`: copies of the three test files, which read the copy and nothing else, ran outside the repository, the fixture itself untouched. On the copy as it is, all 252 tests of the three files pass; on each mutant, the tests below fail. `conversations.json` was captured again on 2026-12-02, Pond's people renamed, with the same structure: the names below are the new capture's (a mutant renames the row's name as it did the old one's), and the mutations were not run again.

## The refs `commands.test.ts` names

| Was | Is | Node |
|---|---|---|
| `TITLE` `e4`, `heading_text` "Tab two" | `TITLE` `e6` | `messages_title` "Messages" (422,181,235,69) |
| `MESSAGE` `e9`, `message` `.nth(0)`, two | `REPLY` `e33` | `messages_row_reply` `.nth(0)`, seven |
| `TAB_THREE` `e26`, `tab_three` | `CART_TAB` `e80` | `tab_cart` (643,2177,208,160), its middle (747,2257) |
| `e14` `button_a` | `e8` | `messages_search`, 597x126 px, 227.4x48 dp |
| `e15` `undo`, disabled | `e7` | `messages_new`, disabled |
| `e6` `item_list` | `e26` | `messages_list` (0,626,1080,1551), its middle (540,1402) |
| `e7` `row` `.nth(0)` with Ada | `e27` | `messages_row` `.nth(0)` with Darren Brooks |
| `--text` "Tab two", "Ada" | "Owen Kessler", "Darren Brooks" | row names, each once on screen. "Messages" is twice (the title, and the tab's label), so a `--text` that has to find one element takes a row's name |
| `observe --scope e3`, `top_bar` | `e4` | `messages_top_bar`: Help, the title, New message |

## Mutations

| Mutation | What it changes in the copy |
|---|---|
| no-listitem-ancestor | `messages_tab_all`, `messages_page`, `action_bar_root` become FrameLayouts: no listitem holds "All" |
| title-no-id | `messages_title` loses its id |
| title-first | the top bar's children reordered: the title first, Help second |
| cart-tab-no-id | `tab_cart` loses its id |
| cart-tab-moved | `tab_cart` 100 px to the right |
| search-taller | `messages_search` 300 px high, 114.3 dp |
| search-more-raw | `messages_search`'s raw gets a `focused` |
| new-enabled | `messages_new` enabled |
| one-reply | only the first row's Reply keeps `messages_row_reply` |
| owen-kessler-renamed | "Owen Kessler" reads "Owen Kessel" |
| darren-brooks-renamed | "Darren Brooks" reads "Darren Brook" |
| list-moved | `messages_list` 100 px lower |
| list-no-id | `messages_list` loses its id |
| tabs-in-page | the five bottom tabs moved into `messages_page` |
| popup-alone | `action_bar_root` replaced by a 500x300 window: the status bar and a popup alone |

## The tests, and the mutations they failed on

| File | Test | Its basis now | Failed on |
|---|---|---|---|
| mobilewright | a chain matches a node once, however many of its ancestors the chain's parent matches | "All" held by three listitems (the tab, the page, the root); tapped at (186,578) | no-listitem-ancestor |
| expect | a chain's node is one match, however many of its ancestors the chain's parent matches | the same three | no-listitem-ancestor |
| commands | observe: the outline with its refs and its hash, and refs.json; … | e6 is the title's line, `getByTestId('messages_title')` | title-no-id, title-first |
| commands | observe keeps the outline it read as evidence, … | the outline names `tab_cart` | cart-tab-no-id |
| commands | a popup alone in the tree is said: … | the screen after the menu is no popup; `--id tab_cart` is not in the menu's tree | popup-alone |
| commands | observe handles the interrupts it finds, … | `CART_TAB` is `getByTestId('tab_cart')` behind the dialog | cart-tab-no-id |
| commands | observe --scope outlines what a ref holds; … | e4 is the top bar: Help, the title, New message disabled | title-no-id, title-first, new-enabled |
| commands | act tap: the ref's locator, rebuilt, taps through the façade, … | the tab's middle, (747,2257) | cart-tab-moved, cart-tab-no-id |
| commands | act tap <target> --times n --interval ms … | the same middle, three times | cart-tab-moved, cart-tab-no-id |
| commands | act takes the numbers of a gesture as the tool table declares them, … | `--id tab_cart`, `--id messages_list` | cart-tab-no-id, list-no-id |
| commands | expect above\|below\|…; expect size … | the title above the tab; the field 227.4 by 48 dp, under 80 high | search-taller, cart-tab-no-id, title-no-id, title-first |
| commands | expect attribute of an attribute the element does not have … | the field's raw: clickable, identifier, placeholder, rect, ref, text, type | search-more-raw |
| commands | act takes --id or --text in place of a ref, … | `--id tab_cart` at its middle; "Owen Kessler" once; Reply seven times, ambiguous | cart-tab-moved, cart-tab-no-id, owen-kessler-renamed, one-reply |
| commands | act echoes each action as the case writes it | e8 the field, e26 the list, swiped from its middle (540,1402) | list-moved |
| commands | a ref that picks its node with nth() echoes that, and says it is ambiguous | e33, the first of seven Replies | one-reply |
| commands | a ref the last observe did not give is STALE_REF: … | `observe --scope e3`, the page, leaves no e80 | tabs-in-page |
| commands | expect --id and --text locate what no observe has seen, … | "Owen Kessler" is shown, so hidden fails; the title reads "Messages" | owen-kessler-renamed, title-no-id |
| commands | expect: one check through the matchers, … | the title's text; e7 disabled; the first row's texts hold "Darren Brooks" | title-no-id, title-first, new-enabled, darren-brooks-renamed, cart-tab-no-id |
| commands | expect says when a check that passed says less than it seems to: … | "Owen Kessler" and "Darren Brooks" each once | owen-kessler-renamed, darren-brooks-renamed |
| commands | a failed expect carries its Tier0Failure | the node at the test's path is the title, which shows twice | title-no-id, title-first |
| commands | expect --ai --scope eN asks the judge about that part of the screen alone, … | the scope is the title, without the tab | title-no-id, title-first |
| commands | review: hidden after a check that passed but was weak by its text … | "Owen Kessler" found by the weak check | owen-kessler-renamed |
| commands | finding takes --reason, … | the cited call taps `tab_cart` | cart-tab-no-id |
| commands | session report of a session that verified an intent writes acceptance.md … | its check is on `messages_title` | title-no-id, title-first |

Changed without a basis in the tree: in "act launch --resume …" the `--id tab_cart` of a tap given `--resume`, which is USAGE before any tree is read; in `systemDialog()` the App's text behind the system's dialog, a node of the test's own; in the case md of the network tests, the step's expected line. The other tests that name `TITLE` or `CART_TAB` kept their expectations: a ref there is any ref the last observe gave.
