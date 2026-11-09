---
name: turtle
description: Translate a turtle case, cases/<id>.md, into a deterministic mobile E2E test, tests/<id>.test.ts, against a live Android device, and run it. Use for any work on turtle cases or on tests that import turtle-use.
---

# turtle

This guide is for the coding agent that translates and runs turtle cases. It describes this version
of turtle and nothing else: a command it does not name does not exist yet.

## What turtle is

turtle is an E2E testing tool for mobile Apps, Android in this version. A person, a QA engineer or
a developer, writes a case in natural language in `cases/<id>.md`. You translate it into code in
`tests/<id>.test.ts`, working against the App on a live device. `turtle run` then runs that code
with no model involved, as often as anyone likes.

Run every command from the directory that holds `turtle.config.ts`, as `npx turtle …`.

```
turtle.config.ts     the config, which is also the Playwright config: the project, its device and App
interrupts.ts        the App's interrupt registry: dialogs that can turn up anywhere, and what closes them
cases/<id>.md        the case a person wrote: the truth
tests/<id>.test.ts   the case as code: what you write
.turtle/snapshots/   saved App data, such as logged-in.tar, which holds a login: never commit it
.turtle/sessions/    the state and transcript of each session
runs/                what runs leave behind
```

**The md is the truth and the ts follows it.** The ts names its md with `test.case('<id>')`, and
each `step(n, …)` is step n of the md, by the md's own numbering. A later version of turtle writes
a lock on the first line of the ts that ties it to the md's text; this version does not, and you do
not write one.

Three rules hold everywhere:

1. **Assertions come from the md's expectations, never from the screen.** Translation is not
   recording: what the App happens to show is not what it should show.
2. **A failing assertion fails the case.** This version has no AI judge; `expect.ai()` fails with
   `JUDGE_UNAVAILABLE`. Never loosen or drop an assertion to get a run green.
3. **No sleeps.** Actions and `expect` wait by themselves; a case has no `setTimeout`, no polling
   loop, no fixed waits.

## Translating a case

1. **Read the md**: its preconditions, and each step's action and expectation. Note the start
   state the preconditions describe: `npx turtle snapshot list` lists the saved App data there is,
   such as `logged-in`.
2. **Open a session**: `npx turtle session open --snapshot logged-in` puts that App data back and
   cold-starts the App. It prints the session id. The App takes 15–20 s to start: an empty outline
   or a splash screen means observe again.
3. **Walk the steps on the device**, one step at a time:
   - `npx turtle observe`: the screen as an outline, each element with a ref such as `e12`.
   - `npx turtle act tap e12`: do the step's action. It prints the line of code that does the same
     in a case: copy it.
   - `npx turtle observe` again: refs only last until the next observe, and the action changed the
     screen.
   - `npx turtle expect text e4 "Settings"`: check each thing the step's expectation names. It
     prints the assertion as a line of code: copy it.
4. **Write `tests/<id>.test.ts`** from the copied lines, as below.
5. **Run it**: `npx turtle run --case <id> --stop-at-failure -s <session>`. When a step fails, the
   App stays on the screen where it failed: `npx turtle observe` shows what the step saw. Fix the
   ts and run again. `--to-step <n>` runs steps 1 to n only, to check the first steps while you work
   on the rest.
6. **Finish**: once the run passes, `npx turtle session close -s <session>`. Then report, in the
   form below.

A session at work:

```
$ npx turtle session open --snapshot logged-in
session 3fa9c1: android-emu on Pixel_8_API_35 (emulator-5554)
$ npx turtle observe
e1 framelayout id=content (0,0,1080,2400)
  e2 textview "Home" id=title (42,97,272,79)
  …
    e9 viewgroup id=tab_cart clickable (432,2200,216,128)
      e10 textview "Cart" id=tab_label (484,2295,113,33)
hash: 6e4f97890361
$ npx turtle act tap e9
await screen.getByTestId('tab_cart').tap()
$ npx turtle observe
e1 framelayout id=content (0,0,1080,2400)
  e2 textview "Cart" id=title (42,97,272,79)
  e3 textview "Your cart is empty" id=empty_message (42,600,996,53)
  …
$ npx turtle expect text e2 Cart
await expect(screen.getByTestId('title')).toHaveText('Cart')
```

