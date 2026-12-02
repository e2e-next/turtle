// The tree as text, on screens of Pond, turtle's demo App (demo/), as mobilecli reported them (see
// tests/fixtures/trees/SOURCES.md): Messages, a screen of Views whose nodes have ids, and Market's
// filter sheet, one of Compose whose nodes have text and no ids.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { wrap } from '../../src/engine/mobilewright.ts'
import {
  coveringAt,
  lineOf,
  type Outline,
  outline,
  popupAlone,
  rebuild,
  shortId,
  type Suggestion,
  toText,
} from '../../src/engine/tree.ts'
import type { ViewNode } from '../../src/engine/types.ts'
import { fakeDevice } from '../support/fake-driver.ts'

const fixture = (name: string): ViewNode[] =>
  JSON.parse(readFileSync(new URL(`../fixtures/trees/${name}.json`, import.meta.url), 'utf8'))

/** Messages: the status bar, rows that share their ids, the tabs above the list */
const VIEWS = fixture('conversations')
/** Market's filter sheet: no id below the content */
const COMPOSE = fixture('market-filter')
/** Me: of the bottom tabs, only tab_cart has a badge */
const TAB_BAR = fixture('tabs')
/** Settings: rows of one type, each with an id, and no id inside them in common */
const INFO_ROWS = fixture('settings-rows')
/** Checkout's address: text fields with a hint, one with an id, one empty, one filled in */
const FIELDS = fixture('checkout-form')

/** The first node, in preorder, that `match` picks */
function find(tree: ViewNode[], match: (node: ViewNode) => boolean): ViewNode | undefined {
  for (const node of tree) {
    const found = match(node) ? node : find(node.children, match)
    if (found) return found
  }
  return undefined
}

/** The node with the id, as getByTestId takes it */
function byId(tree: ViewNode[], id: string): ViewNode {
  const found = find(tree, (node) => shortId(node) === id)
  assert.ok(found, id)
  return found
}

/** The App's window: the root after the status bar's */
const app = (tree: ViewNode[]): ViewNode => {
  const root = tree.at(-1)
  assert.ok(root)
  return root
}

test('toText is a line a node, numbered in preorder and indented by depth, system UI included', () => {
  assert.equal(
    toText(VIEWS),
    [
      '#n1 framelayout id=status_bar_launch_animation_container (0,0,1080,132)',
      '#n2 framelayout id=status_bar_container (0,0,1080,132)',
      '  #n3 framelayout id=status_bar (0,0,1080,132)',
      '    #n4 linearlayout id=status_bar_contents (0,0,1027,132)',
      '      #n5 framelayout id=status_bar_start_side_container (42,1,426,131)',
      '        #n6 framelayout id=status_bar_start_side_content (42,1,183,131)',
      '          #n7 linearlayout id=status_bar_start_side_except_heads_up (42,1,183,131)',
      '            #n8 textview "11:08" label="11:08 AM" id=clock (42,45,125,43)',
      '            #n9 framelayout id=notification_icon_area (167,1,58,131)',
      '              #n10 viewgroup id=notificationIcons (167,1,58,131)',
      '                #n11 imageview label="Android System notification: Certificate authority installed" (167,1,58,131)',
      '      #n12 view id=cutout_space_view (468,1,122,131)',
      '      #n13 framelayout id=status_bar_end_side_container (590,1,426,131)',
      '        #n14 linearlayout id=status_bar_end_side_content (876,1,140,131)',
      '          #n15 linearlayout id=system_icons (876,37,140,58)',
      '            #n16 linearlayout id=statusIcons (884,37,101,58)',
      '              #n17 framelayout id=wifi_combo (884,37,46,58)',
      '                #n18 linearlayout id=wifi_group (891,37,39,58)',
      '                  #n19 framelayout id=wifi_combo (891,46,39,39)',
      '                    #n20 imageview label="Wifi signal full." id=wifi_signal (891,46,39,39)',
      '              #n21 framelayout label="Phone signal full." id=mobile_combo (930,37,39,58)',
      '                #n22 linearlayout id=mobile_group (930,37,39,58)',
      '                  #n23 imageview id=mobile_signal (930,46,39,39)',
      '            #n24 linearlayout label="Battery 100 percent." id=battery (985,49,20,34)',
      '#n25 linearlayout id=action_bar_root (0,0,1080,2400)',
      '  #n26 framelayout id=content (0,0,1080,2400)',
      '    #n27 linearlayout id=messages_page (0,0,1080,2177)',
      '      #n28 framelayout id=messages_top_bar (0,132,1080,168)',
      '        #n29 imagebutton label="Help" clickable (42,163,105,105)',
      '        #n30 textview "Messages" id=messages_title (422,181,235,69)',
      '        #n31 imagebutton label="New message" id=messages_new disabled clickable (933,163,105,105)',
      '      #n32 edittext placeholder="Search" id=messages_search clickable (210,342,597,126)',
      '      #n33 imagebutton clickable (891,342,126,126)',
      '      #n34 horizontalscrollview id=messages_tabs (0,531,1080,95)',
      '        #n35 linearlayout id=messages_tab_all clickable selected (63,531,245,95)',
      '          #n36 imageview id=messages_tab_icon selected (95,552,53,53)',
      '          #n37 textview "All" id=messages_tab_text selected (164,553,43,50)',
      '          #n38 textview "7" id=messages_tab_badge selected (223,552,53,53)',
      '        #n39 linearlayout id=messages_tab_unread clickable (319,531,323,95)',
      '          #n40 imageview id=messages_tab_icon (351,552,53,53)',
      '          #n41 textview "Unread" id=messages_tab_text (420,553,121,50)',
      '          #n42 textview "3" id=messages_tab_badge (557,552,53,53)',
      '        #n43 linearlayout id=messages_tab_to_reply clickable (653,531,335,95)',
      '          #n44 imageview id=messages_tab_icon (685,552,53,53)',
      '          #n45 textview "To reply" id=messages_tab_text (754,553,133,50)',
      '          #n46 textview "4" id=messages_tab_badge (903,552,53,53)',
      '      #n47 linearlayout id=messages_empty (0,626,1080,1551)',
      '        #n48 view id=messages_empty_picture (291,802,498,417)',
      '        #n49 textview "No chats yet" id=messages_empty_title (359,1345,361,85)',
      '        #n50 textview "When you write to a maker or a buyer, your chats show up here." (149,1472,782,104)',
      '      #n51 recyclerview id=messages_list (0,626,1080,1551)',
      '        #n52 framelayout id=messages_row clickable (63,658,954,163)',
      '          #n53 imageview id=messages_row_avatar (95,687,105,105)',
      '          #n54 textview "Darren Brooks" id=messages_row_name (232,684,264,55)',
      '          #n55 textview "Saw your sunset shots. Want to come along on the lake loop on Sunday and shoot?" id=messages_row_preview (232,744,577,47)',
      '          #n56 textview "1" id=messages_row_badge (837,684,53,53)',
      '          #n57 textview "Sun" id=messages_row_time (830,748,60,47)',
      '          #n58 imagebutton label="Reply" id=messages_row_reply clickable (901,687,105,105)',
      '          #n59 textview "Saw your sunset shots. Want to come along on the lake loop on Sunday and shoot?" (63,758,168,63)',
      '        #n60 framelayout id=messages_row clickable (63,853,954,163)',
      '          #n61 imageview id=messages_row_avatar (95,882,105,105)',
      '          #n62 textview "Andre Wallace" id=messages_row_name (232,879,267,55)',
      '          #n63 textview "Drop the beans at 196 °C." id=messages_row_preview (232,939,394,47)',
      '          #n64 textview "3" id=messages_row_badge (837,879,53,53)',
      '          #n65 textview "Sun" id=messages_row_time (830,943,60,47)',
      '          #n66 imagebutton label="Reply" id=messages_row_reply clickable (901,882,105,105)',
      '          #n67 textview "Drop the beans at 196 °C." (63,953,168,63)',
      '        #n68 framelayout id=messages_row clickable (63,1048,954,163)',
      '          #n69 imageview id=messages_row_avatar (95,1077,105,105)',
      '          #n70 textview "Owen Kessler" id=messages_row_name (232,1072,252,55)',
      '          #n71 textview "See you Saturday" id=messages_row_preview (232,1127,272,47)',
      '          #n72 imagebutton label="Reply" id=messages_row_reply clickable (901,1077,105,105)',
      '        #n73 framelayout id=messages_row clickable (63,1243,954,163)',
      '          #n74 imageview id=messages_row_avatar (95,1272,105,105)',
      '          #n75 textview "Lucy Hart" id=messages_row_name (232,1269,179,55)',
      '          #n76 textview "I\'ll cover shipping, but the price stays." id=messages_row_preview (232,1329,584,47)',
      '          #n77 textview "1" id=messages_row_badge (837,1269,53,53)',
      '          #n78 textview "Sat" id=messages_row_time (840,1333,50,47)',
      '          #n79 imagebutton label="Reply" id=messages_row_reply clickable (901,1272,105,105)',
      '          #n80 textview "I\'ll cover shipping, but the price stays." (63,1343,168,63)',
      '        #n81 framelayout id=messages_row clickable (63,1438,954,163)',
      '          #n82 imageview id=messages_row_avatar (95,1467,105,105)',
      '          #n83 textview "Jess, who runs a tiny pour-over bar down an old lane and roasts every bean herself" id=messages_row_name (232,1462,658,55)',
      '          #n84 textview "Thanks, Jess!" id=messages_row_preview (232,1517,214,47)',
      '          #n85 imagebutton label="Reply" id=messages_row_reply clickable (901,1467,105,105)',
      '        #n86 framelayout id=messages_row clickable (63,1633,954,163)',
      '          #n87 imageview id=messages_row_avatar (95,1662,105,105)',
      '          #n88 textview "Ben Hollis" id=messages_row_name (232,1657,184,55)',
      '          #n89 textview "Wear old clothes. It\'s ashy up there." id=messages_row_preview (232,1712,554,47)',
      '          #n90 imagebutton label="Reply" id=messages_row_reply clickable (901,1662,105,105)',
      '        #n91 framelayout id=messages_row clickable (63,1828,954,163)',
      '          #n92 imageview id=messages_row_avatar (95,1857,105,105)',
      '          #n93 textview "Margaret Dunn" id=messages_row_name (232,1852,274,55)',
      '          #n94 textview "Yes, 38. Thank you!" id=messages_row_preview (232,1907,304,47)',
      '          #n95 imagebutton label="Reply" id=messages_row_reply clickable (901,1857,105,105)',
      '    #n96 view id=tab_discover clickable (21,2177,207,160)',
      '      #n97 view label="Discover" (21,2177,207,160)',
      '      #n98 view id=tab_icon (93,2245,63,63)',
      '    #n99 view id=tab_feed clickable (228,2177,207,160)',
      '      #n100 view label="Feed" (228,2177,207,160)',
      '      #n101 view id=tab_icon (300,2245,63,63)',
      '    #n102 view id=tab_messages selected (435,2177,208,160)',
      '      #n103 view label="Messages" (435,2177,208,160)',
      '      #n104 view id=tab_icon (508,2245,63,63)',
      '    #n105 view id=tab_cart clickable (643,2177,208,160)',
      '      #n106 view label="Cart" (643,2177,208,160)',
      '      #n107 view id=tab_icon (716,2245,63,63)',
      '      #n108 view id=tab_badge (765,2219,27,53)',
      '        #n109 textview "3" (769,2225,20,42)',
      '    #n110 view id=tab_me clickable (851,2177,208,160)',
      '      #n111 view label="Me" (851,2177,208,160)',
      '      #n112 view id=tab_icon (924,2245,63,63)',
    ].join('\n'),
  )
})

