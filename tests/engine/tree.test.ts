// The tree as text, on synthetic trees shaped as mobilecli reports them: a screen of Views, whose
// nodes have ids, and one of Compose, whose nodes have text and no ids.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { wrap } from '../../src/engine/mobilewright.ts'
import {
  coveringAt,
  type Outline,
  outline,
  popupAlone,
  rebuild,
  type Suggestion,
  toText,
} from '../../src/engine/tree.ts'
import type { ViewNode } from '../../src/engine/types.ts'
import { fakeDevice, node } from '../support/fake-driver.ts'

const fixture = (name: string): ViewNode[] =>
  JSON.parse(readFileSync(new URL(`../fixtures/trees/${name}.json`, import.meta.url), 'utf8'))

const VIEWS = fixture('views')
const COMPOSE = fixture('compose')
/** Only tab_b has a badge */
const TAB_BAR = fixture('tab-bar')
/** Rows of one type, each with an id, and no id inside them in common */
const INFO_ROWS = fixture('info-rows')
/** Text fields with a hint: one with an id, one empty, one filled in */
const FIELDS = fixture('fields')

test('toText is a line a node, numbered in preorder and indented by depth, system UI included', () => {
  assert.equal(
    toText(VIEWS),
    [
      '#n1 framelayout id=status_bar_container (0,0,1080,74)',
      '  #n2 textview "9:41" label="9:41 AM" id=clock (42,45,104,29)',
      '  #n3 imageview label="Android System notification" (167,1,58,73)',
      '#n4 linearlayout id=action_bar_root (0,0,1080,2400)',
      '  #n5 framelayout id=content (0,74,1080,2326)',
      '    #n6 relativelayout id=top_bar (0,74,1080,126)',
      '      #n7 textview "Tab two" id=heading_text (42,97,338,79)',
      '      #n8 imageview label="Learn more" id=title_help clickable (380,74,126,126)',
      '    #n9 recyclerview id=item_list (0,200,1080,600)',
      '      #n10 linearlayout id=row clickable (0,200,1080,300)',
      '        #n11 textview "Ada" id=name (42,240,400,60)',
      '        #n12 button "Message" id=message clickable (780,230,258,120)',
      '      #n13 linearlayout id=row clickable (0,500,1080,300)',
      '        #n14 textview "Grace" id=name (42,540,400,60)',
      '        #n15 button "Message" id=message clickable (780,530,258,120)',
      '    #n16 textview "Banner text" (42,840,996,60)',
      '    #n17 imagebutton clickable (42,1000,157,157)',
      '    #n18 button "Button A" id=button_a clickable (240,1000,300,157)',
      '    #n19 button "Undo" id=undo disabled clickable (580,1000,300,157)',
      '    #n20 linearlayout id=empty_view hidden (0,1300,1080,400)',
      '    #n21 framelayout id=tab_bar (0,2190,1080,147)',
      '      #n22 viewgroup clickable (0,2191,1080,146)',
      '        #n23 viewgroup id=tab_one clickable (0,2200,360,128)',
      '          #n24 imageview id=tab_icon (148,2221,63,63)',
      '          #n25 textview "1" id=tab_badge (188,2209,50,51)',
      '          #n26 textview "Tab One" id=tab_text (110,2295,139,33)',
      '        #n27 viewgroup id=tab_two clickable (360,2200,360,128)',
      '          #n28 imageview id=tab_icon selected (508,2221,63,63)',
      '          #n29 textview "7" id=tab_badge (548,2209,50,51)',
      '          #n30 textview "Tab Two" id=tab_text (481,2295,117,33)',
      '        #n31 viewgroup id=tab_three clickable (720,2200,360,128)',
      '          #n32 imageview id=tab_icon (868,2221,63,63)',
      '          #n33 textview "3" id=tab_badge (908,2209,50,51)',
      '          #n34 textview "Tab Three" id=tab_text (863,2295,74,33)',
    ].join('\n'),
  )
})