For a case whose md reads `1. Tap "Cart" in the bottom bar` / `Expect: the title is "Cart" and it
says "Your cart is empty"`:

```ts
import { expect, test } from 'turtle-use'

test.case('SHOP-CART-001', async ({ app, screen, step }) => {
  const title = screen.getByTestId('title')

  await step(1, async () => {
    await app.launch({ snapshot: 'logged-in' })
    await screen.getByTestId('tab_cart').tap({ timeout: 45_000 })
    await expect(title).toHaveText('Cart')
    await expect(screen.getByTestId('empty_message')).toHaveText('Your cart is empty')
  })
  await step(2, async () => {
    // …
  })
})
```

- **Every action is inside a `step`**, `app.launch()` included: past `--to-step`, a step returns
  without running, and code outside the steps would run anyway. The launch is the start of step 1,
  and the first thing after it waits for the cold start (see Assertions). A locator does nothing on
  the device until it is used, so building one outside the steps, as `title` above, is fine.
- **Start from the snapshot**: `app.launch({ snapshot: 'logged-in' })` stops the App, puts its data
  back to the snapshot and cold-starts it, so every run starts from the same place. Use the
  snapshot the preconditions call for, the one you opened the session with.
- **One `step` per md step**, numbered as the md numbers them, in order. A step without an
  expectation still has its action, and no assertion.
- The case takes the fixtures it uses: `app`, `screen`, `step`, and `interrupts` when it needs it
  (see Interrupts). `device.info()` names the device. `agent` has no executor in this version and
  fails with `NO_EXECUTOR`.
- **The whole API a case can use is typed in the package**: `node_modules/turtle-use/dist/engine/types.d.ts`
  (screen, locators, app), `dist/expect.d.ts` (the matchers) and `dist/test.d.ts` (`test.case` and
  the fixtures). A case gets turtle's façade, not Mobilewright's or Playwright's objects: their
  types do not describe it.
- **Preconditions turtle cannot set up** (what the account holds, say) come with the snapshot. Look
  at them in the session; when one does not hold, report it under `environment and preconditions`
  rather than working around it.

**When the md and the screen disagree, stop.** The md says one text and the screen shows another;
the md names an element, a page or a state the screen does not have; or an expectation would hold
on any screen, such as a bottom tab label that is always there. Do not edit the md, and do not
write the assertion the screen would pass. Write the assertion as the md states it, leave the case
failing at that step if it does, and report: the step, the md's words, what the screen shows, and
what the author has to decide: whether the md is wrong, or the App.

**Report at the end**, whether or not the run passed, in this form. Fill in every line, with `none`
where there is nothing to report; when there are several, give each a line of its own under it.

```
ts: tests/<id>.test.ts
last run: <the command>: passed | failed at step <n>: <the error>
environment and preconditions: none | <the App's own error on the screen, or a precondition that does not hold>
md and screen disagree: none | step <n>: the md says "<its words>", the screen shows "<what it shows>"
not checked, or in part: none | step <n>: "<the md's words>": <what the ts leaves out, and why>
needs a testID: none | step <n>: <the element>: picked with nth() | out of reach
dialogs the registry does not know: none | <the dialog's text>: <the testID or text that finds it>
```

What the ts cannot assert, a colour or an image say, goes under `not checked`: looking at a
screenshot while you translate checks nothing when the case runs.

## Locators

Every ref in an outline carries a locator: `act` and `expect` print it inside the line of code, and
`observe --json` lists them under `refs`, each with its `code`. **Use the locator the session
suggests.** turtle picks it from the whole screen in this order: the element's testID (its Android
resource id), chained from an ancestor's testID when the bare one repeats; a field's hint
(`getByPlaceholder`); its role and name; its text. The first of these that matches the element
alone is the suggestion; when none does, see `ambiguous` below.

```ts
screen.getByTestId('save_button')                 // a resource id, without the package: prefix
screen.getByTestId('row_email').getByTestId('value')   // chained: within the first one
screen.getByRole('button', { name: 'Save' })      // roles: button, textfield, text, image, switch,
                                                  // checkbox, radio, tab, link, header, list, listitem, …
screen.getByText('Save', { exact: true })         // the whole text; a RegExp works too
screen.getByLabel('Close')                        // the content description
screen.getByPlaceholder('Search')                 // a field, by its hint
locator.first()  locator.last()  locator.nth(i)   // by position among the matches
locator.filter({ hasText: 'Email' })  locator.filter({ has: other })  a.or(b)
```