test('toText leaves out what nobody can see and has nothing in it, and containers with nothing to say', () => {
  // Messages' empty state behind the list, as a driver that reads visibility would give it:
  // mobilecli gives none, so Pond's tree has it visible
  assert.match(toText(VIEWS), /^ {8}#n49 textview "No chats yet" id=messages_empty_title /m)
  const hidden = structuredClone(VIEWS)
  const empty = byId(hidden, 'messages_empty')
  const unseen = (node: ViewNode): void => {
    node.isVisible = false
    node.children.forEach(unseen)
  }
  unseen(empty)
  const text = toText(hidden)

  // Invisible leaves, inside a hidden container, which its id keeps
  assert.doesNotMatch(text, /messages_empty_picture|No chats yet|When you write to a maker/)
  assert.match(text, /^ {6}#n47 linearlayout id=messages_empty hidden \(/m)
  assert.match(text, /^ {6}#n48 recyclerview id=messages_list /m)
  // Compose's containers have nothing but children, the sheet's pane too, and only the content's
  // id is left above them
  assert.equal(
    toText(COMPOSE).split('\n').slice(24).join('\n'),
    [
      '#n25 framelayout id=content (0,0,1080,2400)',
      '  #n26 view label="Close sheet" clickable (0,0,1080,244)',
      '  #n27 textview "Filters" (84,422,807,67)',
      '  #n28 view clickable (891,393,126,126)',
      '  #n29 textview "Topic" (84,531,802,67)',
      '  #n30 textview "Clear" clickable (886,502,126,126)',
      '  #n31 view clickable (84,625,133,116)',
      '    #n32 textview "Film" (116,664,69,48)',
      '  #n33 view clickable (238,625,185,126)',
      '    #n34 textview "Pottery" (270,664,121,48)',
      '  #n35 view clickable (444,625,249,126)',
      '    #n36 textview "Succulents" (476,664,185,48)',
      '  #n37 view clickable (714,625,189,126)',
      '    #n38 textview "Cycling" (746,664,125,48)',
      '  #n39 view clickable (84,741,175,126)',
      '    #n40 textview "Coffee" (116,780,111,48)',
      '  #n41 view clickable (280,741,193,126)',
      '    #n42 textview "Knitting" (312,780,129,48)',
      '  #n43 textview "Max price" (84,893,802,67)',
      '  #n44 textview "Clear" clickable (886,864,126,126)',
      '  #n45 edittext "40" clickable focused (84,1002,378,126)',
      '    #n46 textview "Up to ¥" (126,1034,125,63)',
      '  #n47 seekbar value="40" (504,1034,492,63)',
      '  #n48 textview "In stock only" (84,1174,776,67)',
      '  #n49 switch label="In stock only" clickable checked (860,1170,136,74)',
      '  #n50 view clickable (84,1307,440,126)',
      '    #n51 textview "Reset" (252,1341,105,59)',
      '  #n52 view clickable (556,1307,440,126)',
      '    #n53 textview "Show items" (669,1341,214,59)',
    ].join('\n'),
  )
})

test('toText quotes text as JSON does, so that a line stays one line', () => {
  const root = structuredClone(app(COMPOSE))
  root.text = 'Max price for\nfilm "rolls"'

  assert.match(toText([root]), /^#n1 framelayout "Max price for\\nfilm \\"rolls\\"" id=content /)
})

test('what nobody sees in a text is written as its escape, and a combining accent as it is', () => {
  const root = structuredClone(app(COMPOSE))
  root.text = 'Film\uFE0F'
  root.label = 'In\u200Bstock'
  root.value = 'Cafe\u0301'

  const said = '"Film\\uFE0F" label="In\\u200Bstock" value="Cafe\u0301" id=content'
  assert.ok(outline([root]).outline.startsWith(`e1 framelayout ${said} `), outline([root]).outline)
  assert.ok(toText([root]).startsWith(`#n1 framelayout ${said} `), toText([root]))
})

/** Each ref's suggestion as code */
const codes = ({ refs }: Outline) =>
  Object.fromEntries(Object.entries(refs).map(([ref, { code }]) => [ref, code]))

const ambiguous = ({ refs }: Outline) =>
  Object.entries(refs).flatMap(([ref, suggestion]) => (suggestion.ambiguous ? [ref] : []))

test('outline lists what has text, an id or takes a tap, leaves system UI out, and refs what it can locate', () => {
  const result = outline(VIEWS)

  assert.equal(
    result.outline,
    [
      'e1 linearlayout id=action_bar_root (0,0,1080,2400)',
      '  e2 framelayout id=content (0,0,1080,2400)',
      '    e3 linearlayout id=messages_page (0,0,1080,2177)',
      '      e4 framelayout id=messages_top_bar (0,132,1080,168)',
      '        e5 imagebutton label="Help" clickable (42,163,105,105)',
      '        e6 textview "Messages" id=messages_title (422,181,235,69)',
      '        e7 imagebutton label="New message" id=messages_new disabled clickable (933,163,105,105)',
      '      e8 edittext placeholder="Search" id=messages_search clickable (210,342,597,126)',
      '      - imagebutton clickable [needs a testID] (891,342,126,126)',
      '      e9 horizontalscrollview id=messages_tabs (0,531,1080,95)',
      '        e10 linearlayout id=messages_tab_all clickable selected (63,531,245,95)',
      '          e11 imageview id=messages_tab_icon selected (95,552,53,53)',
      '          e12 textview "All" id=messages_tab_text selected (164,553,43,50)',
      '          e13 textview "7" id=messages_tab_badge selected (223,552,53,53)',
      '        e14 linearlayout id=messages_tab_unread clickable (319,531,323,95)',
      '          e15 imageview id=messages_tab_icon (351,552,53,53)',
      '          e16 textview "Unread" id=messages_tab_text (420,553,121,50)',
      '          e17 textview "3" id=messages_tab_badge (557,552,53,53)',
      '        e18 linearlayout id=messages_tab_to_reply clickable (653,531,335,95)',
      '          e19 imageview id=messages_tab_icon (685,552,53,53)',
      '          e20 textview "To reply" id=messages_tab_text (754,553,133,50)',
      '          e21 textview "4" id=messages_tab_badge (903,552,53,53)',
      '      e22 linearlayout id=messages_empty (0,626,1080,1551)',
      '        e23 view id=messages_empty_picture (291,802,498,417)',
      '        e24 textview "No chats yet" id=messages_empty_title (359,1345,361,85)',
      '        e25 textview "When you write to a maker or a buyer, your chats show up here." (149,1472,782,104)',
      '      e26 recyclerview id=messages_list (0,626,1080,1551)',
      '        e27 framelayout id=messages_row clickable (63,658,954,163)',
      '          e28 imageview id=messages_row_avatar (95,687,105,105)',
      '          e29 textview "Darren Brooks" id=messages_row_name (232,684,264,55)',
      '          e30 textview "Saw your sunset shots. Want to come along on the lake loop on Sunday and shoot?" id=messages_row_preview (232,744,577,47)',
      '          e31 textview "1" id=messages_row_badge (837,684,53,53)',
      '          e32 textview "Sun" id=messages_row_time (830,748,60,47)',
      '          e33 imagebutton label="Reply" id=messages_row_reply clickable (901,687,105,105)',
      '          e34 textview "Saw your sunset shots. Want to come along on the lake loop on Sunday and shoot?" (63,758,168,63)',
      '        e35 framelayout id=messages_row clickable (63,853,954,163)',
      '          e36 imageview id=messages_row_avatar (95,882,105,105)',
      '          e37 textview "Andre Wallace" id=messages_row_name (232,879,267,55)',
      '          e38 textview "Drop the beans at 196 °C." id=messages_row_preview (232,939,394,47)',
      '          e39 textview "3" id=messages_row_badge (837,879,53,53)',
      '          e40 textview "Sun" id=messages_row_time (830,943,60,47)',
      '          e41 imagebutton label="Reply" id=messages_row_reply clickable (901,882,105,105)',
      '          e42 textview "Drop the beans at 196 °C." (63,953,168,63)',
      '        e43 framelayout id=messages_row clickable (63,1048,954,163)',
      '          e44 imageview id=messages_row_avatar (95,1077,105,105)',
      '          e45 textview "Owen Kessler" id=messages_row_name (232,1072,252,55)',
      '          e46 textview "See you Saturday" id=messages_row_preview (232,1127,272,47)',
      '          e47 imagebutton label="Reply" id=messages_row_reply clickable (901,1077,105,105)',
      '        e48 framelayout id=messages_row clickable (63,1243,954,163)',
      '          e49 imageview id=messages_row_avatar (95,1272,105,105)',
      '          e50 textview "Lucy Hart" id=messages_row_name (232,1269,179,55)',
      '          e51 textview "I\'ll cover shipping, but the price stays." id=messages_row_preview (232,1329,584,47)',
      '          e52 textview "1" id=messages_row_badge (837,1269,53,53)',
      '          e53 textview "Sat" id=messages_row_time (840,1333,50,47)',
      '          e54 imagebutton label="Reply" id=messages_row_reply clickable (901,1272,105,105)',
      '          e55 textview "I\'ll cover shipping, but the price stays." (63,1343,168,63)',
      '        e56 framelayout id=messages_row clickable (63,1438,954,163)',
      '          e57 imageview id=messages_row_avatar (95,1467,105,105)',
      '          e58 textview "Jess, who runs a tiny pour-over bar down an old lane and roasts every bean herself" id=messages_row_name (232,1462,658,55)',
      '          e59 textview "Thanks, Jess!" id=messages_row_preview (232,1517,214,47)',
      '          e60 imagebutton label="Reply" id=messages_row_reply clickable (901,1467,105,105)',
      '        e61 framelayout id=messages_row clickable (63,1633,954,163)',
      '          e62 imageview id=messages_row_avatar (95,1662,105,105)',
      '          e63 textview "Ben Hollis" id=messages_row_name (232,1657,184,55)',
      '          e64 textview "Wear old clothes. It\'s ashy up there." id=messages_row_preview (232,1712,554,47)',
      '          e65 imagebutton label="Reply" id=messages_row_reply clickable (901,1662,105,105)',
      '        e66 framelayout id=messages_row clickable (63,1828,954,163)',
      '          e67 imageview id=messages_row_avatar (95,1857,105,105)',
      '          e68 textview "Margaret Dunn" id=messages_row_name (232,1852,274,55)',
      '          e69 textview "Yes, 38. Thank you!" id=messages_row_preview (232,1907,304,47)',
      '          e70 imagebutton label="Reply" id=messages_row_reply clickable (901,1857,105,105)',
      '    e71 view id=tab_discover clickable (21,2177,207,160)',
      '      e72 view label="Discover" (21,2177,207,160)',
      '      e73 view id=tab_icon (93,2245,63,63)',
      '    e74 view id=tab_feed clickable (228,2177,207,160)',
      '      e75 view label="Feed" (228,2177,207,160)',
      '      e76 view id=tab_icon (300,2245,63,63)',
      '    e77 view id=tab_messages selected (435,2177,208,160)',
      '      e78 view label="Messages" (435,2177,208,160)',
      '      e79 view id=tab_icon (508,2245,63,63)',
      '    e80 view id=tab_cart clickable (643,2177,208,160)',
      '      e81 view label="Cart" (643,2177,208,160)',
      '      e82 view id=tab_icon (716,2245,63,63)',
      '      e83 view id=tab_badge (765,2219,27,53)',
      '        e84 textview "3" (769,2225,20,42)',
      '    e85 view id=tab_me clickable (851,2177,208,160)',
      '      e86 view label="Me" (851,2177,208,160)',
      '      e87 view id=tab_icon (924,2245,63,63)',
    ].join('\n'),
  )
  // The status bar's whole subtree, the node without an id in it too
  assert.doesNotMatch(result.outline, /status_bar|clock|10:23|Android System notification/)
})

test('Views: an id that is unique on the screen is the locator', () => {
  const { refs } = outline(VIEWS)

  assert.deepEqual(refs.e6, {
    locator: [{ testId: 'messages_title' }],
    code: "getByTestId('messages_title')",
  })
  assert.deepEqual(refs.e8, {
    locator: [{ testId: 'messages_search' }],
    code: "getByTestId('messages_search')",
  })
  // The text of a node without an id
  assert.deepEqual(refs.e25, {
    locator: [{ text: 'When you write to a maker or a buyer, your chats show up here.' }],
    code: "getByText('When you write to a maker or a buyer, your chats show up here.', { exact: true })",
  })
})

test('an id repeated under every tab is found from the tab, though the badge text is unique', () => {
  const result = outline(VIEWS)

  assert.deepEqual(result.refs.e13, {
    locator: [{ testId: 'messages_tab_all' }, { testId: 'messages_tab_badge' }],
    code: "getByTestId('messages_tab_all').getByTestId('messages_tab_badge')",
  })
  assert.deepEqual(codes(result), {
    e1: "getByTestId('action_bar_root')",
    e2: "getByTestId('content')",
    e3: "getByTestId('messages_page')",
    e4: "getByTestId('messages_top_bar')",
    e5: "getByRole('button', { name: 'Help' })",
    e6: "getByTestId('messages_title')",
    e7: "getByTestId('messages_new')",
    e8: "getByTestId('messages_search')",
    e9: "getByTestId('messages_tabs')",
    e10: "getByTestId('messages_tab_all')",
    e11: "getByTestId('messages_tab_all').getByTestId('messages_tab_icon')",
    e12: "getByTestId('messages_tab_all').getByTestId('messages_tab_text')",
    e13: "getByTestId('messages_tab_all').getByTestId('messages_tab_badge')",
    e14: "getByTestId('messages_tab_unread')",
    e15: "getByTestId('messages_tab_unread').getByTestId('messages_tab_icon')",
    e16: "getByTestId('messages_tab_unread').getByTestId('messages_tab_text')",
    e17: "getByTestId('messages_tab_unread').getByTestId('messages_tab_badge')",
    e18: "getByTestId('messages_tab_to_reply')",
    e19: "getByTestId('messages_tab_to_reply').getByTestId('messages_tab_icon')",
    e20: "getByTestId('messages_tab_to_reply').getByTestId('messages_tab_text')",
    e21: "getByTestId('messages_tab_to_reply').getByTestId('messages_tab_badge')",
    e22: "getByTestId('messages_empty')",
    e23: "getByTestId('messages_empty_picture')",
    e24: "getByTestId('messages_empty_title')",
    e25: "getByText('When you write to a maker or a buyer, your chats show up here.', { exact: true })",
    e26: "getByTestId('messages_list')",
    e27: "getByTestId('messages_row').nth(0)",
    e28: "getByTestId('messages_row_avatar').nth(0)",
    // Under the nearest ancestor whose id is unique: the rows share theirs
    e29: "getByText('Darren Brooks', { exact: true })",
    e30: "getByTestId('messages_row_preview').nth(0)",
    e31: "getByTestId('messages_row_badge').nth(0)",
    e32: "getByTestId('messages_row_time').nth(0)",
    e33: "getByTestId('messages_row_reply').nth(0)",
    e34: "getByText('Saw your sunset shots. Want to come along on the lake loop on Sunday and shoot?', { exact: true }).nth(1)",
    e35: "getByTestId('messages_row').nth(1)",
    e36: "getByTestId('messages_row_avatar').nth(1)",
    e37: "getByText('Andre Wallace', { exact: true })",
    e38: "getByTestId('messages_row_preview').nth(1)",
    e39: "getByTestId('messages_list').getByText('3', { exact: true })",
    e40: "getByTestId('messages_row_time').nth(1)",
    e41: "getByTestId('messages_row_reply').nth(1)",
    e42: "getByText('Drop the beans at 196 °C.', { exact: true }).nth(1)",
    e43: "getByTestId('messages_row').nth(2)",
    e44: "getByTestId('messages_row_avatar').nth(2)",
    e45: "getByText('Owen Kessler', { exact: true })",
    e46: "getByText('See you Saturday', { exact: true })",
    e47: "getByTestId('messages_row_reply').nth(2)",
    e48: "getByTestId('messages_row').nth(3)",
    e49: "getByTestId('messages_row_avatar').nth(3)",
    e50: "getByText('Lucy Hart', { exact: true })",
    e51: "getByTestId('messages_row_preview').nth(3)",
    e52: "getByTestId('messages_row_badge').nth(2)",
    e53: "getByText('Sat', { exact: true })",
    e54: "getByTestId('messages_row_reply').nth(3)",
    e55: "getByText('I\\'ll cover shipping, but the price stays.', { exact: true }).nth(1)",
    e56: "getByTestId('messages_row').nth(4)",
    e57: "getByTestId('messages_row_avatar').nth(4)",
    e58: "getByText('Jess, who runs a tiny pour-over bar down an old lane and roasts every bean herself', { exact: true })",
    e59: "getByText('Thanks, Jess!', { exact: true })",
    e60: "getByTestId('messages_row_reply').nth(4)",
    e61: "getByTestId('messages_row').nth(5)",
    e62: "getByTestId('messages_row_avatar').nth(5)",
    e63: "getByText('Ben Hollis', { exact: true })",
    e64: "getByText('Wear old clothes. It\\'s ashy up there.', { exact: true })",
    e65: "getByTestId('messages_row_reply').nth(5)",
    e66: "getByTestId('messages_row').nth(6)",
    e67: "getByTestId('messages_row_avatar').nth(6)",
    e68: "getByText('Margaret Dunn', { exact: true })",
    e69: "getByText('Yes, 38. Thank you!', { exact: true })",
    e70: "getByTestId('messages_row_reply').nth(6)",
    e71: "getByTestId('tab_discover')",
    e72: "getByText('Discover', { exact: true })",
    e73: "getByTestId('tab_discover').getByTestId('tab_icon')",
    e74: "getByTestId('tab_feed')",
    e75: "getByText('Feed', { exact: true })",
    e76: "getByTestId('tab_feed').getByTestId('tab_icon')",
    e77: "getByTestId('tab_messages')",
    e78: "getByTestId('tab_messages').getByText('Messages', { exact: true })",
    e79: "getByTestId('tab_messages').getByTestId('tab_icon')",
    e80: "getByTestId('tab_cart')",
    e81: "getByText('Cart', { exact: true })",
    e82: "getByTestId('tab_cart').getByTestId('tab_icon')",
    e83: "getByTestId('tab_cart').getByTestId('tab_badge')",
    e84: "getByTestId('tab_badge').getByText('3', { exact: true })",
    e85: "getByTestId('tab_me')",
    e86: "getByText('Me', { exact: true })",
    e87: "getByTestId('tab_me').getByTestId('tab_icon')",
  })
})

test('in one of a group of containers of a type, each with an id, a node is found from its container, though its own id is unique', () => {
  const result = outline(TAB_BAR)

  assert.equal(
    result.outline,
    [
      'e1 linearlayout id=action_bar_root (0,0,1080,2400)',
      '  e2 framelayout id=content (0,0,1080,2400)',
      '    e3 view id=profile_list (0,0,1080,2177)',
      '      e4 view id=profile_avatar (438,342,205,205)',
      '        e5 imageview label="Profile photo" (438,342,205,205)',
      '      e6 textview "Nora Whitfield" id=profile_name (391,589,299,58)',
      '      e7 textview "@nora.walks" id=profile_handle (443,658,196,50)',
      '      e8 textview "328" id=profile_followers (180,771,82,58)',
      '      e9 textview "Followers" (148,829,145,50)',
      '      e10 textview "42" id=profile_following (534,771,56,58)',
      '      e11 textview "Following" (489,829,145,50)',
      '      e12 textview "2140" id=profile_likes (829,771,103,58)',
      '      e13 textview "Likes" (841,829,80,50)',
      '      e14 view id=profile_edit clickable (345,927,391,126)',
      '        e15 textview "Edit Profile" (450,963,181,53)',
      '      e16 view id=profile_interests (0,1100,1080,431)',
      '        e17 view id=profile_interest (63,1100,263,431)',
      '          e18 textview "🎞\\uFE0F Film" id=profile_interest_name (135,1292,120,48)',
      '        e19 view id=profile_interest (347,1100,263,431)',
      '          e20 textview "☕ Coffee" id=profile_interest_name (398,1292,162,48)',
      '      e21 textview "For sale" id=profile_stall_title (63,1594,160,53)',
      '      e22 view id=profile_stall_item clickable (63,1690,954,179)',
      '        e23 textview "Braided cotton camera strap" id=profile_stall_item_title (232,1722,518,59)',
      '        e24 textview "¥48.00" id=profile_stall_item_price (232,1786,107,51)',
      '      e25 view label="Outside the old bookshop" id=profile_work (63,1932,629,245)',
      '      e26 view label="Washing line" id=profile_work (713,1932,304,245)',
      '    e27 view id=me_new_post clickable (32,154,126,126)',
      '      e28 view label="New post" (63,185,63,63)',
      '    e29 imageview label="Me" id=me_title (509,185,63,63)',
      '    e30 view id=me_menu clickable (923,154,126,126)',
      '      e31 view label="More" (954,185,63,63)',
      '    e32 view id=tab_discover clickable (21,2177,207,160)',
      '      e33 view label="Discover" (21,2177,207,160)',
      '      e34 view id=tab_icon (93,2245,63,63)',
      '    e35 view id=tab_feed clickable (228,2177,207,160)',
      '      e36 view label="Feed" (228,2177,207,160)',
      '      e37 view id=tab_icon (300,2245,63,63)',
      '    e38 view id=tab_messages clickable (435,2177,208,160)',
      '      e39 view label="Messages" (435,2177,208,160)',
      '      e40 view id=tab_icon (508,2245,63,63)',
      '    e41 view id=tab_cart clickable (643,2177,208,160)',
      '      e42 view label="Cart" (643,2177,208,160)',
      '      e43 view id=tab_icon (716,2245,63,63)',
      '      e44 view id=tab_badge (765,2219,27,53)',
      '        e45 textview "3" (769,2225,20,42)',
      '    e46 view id=tab_me selected (851,2177,208,160)',
      '      e47 view label="Me" (851,2177,208,160)',
      '      e48 view id=tab_icon (924,2245,63,63)',
    ].join('\n'),
  )
  // A bare getByTestId('tab_badge') would be ambiguous as soon as another tab had a count too
  assert.deepEqual(result.refs.e44, {
    locator: [{ testId: 'tab_cart' }, { testId: 'tab_badge' }],
    code: "getByTestId('tab_cart').getByTestId('tab_badge')",
  })
})

test('a node whose container has no siblings of its type with ids keeps its bare id', () => {
  assert.deepEqual(codes(outline(TAB_BAR)), {
    e1: "getByTestId('action_bar_root')",
    e2: "getByTestId('content')",
    e3: "getByTestId('profile_list')",
    e4: "getByTestId('profile_avatar')",
    e5: "getByRole('image', { name: 'Profile photo' })",
    // The page's siblings of its type with ids, the tabs, hold no id it holds: a group of
    // containers is one structure repeated
    e6: "getByTestId('profile_name')",
    e7: "getByTestId('profile_handle')",
    e8: "getByTestId('profile_followers')",
    e9: "getByText('Followers', { exact: true })",
    e10: "getByTestId('profile_following')",
    e11: "getByText('Following', { exact: true })",
    e12: "getByTestId('profile_likes')",
    e13: "getByText('Likes', { exact: true })",
    e14: "getByTestId('profile_edit')",
    e15: "getByText('Edit Profile', { exact: true })",
    e16: "getByTestId('profile_interests')",
    e17: "getByTestId('profile_interest').nth(0)",
    e18: "getByText('🎞\\uFE0F Film', { exact: true })",
    e19: "getByTestId('profile_interest').nth(1)",
    e20: "getByText('☕ Coffee', { exact: true })",
    e21: "getByTestId('profile_stall_title')",
    e22: "getByTestId('profile_stall_item')",
    e23: "getByTestId('profile_stall_item_title')",
    e24: "getByTestId('profile_stall_item_price')",
    e25: "getByText('Outside the old bookshop', { exact: true })",
    e26: "getByText('Washing line', { exact: true })",
    e27: "getByTestId('me_new_post')",
    e28: "getByText('New post', { exact: true })",
    e29: "getByTestId('me_title')",
    e30: "getByTestId('me_menu')",
    e31: "getByText('More', { exact: true })",
    // The tabs are a group, but their container, the content, is not one of a group
    e32: "getByTestId('tab_discover')",
    e33: "getByText('Discover', { exact: true })",
    e34: "getByTestId('tab_discover').getByTestId('tab_icon')",
    e35: "getByTestId('tab_feed')",
    e36: "getByText('Feed', { exact: true })",
    e37: "getByTestId('tab_feed').getByTestId('tab_icon')",
    e38: "getByTestId('tab_messages')",
    e39: "getByText('Messages', { exact: true })",
    e40: "getByTestId('tab_messages').getByTestId('tab_icon')",
    e41: "getByTestId('tab_cart')",
    e42: "getByText('Cart', { exact: true })",
    e43: "getByTestId('tab_cart').getByTestId('tab_icon')",
    e44: "getByTestId('tab_cart').getByTestId('tab_badge')",
    e45: "getByText('3', { exact: true })",
    e46: "getByTestId('tab_me')",
    e47: "getByTestId('tab_me').getByText('Me', { exact: true })",
    e48: "getByTestId('tab_me').getByTestId('tab_icon')",
  })
})

test('containers of one type with ids, and no id inside them in common, are no group: what they hold keeps its bare id', () => {
  assert.deepEqual(codes(outline(INFO_ROWS)), {
    e1: "getByTestId('action_bar_root')",
    e2: "getByTestId('content')",
    e3: "getByTestId('settings_back')",
    e4: "getByText('Back', { exact: true })",
    e5: "getByTestId('settings_title')",
    e6: "getByTestId('settings_avatar')",
    e7: "getByRole('image', { name: 'Your photo' })",
    e8: "getByTestId('settings_header_name')",
    e9: "getByTestId('settings_header_handle')",
    e10: "getByTestId('settings_profile')",
    e11: "getByTestId('settings_name')",
    e12: "getByTestId('settings_name_label')",
    e13: "getByTestId('settings_name_value')",
    e14: "getByTestId('settings_handle')",
    e15: "getByTestId('settings_handle_label')",
    e16: "getByTestId('settings_handle_value')",
    e17: "getByTestId('settings_bio')",
    e18: "getByTestId('settings_bio_label')",
    e19: "getByTestId('settings_bio_value')",
    e20: "getByTestId('settings_private_title')",
    e21: "getByTestId('settings_private')",
    e22: "getByTestId('settings_phone')",
    e23: "getByTestId('settings_phone_label')",
    e24: "getByTestId('settings_phone_value')",
    e25: "getByTestId('settings_birthday')",
    e26: "getByTestId('settings_birthday_label')",
    e27: "getByTestId('settings_birthday_value')",
    e28: "getByTestId('settings_notifications_title')",
    e29: "getByTestId('settings_notify_likes')",
    e30: "getByText('Likes on your works', { exact: true })",
    e31: "getByTestId('settings_notify_comments')",
    e32: "getByText('Comments', { exact: true })",
    e33: "getByTestId('settings_notify_messages')",
    e34: "getByText('Messages', { exact: true })",
    e35: "getByTestId('settings_notify_orders')",
    e36: "getByText('Orders from your stall', { exact: true })",
    e37: "getByTestId('settings_developer_title')",
  })
})

test('Compose: a control by its role and the name its text gives it, a text by the text', () => {
  const result = outline(COMPOSE)

  assert.equal(
    result.outline,
    [
      'e1 framelayout id=content (0,0,1080,2400)',
      '  e2 view label="Close sheet" clickable (0,0,1080,244)',
      '  e3 textview "Filters" (84,422,807,67)',
      '  - view clickable [needs a testID] (891,393,126,126)',
      '  e4 textview "Topic" (84,531,802,67)',
      '  e5 textview "Clear" clickable (886,502,126,126)',
      '  e6 view clickable (84,625,133,116)',
      '    e7 textview "Film" (116,664,69,48)',
      '  e8 view clickable (238,625,185,126)',
      '    e9 textview "Pottery" (270,664,121,48)',
      '  e10 view clickable (444,625,249,126)',
      '    e11 textview "Succulents" (476,664,185,48)',
      '  e12 view clickable (714,625,189,126)',
      '    e13 textview "Cycling" (746,664,125,48)',
      '  e14 view clickable (84,741,175,126)',
      '    e15 textview "Coffee" (116,780,111,48)',
      '  e16 view clickable (280,741,193,126)',
      '    e17 textview "Knitting" (312,780,129,48)',
      '  e18 textview "Max price" (84,893,802,67)',
      '  e19 textview "Clear" clickable (886,864,126,126)',
      '  e20 edittext "40" clickable focused (84,1002,378,126)',
      '    e21 textview "Up to ¥" (126,1034,125,63)',
      '  e22 seekbar value="40" (504,1034,492,63)',
      '  e23 textview "In stock only" (84,1174,776,67)',
      '  e24 switch label="In stock only" clickable checked (860,1170,136,74)',
      '  e25 view clickable (84,1307,440,126)',
      '    e26 textview "Reset" (252,1341,105,59)',
      '  e27 view clickable (556,1307,440,126)',
      '    e28 textview "Show items" (669,1341,214,59)',
    ].join('\n'),
  )
  assert.deepEqual(codes(result), {
    e1: "getByTestId('content')",
    e2: "getByRole('button', { name: 'Close sheet' })",
    e3: "getByText('Filters', { exact: true })",
    e4: "getByText('Topic', { exact: true })",
    e5: "getByText('Clear', { exact: true }).nth(0)",
    // A clickable View is Compose's button, named by the text inside it
    e6: "getByRole('button', { name: 'Film' })",
    e7: "getByText('Film', { exact: true })",
    e8: "getByRole('button', { name: 'Pottery' })",
    e9: "getByText('Pottery', { exact: true })",
    e10: "getByRole('button', { name: 'Succulents' })",
    e11: "getByText('Succulents', { exact: true })",
    e12: "getByRole('button', { name: 'Cycling' })",
    e13: "getByText('Cycling', { exact: true })",
    e14: "getByRole('button', { name: 'Coffee' })",
    e15: "getByText('Coffee', { exact: true })",
    e16: "getByRole('button', { name: 'Knitting' })",
    e17: "getByText('Knitting', { exact: true })",
    e18: "getByText('Max price', { exact: true })",
    e19: "getByText('Clear', { exact: true }).nth(1)",
    // A text field without a label is labelled by its children, not by what was typed in it
    e20: "getByRole('textfield', { name: 'Up to ¥' })",
    e21: "getByText('Up to ¥', { exact: true })",
    // A slider by its role, not by its value, which moves, and which the field beside it shows too
    e22: "getByRole('slider')",
    e23: "getByText('In stock only', { exact: true }).nth(0)",
    e24: "getByRole('switch', { name: 'In stock only' })",
    e25: "getByRole('button', { name: 'Reset' })",
    e26: "getByText('Reset', { exact: true })",
    e27: "getByRole('button', { name: 'Show items' })",
    e28: "getByText('Show items', { exact: true })",
  })
  assert.deepEqual(result.refs.e20, {
    locator: [{ role: 'textfield', name: 'Up to ¥' }],
    code: "getByRole('textfield', { name: 'Up to ¥' })",
  })
  // The slider's ref still finds it once its value has moved
  const moved = structuredClone(COMPOSE)
  const seekbar = (nodes: ViewNode[]): ViewNode | undefined =>
    nodes
      .flatMap((node) => (node.type.endsWith('SeekBar') ? [node] : [seekbar(node.children)]))
      .find((node) => node !== undefined)
  seekbar(moved)!.value = '2000'
  assert.deepEqual(outline(moved).refs.e22, result.refs.e22)
})

test("a field's hint is in its line, placeholder=, and a field with nothing but a hint is listed", () => {
  assert.equal(
    outline(FIELDS).outline,
    [
      'e1 linearlayout id=action_bar_root (0,0,1080,2400)',
      '  e2 framelayout id=content (0,0,1080,2400)',
      '    e3 view id=checkout_back clickable (32,154,126,126)',
      '      e4 view label="Back" (63,185,63,63)',
      '    e5 textview "Delivery address" id=checkout_title (63,342,520,79)',
      '    e6 textview "3 items, ¥258.00 in all. Tell the sellers where to send them." id=checkout_subtitle (63,442,954,118)',
      '    e7 edittext placeholder="Full name" id=checkout_name clickable focused (63,644,954,137)',
      '    e8 edittext placeholder="Phone number" id=checkout_phone clickable (63,813,954,137)',
      '    e9 edittext placeholder="Street and house number" id=checkout_line1 clickable (63,982,954,137)',
      '    e10 edittext "Portland" placeholder="City" clickable (63,1151,954,137)',
      '    e11 edittext placeholder="Postcode" clickable (63,1320,954,137)',
      '    e12 view id=checkout_submit disabled clickable (63,2137,954,137)',
      '      e13 textview "Place order" (435,2176,211,59)',
    ].join('\n'),
  )
  assert.match(toText(FIELDS), /^ {4}#n35 edittext placeholder="Postcode" clickable \(/m)
})

test('a field without an id is found by its hint, which stays as it is once the field is filled in', () => {
  const result = outline(FIELDS)

  assert.deepEqual(codes(result), {
    e1: "getByTestId('action_bar_root')",
    e2: "getByTestId('content')",
    e3: "getByTestId('checkout_back')",
    e4: "getByText('Back', { exact: true })",
    e5: "getByTestId('checkout_title')",
    e6: "getByTestId('checkout_subtitle')",
    // An id comes first, hint or not
    e7: "getByTestId('checkout_name')",
    e8: "getByTestId('checkout_phone')",
    e9: "getByTestId('checkout_line1')",
    // Ahead of its role and name: a field with no label is named by its own text, what was typed
    e10: "getByPlaceholder('City', { exact: true })",
    e11: "getByPlaceholder('Postcode', { exact: true })",
    e12: "getByTestId('checkout_submit')",
    e13: "getByText('Place order', { exact: true })",
  })
  assert.deepEqual(result.refs.e11, {
    locator: [{ placeholder: 'Postcode' }],
    code: "getByPlaceholder('Postcode', { exact: true })",
  })
})

test('with no locator that is unique, the first one picks the node with nth() and is ambiguous', () => {
  assert.deepEqual(ambiguous(outline(VIEWS)), [
    'e27',
    'e28',
    'e30',
    'e31',
    'e32',
    'e33',
    'e34',
    'e35',
    'e36',
    'e38',
    'e40',
    'e41',
    'e42',
    'e43',
    'e44',
    'e47',
    'e48',
    'e49',
    'e51',
    'e52',
    'e54',
    'e55',
    'e56',
    'e57',
    'e60',
    'e61',
    'e62',
    'e65',
    'e66',
    'e67',
    'e70',
  ])
  assert.deepEqual(ambiguous(outline(COMPOSE)), ['e5', 'e19', 'e23'])
  assert.deepEqual(outline(VIEWS).refs.e41, {
    locator: [{ testId: 'messages_row_reply', nth: 1 }],
    code: "getByTestId('messages_row_reply').nth(1)",
    ambiguous: true,
  })
})

test('a node with no id, no text and no label has no ref: no tap by coordinates', () => {
  for (const tree of [VIEWS, COMPOSE]) {
    const result = outline(tree)
    const lines = result.outline.split('\n').filter((line) => line.trimStart().startsWith('- '))

    assert.ok(lines.length > 0)
    for (const line of lines) assert.match(line, /^ *- \w+ clickable \[needs a testID\] \(/)
    assert.equal(Object.keys(result.refs).length, result.outline.split('\n').length - lines.length)
  }
})

test("each ref, through refs.json and rebuilt on the façade's screen, matches its node alone, and describe() is its code", async () => {
  for (const tree of [VIEWS, COMPOSE, TAB_BAR, INFO_ROWS, FIELDS]) {
    const result = outline(tree)
    const refs: Record<string, Suggestion> = JSON.parse(JSON.stringify(result.refs))
    const { device } = await fakeDevice(tree)
    const { screen } = wrap({ device })
    const lines = result.outline.split('\n').flatMap((line) => {
      const parts = /^ *(e\d+) (.* \(\d+,\d+,\d+,\d+\))$/.exec(line)
      return parts ? [parts] : []
    })
    const said = lines.map(([, , line]) => line)
    assert.ok(lines.length > 0)
    // Else a match on another node that reads the same in the same place would pass: Pond's
    // screens have nodes in one place, a tab and its label, the content and the sheet's scrim
    assert.equal(new Set(said).size, said.length)

    for (const [, ref, line] of lines) {
      const suggestion = refs[ref ?? '']
      assert.ok(suggestion, ref)
      const locator = rebuild(screen, suggestion.locator)
      const nodes = await locator.nodes()

      assert.equal(nodes.length, 1, `${ref}: ${suggestion.code}`)
      // Its node: the line toText writes for it is the outline's, its place included
      assert.equal(lineOf(tree, nodes[0]!)?.line.replace(/^#n\d+ /, ''), line, ref)
      assert.equal(locator.describe(), suggestion.code)
    }
    assert.equal(lines.length, Object.keys(refs).length)
  }
})

test("for an executor's session, a node with no other locator gets a ref by its place: its type under the nearest ancestor with an id, and nth(); marked as needing a testID still, and matching its node alone once rebuilt", async () => {
  const result = outline(COMPOSE, undefined, { positional: true })
  const [line] = result.outline.split('\n').filter((line) => line.includes('by its place'))

  // The sheet's close icon
  assert.equal(line, '  e4 view clickable [needs a testID, by its place] (891,393,126,126)')
  assert.deepEqual(result.refs.e4, {
    locator: [{ testId: 'content' }, { type: 'android.view.View', nth: 2 }],
    code: "getByTestId('content').getByType('android.view.View').nth(2)",
    ambiguous: true,
  })
  // The ones a coding agent sees keep the locators they had, in their order
  const plain = outline(COMPOSE)
  assert.deepEqual(
    Object.entries(result.refs).flatMap(([ref, suggestion]) => (ref === 'e4' ? [] : [suggestion])),
    Object.values(plain.refs),
  )
  for (const tree of [VIEWS, COMPOSE]) {
    const positional = outline(tree, undefined, { positional: true })
    const { device } = await fakeDevice(tree)
    const { screen } = wrap({ device })
    for (const [ref, { locator, code }] of Object.entries(positional.refs)) {
      const rebuilt = rebuild(screen, JSON.parse(JSON.stringify(locator)))
      assert.equal((await rebuilt.nodes()).length, 1, `${ref}: ${code}`)
      assert.equal(rebuilt.describe(), code)
    }
    assert.ok(!positional.outline.includes('- '), 'every node has a ref')
  }
})

test('the hash is of what the outline says, not of where things are', () => {
  const { hash } = outline(VIEWS)
  const moved = structuredClone(VIEWS)
  const shift = (node: ViewNode): void => {
    node.bounds = { ...node.bounds, y: node.bounds.y + 12, width: node.bounds.width - 2 }
    node.children.forEach(shift)
  }
  moved.forEach(shift)
  const edited = structuredClone(VIEWS)
  const badge = find(edited, (node) => node.text === '7')
  assert.ok(badge)
  badge.text = '8'

  assert.match(hash, /^[0-9a-f]{12}$/)
  assert.equal(outline(structuredClone(VIEWS)).hash, hash)
  assert.notEqual(outline(moved).outline, outline(VIEWS).outline)
  assert.equal(outline(moved).hash, hash)
  assert.notEqual(outline(edited).hash, hash)
})

test("a scope outlines its node's subtree, with locators still unique on the whole screen", () => {
  const tab = byId(VIEWS, 'messages_tab_all')
  const result = outline(VIEWS, tab)

  assert.equal(
    result.outline,
    [
      'e1 linearlayout id=messages_tab_all clickable selected (63,531,245,95)',
      '  e2 imageview id=messages_tab_icon selected (95,552,53,53)',
      '  e3 textview "All" id=messages_tab_text selected (164,553,43,50)',
      '  e4 textview "7" id=messages_tab_badge selected (223,552,53,53)',
    ].join('\n'),
  )
  assert.equal(
    result.refs.e4?.code,
    "getByTestId('messages_tab_all').getByTestId('messages_tab_badge')",
  )
  assert.notEqual(result.hash, outline(VIEWS).hash)
})

test("popupAlone: one window alone in the tree but for the system's bars, under half the screen, is a popup's; an App's window, whole, short of the screen or turned, or two windows, are none (iter-3, review 1)", () => {
  const SCREEN = { width: 1080, height: 2400 }
  const win = (x: number, y: number, width: number, height: number): ViewNode => ({
    type: 'android.widget.FrameLayout',
    isVisible: true,
    isEnabled: true,
    bounds: { x, y, width, height },
    children: [],
  })
  const PROFILE_MENU = fixture('profile-menu')
  /** Pond's status bar: two roots of the system's */
  const BARS = PROFILE_MENU.slice(0, -1)
  const NAV = win(0, 2274, 1080, 126)
  assert.equal(BARS.length, 2)

  // As the emulator dumped a person's page with its overflow menu open: the bars and the menu
  assert.deepEqual(popupAlone(PROFILE_MENU, SCREEN), { x: 366, y: 279, width: 693, height: 567 })
  // Discover's first-visit tip, the page behind it left out
  assert.deepEqual(popupAlone(fixture('discover-tip'), SCREEN), {
    x: 194,
    y: 953,
    width: 693,
    height: 191,
  })
  // A bottom sheet's window alone, the App's behind it left out: Me's menu sheet, were its window
  // the sheet alone, which Pond's are not
  const ME_MENU = fixture('me-menu')
  const sheet = byId(ME_MENU, 'me_menu_sheet')
  assert.deepEqual(popupAlone([...BARS, sheet], SCREEN), {
    x: 21,
    y: 1736,
    width: 1038,
    height: 580,
  })
  // Half the screen or more is an App's, whatever it is
  assert.equal(popupAlone([...BARS, win(0, 1200, 1080, 1200)], SCREEN), null)
  // An App's window short of the screen, between a tall status bar and three buttons
  assert.equal(popupAlone([win(0, 0, 1080, 110), win(0, 110, 1080, 2146), NAV], SCREEN), null)
  // Turned on its side, which the screen's size, its natural one, does not say
  assert.equal(popupAlone([win(0, 0, 2400, 63), win(0, 63, 2400, 1017)], SCREEN), null)
  // Two windows: an App's above the keyboard, and two Apps side by side
  assert.equal(
    popupAlone([...BARS, win(0, 132, 1080, 1300), win(0, 1500, 1080, 900)], SCREEN),
    null,
  )
  assert.equal(
    popupAlone([...BARS, win(0, 132, 1080, 1100), win(0, 1250, 1080, 1150)], SCREEN),
    null,
  )
  // A page with no menu open: the App's window fills the screen
  assert.equal(popupAlone(fixture('discover-card'), SCREEN), null)
  // A bottom sheet and a dialog whose windows fill the screen, scrim and all, and a screen of bars
  // alone
  assert.equal(popupAlone(ME_MENU, SCREEN), null)
  assert.equal(popupAlone(fixture('cart-remove-dialog'), SCREEN), null)
  assert.equal(popupAlone([...BARS, NAV], SCREEN), null)
  // A screen whose size the driver cannot say
  assert.equal(popupAlone(PROFILE_MENU, { width: 0, height: 0 }), null)
})

test('coveringAt: the deepest clickable child under a point of an element, the element itself left out; none where the point is on what does not take taps (iter-3)', () => {
  // Discover's top card, clickable, with More over its centre
  const DISCOVER = fixture('discover-card')
  const card = byId(DISCOVER, 'discover_card')
  const more = byId(DISCOVER, 'discover_card_more')
  const centre = { x: 540, y: 1249 }

  assert.equal(coveringAt(card, centre), more)
  // From the deck around the card: More, under the card that takes taps too
  assert.equal(coveringAt(byId(DISCOVER, 'discover_deck'), centre), more)
  // On the name, a text, and on the card's photo, where nothing in it takes a tap
  assert.equal(coveringAt(card, { x: 300, y: 1620 }), undefined)
  assert.equal(coveringAt(card, { x: 540, y: 800 }), undefined)
})