test('toText leaves out what nobody can see and has nothing in it, and containers with nothing to say', () => {
  const text = toText(VIEWS)

  // Invisible leaves, the second inside a hidden container, which its id keeps
  assert.doesNotMatch(text, /Swipe for more|Nothing here yet/)
  assert.match(text, /id=empty_view hidden/)
  // The FrameLayout with no id around the list: what it holds moves up a level, to its place
  assert.match(text, /^ {4}#n9 recyclerview id=item_list/m)
  // Compose's containers have nothing but children, and only the content's id is left above them
  assert.equal(
    toText(COMPOSE),
    [
      '#n1 framelayout id=content (0,74,1080,2326)',
      '  #n2 textview "Edit profile" (42,120,600,80)',
      '  #n3 view clickable (880,110,158,100)',
      '    #n4 textview "Save" (910,130,98,60)',
      '  #n5 edittext "Ada" clickable focused (42,300,996,160)',
      '    #n6 textview "Display name" (84,316,300,40)',
      '  #n7 switch label="Toggle option" clickable checked (900,520,138,80)',
      '  #n8 seekbar value="40" (42,640,996,80)',
      '  #n9 view clickable (42,800,300,120)',
      '    #n10 textview "Remove" (82,830,220,60)',
      '  #n11 view clickable (380,800,300,120)',
      '    #n12 textview "Remove" (420,830,220,60)',
      '  #n13 view clickable (960,1000,100,100)',
      '    #n14 imageview (980,1020,60,60)',
    ].join('\n'),
  )
})

test('toText quotes text as JSON does, so that a line stays one line', () => {
  const [root] = structuredClone(COMPOSE)
  assert.ok(root)
  root.text = 'Date for\nsomething "real"'

  assert.match(toText([root]), /^#n1 framelayout "Date for\\nsomething \\"real\\"" id=content /)
})

test('what nobody sees in a text is written as its escape, and a combining accent as it is', () => {
  const [root] = structuredClone(COMPOSE)
  assert.ok(root)
  root.text = 'Tap me\uFE0F'
  root.label = 'zero\u200Bwidth'
  root.value = 'Cafe\u0301'

  const said = '"Tap me\\uFE0F" label="zero\\u200Bwidth" value="Cafe\u0301" id=content'
  assert.ok(outline([root]).outline.startsWith(`e1 framelayout ${said} `), outline([root]).outline)
  assert.ok(toText([root]).startsWith(`#n1 framelayout ${said} `), toText([root]))
})

/** Each ref's suggestion as code */
const codes = ({ refs }: Outline) =>
  Object.fromEntries(Object.entries(refs).map(([ref, { code }]) => [ref, code]))

const ambiguous = ({ refs }: Outline) =>
  Object.entries(refs).flatMap(([ref, suggestion]) => (suggestion.ambiguous ? [ref] : []))

/** The first node, in preorder, that `match` picks */
function find(tree: ViewNode[], match: (node: ViewNode) => boolean): ViewNode | undefined {
  for (const node of tree) {
    const found = match(node) ? node : find(node.children, match)
    if (found) return found
  }
  return undefined
}

test('outline lists what has text, an id or takes a tap, leaves system UI out, and refs what it can locate', () => {
  const result = outline(VIEWS)

  assert.equal(
    result.outline,
    [
      'e1 linearlayout id=action_bar_root (0,0,1080,2400)',
      '  e2 framelayout id=content (0,74,1080,2326)',
      '    e3 relativelayout id=top_bar (0,74,1080,126)',
      '      e4 textview "Tab two" id=heading_text (42,97,338,79)',
      '      e5 imageview label="Learn more" id=title_help clickable (380,74,126,126)',
      '    e6 recyclerview id=item_list (0,200,1080,600)',
      '      e7 linearlayout id=row clickable (0,200,1080,300)',
      '        e8 textview "Ada" id=name (42,240,400,60)',
      '        e9 button "Message" id=message clickable (780,230,258,120)',
      '      e10 linearlayout id=row clickable (0,500,1080,300)',
      '        e11 textview "Grace" id=name (42,540,400,60)',
      '        e12 button "Message" id=message clickable (780,530,258,120)',
      '    e13 textview "Banner text" (42,840,996,60)',
      '    - imagebutton clickable [needs a testID] (42,1000,157,157)',
      '    e14 button "Button A" id=button_a clickable (240,1000,300,157)',
      '    e15 button "Undo" id=undo disabled clickable (580,1000,300,157)',
      '    e16 linearlayout id=empty_view hidden (0,1300,1080,400)',
      '    e17 framelayout id=tab_bar (0,2190,1080,147)',
      '      - viewgroup clickable [needs a testID] (0,2191,1080,146)',
      '        e18 viewgroup id=tab_one clickable (0,2200,360,128)',
      '          e19 imageview id=tab_icon (148,2221,63,63)',
      '          e20 textview "1" id=tab_badge (188,2209,50,51)',
      '          e21 textview "Tab One" id=tab_text (110,2295,139,33)',
      '        e22 viewgroup id=tab_two clickable (360,2200,360,128)',
      '          e23 imageview id=tab_icon selected (508,2221,63,63)',
      '          e24 textview "7" id=tab_badge (548,2209,50,51)',
      '          e25 textview "Tab Two" id=tab_text (481,2295,117,33)',
      '        e26 viewgroup id=tab_three clickable (720,2200,360,128)',
      '          e27 imageview id=tab_icon (868,2221,63,63)',
      '          e28 textview "3" id=tab_badge (908,2209,50,51)',
      '          e29 textview "Tab Three" id=tab_text (863,2295,74,33)',
    ].join('\n'),
  )
  // The status bar's whole subtree, the node without an id in it too
  assert.doesNotMatch(result.outline, /status_bar|clock|9:41|Android System notification/)
})

test('Views: an id that is unique on the screen is the locator', () => {
  const { refs } = outline(VIEWS)

  assert.deepEqual(refs.e4, { locator: [{ testId: 'heading_text' }], code: "getByTestId('heading_text')" })
  assert.deepEqual(refs.e14, { locator: [{ testId: 'button_a' }], code: "getByTestId('button_a')" })
  // The text of a node without an id
  assert.deepEqual(refs.e13, {
    locator: [{ text: 'Banner text' }],
    code: "getByText('Banner text', { exact: true })",
  })
})

test('an id repeated under every tab is found from the tab, though the badge text is unique', () => {
  const result = outline(VIEWS)

  assert.deepEqual(result.refs.e24, {
    locator: [{ testId: 'tab_two' }, { testId: 'tab_badge' }],
    code: "getByTestId('tab_two').getByTestId('tab_badge')",
  })
  assert.deepEqual(codes(result), {
    e1: "getByTestId('action_bar_root')",
    e2: "getByTestId('content')",
    e3: "getByTestId('top_bar')",
    e4: "getByTestId('heading_text')",
    e5: "getByTestId('title_help')",
    e6: "getByTestId('item_list')",
    e7: "getByTestId('row').nth(0)",
    // Under the nearest ancestor whose id is unique: the rows share theirs
    e8: "getByText('Ada', { exact: true })",
    e9: "getByTestId('message').nth(0)",
    e10: "getByTestId('row').nth(1)",
    e11: "getByText('Grace', { exact: true })",
    e12: "getByTestId('message').nth(1)",
    e13: "getByText('Banner text', { exact: true })",
    e14: "getByTestId('button_a')",
    e15: "getByTestId('undo')",
    e16: "getByTestId('empty_view')",
    e17: "getByTestId('tab_bar')",
    e18: "getByTestId('tab_one')",
    e19: "getByTestId('tab_one').getByTestId('tab_icon')",
    e20: "getByTestId('tab_one').getByTestId('tab_badge')",
    e21: "getByTestId('tab_one').getByTestId('tab_text')",
    e22: "getByTestId('tab_two')",
    e23: "getByTestId('tab_two').getByTestId('tab_icon')",
    e24: "getByTestId('tab_two').getByTestId('tab_badge')",
    e25: "getByTestId('tab_two').getByTestId('tab_text')",
    e26: "getByTestId('tab_three')",
    e27: "getByTestId('tab_three').getByTestId('tab_icon')",
    e28: "getByTestId('tab_three').getByTestId('tab_badge')",
    e29: "getByTestId('tab_three').getByTestId('tab_text')",
  })
})

test('in one of a group of containers of a type, each with an id, a node is found from its container, though its own id is unique', () => {
  const result = outline(TAB_BAR)

  assert.equal(
    result.outline,
    [
      'e1 framelayout id=content (0,74,1080,2326)',
      '  e2 relativelayout id=toolbar (0,74,1080,126)',
      '    e3 textview "Tab Three" id=title (42,97,338,79)',
      '  e4 textview "Row B" (42,230,300,60)',
      '  e5 linearlayout id=tabs (0,2200,1080,128)',
      '    e6 viewgroup id=tab_a clickable (0,2201,360,127)',
      '      e7 imageview id=icon (148,2221,63,63)',
      '      e8 textview "Tab One" id=label (110,2295,139,33)',
      '    e9 viewgroup id=tab_b clickable (360,2201,360,127)',
      '      e10 imageview id=icon (508,2221,63,63)',
      '      e11 textview "3" id=badge (548,2209,50,51)',
      '      e12 textview "Tab Two" id=label (481,2295,117,33)',
      '    e13 viewgroup id=tab_c clickable (720,2201,360,127)',
      '      e14 imageview id=icon (868,2221,63,63)',
      '      e15 textview "Tab Three" id=label (863,2295,74,33)',
    ].join('\n'),
  )
  // A bare getByTestId('badge') would be ambiguous as soon as another tab had a count too
  assert.deepEqual(result.refs.e11, {
    locator: [{ testId: 'tab_b' }, { testId: 'badge' }],
    code: "getByTestId('tab_b').getByTestId('badge')",
  })
})

test('a node whose container has no siblings of its type with ids keeps its bare id', () => {
  assert.deepEqual(codes(outline(TAB_BAR)), {
    e1: "getByTestId('content')",
    e2: "getByTestId('toolbar')",
    // The toolbar's one sibling of its type has no id: a group of containers is told apart by ids
    e3: "getByTestId('title')",
    e4: "getByText('Row B', { exact: true })",
    e5: "getByTestId('tabs')",
    // The tabs are a group, but their container, the tab bar, is not one of a group
    e6: "getByTestId('tab_a')",
    e7: "getByTestId('tab_a').getByTestId('icon')",
    e8: "getByTestId('tab_a').getByTestId('label')",
    e9: "getByTestId('tab_b')",
    e10: "getByTestId('tab_b').getByTestId('icon')",
    e11: "getByTestId('tab_b').getByTestId('badge')",
    e12: "getByTestId('tab_b').getByTestId('label')",
    e13: "getByTestId('tab_c')",
    e14: "getByTestId('tab_c').getByTestId('icon')",
    e15: "getByTestId('tab_c').getByTestId('label')",
  })
})

test('containers of one type with ids, and no id inside them in common, are no group: what they hold keeps its bare id', () => {
  assert.deepEqual(codes(outline(INFO_ROWS)), {
    e1: "getByTestId('content')",
    e2: "getByTestId('details')",
    e3: "getByTestId('field_one')",
    e4: "getByTestId('field_one_icon')",
    e5: "getByTestId('field_one_text')",
    e6: "getByTestId('field_two')",
    e7: "getByTestId('field_two_icon')",
    e8: "getByTestId('field_two_text')",
  })
})

test('Compose: a control by its role and the name its text gives it, a text by the text', () => {
  const result = outline(COMPOSE)

  assert.equal(
    result.outline,
    [
      'e1 framelayout id=content (0,74,1080,2326)',
      '  e2 textview "Edit profile" (42,120,600,80)',
      '  e3 view clickable (880,110,158,100)',
      '    e4 textview "Save" (910,130,98,60)',
      '  e5 edittext "Ada" clickable focused (42,300,996,160)',
      '    e6 textview "Display name" (84,316,300,40)',
      '  e7 switch label="Toggle option" clickable checked (900,520,138,80)',
      '  e8 seekbar value="40" (42,640,996,80)',
      '  e9 view clickable (42,800,300,120)',
      '    e10 textview "Remove" (82,830,220,60)',
      '  e11 view clickable (380,800,300,120)',
      '    e12 textview "Remove" (420,830,220,60)',
      '  - view clickable [needs a testID] (960,1000,100,100)',
    ].join('\n'),
  )
  assert.deepEqual(codes(result), {
    e1: "getByTestId('content')",
    e2: "getByText('Edit profile', { exact: true })",
    // A clickable View is Compose's button, named by the text inside it
    e3: "getByRole('button', { name: 'Save' })",
    e4: "getByText('Save', { exact: true })",
    // A text field without a label is labelled by its children, not by what was typed in it
    e5: "getByRole('textfield', { name: 'Display name' })",
    e6: "getByText('Display name', { exact: true })",
    e7: "getByRole('switch', { name: 'Toggle option' })",
    // getByText reads the value when there is no text or label
    e8: "getByText('40', { exact: true })",
    e9: "getByRole('button', { name: 'Remove' }).nth(0)",
    e10: "getByText('Remove', { exact: true }).nth(0)",
    e11: "getByRole('button', { name: 'Remove' }).nth(1)",
    e12: "getByText('Remove', { exact: true }).nth(1)",
  })
  assert.deepEqual(result.refs.e5, {
    locator: [{ role: 'textfield', name: 'Display name' }],
    code: "getByRole('textfield', { name: 'Display name' })",
  })
})

test("a field's hint is in its line, placeholder=, and a field with nothing but a hint is listed", () => {
  assert.equal(
    outline(FIELDS).outline,
    [
      'e1 framelayout id=content (0,74,1080,2326)',
      '  e2 edittext placeholder="Your name" id=name_input clickable focused (42,200,996,120)',
      '  e3 edittext placeholder="Search" (42,400,996,120)',
      '  e4 edittext "Team Falcon" placeholder="Placeholder text" clickable (42,600,996,120)',
    ].join('\n'),
  )
  assert.match(toText(FIELDS), /^ {2}#n3 edittext placeholder="Search" \(/m)
})

test('a field without an id is found by its hint, which stays as it is once the field is filled in', () => {
  const result = outline(FIELDS)

  assert.deepEqual(codes(result), {
    e1: "getByTestId('content')",
    // An id comes first, hint or not
    e2: "getByTestId('name_input')",
    e3: "getByPlaceholder('Search', { exact: true })",
    // Ahead of its role and name: a field with no label is named by its own text, what was typed
    e4: "getByPlaceholder('Placeholder text', { exact: true })",
  })
  assert.deepEqual(result.refs.e3, {
    locator: [{ placeholder: 'Search' }],
    code: "getByPlaceholder('Search', { exact: true })",
  })
})

test('with no locator that is unique, the first one picks the node with nth() and is ambiguous', () => {
  assert.deepEqual(ambiguous(outline(VIEWS)), ['e7', 'e9', 'e10', 'e12'])
  assert.deepEqual(ambiguous(outline(COMPOSE)), ['e9', 'e10', 'e11', 'e12'])
  assert.deepEqual(outline(VIEWS).refs.e12, {
    locator: [{ testId: 'message', nth: 1 }],
    code: "getByTestId('message').nth(1)",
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
      const parts = /^ *(e\d+) .* \((\d+),(\d+),(\d+),(\d+)\)$/.exec(line)
      return parts ? [parts] : []
    })
    const boxes = lines.map(([, , ...box]) => box.join(','))
    assert.ok(lines.length > 0)
    // Else a match on another node in the same place would pass
    assert.equal(new Set(boxes).size, boxes.length)

    for (const [, ref, x, y, width, height] of lines) {
      const suggestion = refs[ref ?? '']
      assert.ok(suggestion, ref)
      const locator = rebuild(screen, suggestion.locator)
      const nodes = await locator.nodes()

      assert.equal(nodes.length, 1, `${ref}: ${suggestion.code}`)
      assert.deepEqual(nodes[0]?.bounds, {
        x: Number(x),
        y: Number(y),
        width: Number(width),
        height: Number(height),
      })
      assert.equal(locator.describe(), suggestion.code)
    }
    assert.equal(lines.length, Object.keys(refs).length)
  }
})

test("for an executor's session, a node with no other locator gets a ref by its place: its type under the nearest ancestor with an id, and nth(); marked as needing a testID still, and matching its node alone once rebuilt", async () => {
  const result = outline(COMPOSE, undefined, { positional: true })
  const line = result.outline.split('\n').at(-1)!

  assert.equal(line, '  e13 view clickable [needs a testID, by its place] (960,1000,100,100)')
  assert.deepEqual(result.refs.e13, {
    locator: [{ testId: 'content' }, { type: 'android.view.View', nth: 6 }],
    code: "getByTestId('content').getByType('android.view.View').nth(6)",
    ambiguous: true,
  })
  // The ones a coding agent sees keep the refs they had
  const plain = outline(COMPOSE)
  for (const [ref, suggestion] of Object.entries(plain.refs)) {
    assert.deepEqual(result.refs[ref], suggestion, ref)
  }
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
  const tab = find(VIEWS, (node) => node.identifier === 'com.example:id/tab_two')
  assert.ok(tab)
  const result = outline(VIEWS, tab)

  assert.equal(
    result.outline,
    [
      'e1 viewgroup id=tab_two clickable (360,2200,360,128)',
      '  e2 imageview id=tab_icon selected (508,2221,63,63)',
      '  e3 textview "7" id=tab_badge (548,2209,50,51)',
      '  e4 textview "Tab Two" id=tab_text (481,2295,117,33)',
    ].join('\n'),
  )
  assert.equal(
    result.refs.e3?.code,
    "getByTestId('tab_two').getByTestId('tab_badge')",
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
  const BAR = win(0, 0, 1080, 74)
  const NAV = win(0, 2274, 1080, 126)

  // As the emulator dumped a settings screen with its overflow menu open: the bars and the menu
  assert.deepEqual(popupAlone([BAR, BAR, win(569, 268, 500, 294)], SCREEN), {
    x: 569,
    y: 268,
    width: 500,
    height: 294,
  })
  // A bottom sheet's window alone, the App's behind it left out
  assert.deepEqual(popupAlone([BAR, win(0, 1500, 1080, 900)], SCREEN), {
    x: 0,
    y: 1500,
    width: 1080,
    height: 900,
  })
  // Half the screen or more is an App's, whatever it is
  assert.equal(popupAlone([BAR, win(0, 1200, 1080, 1200)], SCREEN), null)
  // An App's window short of the screen, between a tall status bar and three buttons
  assert.equal(popupAlone([win(0, 0, 1080, 110), win(0, 110, 1080, 2146), NAV], SCREEN), null)
  // Turned on its side, which the screen's size, its natural one, does not say
  assert.equal(popupAlone([win(0, 0, 2400, 63), win(0, 63, 2400, 1017)], SCREEN), null)
  // Two windows: an App's above the keyboard, and two Apps side by side
  assert.equal(popupAlone([BAR, win(0, 74, 1080, 1300), win(0, 1500, 1080, 900)], SCREEN), null)
  assert.equal(popupAlone([BAR, win(0, 74, 1080, 1150), win(0, 1250, 1080, 1150)], SCREEN), null)
  // The same screen with the menu closed: the App's window fills it
  assert.equal(popupAlone([BAR, BAR, win(0, 0, 1080, 2400)], SCREEN), null)
  // A dialog whose window fills the screen, and a screen of bars alone
  assert.equal(popupAlone([win(0, 0, 1080, 2337), win(140, 900, 800, 600)], SCREEN), null)
  assert.equal(popupAlone([BAR, NAV], SCREEN), null)
  // A screen whose size the driver cannot say
  assert.equal(popupAlone([win(569, 268, 500, 294)], { width: 0, height: 0 }), null)
})

test('coveringAt: the deepest clickable child under a point of an element, the element itself left out; none where the point is on what does not take taps (iter-3)', () => {
  const button = node({
    text: 'More',
    bounds: { x: 900, y: 1040, width: 120, height: 80 },
    raw: { clickable: true },
  })
  const label = node({ text: 'Ada', bounds: { x: 40, y: 1040, width: 300, height: 80 } })
  const card = node({
    identifier: 'com.example:id/card',
    bounds: { x: 0, y: 1000, width: 1080, height: 160 },
    raw: { clickable: true },
    children: [
      label,
      node({ bounds: { x: 860, y: 1000, width: 220, height: 160 }, children: [button] }),
    ],
  })

  assert.equal(coveringAt(card, { x: 950, y: 1080 }), button)
  assert.equal(coveringAt(card, { x: 100, y: 1080 }), undefined)
  assert.equal(coveringAt(card, { x: 540, y: 1080 }), undefined)
})