`getByText`, `getByLabel` and `getByPlaceholder` match the whole string, exactly; with
`{ exact: false }` they match a part of it, ignoring case.

**Locators are strict.** An action, or a matcher that reads one element, on a locator that matches
more than one visible element fails with `AMBIGUOUS_LOCATOR`; turtle never takes the first one for
you.

**`ambiguous` under an echoed line** means nothing finds that element alone, so the suggestion picks
it by position with `.nth(i)`, which breaks as soon as the list changes. Narrow it in the ts: chain
it from an ancestor with a testID, `filter({ hasText })` it by the text of its row, or use a text or
a role that only it has. When nothing else is unique, keep the `nth()` and report the element as
needing a testID. A position the md itself names is different: "the first item is X" is
`first()` and "the last item" is `last()`, and that is the assertion, not a fallback.

The session prints only its own suggestions. A locator you write yourself is checked by running the
case: `npx turtle run --case <id> --to-step <n> --stop-at-failure -s <session>`.

**`-` and `[needs a testID]`** in an outline mark an element with no testID, text, hint or name to
find it by: it has no ref, and nothing can act on it. Never reach for coordinates: no `adb shell
input`, no taps at a point. When a clickable container has no ref but a child with text has one,
tap the child; the tap lands on the container. Otherwise stop and report the element as needing a
testID.

**Lists:** an element below the fold is not in the tree at all. In a session, swipe the list with
`npx turtle act swipe <list ref> up` and observe until the element shows. In the ts, write
`await screen.getByText('…', { exact: true }).scrollIntoView()`, which swipes until the element is
on screen, rather than a fixed number of swipes. `swipe('up')` moves the finger up, which scrolls a
list down.

- `scrollIntoView()` swipes the whole screen from its centre, half a screen at a time, up to 10
  times, until the element's box lies inside the screen. A list that does not sit under the centre
  of the screen does not move that way: swipe the list itself, `list.swipe('up')`, which starts
  from the list's centre, and say so in your report.
- `first()`, `last()` and `nth(i)` count the matches in the tree as it is now, in tree order. A long
  list holds only the rows near the screen, so `last()` is the last row laid out, not the end of
  the list: when the md says "the last item", say in your report how far that is checked.

## Assertions

**Every step with an expectation has at least one `expect`, written directly in that step**, not in
a helper function. Check each concrete thing the expectation names, with the matcher that fails when
it is false:

| The md says | Assertion |
|---|---|
| the title is "X" | `await expect(title).toHaveText('X')` |
| it shows "X", among other text | `await expect(el).toContainText('X')` |
| X is shown | `await expect(el).toBeVisible()` |
| X shows in Y | `await expect(Y.getByText('X', { exact: true })).toBeVisible()` |
| X is gone, the sheet closed | `await expect(el).toBeHidden()` |
| the field shows "X" | `await expect(field).toHaveText('X')` |
| the field is empty | `await expect(field).toHaveText('')` |
| there are 3 rows | `await expect(rows).toHaveCount(3)` |
| the button is greyed out | `await expect(button).toBeDisabled()` |
| the tab is selected, the switch is on | `toBeSelected()`, `toBeChecked()` |
| it does not contain "X" | `await expect(el).not.toContainText('X')` |

- **Nothing else.** No assertion of your own choosing, however true it is on the screen today.
- A matcher that reads an element needs one to read: `.not.toContainText('X')` on a locator that
  matches nothing fails, as it does in Playwright. "X is not there" is `toBeHidden()`.
- `toBeVisible()` holds for an element the platform reports as visible, one partly cut off by the
  edge of the screen or of its list included.
- **A weak assertion is no assertion.** Ask of each one whether it would also pass on the wrong
  screen: "the title is X" is `toHaveText('X')` on the title, not `toBeVisible()` on whatever says
  X. When the md gives nothing that tells this screen from another, report it.
- **Text:** `toHaveText` compares the whole text, else the label, else the value, with runs of
  whitespace as one space. When the md quotes a text that is part of a longer one, use
  `toContainText` with the md's words. Never copy a string off the screen in place of the md's.
- **An element with no text of its own**, a row or a card, reads the texts of the elements in it,
  in order, joined by a space: `toContainText('X')` on a row holds when X is anywhere in the row,
  on screen or not, and `.not.toContainText('X')` fails then; a text field reads only what was
  typed into it.
- **Timeouts, not sleeps.** A matcher reads the screen every 100 ms until it holds, for 5 s by
  default; an action waits up to 5 s for its element to be visible, enabled and still. When the App
  needs longer, pass `{ timeout }`. After `app.launch()` a cold start takes 15–20 s: give the first
  thing after it 45 s, `{ timeout: 45_000 }` on the first `expect`, or on the first action when an
  action comes first.
- `expect.soft(…)` records a failure and lets the case go on. `expect(value)` on a plain value has
  Playwright's matchers, `toBe`, `toEqual`, `toMatch`.
- **This version has no network assertions** and no `expect.ai()`. When the md has a
  `## 网络期望` / `## Network expectations` section, translate the steps and report that those
  expectations are not translated.

## Commands

```
npx turtle agents                                   this guide
npx turtle --help                                   every command and option

npx turtle session open [--snapshot name] [--attach] [--project p]
npx turtle session list
npx turtle session close [-s S]
npx turtle session report [-s S]                    duration, calls, whether the first whole run passed

npx turtle observe [-s S] [--scope eN] [--screenshot path] [--full]
npx turtle act [-s S] tap <ref>
npx turtle act [-s S] fill <ref> <text>
npx turtle act [-s S] swipe [ref] <up|down|left|right>      without a ref, the whole screen
npx turtle act [-s S] press <BACK|HOME|ENTER|VOLUME_UP|VOLUME_DOWN>
npx turtle act [-s S] back
npx turtle act [-s S] launch [--snapshot name]
npx turtle act [-s S] deeplink <url>
npx turtle expect [-s S] <matcher> <ref> [expected] [--attribute name]
    matchers: visible hidden text containText value count enabled disabled checked selected
              focused attribute; text, containText, value and count take the expected value,
              attribute takes it with --attribute <name>
npx turtle screenshot [-s S] [--scope eN] [-o path]

npx turtle run --case <id> [--to-step n] [--stop-at-failure] [-s S]
npx turtle run --tags a,b | --all
npx turtle snapshot list | save <name> [--force] | rm <name>
```

- **`-s S`** names the session. It can be left out while exactly one session is open, but name it
  on `run`: that is what records the run in the session's transcript. `session report` without it
  reads the one open, else the one closed last.
- **One call at a time.** A session, and a run, use the one device: never start a call before the
  last one has returned, and do not observe while a run is going.
- **`session open`** without `--snapshot` cold-starts the App on its current data; `--attach`
  starts nothing and takes the screen as it is.
- **`observe`** prints one line an element, indented by depth: ref, type, `"text"`, `label=`,
  `value=`, `placeholder=` (a field's hint, the grey text it shows while empty), `id=` (its
  testID), the states that apply (`hidden`, `disabled`, `clickable`, `checked`, `selected`,
  `focused`) and its bounds. `unchanged: …` means the screen is as the last observe saw it: its
  refs still hold, and `--full` prints the outline anyway; with `--json`, `refs` is always there,
  and the outline only when the screen changed, or with `--full`. `--scope eN` outlines that
  element's part of the screen, with refs of its own. `interrupted: <name>` means the registry
  closed a dialog during the call. An observe right after an action may catch the screen half
  changed: when it looks incomplete, observe again.
- **A hint** is checked with `npx turtle expect attribute <ref> "<hint>" --attribute placeholder`,
  as `toHaveAttribute('placeholder', '<hint>')`.
- **Characters nobody sees**, such as the U+FE0F that can follow an emoji's text, show as escapes
  in outlines, failures and echoed code: `"Tap me\uFE0F"`. They are part of the text, so the md's
  "Tap me" is part of a longer one there: `toContainText('Tap me')`.
- **`act` and `expect`** print the line of code, and `ambiguous: …` under it when its locator needs
  `nth()`. `expect` waits up to 5 s, as in a case.
- **`run`** prints Playwright's report: one line for a case that passed, every step it calls
  included; for a failure, the step titled with the md's sentence, the error and the line of the ts.
  A run starts the case over, launch and all: observe again after it.
- **`--json`** prints one envelope on stdout, a failure included:
  `{ "ok": true, "data": { … }, "warnings": [] }` or
  `{ "ok": false, "error": { "code": "…", "message": "…", "hint": "…", "data": { … } } }`.
  Without it, a failure goes to stderr as `CODE: message`, then `hint:` and `data:` lines.
- **Exit codes:** 0 success; 1 the case or the assertion failed; 2 the call cannot work as made;
  4 the device or the environment.

## Errors

| Code | Exit | What happened | What to do |
|---|---|---|---|
| `AMBIGUOUS_LOCATOR` | 1 | A locator matched more than one visible element, for an action or a one-element matcher. `data` has the locator and the count | Narrow it (Locators). Never add `first()` just to get past it |
| `STALE_REF` | 2 | The ref is not one of the last observe's, or with `--scope` it matches nothing now | Observe again and use the new refs |
| `ASSERTION_FAILED` | 1 | An `expect` did not hold in time, or an action found nothing to act on. `data.kind` says how: `not-found`, nothing matched the locator; `mismatch`, it matched but its text or state is not the expected one, `data.expected` against `data.actual`. A failed run is `ASSERTION_FAILED` too, with Playwright's report above it | `not-found`: observe. Is it the screen the step expects? Is a dialog in the way? Is the element below the fold, or not up yet? `mismatch`: compare with the md. Your locator found the wrong element: fix it. The screen contradicts the md: stop and report |
| `STEP_MISMATCH` | 1 | `step(n)` with a number the md does not have | Number the steps as the md does, 1 to N |
| `SESSION_NOT_FOUND` | 2 | No session is open, several are and `-s` is missing, or the id is wrong or closed | `npx turtle session list`, then name one, or open one |
| `DEVICE_NOT_READY` | 4 | No device online, adb failed, or the mobilecli server did not start | Do not repair the device or its environment yourself: report what the message and its hint say |
| `DEVICE_NOT_READY`: the device did not answer through mobilecli | 4 | A call to the device timed out, or the connection to mobilecli failed or closed; `data.error` says which, such as `RPC call "device.dump.ui" timed out after 30000ms` | As its hint says: `npx turtle session close -s S`, then `session open` again, which starts a new mobilecli server. Report it if it comes back |
| `DEVICE_NOT_READY`: mobilecli cannot write its state directory | 4 | A sandbox keeps mobilecli out of `~/.mobilecli`: `data.error` says `claim spawn lock: mkdir …: operation not permitted` | Nothing turtle does works there: stop, and ask the person to run you with write access to `~/.mobilecli`, or without the sandbox (Codex: `--sandbox danger-full-access`) |
| `INTERRUPT_LOOP` | 1 | A registered dialog came back 5 times in one step | Its `handle` does not close it: report it. If the case is about that dialog, see Interrupts |
| `USAGE` | 2 | The command line is wrong | `npx turtle --help` |
| `CASE_NOT_FOUND` | 2 | `test.case(id)` has no `cases/<id>.md` | The id is the md's file name |
| `JUDGE_UNAVAILABLE`, `NO_EXECUTOR` | 2 | `expect.ai()`, `agent.*`: not in this version | Write the step as locators, actions and `expect` |

## Triage

When `turtle run` fails:

1. **Read Playwright's report.** The failing step is titled `n. <the md's sentence>`; under it, the
   error, such as `expect(screen.getByTestId('title')).toHaveText('Cart'): got "Home" after 5000 ms`,
   and the line of the ts. `runs/test-results/<test>/error-context.md` holds the same.
2. **Look at the screen.** After `--stop-at-failure` the App is still where the step failed:
   `npx turtle observe -s <session>`.
3. **Decide whose problem it is.**
   - **The test's**, which you fix in the ts: the locator matches nothing, or the wrong element; the
     step acted before the screen was ready and needs a `{ timeout }`; the element is below the
     fold; a dialog the registry does not know got in the way (report that one too).
   - **The App's or the md's**, which you report and fix in neither: the App does not do what the md
     says, or does what it says it should not; a different text, page or state than the md's.
   - **The environment's**: `DEVICE_NOT_READY`, the App crashed or closed, an error screen of the
     App's own about the network. Report it under `environment and preconditions`; do not
     repair it.
4. Never make an App or md problem pass by changing the ts.

## Never

- Edit the md to match the screen, or to make a translation easier. The author decides; your
  questions go in your report.
- Assert what the md does not say, or loosen, drop or skip (`test.skip`, `expect.soft`) an
  assertion the md does say, to get a run green.
- Change a test so that a change to the App passes. A test changes along with its md.
- Drive the device with anything but turtle while translating: no `adb shell input`, no other UI
  automation tool, no taps at coordinates. A case cannot do what the session did that way, and a
  second UI automation tool takes the device's UiAutomation from turtle.
- Change the device or its environment: clear the App's data, uninstall or reinstall it, log out,
  change system settings, the proxy or certificates.
- Commit `.turtle/`, which holds logins, or `runs/`.
- Wait with `sleep`, `setTimeout` or a loop, in a case or around one.

## Writing a case md

Write or tidy an md only when a person asks for it. The natural language belongs in
`cases/<id>.md`, not only in a conversation; and its expectations come from the author, **never from
what the screen shows**. Ask when the author's words leave one open.

Both templates mean the same, and one md may mix their headings:

```md
---
id: SHOP-CART-001
title: 购物车为空时显示提示
tags: [cart, p0]
devices: [android-emu]
---
## 前置
- 账号已登录，购物车是空的

## 步骤
1. 点底部导航的 "Cart"
   期望：标题是 "Cart"，显示 "Your cart is empty"
2. 点 "Start shopping"
   期望：进入 "Shop" 页面
```

```md
---
id: SHOP-CART-001
title: An empty cart says so
tags: [cart, p0]
devices: [android-emu]
---
## Preconditions
- The account is logged in, and the cart is empty

## Steps
1. Tap "Cart" in the bottom navigation
   Expect: the title is "Cart" and it shows "Your cart is empty"
2. Tap "Start shopping"
   Expect: the "Shop" page opens
```

| 中文 | English |
|---|---|
| `## 前置` | `## Preconditions` |
| `## 步骤` | `## Steps` |
| `期望：` on the line under the step, indented | `Expect:` |
| `## 网络期望` (optional) | `## Network expectations` |

- Front matter: `id`, the file's name without `.md`; `title`; `tags`; `devices`, project names
  from `turtle.config.ts`; `status: draft` while it has no ts yet.
- Steps are numbered from 1 without gaps, one action each. The expectation is optional.
- An expectation names something one can see: a text, an element, a state. "Works", "正常",
  "成功", "correct" are not expectations.
- A dialog that only turns up sometimes, a promotion or a rating prompt, is not a step: it belongs
  in the interrupt registry.

## Interrupts

`interrupts.ts`, which `turtle.config.ts` names, exports the App's registry: dialogs that can turn
up at any time, each with what closes it.

```ts
import type { Interrupt } from 'turtle-use'

export const interrupts: Interrupt[] = [
  // when: what the dialog shows; anything visible that matches it sets it off, so keep it narrow
  { name: 'rate-us', when: (s) => s.getByTestId('rate_us_dialog'), handle: (_, s) => s.getByText('Not now').tap() },
]
```

- **Every read of the screen checks the registry**, in a run and in a session alike: a dialog in it
  is closed at once, and the read goes on with the screen behind it. A case has no code for those
  dialogs: no conditional taps, no "if it is there, close it".
- **A session tells you** when that happened: `interrupted: <name>` under the output of `observe`,
  `act` or `expect`, and `data.interrupted` with `--json`. A run handles them without a word.
- **When the case is about one of those dialogs**, turn its entry off for that case, before the
  steps:

  ```ts
  test.case('SHOP-RATE-001', async ({ interrupts, screen, step }) => {
    interrupts.except('rate-us')
    // …
  })
  ```

  A session always closes them, an observe included, so such a dialog is checked only by running
  the case with its entry off.
- **A dialog the registry does not know** fails the step it gets in the way of. When it is not part
  of the case, do not handle it in the case: report it with its text and the testID or text that
  identifies it, and suggest an entry like the one above. Change `interrupts.ts` only when the
  person asks you to: every case shares it.
