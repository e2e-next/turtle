---
name: turtle
description: Test an App with turtle against a requirement's documents (a PRD, a design, a discussion), a list of its items or a person's test cases, from wherever its files have got to, through intents, case mds and their ts, to a run and a summary; translate a turtle case, cases/<id>.md, into a deterministic mobile E2E test, tests/<id>.test.ts, against a live Android device, iOS simulator or iPhone, and run it; verify an intent, intents/<id>.md, against the App in a session, or explore the App, with an acceptance report of evidence; write the intents of a requirement and their coverage.md from its documents. Use for any work on turtle cases, intents, or tests that import turtle-use.
version: 0.10.0
---

# turtle

This guide is for the coding agent that translates and runs turtle cases. It describes this version
of turtle and nothing else: a command it does not name does not exist yet. Where
`npx turtle --version`, in the project, says another version than this guide's, read the guide
`npx turtle agents` prints there instead: it is that of the turtle the project pins.

## What turtle is

turtle is an E2E testing tool for mobile Apps: Android, an emulator or a phone, and iOS, a simulator
or an iPhone on its cable (On an iOS simulator, On a real iPhone, below). A case is written in
natural language in `cases/<id>.md`: by a person, a QA engineer or a developer, or by you, from the
intents of a requirement or a person's own test cases, for a person to review (Writing a case md).
You translate it into code in `tests/<id>.test.ts`, working against the App on a live device.
`turtle run` then runs that code with no model involved, as often as anyone likes.

Run every command from the directory that holds `turtle.config.ts`, the project, as
`npx turtle …`. Where the project is, at the end of this section, says how to find it, or start
one in the App's own repository.

```
package.json         the project's own, "type": "module", with turtle-use pinned in it
.gitignore           .turtle/, runs/ and node_modules/: never committed; or *, for a project kept out of git
turtle.config.ts     the config, which is also the Playwright config: the project, its device and App,
                     and the tunnel, the mock server the App's traffic goes through
interrupts.ts        the App's interrupt registry: dialogs that can turn up anywhere, and what closes them
cases/<id>.md        the case, a person's or one you drafted for a person to review: the truth
tests/<id>.test.ts   the case as code: what you write
scenarios/           tunnel scenario files, the rules a case runs under: an md names its own with network:
.turtle/snapshots/   saved App data, such as logged-in.tar, which holds a login: never commit it
.turtle/sessions/    the state and transcript of each session
act-cache/<id>.json  the actions agent.act settled for a case, which the next run replays: commit it
runs/<time>/         what a run leaves behind: run.json, trace.md, each step's evidence, each case's path.md
```

**The md is the truth and the ts follows it.** The ts names its md with `test.case('<id>')`, and
each `step(n, …)` is step n of the md, by the md's own numbering. Once a translation passes,
`npx turtle sync --accept <id>` writes a lock on the first line of the ts, `// turtle-lock: …`,
which ties it to the md's text: you never write or edit that line yourself. When the md changes
after that, `turtle run` marks the case `ts behind its md` and `sync --check` names the step that
changed.

Three rules hold everywhere:

1. **Assertions come from the md's expectations, never from the screen.** Translation is not
   recording: what the App happens to show is not what it should show.
2. **A failing assertion fails the case**, an AI judge's as well. Never loosen or drop an assertion
   to get a run green, and never reach for `expect.ai()` or `agent.act()` to get past one.
3. **No sleeps.** Actions and `expect` wait by themselves; a case has no `setTimeout`, no polling
   loop, no fixed waits.

### Where the project is

A turtle project is the directory that holds `turtle.config.ts`. Run every command there, as
`npx turtle …`: every path turtle takes or prints is relative to it. In a repository of cases it
is the root; in the App's own repository it is a directory of it, `turtle/` unless the person
names another, with everything of turtle's in it, its own `package.json` too.

Find it before anything else:

1. The directory you were opened in holds `turtle.config.ts`: the project is here.
2. Otherwise look through the repository, with
   `find . -maxdepth 3 -name turtle.config.ts -not -path '*/node_modules/*'`, not `git ls-files`:
   a project kept out of git is in none. One: `cd` there. Several, or none: ask the person which,
   whether it is in another repository, or whether to start one here.
3. In another repository, run each command there, `cd <project> && npx turtle …`. Read its
   `CLAUDE.md` or `AGENTS.md` first, which your agent does not load from another repository.

What a project knows of itself, how its App is built, how its data is made, is in those files and
nowhere in this guide. When you learn such a thing the hard way, propose to the person a line for
that file.

**Starting one in the App's repository**, once the person says to, at its root:

```sh
mkdir turtle && cd turtle
printf '{ "private": true, "type": "module" }\n' > package.json
npm i -D --save-exact turtle-use
npx turtle init --claude --bundle-id <App id> --device-name '<emulator name>' [--local]
npx turtle doctor
```

- `package.json` comes before `npm i`: without one here, npm installs into the nearest one above,
  the App's, and changes it. `"type": "module"` is what lets Node load the config; `npm init -y`
  writes `commonjs`.
- `--save-exact` pins the version: the project runs that turtle until it installs another,
  `npm i -D --save-exact turtle-use@<version>`.
- `--device-id <id>` in place of `--device-name` for one device by its id, a phone's, or an iOS
  simulator's udid, which makes the project `ios-sim`, iOS's; `--locale <tag>` for cases written
  in another language than English; `--codex` for Codex, with `--claude` or in its place.
- Nothing of turtle goes outside this directory: the repository's own `package.json` and
  `.gitignore` stay as they are. Every command after these runs here.

Each value comes from somewhere you can read, never from what seems likely:

| Value | Read it from | More than one |
| --- | --- | --- |
| the device | `npx mobilecli devices`, in the project: an emulator's `name`, a phone's or a simulator's `id` | ask the person which |
| the App's id | the App's build files, `applicationId` on Android, the bundle identifier on iOS, checked against the Apps on the device | ask the person: flavors, a debug suffix |
| the language | the language the cases are written in | ask the person |

Copy a device's name or id from that list: never write one from memory or guess it. `doctor` then
checks the rest, the device online, the App installed, its language. Once written, the config is
the person's like any other: a change to it later, a tunnel or a second project, you propose and
report.

Ask the person once whether the project goes to git. Without `--local`, its config, cases and
tests do, and `.turtle/`, `runs/` and `node_modules/` stay out; with `--local`, its `.gitignore` is
`*` and none of it does. Tools that follow `.gitignore`, ripgrep and so most Grep tools, then skip
the whole project, from inside it too: read its files by their paths, or search with `grep -r`.

**Codex** reads the project's `.codex/config.toml`, which `init --codex` writes and which lets
mobilecli write `~/.mobilecli`, only when it starts in the project's directory or below. Started
at the repository's root, it has no such access, and nothing turtle does on the device works: ask
the person to start Codex in the project's directory, or with the `-c` options `doctor`'s mobilecli
check gives when it is blocked.

### On an iOS simulator

turtle drives an iOS simulator on this Mac. What differs from Android, where this guide says no
more:

- **The project**: `init --device-id <udid>`, a simulator's udid as `npx mobilecli devices` lists
  it, writes the project `ios-sim`, `platform: 'ios'`, its device that udid, in place of the
  Android one. The App's id is its bundle identifier; the App is a simulator build, installed on
  that simulator (turtle's `docs/app-test-build.md`, its iOS sections).
- **mobilecli's agent**: every call to a simulator goes through it. The first `turtle run` or
  `session open` on a simulator puts it there itself, and says so: about 84 s, once; it stays.
  The agent of another version of mobilecli, after an upgrade of turtle say, it replaces the same way.
  Each downloads it from GitHub, and so needs the network: without it, the old agent is gone, and
  `turtle run` and `session open` are `DEVICE_NOT_READY` till one puts it there.
  `doctor`'s `agent` line gives the command that does it beforehand,
  `npx mobilecli agent install --device <udid>`.
- **`doctor`** has an `xcode` line, and for each simulator `agent`, `app` (the App and its
  version, by its Info.plist), `locale`, `tunnel`, `proxy` and `ca` lines, and no `adb` line where
  every project is iOS's. A simulator not booted it says with `xcrun simctl boot <udid>`, the
  person's to run.
- **Several simulators at once.** A session on each, or `run --workers n`: each has an agent of
  its own. But a simulator cloned from another (`xcrun simctl clone`) starts with that one's, and
  while it runs on the clone, what is sent to the other can land on the clone. The first
  `turtle run` or `session open` on a clone puts the agent on it again, and says so: a minute or
  two, once, and it downloads the agent from GitHub. Till then, with that agent running, `run` and
  `session open` on the other are `DEVICE_NOT_READY`, naming the clone. turtle looks once, as it connects: never start a clone
  under a case or a session on the other. An App on a clone is the other's too, its data with it,
  till it is installed on the clone again.
- **No BACK**: iOS has no back button. `pressButton('BACK')`, `act press BACK` and `act back` are
  `USAGE`. Go back as a person does: the page's back button by its testID, a sheet's close
  button, or, where the page takes it, a swipe in from the left edge,
  `screen.swipe('right', { startX: 1 })`. An md that says "press BACK" for "go back" is the md's to
  fix (Translating a case, a case on Android and iOS).
- **A double tap, no more**: `tap({ times: 2 })` and `act tap --times 2` are a double tap, one
  gesture of iOS's. `times` above 2, or an `interval`, is `USAGE`, and no tap is sent: iOS loses some
  of three quick taps or more, and the time between two cannot be set. What only those do cannot be
  driven on iOS: report it under `not checked, or in part`.
  Taps the md spaces out are a `tap()` each, one after the other, and an `act tap` each in a session.
- **No WebSocket with `net`**: where `turtle.config.ts` has `net`, each launch turtle makes sends
  the App's `URLSessionWebSocketTask` to tunnel too, which carries none on a connection it reads:
  `ws://`, and `wss://` to a host tunnel decrypts, fail with `NSURLErrorBadServerResponse` (-1011),
  and `npx turtle requests` lists nothing of them. `wss://` to a host it does not decrypt connects.
  This is turtle's limit and no bug of the App: do not report it as one. What depends on such a
  socket cannot be checked here: report it under `not checked, or in part`.
- **Visible is not always what the eye sees**: turtle takes as visible a node in the tree with a
  size, on the screen and within the scroll view or list it is in.
  - Visible to turtle, seen by no one: a text another view covers, and one `.clipped()` cuts off.
  - A text at `.opacity(0)`, or under `.accessibilityHidden(true)`, which is still drawn, is in the
    tree, and visible to turtle, on most pages. They take it out of the tree in a `ScrollView`,
    except in a `LazyVStack` or a container (`.accessibilityElement(children: .contain)`) inside
    it. Where a text is out of the tree, `getByText` does not find it, and `toBeHidden()` holds.
  - On the screen, hidden to turtle: the page behind a half-height sheet, which is not in the tree.

### On a real iPhone

turtle drives an iPhone on its cable to this Mac, one at a time, with Xcode. It has been tried with
iOS 27 and Xcode 27.3 alone; not over Wi-Fi, and not on an iPad. What On an iOS simulator says of
BACK, of a double tap and of what is visible holds here too. What differs:

- **The project**: `init` writes none for an iPhone. In `turtle.config.ts` it is `platform: 'ios'`,
  `device: { type: 'real', id: '<udid>' }`, the udid `npx mobilecli devices` lists. The App is a
  build signed for development, installed there (turtle's `docs/app-test-build.md`, section 10).
- **mobilecli's agent** is built and signed for the iPhone on this Mac, which is the person's to
  start: `npx turtle device prepare --project <p> --team <Apple team> --prefix <reverse domain>`,
  the last two the first time alone. A free Apple account signs for 7 days and for 3 devices at
  most: after that, the same command again; a prepare before then keeps that day, as Xcode keeps its
  profile. A run or a session puts none there: with the agent missing, run out or of another
  mobilecli's version, each is `DEVICE_NOT_READY` with that command.
  On the iPhone the person trusts the developer, turns on Settings > Developer > Enable UI
  Automation, and keeps it unlocked.
- **`doctor`** has, for each iPhone, `devicectl`, `iphone` (its cable, Developer Mode), `screen`
  (locked is blocked), and `agent` and `app` with the day each is signed till. `listeners` names a
  process that a session killed as it opened or closed has left, with the kill that ends it.
- **The network**: each launch turtle makes hands the App `-TurtleProxy <host>:<port>`, an address
  that leads over the cable to the project's tunnel, `net.adminUrl`'s. Only an App that reads it
  goes through tunnel: any other goes to its real backend, unless a person sets the iPhone's Wi-Fi
  proxy, with the iPhone on this Mac's network: `doctor`'s `proxy` line has the address and the
  port, turtle's `docs/ca.md` the steps, and they set it to Off once done, as the iPhone has no
  internet there with tunnel stopped. `net: tunnel has had no request yet` in a command's output,
  or in a run's, is this, or an App that made none: where a check rests on the network, ask the
  person to look at the proxy before you put a failure down to the App. The iPhone has to trust
  tunnel's CA, which a person installs (`docs/ca.md`). An App already open at `session open --attach`, or started by a link, has no such address.
- **Snapshots**: saving waits 11 s first, as iOS writes what the App saved only some seconds after.
  Putting one back needs `appPath` in the project, the App's `.app` on this Mac, and is `USAGE`
  without it: turtle installs that build over the App there, so **the iPhone has that build from
  then on**, and never uninstalls. It takes 2.6 to 4.9 s for an App of 16 MB, and the permissions
  stay. The keychain is neither saved nor checked: an App that keeps its sign-in there is not signed
  in by a snapshot.
- **Settings**: `timeZone` and `timeFormat` are the App's own and take effect at its next launch.
  `timeFormat` needs the project's `locale`, else `USAGE`: the App then reads a locale id with
  `@hours=…` in it, and sends that one if it sends its locale to a server. A request body that
  differs from the md's by that alone is turtle's doing, and no bug.
- **Permissions**: `app.grantPermissions()` is `USAGE`. The App's alert is an interrupt's
  (Interrupts), and is in the iPhone's language, not the project's.
- **Wireless data**: on an iPhone sold in mainland China, iOS asks whether the App may use wireless
  data (WLAN and cellular, WLAN only, or not) the first time it goes online after a fresh install.
  Till it is answered on the phone, every case stops at that alert, which a failure's triage names
  as one nothing handled. An install over the App, as putting a snapshot back with `appPath` does,
  keeps the answer. Add no interrupt for it: granting a permission is the person's, so ask them to
  answer it on the phone.
- **Logs**: the iPhone keeps none to read later, so turtle listens from the session's or the run's
  start: `logs` has nothing from before. Where the App's process is gone, the failure says so, with
  the id of its crash report, or that there is none, or, where the case's time was up, that turtle
  did not wait for one: then look for it with `npx mobilecli device crashes list --device <udid>`.
  With the cable out, the log ends with a line that the iPhone did not answer, and `session close`
  says so: whether the App died is not known.
- **The cable out and back**: iOS may then ask on the iPhone for its passcode before XCTest can
  drive it again, and the first commands wait till it is entered: where one hangs after the cable
  was out, ask the person to look at the phone.
- **AutoFill** may show its owner's phone number, or other details of theirs, over a field. Where it
  was seen the tree had none of it, but a screenshot has, and so have a run's report and what
  `expect.ai` and `agent.act` give the model. Where a case types into such a field, have the person
  use a test phone or turn AutoFill off in Settings, and do not quote what it shows.
- **Links**: `app.deeplink()` and `act deeplink` have not been tried on an iPhone. Say so in what you
  report where a check rests on one.

  Prefer the testID of what the user sees, and where such a text could decide a check, say so in
  your report.

## Testing an App

When the person asks you to test the App against a requirement, its documents or a list of its
items, or against test cases of their own, take it from wherever its files have got to, through to
a run and a summary. The cases of that requirement, or the person's, are the batch. Translating one
md, or verifying one intent, has a section of its own.

**The files decide where to start, not the words.** Each stage leaves files behind:

| Stage | What it leaves | How |
| --- | --- | --- |
| 1 the requirement | `intents/<requirement>/coverage.md` and its intents | Writing intents |
| 2 the cases | `cases/<id>.md`, each naming its behaviors in `intent:` | Writing a case md |
| 3 translating | `tests/<id>.test.ts` and its lock | Translating a case |
| 4 the run | `runs/<time>/` | `npx turtle run --tags <requirement>` |
| 5 the summary | `runs/<time>/summary.md` | below |

Stages 1 and 2 need no device, and a device that is not ready holds neither of them up. Start at
the first row below that holds, and do nothing again whose files are there: drafted twice, intents
and cases come out otherwise each time, and a ts that changes with them tests no regression. The
same table picks up work that stopped half way. A batch of a person's own test cases has no
requirement, and the first two rows do not hold for it.

| What the files show | Start at |
| --- | --- |
| No `intents/<requirement>/` | 1 |
| A document the person gives is newer than the version `sources` names | 1, a change as step 9 of Writing intents says, not a new start |
| A behavior that no case's `intent:` names and no row under `## 没有用例的行为` lists, or a test case of the person's that no md's `source` names | 2, for those alone |
| An md of the batch whose `reviewed:` is empty; one with no such line, a person's own, needs no review | checkpoint 2 |
| `sync --check` says a case of the batch is `draft`, `unlocked`, `stale` or `invalid` | 3, for those cases alone |
| Every case of the batch is `synced` | 4 |

**Two checkpoints**, where you stop and hand over what you have:

1. **The intents are written**: what Writing intents hands over, the coverage, the drafts and the
   questions; and the two ways on, for the person to choose: drafting the cases, which comes next
   unless they say otherwise, or a verdict on this build and no cases, where you verify the
   intents instead (Verifying an intent).
2. **The cases are drafted**: each md and what it comes from; the questions the mds leave; the
   order you will translate them in, and the start each needs, a snapshot and a scenario, and
   whether it is there; the behaviors without a case, and why. The person reviews the mds, and an
   md they approve takes their name and the date in its `reviewed:`. Open no session before it.

A checkpoint is not the roles' sign-off of the intents, which can take days: go on from drafts.
The intents keep `status: draft`, a behavior that waits on a question gets no case, and the
summary says first that it rests on drafts, with how many questions are open. Where the person
said not to stop, print what you would hand over at each checkpoint and go on: the mds keep an
empty `reviewed:`, and the summary lists them. From stage 3 on, whatever they said, stop when the
environment fails: `doctor` says blocked for a project the batch runs on, a session will not open,
or a case fails for the environment (Triage), and again on a second try. Every case after it would
fail the same way. A project that is blocked and that the batch does not run on, an emulator the
person is not using say, stops nothing: name the project in `session open` and `run`.

**One case at a time**, the intent's `priority` first, then by id: translate it (Translating a
case), and report its result before you go on. Each comes to one of four:

| Result | What it is | What you do |
| --- | --- | --- |
| `通过`, passed | its run passed | `sync --accept` |
| `不符合`, fails, or `待定`, undecided | the App does not do what the md says; or the md and the screen disagree, for the author to decide | the assertions as the md says them, and no lock; note the step it stops at, and go on to the next case |
| `没测成`, not tested | its start cannot be made, a control it needs has no testID, or a question it waits on is open | no failure: say what is missing |
| `环境`, environment | the device, the tunnel or its recordings | stop, as above |

A failure of the ts's own, a locator say, is none of these: fix it and run again. Whatever the
result, close the case's session before the next one opens: `session close` puts the tunnel's rules
back.

**The run.** With every case translated, `npx turtle run --tags <requirement>` runs them all in
one go, each from its own start with no session around it: that run is the one the summary
reports. Write `summary.md` beside its `trace.md`, as a review is written (Reviewing a run). An
item of the requirement passes when every behavior that covers it has a case that passed;
otherwise it takes the worst of them, and the note names each.

```md
# <需求>：<App 版本 (build)>，<日期>

依据：intents/<需求>/coverage.md，意图是草稿，待确认 2 个
run：runs/<time>/trace.md

## 按需求条目
| # | 条目 | 结果 | 用例 | 说明 |
| --- | --- | --- | --- | --- |
| 1 | 满 100 元能用满减券 | 通过 | APP-X-001, APP-X-003 | |
| 4 | 一单最多用 2 张券 | 不符合 | APP-X-002 第 3 步 | md 说"…"，屏幕显示"…" |
| 3 | 券用不了时的提示 | 没测成 | — | 待确认 Q1 |
| 2 | 优惠券的样式 | 不覆盖 | — | 纯视觉，由设计走查验 |

## 要人看的
- 没审过的 md：…
- 审过以后改了动作的 md：APP-X-003 第 2 步，"…" 改成 "…"
- 写了、没跑过的步骤：APP-X-002 第 4 到 6 步
- 你写的场景：…
- 要 testID 的控件、登记表不认识的弹窗：…
```

A batch of a person's test cases has no items: its table goes by case,
`| 用例 | 原用例 | 结果 | 说明 |`, and its tag is the name the person gave it.

**Testing or verifying** is not in the words either, as "测" and "验收" can mean the same: it is in
what the person has, and whether runnable cases are to be left behind.

| The person has | You |
| --- | --- |
| no requirement, only "see whether anything is wrong" | explore: a session and its findings (Verifying an intent) |
| test cases | the stages above, a developer who accepts a feature included |
| a requirement whose behaviors have cases | run them, stage 4 |
| a requirement with no cases yet | the stages above; verify its intents in their place only where the person wants a verdict on this build and no cases |

## Translating a case

1. **Lint the md**: `npx turtle lint cases/<id>.md`. An error (`LINT_FAILED`, exit 5) is the
   author's to fix: stop and report it. A warning says what will be hard to translate; go on.
2. **Read the md**: its preconditions, each step's action and expectation, its `network:` scenario
   and its `## 网络期望` / `## Network expectations` section (see Assertions, Network). Note the
   start state the preconditions describe: `npx turtle snapshot list` lists the saved App data
   there is, such as `logged-in`.
3. **Open a session on the case**: `npx turtle session open --case <id> --snapshot logged-in`.
   With `network:` in the md, it applies that scenario on the device's tunnel before
   the App starts, and prints `network: <the file>`; you never apply or remove tunnel rules
   yourself. It puts the App data back and cold-starts the App, and prints the session id. The App
   takes 15–20 s to start: an empty outline or a splash screen means observe again.
4. **Walk the steps on the device**, one step at a time:
   - `npx turtle observe`: the screen as an outline, each element with a ref such as `e12`.
   - `npx turtle act tap e12`: do the step's action. It prints the line of code that does the same
     in a case: copy it.
   - `npx turtle observe` again: refs only last until the next observe, and the action changed the
     screen.
   - `npx turtle settings timeZone=Asia/Tokyo`: a step that changes a device setting. It prints
     `await device.settings({ timeZone: 'Asia/Tokyo' })`: copy it. The App is left as it is: where the
     step starts it again, `npx turtle act launch` comes after.
   - `npx turtle expect text e4 "Settings"`: check each thing the step's expectation names. It
     prints the assertion as a line of code: copy it.
   - `npx turtle expect json POST:api.example.com/path '{"field":"value"}'`: check a network
     expectation of the md, with the key the scenario file writes. It reads the requests sent since
     the session opened and prints the line of code: copy it. In the case it reads those of the
     step, so a count, `expect requests`, can differ: check counts by running the case.
   - `npx turtle expect item POST:track.example.com/batch '{"event":"coupon_applied"}' --timeout 60000`:
     an event an analytics SDK uploads in batches, in any of the requests since the session opened
     (Assertions, Network): copy the line, its timeout with it.
5. **Write `tests/<id>.test.ts`** from the copied lines, as below.
6. **Run it**: `npx turtle run --case <id> --stop-at-failure -s <session>`. When a step fails, the
   App stays on the screen where it failed: `npx turtle observe` shows what the step saw, and
   `runs/<time>/trace.md` says what turtle made of it (see Triage). Fix the ts and run again.
   `--to-step <n>` runs steps 1 to n only, to check the first steps while you work on the rest.
7. **Accept and finish**: once the run passes, `npx turtle sync --accept <id>` writes the lock
   line, then `npx turtle session close -s <session>` closes the session and puts the tunnel's
   rules back as they were. Give the testIDs the ts uses their names in `names.json` (Commands).
   Then report, in the form below.

A session at work:

```
$ npx turtle session open --case SHOP-CART-001 --snapshot logged-in
session 3fa9c1: android-emu on Pixel_8_API_35 (emulator-5554)
app: com.example.shop 2.4.0 (240), installed 2026-11-16 09:12:03
device time: America/Los_Angeles, 12-hour, its clock in step with this machine's
$ npx turtle observe
e1 framelayout id=content (0,0,1080,2400)
  e2 textview "Home" id=title (42,97,272,79)
  …
    e9 viewgroup id=tab_cart clickable (432,2200,216,128)
      e10 textview "Cart" id=tab_label (484,2295,113,33)
hash: 6e4f97890361
#2
$ npx turtle act tap e9
await screen.getByTestId('tab_cart').tap()
#3
$ npx turtle observe
e1 framelayout id=content (0,0,1080,2400)
  e2 textview "Cart" id=title (42,97,272,79)
  e3 textview "Your cart is empty" id=empty_message (42,600,996,53)
  …
hash: 0c2b6d1f5a3e
#4
$ npx turtle expect text e2 Cart
await expect(screen.getByTestId('title')).toHaveText('Cart')
#5
```

With a tunnel, `session open` also prints `tunnel:`, where the device's tunnel answers, and
`network:`, the scenario applied. `#n` is the call's number (see Commands): `session open` is the
session's first call and prints none, so the next one is `#2`.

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
- **Gestures**, where the md's action is more than a tap of the element's centre:
  - `tap({ position: { x: 0.1, y: 0.5 } })` taps a place of the element's own, shares of its width
    and height, the same place on any screen: a card whose centre a button covers.
  - `tap({ times: 2 })` taps it that many times at the one place, the element found once: a double
    tap. Each tap is sent 100 ms after the one before, without waiting for it; `interval` sets
    that time, in ms, for taps the md spaces out, and goes with `times` alone. On iOS there is
    `times: 2`, with no `interval`, and nothing above it (On an iOS simulator).
  - `swipe('left', { distance: 0.8, duration: 150 })` on an element swipes 0.8 of its size the way it
    goes, the stroke centred on it, in 150 ms, the shorter the more of a fling: a carousel that turns
    only when dragged most of its width. On `screen`, `distance` is in points, as Mobilewright has
    it.
  - `app.launch({ resume: true })` brings the App back to the front as it was, not stopped first:
    a step that comes back to the App from another one or the home screen.
  - `longPress()` presses the element and holds, and `clear()` empties a field. No session command
    does either, so none prints its line: write it on the locator the session suggests for the
    element, and check it by running the case to its step.
- **One `step` per md step**, numbered as the md numbers them, in order. A step without an
  expectation still has its action, and no assertion.
- The case takes the fixtures it uses: `app`, `screen`, `step`, `interrupts` when it needs it
  (see Interrupts), and `net` when it asserts on the md's network expectations or makes an
  endpoint fail: the md's `network:` scenario applies without it (see Assertions, Network).
  `device.info()` names the device, and `device.settings()` changes its settings in a step that says
  so. `agent` is for a step with no locator to act with (see AI steps below).
- **The whole API a case can use is typed in the package**: `node_modules/turtle-use/dist/engine/types.d.ts`
  (screen, locators, app), `dist/expect.d.ts` (the matchers), `dist/net.d.ts` (`net`) and
  `dist/test.d.ts` (`test.case` and the fixtures). A case gets turtle's façade, not Mobilewright's
  or Playwright's objects: their types do not describe it.
- **Preconditions turtle cannot set up** (what the account holds, say) come with the snapshot and
  the scenario. Look at them in the session; when one does not hold, report it under `environment
  and preconditions` rather than working around it.

**AI steps**, for what code cannot reach, and nothing else:

- **An expectation tier 0 cannot assert**, what an image or a web view shows: write
  `await expect.ai()` in its step, with no question: the question is the md's expectation, word for
  word. Assert what the matchers can in the same step as well: `expect.ai()` is never a step's only
  assertion, and `sync --check` warns of one that is. In the session,
  `npx turtle expect --ai "<the md's expectation>"` asks the judge about the screen now and prints
  the line. A verdict that does not hold fails the case with `AI_ASSERTION_FAILED`; a case it held
  in passes as `passed-by-ai`.
- **An action with no locator**, an element observe lists as `- … [needs a testID]`: write
  `await agent.act('<the md's action, as a goal>')`, then, in the same step, a tier 0 check of what
  it did: a state, or the request it sent. `sync --check` warns of one without. Where nothing in the
  step can be checked, check its effect where it shows, in the next step's request say, and say so
  in your report. Report the element under `needs a testID` all the same.
- **Never to cover the md and the screen disagreeing**: assert what the md says and go on, as below.
- **The first run is slow**: an `agent.act` the cache does not have runs live, tens of seconds, and
  each `expect.ai` asks the judge on every run, 10 to 40 s. Once its step passes, a live
  `agent.act` settles in `act-cache/<id>.json`, each project's apart, which the next run replays in
  under a second: commit it with the ts. It keeps what the executor typed, as a ts keeps what it fills in, though
  the evidence does not: never give `agent.act` a goal with a password or a token in it. Both need `judge` and `executor` in `turtle.config.ts`, which
  `turtle init --claude` or `--codex` writes.

**When the md and the screen disagree, the md stands.** The md says one text and the screen shows
another; the md names an element, a page or a state the screen does not have; or an expectation
would hold on any screen, such as a bottom tab label that is always there. Do not edit the md, and
do not write the assertion the screen would pass. Write the assertion as the md states it, then
go on to the steps after it while their actions can still be done, and write them as any other:
once the App or the md is fixed, the case runs as it is, with no second walk. Stop at the first
step whose action cannot be done, its element not on the screen say. The run fails at the first
assertion that does not hold, and the steps after it are written but never run: report them.
Report each disagreement: the step, the md's words, what the screen shows, and what the author has
to decide: whether the md is wrong, or the App. An action of an md you drafted that it lists as a
guess under `## 待确认` is another matter: see Writing a case md.

**A case on Android and iOS has one ts**, `tests/<id>.test.ts`, which every project runs, given
that the App has the same testIDs on both. When a case already has a ts and you are to translate it
for a project of the other platform:

1. **Run the ts as it is on that project first**: `npx turtle run --case <id> --project <p>
   --stop-at-failure`. When it passes, you are done: write no ts, and the lock stays.
2. **When it fails, find why at the step that failed** (`npx turtle observe`, `trace.md`):
   - the md describes what one platform does, "press BACK" for "go back" say: the md's to fix,
     report it, as the md and the screen disagreeing;
   - an element has the testID on one platform and not on the other: the App's to fix, report it
     under `needs a testID`;
   - the platform does it another way, a control or a system dialog of its own: translate the md
     for that project in a session on it (`session open --case <id> --project <p>`) into
     `tests/<id>.<p>.test.ts`, beside the shared ts. That project runs it in place of the shared
     one, no other project loads it, and `sync --accept <id>` locks each ts of the case. A dialog
     that turns up anywhere on one platform belongs in the registry instead, with its `platform`
     (Interrupts).

**Report at the end**, whether or not the run passed, in this form. Fill in every line, with `none`
where there is nothing to report; when there are several, give each a line of its own under it.

```
ts: tests/<id>.test.ts
last run: <the command>: passed | failed at step <n>: <the error>
steps written, not run: none | <n> to <m>: after step <k>, where the run failed
lock: written by sync --accept | not written: <why>
environment and preconditions: none | <the App's own error on the screen, or a precondition that does not hold>
md and screen disagree: none | step <n>: the md says "<its words>", the screen shows "<what it shows>"
not checked, or in part: none | step <n>: "<the md's words>": <what the ts leaves out, and why>
AI steps: none | step <n>: expect.ai: "<question>" | agent.act: "<goal>", checked by <what>
needs a testID: none | step <n>: <the element>: picked with nth() | out of reach | by agent.act
dialogs the registry does not know: none | <the dialog's text>: <the testID or text that finds it>
```

What the ts cannot assert, a colour or an image say, is an `expect.ai()`, or goes under
`not checked` where the project has no judge: looking at a screenshot while you translate checks
nothing when the case runs.

## Locators

Every ref in an outline carries a locator: `act` and `expect` print it inside the line of code, and
`observe --json` lists them under `refs`, each with its `code`. **Use the locator the session
suggests.** turtle picks it from the whole screen in this order: the element's testID (its Android
resource id, its iOS accessibilityIdentifier), chained from an ancestor's testID when the bare one
repeats, and before the bare one where that ancestor is one of several alike, a tab bar's tabs; a
field's hint (`getByPlaceholder`); its role and name, or the role alone of a slider or a progress
bar without a name; its text, then its text under an ancestor's testID. The first of these that
matches the element alone is the suggestion; when none does, see `ambiguous` below.

```ts
screen.getByTestId('save_button')                 // a resource id, without the package: prefix;
                                                  // on iOS, the accessibilityIdentifier
screen.getByTestId('row_email').getByTestId('value')   // chained: within the first one
screen.getByRole('button', { name: 'Save' })      // roles: button, textfield, text, image, switch,
                                                  // checkbox, radio, tab, link, header, list, listitem, …
screen.getByText('Save', { exact: true })         // the whole text; a RegExp works too
screen.getByLabel('Close')                        // the content description; on iOS, the label
screen.getByPlaceholder('Search')                 // a field, by its hint
locator.first()  locator.last()  locator.nth(i)   // by position among the matches
locator.filter({ hasText: 'Email' })  locator.filter({ has: other })  a.or(b)
```

`getByText`, `getByLabel` and `getByPlaceholder` match the whole string, exactly; with
`{ exact: false }` they match a part of it, ignoring case.

`getByText` and `getByLabel` take the innermost of the elements they match: an element that holds
another match is left out, and a tap of the text lands in its row all the same. Two matches
neither of which holds the other are both counted.

**On iOS** the tree is XCUITest's, and reads otherwise than Android's:

- **A row and its text often have the same name**: a row is a Button labelled as the StaticText
  inside it, Me's menu's rows in Pond say. `getByText` finds the StaticText alone, as above, but a
  locator of your own that reads a name, a role's say, can match both: prefer `getByTestId`, the
  accessibilityIdentifier, wherever the element has one. iOS has no text apart from the label:
  `getByText` matches the label.
- **The tree has no clickable and no visible flags.** turtle marks `clickable` by the element's
  type, the types that take a tap of their own, enabled: Button, Cell, Link, Switch, Toggle,
  Slider, TextField, SecureTextField, SearchField, TextView, Tab, Key and the like. A view the App
  makes tappable with a gesture, an Other or a StaticText, is not `clickable`, as an Android view
  that sets no clickable; it still has a ref by its text or testID, and a tap on it works.
  `hidden` is turtle's too: a node wholly off the screen, or outside the list it is in (Lists).
- **A text field has no child.** What labels it is its own label, `label=` in the outline, where
  Android's Compose keeps it in a child: find it by its testID. What was typed in it is its
  `value=`, which `toHaveText` and `toHaveValue` both read, as on Android.
- **A tap is covered** under the status bar, a navigation bar, a tab bar or a toolbar, as it is
  under the keyboard: `covered: …` names it, and the tap is not sent. An action waits till its
  timeout for its element to come out, as Playwright's does, before it fails so.
- **A fill checks that its field took the focus** before it types, and returns once the keyboard
  is back, which typing on an iPhone puts away for about 2 s.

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
find it by, and no slider's or progress bar's role: it has no ref, and nothing can act on it. Never reach for coordinates: no `adb shell
input`, no taps at a point. When a clickable container has no ref but a child with text has one,
tap the child; the tap lands on the container. Otherwise stop and report the element as needing a
testID. A place on an element is no coordinate: `tap({ position })` (Translating a case, Gestures)
holds on any screen.

**Lists:** an element below the fold is not in the tree at all, or on iOS may be there, hidden. In a
session, swipe the list with `npx turtle act swipe <list ref> up` and observe until the element
shows. In the ts, write `await screen.getByText('…', { exact: true }).scrollIntoView()`, which
swipes until the element is on screen, rather than a fixed number of swipes. `swipe('up')` moves the
finger up, which scrolls a list down.

- `scrollIntoView()` swipes the whole screen from its centre, half a screen at a time, up to 10
  times, until the element's box lies inside the screen. While the element is not in the tree it
  swipes up, towards what is below: for one above, `scrollIntoView({ direction: 'down' })`. A list that does not sit under the centre
  of the screen does not move that way: swipe the list itself, `list.swipe('up')`, which starts
  from the list's centre, and say so in your report.
- On iOS, the tree has the rows near the screen with their places, past its edge too, and a row
  outside the frame of the list it is in, under a bar the App draws beside the list, is hidden,
  as it is off the screen. For one in a list, `scrollIntoView()` swipes that list from within it,
  as far as the element lies outside, until its middle, where a tap lands, lies inside the list's
  frame.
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
| the button can be tapped, the field has the cursor | `toBeEnabled()`, `toBeFocused()` |
| the slider is at "X": a value, where the element has a text or a label as well | `await expect(el).toHaveValue('X')` |
| it does not contain "X" | `await expect(el).not.toContainText('X')` |
| X is above Y, left of it, inside it | `await expect(x).toBeAbove(y)`, `toBeLeftOf(y)`, `toBeInside(y)` |
| the button is at least 48 dp (pt on iOS) | `await expect(button).toHaveSize({ minWidth: 48, minHeight: 48 })` |
| the list shows A, B, C, in this order, none twice | `await expect(list).toHaveTexts(['A', 'B', 'C'], { item: list.getByTestId('name') })` |

- **Nothing else.** No assertion of your own choosing, however true it is on the screen today.
- A matcher that reads an element needs one to read: `.not.toContainText('X')` on a locator that
  matches nothing fails, as it does in Playwright. "X is not there" is `toBeHidden()`.
- `toBeVisible()` holds for an element the platform reports as visible, one partly cut off by the
  edge of the screen or of its list included. On Android, `toBeVisible()` and `toBeHidden()` go by
  whether the device shows the view, which the outline does not always know: a view faded out to
  nothing is in the outline without `hidden`, and hidden to these two. Go by the matcher. On
  iOS, a node is hidden when it lies wholly off the screen or outside the list it is in; a text
  the App hides from accessibility may still be in the tree, visible (On an iOS simulator).
- `toHaveCount(n)` counts every match in the tree, the hidden ones with the visible.
- **A weak assertion is no assertion.** Ask of each one whether it would also pass on the wrong
  screen: "the title is X" is `toHaveText('X')` on the title, not `toBeVisible()` on whatever says
  X. When the md gives nothing that tells this screen from another, report it.
- **Text:** `toHaveText` compares the whole text, else the label, else the value (a text field's
  is what was typed in it, never its label), with runs of whitespace as one space. When the md quotes a text that is part of a longer one, use
  `toContainText` with the md's words. Never copy a string off the screen in place of the md's.
- **Language:** a case holds in one UI language, the `locale` of its project in
  `turtle.config.ts`. The md quotes the App's text in that language, and the ts asserts it as the
  md quotes it: never translate the md's text, and never switch the device's language. An Android
  device in another language is `DEVICE_NOT_READY`: `doctor` says so, and `run` and `session open`
  stop before anything starts. On an iOS simulator turtle launches the App alone in that language,
  by its launch arguments, each launch: the simulator keeps its own, which its system's alerts are
  in. Where the md states a number, a count or a state, its assertion holds in
  any language, `toHaveText('7')` on the badge, `toHaveCount(3)`, `toBeChecked()`; every text the
  md quotes is asserted all the same.
- **An element with no text of its own**, a row or a card, reads the texts of the elements in it,
  in order, joined by a space: `toContainText('X')` on a row holds when X is anywhere in the row,
  on screen or not, and `.not.toContainText('X')` fails then; a text field reads only what was
  typed into it.
- **Layout**: `toBeAbove`, `toBeBelow`, `toBeLeftOf`, `toBeRightOf` and `toBeInside` take another
  locator and compare the two elements' bounds, read at the one moment, 1 px either way allowed:
  "above" is its bottom no lower than the other's top. A failure gives both bounds.
  `toHaveSize({ minWidth, minHeight })` is in dp, by the device's density, on Android, and in pt on
  iOS: one size in a case holds on both. What only the eye can say, faces that overlap, a colour,
  is `expect.ai`.
- **Timeouts, not sleeps.** A matcher reads the screen every 100 ms until it holds, for 5 s by
  default; an action waits up to 5 s for its element to be visible, enabled and still. When the App
  needs longer, pass `{ timeout }`. After `app.launch()` a cold start takes 15–20 s: give the first
  thing after it 45 s, `{ timeout: 45_000 }` on the first `expect`, or on the first action when an
  action comes first.
- **A whole list**: `toHaveTexts(texts, { item })` reads the list from where it is to its end and
  compares the texts of its items, in order, with `texts`: `item` locates an item's text, the same
  id in every item. It drags the list a screen at a time, a second a swipe, and counts once what
  two screens show both, matched by their texts; a swipe that moves nothing, and one more a second
  later, for a next page that loads, is the end. The order is where the texts are on the screen,
  top to bottom, and left first where two are level, as in a grid. One pass, with no timeout, up
  to 30 swipes: start it with the list at its top, an `expect(…).toBeVisible()` on the list before
  it. A screen that shows no item, the first one too, as where an item's text is below the fold or
  an item is taller than the list, it reads past. A failure says where the texts first differ,
  an item missing or one more, and an item seen more often than `texts` has it, with both places.
  A list whose items repeat their texts, a status that every row shows say, cannot be read so:
  give `item` the text each item has its own, a name. "In order, none twice" is this, never a
  loop of your own that scrolls and collects.
- `expect.soft(…)` records a failure and lets the case go on. `expect(value)` on a plain value has
  Playwright's matchers, `toBe`, `toEqual`, `toMatch`.
- `expect.ai(question?, { scope? })` asks the judge `turtle.config.ts` names about the screen once
  it settles: `scope`, a locator, narrows it to that part. See AI steps, under Translating a case.

**Network.** An md's `network:` names a scenario file, the tunnel rules the case runs under, and its
`## 网络期望` / `## Network expectations` section names the requests the App must send. Both go
through the `net` fixture, which a session and a run set up alike: `session open --case <id>` and
`turtle run` apply the scenario, and put the rules back afterwards. `net` is an auto fixture: they
apply the md's scenario whether or not the case takes `net`, and a case takes it only to assert on
requests or to make an endpoint fail with `net.fault`. `net` is typed `Net | undefined`, undefined
when `turtle.config.ts` names no tunnel, so a case that uses it writes `net!`, as the lines a
session prints do:

```ts
import { expect, test } from 'turtle-use'

test.case('SHOP-CART-002', async ({ app, screen, step, net }) => {
  const ITEM = 'PUT:shop.example.com/cart/items/*'

  await step(2, async () => {
    await screen.getByRole('button', { name: 'Add to cart' }).tap()
    await expect(screen.getByTestId('cart_count')).toHaveText('1')
    await expect(net!.request(ITEM)).toHaveStatus(200)
    await expect(net!.request(ITEM)).toHaveJson({ action: 'add', quantity: 1 })
  })
})
```

| The md says | Assertion |
|---|---|
| the request is sent, answered with 200 | `await expect(net!.request(KEY)).toHaveStatus(200)` |
| its body has `action` equal to 2 | `await expect(net!.request(KEY)).toHaveJson({ action: 2 })` |
| a field deeper in the body | `toHaveJson({ data: { settings: { enabled: false } } })` |
| its query has `tab` equal to "all" | `await expect(net!.request(KEY)).toHaveQuery({ tab: 'all' })` |
| it carries a header | `await expect(net!.request(KEY)).toHaveHeader('x-app-version', '1.2.3')` |
| exactly one such request | `await expect(net!.requests({ key: KEY })).toHaveLength(1)` |
| at most 3 such requests | `await expect(net!.requests({ key: KEY })).toHaveCount({ max: 3 })` |
| its query has no `cursor` at all | `await expect(net!.request(KEY)).toHaveQuery({ cursor: null })` |
| no request with `tab=all` and no `cursor` | `await expect(net!.requests({ key: KEY, query: { tab: 'all', cursor: null } })).toHaveLength(0)` |
| an event the SDK uploads, `coupon_applied` with `screen` equal to "cart" | `await expect(net!.requests({ key: KEY })).toHaveItem({ event: 'coupon_applied', properties: { screen: 'cart' } }, { timeout: 60_000 })` |

- **A key is a rule key**, `METHOD:host/path`, as the scenario file writes it. `*` stands for any
  part of the host or of the path, and a key without a host, `PUT:/cart/items/*`, matches every
  host's.
- **`net.request(key)` is the newest request the key matches since the step began**, read again
  each time the matcher looks, so the matcher waits for the request as a screen matcher waits for
  the screen. A request the App sent in an earlier step is not it. When one step hits the same
  endpoint twice, two taps on + send `PUT /cart/items/{id}` with `quantity: 2` and then one with
  `quantity: 3`, the second is the one `request()` checks; the one wanted by its content is
  `net.requests({ key: KEY, body: { quantity: 2 } })`, with `toHaveLength(1)`. `net.request(seq)`
  names one by its number. The step is the one `net.request()` or `net.requests()` is called in:
  call it in the step that checks it, not once before the steps as a locator may be, where it
  would read from the start of the case.
- **`net.requests(filter)`** counts the requests since the step began that match `{ key, host,
  body, query, unmatched }`; `{ since: net.since }` counts from the start of the case.
- `toHaveJson` compares the fields it names, at any depth: an object's in part, an array's elements
  one by one, all of them. Where it names an object or an array and the request has a string, the
  string's JSON is compared: `{ properties: { screen: 'cart' } }` holds on a `properties` of
  `'{"screen":"cart","coupons":1}'`; `net.requests({ body })` and `toHaveItem` compare so too.
  `toHaveQuery` compares values as text, and the rest of the query is
  free; `null` is a parameter that is not there at all, where an empty one is there, and
  `net.requests({ query })` takes it so too. `toHaveHeader` takes the name in any case, and a string or a RegExp. `.not` still needs a
  request: with none, `.not.toHaveStatus(500)` fails too.
- **The assertion goes in the step whose action sends the request.** A line of `## 网络期望` that
  names no step belongs to the step whose action triggers it. A failing network matcher prints what
  it read: `got {"action":3}`, or `nothing matched` when no such request came since the step began.
- **Events an SDK uploads in batches.** An analytics SDK keeps the events and sends them together,
  an array in one `POST`, when it has enough, after a time, or when the App goes to the background:
  the event may be in any of the requests, not the newest. `toHaveItem(item)` on `net.requests({
  key })` holds when one item in any of those requests has the fields `item` names, compared as
  `toHaveJson` compares: an item is an element of the body, where it is an array, or of the arrays
  in its fields. The event's name and properties come from the md, never from what was uploaded.
  - It goes in the step whose action makes the event, with a `{ timeout }` long enough for the SDK
    to upload. In the session, after the action, `npx turtle expect item <key> '<JSON>' --timeout
    60000`, and copy the line it prints, the timeout with it. No sleep, and no loop of your own
    over the requests.
  - When the App uploads only after a later action, going to the background say, the md has that
    step: the assertion goes there, over the whole case, `net.requests({ key, since: net.since })`.
    With no such step and no upload in time, it is the test build's: report it under
    `environment and preconditions`, and add no step.
  - The requests are those that reached the tunnel since the step began, whenever the event
    happened: an event an earlier step made and this one uploaded is read. When an earlier step
    makes the same event with the same properties, name a property that tells the two apart.
  - `nothing matched` is no upload in the time: check the timeout, and that `npx turtle requests`
    lists the upload as a `POST`, decrypted. `none with these fields` lists what was uploaded,
    the fields the expectation names of each item, the same ones once and the closest first:
    compare them with the md.
- **`net.wait(key, { count, timeout })`** waits for the requests in place of a sleep, one request
  and 10 s by default; fewer than `count` in time is `ASSERTION_FAILED`. **`net.fault(key, kind, opts)`** makes an endpoint go wrong
  from the ts, `'status'` with `{ status: 500, body }`, `'delay'` with `{ ms }`, `'hang'` (held an hour, or `{ ms }`, before a 504), `'close'`
  or `'garbage'`: only when the md says the endpoint fails and its scenario does not do it already.
  A fault on a key takes the place of the one before it.
- **The network comes back** ("恢复网络", "the server answers again"): **`net.unfault(key)`** puts
  the key back as it was before the case's first fault on it, the scenario's rule whole, so that it
  answers as the scenario does again; a key with no fault to undo is `USAGE`. Not a second
  `net.fault(key, 'status', { status: 200 })`, which is another fault, with another body. In the
  session, `npx turtle fault <key> clear` does the same, and prints that line.
- **`net.apply(file)`** puts the case on another scenario mid-case, the file relative to
  `turtle.config.ts` as the md's `network:` is: each rule the file names is
  then the file's, whole, with nothing left of a fault or of an earlier scenario on its key, and
  tunnel's state starts over. A key the file does not name keeps what it had.
- **Redaction.** Before a matcher reads a request, and before the evidence keeps it, turtle blanks
  the values of sensitive names, a header's, a JSON key's or a query parameter's. A name is
  sensitive by its words, in any case, a plural as its singular: `password`, `passwd`, `secret`,
  `credential` or `cookie` anywhere in it (`passwordConfirm`, `secret_key`, `cookies`); `token`,
  `auth`, `session`, `authorization`, `signature` or `api key` where it ends, an `id` aside, or
  before `key`, `code` or `hash` (`access_token`, `sessionId`, `auth_code`); or it is one the
  tunnel redacts, or one `net.redact` in turtle.config.ts names (`redact: ['code']`: a bare `code`
  is not sensitive by its words, since it is as often an error's). Any Bearer token or JWT goes wherever it is. These read `[REDACTED]`: never
  assert on them, and `toHaveJson({ token: '…' })` cannot pass. `author`, `authorId` and
  `tokens_left` are not sensitive: `auth` is only inside a word there, and `tokens` goes on to
  another. A failure's message is redacted the same way, so a `[REDACTED]` in it is turtle's, not
  the App's. The text `fill()` types is hidden in the evidence too.

## Commands

```
npx turtle agents                                   this guide
npx turtle --help                                   every command and option

npx turtle init [--claude] [--codex] [--local]     start a project here: config, registry, example md, and the Skill;
                                                    an older turtle Skill is upgraded, and a file that is there is
                                                    kept, the config too, .gitignore and AGENTS.md but for the
                                                    lines they lack; --local: all of it out of git
npx turtle init [--bundle-id id] [--device-name name | --device-id id] [--locale tag]
                                                    with these values in the config's project, from where you read them
npx turtle init --user --claude|--codex             this guide in the user's skills, for every repository
npx turtle doctor                                   whether turtle can work here, check by check: ready, degraded or blocked;
                                                    skill: the turtle Skills found and their versions. Blocked, it
                                                    fails as its first blocked check: exit 2 or 4, the table on stderr
npx turtle lint [paths]                             check the case md files and the intents, all of cases/ and intents/
                                                    without paths
npx turtle sync --check | --accept [id]             whether each ts follows its md | write the lock of that ts, or
                                                    of every case's without an id

npx turtle session open [--project p] [--device id] [--case id | --scenario file] [--intent file] [--snapshot name | --attach]
    says the App's version and when it was installed: the build the session checks; and the
    device's time zone, its 12 or 24 hours, and how far its clock is behind this machine's, what a
    time on the screen is read against. With --intent,
    the intent's network:, snapshot: and settings:, unless --scenario or --snapshot gives another
    and --attach no snapshot, and of a draft, status: draft and the questions it leaves open, its own and its coverage.md's;
    with --case, the md's network: and settings:, after the intent's where both are given.
    session close puts the rules and the settings back
npx turtle session list
npx turtle session close [-s S]
    where the session changed rules and its tunnel does not answer, TUNNEL_UNREACHABLE: the session
    stays open, to close once the tunnel is back
npx turtle session report [-s S]                    duration, calls, whether the first whole run passed; acceptance.md
                                                    for a session with an intent or findings

npx turtle observe [-s S] [--scope eN] [--screenshot [path]] [--full]   no path: into the session's screens/
npx turtle act [-s S] tap <ref | --id testID | --text text> [--at x,y] [--times n [--interval ms]]
    --at: a place of the element's own, shares of its width and height, tap({ position }); under a
    tap of the centre, covered: names the clickable child the centre is on, which took the tap.
    A tap, fill or long press whose point is under the keyboard, while a field has focus, fails as
    covered before it taps, in a case too; so does a fill or a clear whose field a clickable node
    drawn after it covers (a bar over a form's last field). Each waits till its timeout for the
    element to come out, a page scrolling it up, say, and fails so only if it has not. Scroll it
    into the open or press BACK.
    On iOS a tap under the status bar, a navigation, tab or tool bar is covered as well, and the
    keyboard goes away by a tap where nothing takes one, or press ENTER where its return key
    closes it: iOS has no BACK.
    --times: that many taps at the one place, 100 ms apart, a double tap's, each sent without
    waiting for the one before; --interval ms sets that time, tap({ times, interval }). On iOS
    --times 2 alone, a double tap: more, or --interval, is USAGE (On an iOS simulator)
npx turtle act [-s S] fill <ref | --id testID | --text text> <text>
npx turtle act [-s S] swipe [ref | --id testID | --text text] <up|down|left|right> [--distance share] [--duration ms]
    without one, the whole screen. --id or --text in place of a ref, as expect takes them: an
    element no observe has seen, the tab a screen still loading waited for, say. --distance and
    --duration take an element: a share of its size, above 0 to 1, the stroke centred on it, and ms
npx turtle act [-s S] press <BACK|HOME|ENTER|VOLUME_UP|VOLUME_DOWN>
npx turtle act [-s S] back
    BACK, and back, are Android's: on iOS they are USAGE, as screen.pressButton('BACK') is
npx turtle act [-s S] launch [--snapshot name | --resume]
    --resume: the App back to the front as it was, not stopped first, app.launch({ resume: true })
npx turtle act [-s S] deeplink <url>
    on an iOS simulator with the App stopped, act launch first: a link has iOS start the App, not
    turtle, and its requests go past tunnel
npx turtle expect [-s S] <matcher> <ref | --id testID | --text text> [expected] [--attribute name] [--timeout ms]
    matchers: visible hidden text containText value count enabled disabled checked selected
              focused attribute; text, containText, value and count take the expected value,
              attribute takes it with --attribute <name>. --id or --text in place of a ref: what
              no observe has seen, a screen still loading (visible --id <id> --timeout 30000) or
              an element gone (hidden --text "<text>"). --timeout: how long to keep reading, 5 s
              by default
npx turtle expect [-s S] <above|below|leftOf|rightOf|inside> <ref | --id testID | --text text> <ref | id=testID | text=text>
    where the first element is against the second, by their bounds, as toBeAbove(other) in a case
npx turtle expect [-s S] size <ref | --id testID | --text text> [--min-width dp] [--min-height dp]
    at least that wide or high, in dp (pt on iOS), as toHaveSize({ minWidth, minHeight })
npx turtle expect [-s S] texts <ref | --id testID | --text text> '["A","B"]' --item id=testID
    the list's items' texts to its end, in order, as toHaveTexts(['A', 'B'], { item }): one pass,
    no --timeout
npx turtle expect [-s S] <status|json|header|query|requests|item> <METHOD:host/path> <expected> [--header name] [--timeout ms]
    the requests the App sent, as a case's net matchers check them: status takes the status, json
    and query JSON, header the value with --header <name>, requests how many, item the JSON of an
    event an SDK uploads in batches, as toHaveItem, in any of the requests. A key that matches
    more than one request reads the newest, and says which seqs it matched: to check another, give
    its seq in place of the key (status 7676 200), which only this session knows
npx turtle expect [-s S] --ai <question> [--scope eN]  the judge's verdict on the screen now, or on the part of it
                                                    the ref holds, its tree and its screenshot, as expect.ai(q,
                                                    { scope }) in a case
npx turtle requests [-s S] [--key K] [--all]         the requests the App sent since the last verdict or finding,
                                                    or since the session opened: seq, the time tunnel logged it at,
                                                    request, status, rule, and unmatched for one tunnel had no rule
                                                    and no recording for, which a run would fail on
npx turtle requests [-s S] <seq> [--path a.b[0].c]   one of them with its response, redacted, saved in the session's
                                                    requests/, which the report links; --path prints that field of
                                                    the response's body, whole, where the body printed is cut short
npx turtle fault [-s S] <METHOD:host/path> <hang|garbage|close|delay|status> [--ms n] [--status n] [--body JSON]
    makes the endpoint go wrong, as net.fault() in a case: delay --ms 3000, status --status 503
npx turtle fault [-s S] <METHOD:host/path> clear     its rule back as it was, as net.unfault() in a case;
                                                    session close puts back every rule
npx turtle scenario [-s S] <file>                    the session's network on another scenario: the rules the session
                                                    changed go back, the file's are applied and tunnel's state starts
                                                    over, the same file again too; the App is left as it is
npx turtle settings [-s S] <name>=<value> …          the device's settings in the session, as device.settings()
                                                    in a case, whose line it prints: animations=off|on,
                                                    timeFormat=12h|24h, timeZone=Asia/Tokyo; session close
                                                    puts them back
npx turtle screenshot [-s S] [--scope eN] [-o path]
npx turtle verdict [-s S] <n> <holds|fails|unchecked> <reason> [--cite 12,14] [--again | --amend] [--unchecked-part text]
    behavior n of the session's intent; --cite: earlier calls, by the numbers they printed, that are its
    evidence too. A behavior with a verdict takes another only with --again, another try of it, its own
    evidence, or --amend, a correction of the last, whose evidence it takes on. --unchecked-part: the part
    of a behavior that holds or fails that could not be checked
npx turtle finding [-s S] <title> [--reason text] [--cite 12,14]   what an exploration found: --reason says it at
                                                    length, --cite names earlier calls that are its evidence too
npx turtle logs [-s S] [--grep re [--wait ms]] [--all]  the App's log since the last verdict or finding, or since the
                                                    session opened with --all, redacted and saved in the session:
                                                    what the App said that no screen shows; --grep the lines that
                                                    match, --wait, with --grep, for one logged since the call
                                                    before it ended, the action whose effect it waits for.
                                                    On iOS, what the App logs with Logger, os_log or
                                                    NSLog: print() is in no log
npx turtle note [-s S] <text> [--file path]           what came from outside the session, a curl's answer or a build
                                                    record compared, as evidence of the behavior under way. The
                                                    text loses its Bearer tokens and JWTs alone, as a sentence:
                                                    put what a tool printed in a file, which is copied into the
                                                    session and redacted as a log is
npx turtle note [-s S] <text> --behavior n | --finding k   a remark on behavior n's last verdict or on finding k,
                                                    a closed session's too
npx turtle interrupts [-s S] [off <name> | on <name>]  the registry's entries, and which are off in the session;
                                                    off turns one off for the calls after it, as interrupts.except()
                                                    in a case, and on turns it on again

npx turtle run --case <id> [--project p] [--device id] [--to-step n] [--stop-at-failure] [-s S]
npx turtle run --tags a,b | --all | --affected <file> [--project p] [--device id | --workers n] [--evidence all|failures]
    --affected: the paths an App change touched, a line each, from a file, or - for stdin, which the
    affected map of turtle.config.ts turns into tags: the cases tagged p0 and those; the paths no
    glob matches are listed. --workers n: n devices of the project at once, each with its tunnel
npx turtle triage <runDir> | --last                 classify each failure of a run again, from its evidence alone:
                                                    trace.md, run.json, pr-comment.md and junit.xml written again
npx turtle explain <runDir> | --last --case <dir>   why the case whose evidence is in <dir> (run.json's dir of it,
                                                    <id>/<project>) failed, as the judge's command reads its failed
                                                    step's evidence: explain.json in that directory, an inference
                                                    that cites the evidence; nothing without a judge, and run.json,
                                                    triage and the exit code stay as they are
npx turtle quarantine add <id> --reason "…" | rm <id> | list
                                                    quarantine.json, beside turtle.config.ts and in git: a case in it
                                                    runs as ever, and its failure counts in no exit code
npx turtle stats                                    each case's history on this machine, runs/stats.json: when it passed
                                                    last, failed in a row since, of its last runs passed, days in
                                                    quarantine; the stale ones, in quarantine or with no pass for longer
                                                    than stats.staleDays
npx turtle monitor [--idle min]                     the person's, never yours to run: a page of the runs here as they go,
                                                    in a browser on this machine; it stays up till it is interrupted
npx turtle snapshot list | save <name> [--project p] [--device id] [--force] | rm <name>
    save reads the App's data off the one device online, or the one iOS simulator booted; with
    several, --device names it, by the id run --device takes or by its adb serial; --serial, the
    older way, takes that serial alone. Each platform keeps its own snapshots, of the same name too:
    --project picks the App, and its platform, where the config tests it on both. A name that is
    saved already is USAGE: --force saves over it
npx turtle device prepare [--project p] [--device id] [--team t --prefix p]
    the person's, once a device: tunnel's CA in its Downloads to install from Settings, unless
    turtle knows the device to trust it; on an iOS simulator it installs the CA as a trusted root
    itself. It sets no proxy: a run and a session do, while they last. On a real iPhone it builds,
    signs and installs mobilecli's agent, and no CA: --team and --prefix are that signing's, kept
    in ~/.config/turtle/ios-signing.json
npx turtle device restore [--project p] [--device id]
    puts back the proxy and the settings a run or a session stopped before it put them back left,
    which doctor names, where they are still as it set them; on an iOS simulator, takes out the CA
    prepare installed and the proxy the App kept. On a real iPhone, USAGE: nothing is left there
```

- **`npx turtle`** works everywhere turtle is installed. In a project that has it in
  `node_modules`, `./node_modules/.bin/turtle …` is the same command without npm's own start-up,
  about 150 ms faster a call.
- **Each call's number**: a session call ends its output with `#n`, its line in the session's
  `transcript.jsonl`, and `data.call` with `--json`, a failure's in its error's `data`: the number
  `--cite` takes, and the report numbers its evidence by.
- **`-s S`** names the session. It can be left out while exactly one session is open, but name it
  on `run`: that is what records the run in the session's transcript. `session report` without it
  reads the one open, else the one closed last.
- **The monitor** is how a person watches the runs, in a browser: every case of the run, how many
  have passed and failed, and the step each one is at, in the md's sentence. Above a run it has
  the run's batch, the runs one selection of cases has had (`--tags qa`, `--all`, a case alone),
  numbered as they started, `Run 3`, with each case's result in each; and every case of the
  directory with its last result. Of a case it has each step with what the md expects of it, what
  the step did, a sentence an action, made by rule from its `action.log`, the requests a mock
  answered in it, from its `net.jsonl`, and the md. A run under
  `--to-step` is a trial there, `Trial`, with no number, and counts in none of it. The page is in
  English, and in Chinese once the person switches it in its bar. `turtle run` starts the
  directory's monitor where none is up, and says where on stderr:
  `turtle: the run is live at http://127.0.0.1:8878`. That line is no error. Tell the person the
  address the first time a run prints it; you read `run.json` and `trace.md`, as ever, and nothing
  of the page. Never run `npx turtle monitor` yourself: it stays up till it is interrupted, and a
  second one in a directory is `USAGE`, which says where the first is. One a run started stops by
  itself, 30 minutes after the last run and the last page. `turtle: no monitor for the run: …`
  takes nothing from the run: go on.
- **`names.json`**, beside `turtle.config.ts` and in git, is what those sentences call an element:
  `{ "tab_cart": "Cart tab", "POST:api.example.com/v1/orders": "Place order" }`, by its testID, or
  a request by its key as the ts writes it. One with no name there goes by its testID,
  `Tap tab_cart`. Once a case's run passes, add each testID and key its ts uses that has none: the
  few words a person would call it by, from the screen you saw or the md, never a guess from the
  id. The sentences are English, and Chinese on a page switched to Chinese; write the names in the
  language the team reads. It changes nothing of a run.
- **One call at a time.** A session, and a run, use the one device: never start a call before the
  last one has returned, and do not observe while a run is going.
- **`session open`** without `--snapshot` cold-starts the App on its current data; `--attach`
  starts nothing and takes the screen as it is. `--case <id>` applies the scenario the md names,
  and `session close` puts the rules back; without `--case`, a case with `network:` runs under no
  scenario in the session.
- **`doctor`** says what keeps turtle from working here, for the person who sets the device and
  the tunnel up. When a session will not open, run it once and report what it says; fix nothing of
  it yourself. Ready or degraded it exits 0. Blocked, it is a failure with the code of its first
  blocked check, `CONFIG_INVALID` (2) for the config or Node, `TUNNEL_UNREACHABLE` or
  `DEVICE_NOT_READY` (4) for the rest, the table on stderr; with `--json`, `ok` is false and
  `error.data` has `verdict` and `checks`.
- **`observe`** prints one line an element, indented by depth: ref, type, `"text"`, `label=`,
  `value=`, `placeholder=` (a field's hint, the grey text it shows while empty), `id=` (its
  testID), the states that apply (`hidden`, `disabled`, `clickable`, `checked`, `selected`,
  `focused`) and its bounds. `unchanged: …` means the screen is as the last observe saw it: its
  refs still hold, and `--full` prints the outline anyway; with `--json`, `refs` is always there,
  and the outline only when the screen changed, or with `--full`. `--scope eN` outlines that
  element's part of the screen, with refs of its own. `interrupted: <name>` means the registry
  closed a dialog during the call. `popup: …` means the tree holds a popup alone, a menu or a
  sheet: Android leaves the screen behind it out of the tree while it is up, and so does iOS for
  a sheet, an alert or a dialog. An observe right
  after an action may catch the screen half changed: when it looks incomplete, observe again.
  `empty: …` in place of the outline is a tree with nothing to list, mostly a screen on its way to
  the next: observe again. `screenshot: <path>` says where `--screenshot` saved one, and `hash:`
  is the tree's.
- **A hint** is checked with `npx turtle expect attribute <ref> "<hint>" --attribute placeholder`,
  as `toHaveAttribute('placeholder', '<hint>')`. The attributes are those the platform reported:
  on Android, `label` is the content-desc, what a screen reader reads, `identifier` the
  resource-id, `type` the class and `placeholder` the hint; on iOS, `label` is the accessibility
  label, `identifier` the accessibilityIdentifier, `type` XCUITest's type, `Button` say, `value`
  the accessibility value and `placeholder` the field's placeholder. `expect attribute` of one the
  element does not have fails with the ones it has.
- **Characters nobody sees**, such as the U+FE0F that can follow an emoji's text, show as escapes
  in outlines, failures and echoed code, `\uFE0F`. They are part of the text, so the md's words
  are part of a longer text there: `toContainText`.
- **`act` and `expect`** print the line of code, and `ambiguous: …` under it when its locator needs
  `nth()`. `expect` waits up to 5 s, as in a case. A check that passed but says less than it seems
  to says so under it, and the report marks it: `weak: …`, a text found by the very text it
  checks, which holds wherever that text is, so check it on a testID, the element's or its
  container's (`containText --id <id>`); `unseen: …`, `hidden` on a locator no call of the session
  found before, which holds for a typo as well, so check it `visible` before the action that
  should take it away. `count` takes `--id` or `--text`: a ref's locator finds its one element.
- **`run`** prints the report: one line for a case that passed, every step it calls included; for
  a failure, the step titled with the md's sentence, the error and the line of the ts, then the
  run's directory and its `trace.md`. A run starts the case over, launch and all: observe again
  after it. It also marks a case whose ts is behind its md.
- **`sync --check`** says of each case whether its ts is `synced`, `stale` (the md changed since
  the lock), `unlocked` (no lock yet), `invalid` or `draft`: a line `<id>: <state>` for each that
  is not synced, then each problem at its file and line; `--accept <id>` writes the lock of
  that one ts, `--accept` alone of every case's, the stale ones too, so name the case you
  translated; either refuses while a ts it would lock breaks the structure (two cases in one ts, a `step(n)`
  whose n is not a number, a ts that does not parse). An action outside every step is a warning,
  which fails neither: move it into its step all the same, since `--to-step` does not stop it.
  Another warning, `net key <key> is in neither the scenario nor the recordings [net-key]`, is of a
  key that no rule of the md's scenario answers and no recording of the tunnel has: it is mistyped,
  or the App's real backend answers the request. Compare it with the request as
  `npx turtle requests` prints it in a session, and correct the ts if they differ; otherwise leave
  it. It checks the keys of `net.request`, `net.wait`, `net.fault` and `net.requests({ key })`
  written as text in the call or as a `const` at the top of the file; a `const` inside the case, as
  in the example under Assertions, is not checked. With no tunnel answering, one warning says the
  recordings were not checked. It changes no exit code.
- **`--json`** prints one envelope on stdout, a failure included:
  `{ "ok": true, "data": { … }, "warnings": [] }` or
  `{ "ok": false, "error": { "code": "…", "message": "…", "hint": "…", "data": { … } } }`.
  Without it, a failure goes to stderr as `CODE: message`, then `hint:` and `data:` lines; `lint`,
  `sync` and `doctor` print their problems or their table above it, and no `data:` line.
- **Exit codes:** 0 success; 1 the case or the assertion failed; 2 the call cannot work as made;
  3 a case ran out of time (`run`); 4 the device, the tunnel or the App, which CI retries once;
  5 the md and the ts are out of step, or the md breaks a lint rule; 6 every failure of a `run` is
  the case's own, the test class of triage, which its maintainer fixes and the App's change does
  not. A case in `quarantine.json` counts in none of them: a run whose failures are all in
  quarantine is 0. `--stop-at-failure` stops at a quarantined case's failure too.
- **A run's files**: `run.json`, `trace.md`, and for a PR and for CI `pr-comment.md`, a row a case
  with the step a failure stopped in and a link to its section of `trace.md`, and `junit.xml`, a
  testcase a case, a failure in quarantine skipped. A case tagged `flaky` that failed runs again,
  `retries.flaky` times, 1 by default: its retry's evidence is in `retry-k/`, beside the first
  try's, and the reports mark it passed, or failed still, after its retries.
- **Several devices**: each Android device goes through a tunnel of its own by default, an
  instance of `net.adminUrl`'s tunnel named for the device, which that tunnel opens on ports of
  its own as a run, a session or `device prepare` first asks for it: its rules, its state and its
  request log are its own, and it signs with the same CA. A run as it starts and a session as it
  opens make it the project's tunnel again, its settings and rules, but where a session of the
  directory is open on the device, whose rules stay as that session left them: a rule set straight
  on a device's tunnel lasts till its next run or session open. `session open` prints its admin
  URL, `tunnel:`, and `doctor` a `tunnel` line for each device: what you send that device's tunnel
  by hand goes to `npx tunnel --base <url>`, and `npx tunnel record start --base <url>` records
  what that device sends, once the session is open or the run has started: making it the project's
  again turns its recording off. `npx turtle device prepare --device <id>` puts
  tunnel's CA on a device, once each device. An Android device's proxy is its own tunnel's only
  while a run or a session lasts: the run sets it as it starts and the session as it opens, an
  emulator's `10.0.2.2`, a phone's `127.0.0.1` through `adb reverse`, and the last of them to end
  puts back what was there. After that the App, still open or not, goes to its real backend: to use
  it by hand through tunnel, to sign in for a snapshot say, open a session first, and close each
  session you opened. A proxy the person set that reaches the device's own tunnel already stays as
  it is. A phone taken off its cable puts its own back by itself, within some 15 s. A run ended with
  `kill -9`, or a session you left open, leaves a device that stays connected with no network once
  the tunnel stops: `doctor`'s `proxy` line says so, the next run or session puts it back first, and
  `npx turtle device restore --device <id>` puts back what it left. `net.devices` gives a
  device a tunnel you start yourself in place of its instance, by the id `doctor`'s device line
  prints, an emulator's AVD name or a phone's serial, with its own ports and config directory and
  the recordings of the first, `tunnel serve --data-dir`; it signs with the machine's CA, so a
  device installs none for it. A `tunnel-use` before 3.3.0 opens no instances: the devices go
  through `net.adminUrl`'s, and `doctor`'s tunnel line says to upgrade. An iOS simulator has an
  instance as well, named for its udid; no proxy is set on it or on the Mac: each launch turtle
  makes sends the App's `URLSession` requests through it, by a library turtle has the App load, so
  the App needs no code for it. What goes past tunnel is a web page in the App, a background
  download and a networking library of the App's own. An App turtle did not launch, started from
  its icon or by a link, or on the screen already at `session open --attach`, goes to its real
  backend, unless its test build reads `-TurtleProxy`, which each launch hands it too (turtle's
  `docs/app-test-build.md`, section 5): where a check rests on the network, let `session open` or
  `act launch` start the App, and with the App stopped, `act launch` before `act deeplink`, as the
  link has iOS start it. `doctor`'s `proxy` line for a simulator says which it is, as far as turtle
  can tell. `npx turtle device prepare --project <its project>` installs tunnel's CA in the
  simulator's trust store, which `device restore` takes out. A real iPhone goes through
  `net.adminUrl`'s (On a real iPhone).
  `run --workers n` takes the first n devices of the project, which have to have the same App; a
  session takes the first. `doctor` checks each device against its own tunnel. A tunnel has one set of rules, one state and one request log, so two
  devices at once through one tunnel would each get the other's: turtle refuses that before
  anything starts, `CONFIG_INVALID` naming both devices and the tunnel, for a `run --workers` above
  1 whose devices share a tunnel, and for a session open or a run on a device whose tunnel a
  session of the directory open on another device goes through. The ways out are a `tunnel-use`
  of 3.3.0 or later, a tunnel of its own in `net.devices`, `--workers 1`, which runs the devices
  one after the other, or closing that session: one someone else has open, a person or another
  agent, is not yours to close, so report it.
- **One device of several**: `session open --device <id>` and `run --device <id>` take that device,
  by the id `doctor`'s device line prints, where they take the first one listed. It has to be online
  and one the project's device describes, of each project a run runs; else `DEVICE_NOT_READY`
  names the ones that are. `run --device` is one device: no `--workers` above 1. Take the one the
  person names; with none named, leave the flag out. `run -s <session>` runs on the session's
  device and project, unless it names a device, `--workers` above 1 or another project.
- **A login snapshot** saved on one emulator worked on another of the same system image and the
  same App build: log in once, save it, and every such device uses it. Not for an App that keeps
  its session encrypted by a key of the device's Keystore, EncryptedSharedPreferences or Tink say:
  that one logs in once on each device, and `session open` on a new one shows the login screen.
  What the snapshot does not hold is the device's: a runtime permission, notifications say, is
  granted once on each device. On an iOS simulator a snapshot holds the App's data container and
  its keychain items, which go back on the simulator that saved it alone: on another, turtle
  empties the App's keychain and warns, so an App that keeps its login in the keychain logs in
  once on each simulator. `app.grantPermissions(['location'])`, before `app.launch()`, grants
  permissions by short names, the same on both platforms; on iOS, by `simctl privacy`, which has
  no camera and no notifications: the App's alert for those is an interrupt's (Interrupts). Its
  type in `dist/engine/types.d.ts` lists the names.
- **The App's test build** has to let tunnel answer its HTTPS, give its controls testIDs, install on
  an emulator and be debuggable, or on iOS be a simulator's build, which needs no code for the proxy,
  or an iPhone's, signed for development: `docs/app-test-build.md`, in turtle's package and
  repository, says how, for the App's team. A control you need that has no testID is theirs to add.

## Errors

| Code | Exit | What happened | What to do |
|---|---|---|---|
| `AMBIGUOUS_LOCATOR` | 1 | A locator matched more than one visible element, for an action or a one-element matcher. `data` has the locator and how many, `count` for an action, `actual` for a matcher | Narrow it (Locators). Never add `first()` just to get past it |
| `STALE_REF` | 2 | The ref is not one of the last observe's, or with `--scope` it matches nothing now | Observe again and use the new refs |
| `ASSERTION_FAILED` | 1 | An `expect` did not hold in time, or an action found nothing to act on. `data.kind` says how: `not-found`, nothing matched the locator, or no request matched the key since the step began, in a session since it opened or since its last verdict or finding; `mismatch`, it matched but its text, state or content is not the expected one, `data.expected` against `data.actual`; a layout matcher's `actual` has both bounds, and one whose other element matched nothing says so. Under a popup alone in the tree, the hint says the screen behind it is not in the tree. `net.wait`, or `logs --grep … --wait` in a session, ran out of time. An `expect` on a plain value did not hold: Playwright's message says what it received, and there is no `data`. A failed run is a failure too, with the report above it and the code of the failure that gives its exit code, `ASSERTION_FAILED` where a case failed or ran out of time, `DEVICE_NOT_READY`, `APP_CRASHED` or another where that was it; its `data` has `runDir`, `trace`, `totals`, `failures`, `tsBehindMd`, `errors` and `exitCode` | `not-found`: observe. Is it the screen the step expects? Is a dialog in the way? Is the element below the fold, or not up yet? For a request: is the assertion in the step whose action sends it? In a session, was it sent before the last verdict or finding? `mismatch`: compare with the md. Your locator found the wrong element: fix it. The screen contradicts the md: the md stands, as in Translating a case |
| `STEP_MISMATCH` | 1 | `step(n)` with a number the md does not have | Number the steps as the md does, 1 to N |
| `SESSION_NOT_FOUND` | 2 | No session is open, several are and `-s` is missing, or the id is wrong or closed | `npx turtle session list`, then name one, or open one |
| `DEVICE_NOT_READY` | 4 | No device online, mobilecli could not list the devices (the message, and `data.error` in `run`, keep what it said), adb failed (Android), the mobilecli server did not start or found no port of localhost to start on, or the device's dump of the screen came back empty, or refused the touch mobilecli injected (`device refused MotionEvent` in `data.error`, seen now and then on a Samsung); or the App is not installed on the device (`the App <id> is not installed on device <id>`); or `app.launch()` did not see the App in front within 30 s, and the message names what was, which tells why: another App's task left in the recents, a page the App sent the person to (a browser's login, a store's forced update), or the App died. An Android device's screen is off or locked, before a run and wherever the App is launched, a case's `app.launch()`, `session open` without `--attach` and `act launch` (`data.wakefulness`, `data.locked`): turtle neither wakes nor unlocks a device. Before a run, another tool holds the device's UiAutomation (`data.others`), or the devices of a project have different builds of the App | Do not repair the device or its environment yourself: report what the message and its hint say |
| `DEVICE_NOT_READY`: an iOS simulator not ready | 4 | The project's simulator is not booted (`simulator <udid> is not booted: Shutdown`, its hint `xcrun simctl boot <udid>`), or shut down under a case (`the simulator is not booted`), or this Mac has none of that udid (`no simulator <udid> on this Mac`); or mobilecli's agent would not go on it (`mobilecli could not put its agent on simulator <udid>`, its hint the install command with `--verbose`); or the agent of a clone of it runs from its directory, and would take what is sent to it (`mobilecli's agent on simulator <clone>, a clone, runs from simulator <udid>'s directory`, `data.others` the clones; its hint the two ways to end it, the agent put on the clone again or the clone shut down); or, with a `net` in the config, the library each launch has the App load cannot be made (`the library that sends an App's requests through tunnel on a simulator cannot be made`, then what Xcode's compiler said, or that turtle may not write `~/.config/turtle`) | The simulator is the person's, and so is its clone, which another session may be using: report the message and its hint. Do not boot, shut down or erase a simulator yourself, nor put the agent on the clone, nor change which Xcode the Mac uses |
| `DEVICE_NOT_READY`: a real iPhone not ready | 4 | It is not connected (`no iPhone of project <p> is connected`) or is locked; mobilecli's agent is not on it, is another mobilecli's version or was signed till a day now past; it does not trust the agent's developer; the App is not there, or its data is out of this Mac's reach, as of a build not signed for development. Before anything starts, but for the trust, which shows as the agent starts | All of it is the person's, on the iPhone or with `npx turtle device prepare`: report the message and its hint. Do not unlock, sign or install yourself |
| `DEVICE_NOT_READY`: the device did not answer through mobilecli, or is not online | 4 | A call to the device timed out, or the connection to mobilecli failed or closed; `data.error` says which, such as `RPC call "device.dump.ui" timed out after 30000ms`. Or a call failed and adb says the device is not online now (`data.state`): a phone off its cable, an emulator that stopped; on iOS, simctl says the simulator is not booted | As its hint says: `npx turtle session close -s S`, then `session open` again, which starts a new mobilecli server. Report it if it comes back |
| `DEVICE_NOT_READY`: the device's language is not the project's | 4 | Android's: an iOS simulator is not refused for its language, as turtle launches the App in the project's, and `doctor`'s `locale` line is degraded where the simulator's own differs. The App's language, its own where it has one apart from the device's (Android 13 and on), else the device's, is not the `locale` of the project in `turtle.config.ts`, a script subtag counting only where both name one (a `zh-CN` project takes a `zh-Hans-CN` device, a `zh-Hant` one does not): `doctor`, `run` and `session open` check it before anything starts; `data` has `locale` and `deviceLocale`. A language turtle cannot read stops none of them: `doctor` shows it degraded | Change neither the device's language nor the `locale`: the hint's ways out, switching the device, running the cases written for its language, or setting `locale` in `turtle.config.ts`, are the person's. Report it under `environment and preconditions` |
| `DEVICE_NOT_READY`: another turtle's settings are on the device | 4 | A case's or an intent's `settings:`, or what a step's `device.settings()` or `npx turtle settings` changes, would be set on a device whose settings a run running now or a session still open set, which puts them back as it ends: two at once would each run in the other's, and the one ending last would leave the first one's on the device. The message names that run's pid or that session and its directory; on an iOS simulator, only a `timeFormat` is refused, a `timeZone` being the App's own | Do not close another's session or stop another's run yourself: report the message, and run again when it is done, or on another device |
| `DEVICE_NOT_READY`: another turtle holds the device's proxy | 4 | Android's. A run and a session point the device's proxy at its own tunnel while they last, and a run running now or a session still open, of a project with another tunnel, has it on that one. The message names that run's pid or that session and its directory, and the proxy as it is now | Do not close another's session or stop another's run yourself: report the message, and run again when it is done, or on another device |
| `DEVICE_NOT_READY`: mobilecli cannot write its state directory | 4 | A sandbox keeps mobilecli out of `~/.mobilecli`: the message says so in `doctor`, `run` and `session open` alike, and `data.error`, which `run` and `session open` keep, says `claim spawn lock: mkdir …: operation not permitted` | Nothing turtle does works there: stop. `npx turtle init --codex` writes the project's `.codex/config.toml`, a permission profile that lets mobilecli write `~/.mobilecli` and reach the device, which Codex reads only in a project it trusts: ask the person to run it there and trust the project, or to run you with that access |
| `TUNNEL_UNREACHABLE` | 4 | Nothing answers at the tunnel's admin URL the message names, `net.adminUrl`'s of `turtle.config.ts` or the device's own, or what answers is not tunnel's admin port; in a run, tunnel could not reach the App's backend, `502 Could not reach`. A `session close` that cannot put back the rules the session changed: the session stays open, to close once the tunnel answers | The tunnel is the person's: do not start, stop or reconfigure it. Report it under `environment and preconditions` |
| `UNMATCHED_REQUEST` | 4 | The request a network matcher read had no rule and no recording: tunnel answered it 404 | The scenario or the tunnel's recordings lack that endpoint: report the key under `environment and preconditions`; do not add a rule |
| `APP_CRASHED` | 1 | The App's process died during the step: `logs.txt` of the step's evidence has the crash, on iOS the signal it died of. Or the system's dialog that the App keeps stopping, Android's, was on the screen when the step ended. In a session: that dialog was on the screen the call read, and `data.cause` has what the call itself came to; `observe` says it on a line `app: APP_CRASHED`; the session's directory has the App's log at that call, `logs-crash-<time>.txt`, or `logs-anr-<time>.txt` for an App not responding, and the whole session's, `logs.txt`, once it is closed: `session close` says when it has a crash | The App's, never the ts's to work around: report it. That dialog never goes in the registry: an entry would close every crash to come. CI does not retry it: a crash is a failure, as an assertion's is |
| `APP_NOT_RESPONDING` | 4 | The system's dialog that the App isn't responding (its buttons `aerr_close` and `aerr_wait`) was on the screen when the step ended: the App froze, or the device is too slow for it. The process may still be alive, and `logs.txt` may say nothing. Also mobilecli's agent timing out on an action or a read (`agent timed out on port …`), the device online; on iOS, which has no such dialog, this alone: `the device's agent did not answer … in time, waiting on the App`. In a session, as for `APP_CRASHED`; a session call that reads the screen says too when the App is not in front, on a line `app: the App is not running, crashed or stopped: … is in front` or `app: the App is not in front: …`, and a check that fails says it after its own message | The App's, never the ts's to work around: report it. That dialog never goes in the registry: an entry would close every freeze to come. CI retries it once, as it does the environment |
| `INTERRUPT_LOOP` | 1 | A registered dialog came back 5 times in one step | Its `handle` does not close it: report it. If the case is about that dialog, see Interrupts |
| `USAGE` | 2 | The command line is wrong, `run --workers n` with fewer devices of the project online, or tunnel refused a scenario (one with `replace` or `config`, which a case may not apply). `pressButton('BACK')`, `act press BACK` or `act back` on iOS, which has no back button. `tap({ times })` or `act tap --times` above 2, or with an interval, on iOS, which takes a double tap and no more. A deep link the device opened nothing for (`the device opened nothing for <url>`): no App on it takes the URL. `app.launch({ snapshot })` of a snapshot only the other platform has | `npx turtle --help`; a scenario is the author's to fix: report it. On iOS, go back by the page's back button, a sheet's close button, or a swipe in from the left edge, and taps that are more than a double tap are a `tap()` each, or not checked, where only quick ones do it (On an iOS simulator). A deep link: check its scheme and host against the App's build |
| `CONFIG_INVALID` | 2 | `turtle.config.ts`, or the registry it names, does not load, or lacks what the call needs, a tunnel for an md with `network:` say: the message says which, and the hint what to write. `session open --intent` with a file that is no intent names the file and the line. `quarantine.json` that is no JSON, a merge's conflict say, names the file, and `run` says so before anything starts; a `runs/stats.json` that is no JSON, `turtle stats` names, and `run` keeps its result and says on stderr that the history is not up to date. A request matcher in a session whose tunnel did not answer as it opened says so. Two devices at once through one tunnel, by `run --workers` or another device's session, names both and the tunnel. A `settings:` `timeZone` the device did not take names the zone the device has: the md's to fix, with a zone as the device's Settings > Date & time names it. In a project whose `package.json` says `"type": "commonjs"`, as `npm init -y` writes it, Node loads the config as CommonJS, where `import` and `export` do not work: the hint says to set `"type": "module"`, and `init` says so as it starts the project | The config and `package.json` are the person's: stop and report the message and its hint. An intent with a problem: report the line. A tunnel that did not answer at open: close the session, and when `doctor` says the tunnel is ok, open a session again |
| `CASE_NOT_FOUND` | 2 | `test.case(id)` has no `cases/<id>.md`; or `run --case <id>` names an md no ts declares: the ts is not written yet, or its `test.case('…')` is not the md's id; or `--project` names a project with no ts of the case, or one the md's `devices:` leaves out | The id is the md's file name, in the md and in the ts alike |
| `SYNC_DRIFT`, `SYNC_UNLOCKED` | 5 | `sync --check`: the md changed since the ts was locked, a step added, removed or reworded, or an expectation changed; a `step(n)` the md does not have; a step with an expectation and no `expect` of its own; two cases in one ts, or two ts of a case that one project would run; a project's own ts that is not `<id>.<project>.test.ts` beside the shared one, or of a project the md's `devices:` leaves out (`ts-project`); a project the case runs on with no ts of it; a ts that does not parse, at its file and line, which `run --case <id>` reports as well (`SYNC_DRIFT`). Or the ts has no lock yet (`SYNC_UNLOCKED`) | A ts that does not parse: fix the ts at that line. Otherwise translate the steps it names again, then `npx turtle sync --accept <id>`; a new ts is accepted once its run passes. Never edit the lock line |
| `LINT_FAILED` | 5 | The md breaks a rule: a front matter that does not parse or a field of the wrong kind, `id` or `title` missing, `id` not the file's name, a section missing, steps numbered out of order, a `devices` entry no project has, a `network:` file that is not there, a `{name}` a step uses that none records, or records later or twice, a `settings:` turtle does not know (it knows `animations: off` and `on`, `timeFormat: 12h` and `24h`, and `timeZone`, an IANA zone), an `intent:` that is no `ID#n` or list of them, or names an intent or a behavior `intents/` does not have. An intent: one `session open --intent` cannot read, its id not its file's name, a `status` other than `draft`, a `network:` file that is not there, unknown `settings:`. A coverage table, `intents/<requirement>/coverage.md`: no `requirement` or `sources`, a row with no source, an intents cell that is no `ID#n` list (with `；待确认 Qn` after it where its behaviors wait on a question), `不覆盖：<reason>` or `待确认 Qn`, an intent, behavior or question it names that is not there, a decision its source cites (`；已决定 D1`) that is not under `## 已决定`, or a citation it cannot read; a row under `## 没有用例的行为` whose behavior is not there or that gives no reason | The author's: stop and report what `lint` printed |
| `AI_ASSERTION_FAILED` | 1 | An `expect.ai()` whose verdict is `fails` or `inconclusive`: the message has the judge's reason; `step-<n>/ai-<k>/` has `verdict.json`, `scene.json`, `screenshot.png` and the judge's output | Read the verdict against the screenshot. The screen is not what the md says: the md stands, as for any assertion. The question was not the md's: make it the md's |
| `ACT_FAILED` | 1 | An `agent.act()` that could not be done: `data.reason` is `blocked` (the executor said so, in `data.summary`), `budget` (its actions spent), `loop` (the same action on the same element a third time) or `timeout`; the step's checks after it did not run. `step-<n>/act-<k>/` has the prompt, the session's transcript, screenshots before and after, and the executor's output | Read why. The screen is not where the step starts: that is the steps before. The goal is not the md's action: make it so. Never widen the goal or the budget to get past what the md does not say |
| `JUDGE_UNAVAILABLE`, `NO_EXECUTOR` | 2 | `turtle.config.ts` names no `judge` for `expect.ai()`, or no `executor` for an `agent.act()` the replay cache does not have (or has, and no longer fits the screen); or the command did not start, or ended without writing its answer: `command.stderr.log` in the task's directory says why | The config is the person's: report it. `turtle init --claude` or `--codex` writes both into a `turtle.config.ts` it creates; one that is there it leaves as it is, and the two are in turtle's package to copy in, `assets/templates/ai-claude.txt` and `ai-codex.txt` |
| `JUDGE_BUDGET_EXCEEDED` | 2 | The judge's command took longer than `judge.timeoutMs` and was stopped | Report it: a slow machine, or a model under load. Not the case's |

## Triage

When `turtle run` fails:

1. **Read `trace.md` first.** The run prints its directory and `trace.md: runs/<time>/trace.md`.
   What turtle writes there is in the language of the case's md, English under `## Steps`,
   Chinese under `## 步骤`; its head and table are Chinese only where every case's md is. For each
   failure it gives the step and the md's expectation; `Classification` (`分类`), with its reason;
   `What happened` (`发生了什么`): the steps and the error; `Screen difference` (`屏幕差异`);
   `Evidence` (`证据`): `tree.before.txt` and `tree.after.txt`, the screenshot, `net.jsonl`,
   `logs.txt`, `action.log`; `Suggested patch` (`建议补丁`), a patch to try; and `Reproduce`
   (`复现`), the command that runs it again.
2. **The classification** is one of four:
   - **App**: the App did what the md says it must not: it crashed, or the system's dialog says it
     keeps stopping (`APP_CRASHED`, exit 1), or that it isn't responding (`APP_NOT_RESPONDING`, exit
     4), and neither dialog ever goes in the registry; on iOS, which has no such dialogs, its log
     says it crashed, or the device's agent waited on it; it left the foreground, with no dialog on
     the screen; or its real backend answered 5xx. Report it; fix nothing in the ts.
   - **Test** (`测试`): the ts's own: a locator that finds nothing while a node like it that can
     take its place is there (of its role, checkable for `toBeChecked`, a text field for `fill`
     and `clear`; the patch names it), a dialog the registry does not know, a permission prompt
     in front of the App included, `STEP_MISMATCH`, `AMBIGUOUS_LOCATOR`. Fix the ts, or report
     the dialog.
   - **Environment** (`环境`): the device, the tunnel or its recordings, `DEVICE_NOT_READY`,
     `TUNNEL_UNREACHABLE`, `UNMATCHED_REQUEST`, exit 4. Nothing of yours: report it under
     `environment and preconditions`, and do not repair it.
   - **Undecided** (`待定`): the screen, or the request, is not what the md says, an element is gone
     with nothing like it, or with nothing like it that can take its place (a label beside a
     switch: the control may need a testID), or it is behind a dialog the step itself opened. The
     author decides whether the md or the App is wrong: report it under `md and screen disagree`.
3. **`npx turtle triage --last`**, or `triage <runDir>`, classifies the failures of a run again
   from its evidence alone, offline, and rewrites `trace.md`, and with it each failure's triage and
   the exit code in `run.json`, `pr-comment.md` and `junit.xml`: it touches neither the device nor
   the tunnel.
4. **`npx turtle explain --last --case <id>/<project>`**, or `explain <runDir> --case …`, asks the
   judge's command why that case failed, from the evidence of the step it failed in, and writes
   `explain.json` beside the case's `case.json`: a cause, a category, the evidence it rests on
   (`net:<seq>`, `tree.after:#n<k>`, `action.log:<line>` …) and what to do next. The person gets the
   same from the monitor's `AI analysis`. It is an inference, and may be wrong: read what it cites before
   you repeat it, and report it as the AI's. turtle checks that each place it cites is there, and an
   answer that cites anything else is `inconclusive`, with no cause. Its category changes neither
   triage's category nor the exit code. Without a judge in `turtle.config.ts` it does nothing; with
   one, each call is a model's, about a minute.
5. **Look at the screen.** After `--stop-at-failure` the App is still where the step failed:
   `npx turtle observe -s <session>`.
6. Never make an App or md problem pass by changing the ts.

## Reviewing a run

A run that passed is not yet a translation that holds: a ts can pass while it checks less than the
md says, or checks the wrong element. When the person asks you to review a run, read its execution
path, which `turtle run` keeps for every case, passed or not (`--evidence all`, the default). You
judge it against the md; turtle judges nothing here. Change no ts while you review: what is wrong
goes in the review, and the fix is a translation of its own.

1. Read `runs/<time>/trace.md`, whose table links each case's `path.md`, then each `path.md`, the
   md beside it.
2. For each step, check six things:
   1. **The action** is the one the md's sentence says.
   2. **Every part of the expectation is asserted**: each clause, each quoted text and number.
   3. **Each assertion matched the element the md means**: its node, in the assertions' table,
      against the step's `screenshot.png`. A title asserted on a tab label that is always there
      holds on every screen.
   4. **The screenshot shows** what the md expects.
   5. **An `expect.ai`'s question** is the md's words, or narrower, and its reason agrees with the
      screenshot.
   6. **An `agent.act`** took no detour (its transcript), and a tier 0 check after it confirms what
      it did.
3. Write `runs/<time>/review.md`:

```
# Review of runs/<time>

reviewer: <you>, <date>
cases: <n>, ok <n>, with problems <n>

## <case id>: ok

## <case id>: <n> problems
- step <n>: <weaker | different | missing | wrong-target | screen-disagrees | ai-doubtful>: <what is wrong, in a sentence>
  evidence: <path from the run's directory: APP-NAV-001/android-emu/step-3/screenshot.png>
  fix: <the change to the ts, or the question for the md's author>
```

- **weaker**: the ts checks less than the md says. **different**: it checks something else.
  **missing**: a clause of the md has no assertion. **wrong-target**: an assertion matched another
  element than the one the md means. **screen-disagrees**: the screenshot is not what the md
  expects, though the run passed. **ai-doubtful**: a verdict or an act you would not stand by.

## Verifying an intent

When the person asks you to verify an intent, a developer's acceptance of a feature or a QA
exploration, there is no md and no ts. You check the App against `intents/<id>.md`, a high-level
case, in a session; turtle writes the report from what the session did. An intent:

```md
---
id: APP-REG-I01
priority: P0
source: PRD §3.2
---
## 场景
新用户用手机号注册。

## 预期行为
1. 号码格式不对时不能继续
2. 输入正确验证码后进入资料页
```

The English headings, `## Scenario`, `## Objective` (`## 目标`, where an intent states one) and
`## Expected behavior`, mean the same.

1. **Open the session on it**: `npx turtle session open --intent intents/<id>.md`. It starts from
   what the intent's front matter says: `network:`, the scenario of the state the behaviors need;
   `snapshot:`, a login; `settings:`, the device's, as `animations: off`. `--scenario` and
   `--snapshot` say otherwise where the intent says nothing or the person asks. `session close`
   puts the rules and the settings back.
   - **Check the build first.** `session open` prints the App's version and when it was
     installed, and the report keeps them. Make sure it is the build the person wants verified,
     the way the project says (its build record, the branch it was built from). When it is not,
     stop and say so: verifying another build verifies nothing.
   - **A draft** (`status: draft`): `session open` lists the questions it leaves open, its own and
     its requirement's in the `coverage.md` beside it; where `coverage.md` says which behaviors
     wait on which question, only those of this intent's behaviors, and how many more there are.
     Read them before the first behavior: a behavior, or a part of one, that an open question
     decides is not checked yet (the rules say how to record it).
   - **A screen still loading** after a cold start or a snapshot: `npx turtle expect visible
     --id <testID> --timeout 30000` waits for it, with no ref, and `npx turtle act tap --id
     <testID>` taps it, with none either.
2. **One behavior at a time, in order**:
   - Get to where it shows by the user's path, as the intent or the requirement it cites describes
     it: `observe`, `act`.
   - Check what it says: `expect` on the screen, `expect status|json|header|query|requests|item` on
     the requests, `expect --ai` only where no matcher can say it (`--scope eN` for a part of the
     screen). A screenshot alone is no check. Something gone, a card passed: check it `visible`
     before the action, then `expect hidden --text "<its text>"` after it.
   - **Where things are and how big**: `expect above|below|leftOf|rightOf|inside <A> <B>`, B a ref,
     `id=<testID>` or `text=<text>`, and `expect size <A> --min-width 48 --min-height 48`, in dp
     (pt on iOS).
     These before `expect --ai`, which is for what only the eye can say, faces that overlap say.
   - **Gestures**: `act tap <A> --at 0.1,0.5` taps a place of the element's own, shares of its width
     and height; `covered: …` under a plain tap says a child took it. `--times 2` taps twice at
     once, a double tap. `act swipe <A> left --distance 0.8 --duration
     150` swipes most of a carousel's width, fast. `act launch --resume` brings the App back as it
     was, from another App or the home screen, where `act launch` starts it cold.
   - The requests: `npx turtle requests` lists what the App sent in this behavior's window, seq,
     time, request, status, and `unmatched` for one tunnel could not answer; `npx turtle requests
     <seq>` shows one with its response and saves it as evidence, `--path a.b[0].c` one field of
     it whole. A key that matched more than one request reads the newest and says which it
     matched: check the one meant by its seq.
   - What the App said that no screen shows, an error as an action failed say: `npx turtle logs
     --grep <re>`, in the session rather than adb outside it, so that it is evidence. What came
     from outside the session, a curl's answer or a build record compared: `npx turtle note
     "<what it shows>" [--file <path>]`.
   - Then `npx turtle verdict <n> holds|fails|unchecked "<reason>"`. Everything since the last
     verdict or finding is that behavior's evidence, and the request matchers after it read from
     there: check a behavior's requests before its verdict, and record a finding only after the
     verdict of the behavior you were on. Every call prints its number last, `#n`: cite by it.
   - **One action, two behaviors**: a tap whose screen is behavior 1 and whose request is behavior
     3. Check both right after the action, while the request is in the window; give behavior 3 its
     verdict later with `--cite <n>`, the number that check printed last, `#n`. Never do the
     action again to get the request again: that is a detour, and it changes the data.
   - **A check of yours that was wrong**, a count you guessed: say in the reason why it does not
     count. The report points out a `holds` with a failed check in its evidence.
   - **A verdict of yours that was wrong**, a reason that cited the wrong calls: `verdict <n> …
     --amend`, which corrects the last one and keeps its evidence. Never give the same behavior a
     second plain verdict: turtle refuses it.
3. **The state is not enough, or is used up**: one intent is one session and one report. When a
   behavior needs another state than the one the session opened on, or its data was used up by an
   earlier behavior, `npx turtle scenario <file>` puts the session on that scenario, or on the same
   one from the start, and `npx turtle act launch [--snapshot <name>]` starts the App again on it:
   the App may keep what the last scenario gave until it starts again. Do not open another
   session for it.
   - **A scenario of your own**, where the cases repository has none for the state: write it in
     the repository's `scenarios/`, its name starting with the intent's id, in tunnel's format
     (tunnel's `AGENTS.md`, or the `guide` of its MCP server: rule keys, `json_file` and
     `script_file` beside it), its rules and no more: one with `replace` or `config` is `USAGE`.
     Say in your reply that you wrote it, and why.
4. **Close and report**: `npx turtle session close`, then `npx turtle session report`, which writes
   `acceptance.md` and prints where. Hand it over as it is; what you add goes in your reply. A
   correction or a remark that comes after it closed, from another session say: `npx turtle note -s
   <id> "<text>" --behavior <n>` or `--finding <k>`, then `session report` again. The report is in
   the language of the intent: English under `## Expected behavior`, Chinese under `## 预期行为`.

The rules:

- **What should happen comes from the intent**, and the requirement it cites: never from the
  screen, never from the App's code. Code may tell you how to reach a screen or what data to set
  up. What the App does that the intent does not say is a finding, or a question for the person,
  not a verdict.
- **`holds` takes a check that passed** and shows the behavior. turtle points out a `holds` with
  none, and one whose checks that passed are all weak (`weak:`, `unseen:`).
- **No detours.** Take the user's path. When it does not work, the verdict is `fails`, even when
  another way reaches the screen. `act deeplink` and `act launch` are for the intent's own entry, a
  push or a link, or to start over; the report lists each under its behavior, and points out one
  after a check that did not hold or an action that found nothing to act on.
- **`fails` when the build does not have it**: a feature the intent describes that this build
  lacks altogether fails. **`unchecked`** when the state the behavior needs could not be reached,
  no data, a flag that is off, a store the device cannot reach: say what was missing.
- **A part of a behavior** that could not be checked, where the rest holds or fails: `verdict <n>
  holds "<reason>" --unchecked-part "<that part>"`. The report says it in the table and the
  reminders. Never fold it into a plain `holds`.
- **What the scenario gave** is no check of the server: a text the server writes, or what a
  scenario's script does on a request (takes a person out once passed, say), comes from the
  scenario in a session. A check of it shows the App shows what it was given: give that `holds`
  with `--unchecked-part "server: <what the scenario stood in for>"`.
- **An open question decides it**, of a draft: the part the question decides is `--unchecked-part
  "Qn: …"`; a behavior the question decides as a whole is `unchecked`, naming the question.
- **A failure that comes and goes**: try the behavior again, from the same state, with `verdict <n>
  … --again` each time, as many times as it takes to say how often. The report gives each try and
  what they come to: `fails (intermittent: k of n tries)`, in a report in Chinese
  `不成立（偶发：n 次里 k 次）`.
- **A behavior that names several paths**: take each path as a try of its own, from a fresh
  state (`turtle scenario` and `act launch`), its verdict `--again` from the second on, and name
  the path first in each reason. The report then gives each path's result, and a path that fails
  fails the behavior.
- **`APP_NOT_RESPONDING` or `APP_CRASHED`** in a session: the system's dialog for the App frozen or
  dead was on the screen, or on iOS the App's log has its crash, or the device's agent waited on it.
  That is the environment's or the App's, not what the behavior says: give this try `unchecked` and
  say so, naming `logs.txt` of the session and the logs-anr-*.txt or logs-crash-*.txt the call
  wrote. Start over with `act launch`, which got past the dialog where
  `act press BACK` did not, and check the behavior again with `--again`. Your reply names every
  freeze and crash the report points out.
- **A popup** (`popup: …` under `observe`, or a check that found nothing under one): while a menu, a
  sheet or a popup window is up, Android leaves the screen behind it out of the tree, the App's too,
  so nothing behind it can be found or checked; so does iOS while a sheet, an alert or a dialog is
  up. Close it, `act press BACK` or a tap outside it, on iOS its close button or a tap outside it,
  to reach that screen. A bubble the App puts up by itself, a tip that turns up when it likes, is a
  dialog for the registry: report its text and the testID or text that finds it, and suggest an
  entry (Interrupts); `interrupts.ts` changes only when the person asks.
- **A dialog the registry closes** (`interrupted: <name>`): every call that reads the screen
  handles them, `observe`, `act`, `expect` and `screenshot --scope`. When the screen to check is
  one an entry closes, `npx turtle interrupts off <name>` before the call that brings it up, and
  `interrupts on <name>` after.
- **The network as the behavior says it** ("before the request returns", "when the server fails"):
  `npx turtle fault <METHOD:host/path> delay --ms 3000`, or `status --status 503`, then `fault
  <key> clear`. Only where the behavior names such a condition; the report lists each fault under
  its behavior.
- **Waiting**: for what the App does, `expect … --timeout <ms>`, or `logs --grep <re> --wait <ms>`
  for what shows on no screen. Where the behavior itself names a time, "after 20 s on the
  profile", wait it out with `sleep` between two calls, and say so in the reason. Never a check that
  takes long, `expect --ai` say, to pass the time.
- **Exploring**, read no code. After the calls that show what you found, record it with
  `npx turtle finding "<title>" --reason "<what you found, at length>"`. A finding, like a verdict,
  ends the evidence of what came before it: in an intent's session, give the behavior you were on
  its verdict first, then record the finding, with `--cite <n>` for the calls that showed it, an
  action you could not do again without changing the data say, or show it again first. The
  report points out a finding with no calls of its own and none cited.
- Write no ts and no md while you verify. What deserves a regression case goes in your reply, for
  the person to decide.

## Writing intents

When the person asks for the intents of a requirement, from its PRD, its design and what was said
about it, write them as drafts for the person to confirm. An intent is a high-level case: what the
user does and what must come of it, with no steps, data or elements of the screen; developers
derive their own tests from it, and QA its regression cases.

1. **Read only the requirement's documents** the person names: the PRD, the design through your own
   Figma tool, the discussions. **Never the App's code**, and never the App's screens: an
   expectation from either is no requirement.
2. **List the requirement's items first**, in `intents/<requirement>/coverage.md`: each rule,
   acceptance criterion, state and error case, one row each, with where it comes from. `sources`
   says of each document the version or the date you read, so that one that changes later shows.
3. **Go through what documents leave unsaid**, under `## 隐含需求检查`, a line for each kind in the
   template below: no data, an action that fails, another way in, a boundary, another language.
   Each line points to its rows, becomes a question, or says `不单列：<原因>`, why it needs no row
   of its own. Never guess one into a behavior.
4. **Group them into intents by scenario**, `intents/<requirement>/<id>.md`, each with
   `status: draft`. A behavior is what a user can see, or what goes over the wire, and says what
   must hold, not how to get there.
5. **What the documents leave open, or say two ways**, goes under `## 待确认` of the intent or of
   the coverage, never into a behavior, with who is to answer it. A row the intents leave out on
   purpose says why, and who checks it instead where someone does: `不覆盖：纯视觉，由设计走查验`.
   A row whose behaviors wait on a question all the same says so after them,
   `APP-X-I01#2；待确认 Q1`: a session on the draft then lists only the questions its behaviors
   wait on.
6. **A question answered is a decision**: a row of the table under `## 已决定` in the coverage,
   wherever the question was, its name in the first cell, with who decided, when and where. Only
   an answer from someone who can decide it counts: one that settles two documents that disagree
   takes the word of the owner of the one it overrides, product's for the PRD say. Any other
   answer is noted under the question, and that owner asked under `## 要各方确认的`. In the same
   change, take the question out, and `；待确认 Q2` from the rows whose behaviors waited on it:
   those behaviors hold either way and stay as they are. What the answer decides beyond them goes
   into rows and behaviors of their own, and the source of each such row cites it, apart from the
   other sources by `；`: `PRD §4.4；已决定 D1`, several as `已决定 D1、D3`. An answer kept in a
   conversation alone leaves a behavior with no source.
7. **Say who confirms what**, under `## 要各方确认的`: a line for each role, product, design,
   development and QA, with the questions it is to answer and the rows it is to look at.
8. `npx turtle lint`, and hand the drafts over with the questions. As each role confirms, the
   person, or you on their word, adds a row under `## 确认记录`: the role, who and when. A change
   that reaches what a role confirmed takes that role's confirmation again, a new row. The intents
   keep `status: draft` until every role has confirmed, and the person takes it out then. Write no
   md and no ts: where you are testing the App, the cases come after the first checkpoint (Testing
   an App).
9. **Once confirmed, a change goes into the coverage and the intents first**, with a row under
   `## 变更记录`: what changed, why, who agreed, and the cases and tests it reaches. Those you
   change only when the person asks, as for any case md.

```md
---
requirement: <requirement>
sources:
  - <the PRD's path or link>（取用 <版本或日期>）
  - <the design's link>（取用 <日期> 的版本）
  - <the discussion>（截至 <日期>）
---
## 要各方确认的
| 角色 | 要答的问题 | 要看的条目 |
| --- | --- | --- |
| 产品 | Q1 | 范围；第 2 行不覆盖 |
| 设计 | Q1 | 第 2 行 |
| 开发 | — | 每条预期行为要的状态造不造得出来 |
| QA | — | 每条预期行为能不能判对错 |

## 待确认
1. Q1 券用不了时提示什么？PRD §4.4 没写，设计稿没有这个画面。谁来答：产品、设计。

## 已决定
| # | 日期 | 决定 | 谁定的 | 出处 | 原来的问题 | 落到哪 |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | 11-02 | 一单最多用 2 张券 | 产品 | 讨论 11-02 | 原 Q2 | 第 4 行；APP-X-I01#2 |

## 需求条目
| # | 条目 | 出处 | 意图 |
| --- | --- | --- | --- |
| 1 | 满 100 元能用满减券 | PRD §4.2 | APP-X-I01#1, APP-X-I01#3 |
| 2 | 优惠券的样式 | 设计稿「优惠券」帧 | 不覆盖：纯视觉，由设计走查验 |
| 3 | 券用不了时的提示 | 讨论 11-02 | 待确认 Q1 |
| 4 | 一单最多用 2 张券，第三张用不上 | PRD §4.4；已决定 D1 | APP-X-I01#2；待确认 Q1 |

## 隐含需求检查
| 类别 | 要问的 | 着落 |
| --- | --- | --- |
| 数据状态 | 没有、只有一个、很多或到上限、加载中、加载失败 | 第 … 行 |
| 操作失败和网络 | 操作没做成、断网、慢、重试 | Q… |
| 进出和中断 | 每个入口、返回、离开再回来、进后台、冷启动 | 第 … 行 |
| 时间 | 时区、跨过刷新或过期的时刻、App 一直开着 | 不单列：<原因> |
| 用户和资格 | 用户类型、账号状态、实验分组和开关、系统权限 | … |
| 数据在别处变了 | 对方的数据变了、另一台设备处理过、同一数据在别的页面 | … |
| 内容边界 | 超长、缺字段、缺图、特殊字符 | … |
| 多语言和格式 | 译文、时间和数字的格式、文案由谁给、窄屏放不下 | … |
| 无障碍和显示 | 读屏、大字体、减弱动态、深色、横屏和平板 | … |
| 新老版本 | 旧版本发来的数据、旧版本看到什么、版本门控 | … |
| 埋点 | 事件和字段；请求里的字段不是埋点 | … |
| 安全、隐私和付费 | 举报和拉黑的入口、付费墙、不该露出的信息 | … |

## 确认记录
| 角色 | 谁 | 日期 |
| --- | --- | --- |

## 变更记录
| 日期 | 改了什么 | 为什么 | 谁批准 | 影响到的下游 |
| --- | --- | --- | --- | --- |
```

The English headings mean the same: `## Requirements`, `## Open questions`, `## Decisions`,
`## Implicit requirements`, `## Behaviors without a case`, `## To confirm`, `## Sign-off` and
`## Changes`; as do `Not covered: <reason>`, `Open Q1`, `APP-X-I01#2; Open Q1` and
`PRD §4.4; Decision D1`. Each behavior of each intent belongs to a row: `lint` points out one that
none names, an expectation of no known source; a decision a row's source cites that is not a row
under `## 已决定`; and a citation it cannot read. `## 没有用例的行为` you write once the cases are
drafted (Writing a case md): `lint` holds each of its rows to a behavior beside it, with a reason,
and warns of a behavior that no case's `intent:` names and no row lists. The sections for the
people who confirm it, it does not check. What a session needs to start from, `network:`,
`snapshot:` and `settings:`, is no requirement: whoever verifies the intent adds it.

## Never

- Edit the md to match the screen, or to make a translation easier: never an expectation, and an
  action only of an md you drafted that lists it as a guess under `## 待确认` (Writing a case md).
  The author decides; your questions go in your report.
- Assert what the md does not say, or loosen, drop or skip (`test.skip`, `expect.soft`) an
  assertion the md does say, to get a run green.
- Change a test so that a change to the App passes. A test changes along with its md.
- Write or edit the lock line, `// turtle-lock: …`: `sync --accept` does.
- Apply, remove or change tunnel rules yourself, `npx tunnel apply` or `rm`, or its mode or
  session: `session open --case` and `run` apply the md's scenario, `session open --scenario` the
  one you name, and put the rules back.
- Drive the device with anything but turtle while translating: no `adb shell input`, no other UI
  automation tool, no taps at coordinates. A case cannot do what the session did that way, and on
  Android a second UI automation tool takes the device's UiAutomation from turtle.
- Change the device or its environment: clear the App's data, uninstall or reinstall it, log out,
  change system settings, the proxy or certificates. The settings `settings:` knows are the md's
  to set, and where a step changes one, `npx turtle settings` does.
- Commit `.turtle/`, which holds logins, or `runs/`.
- Wait with `sleep`, `setTimeout` or a loop, in a case or around one; in a session, only where the
  behavior itself names how long.
- Write `expect.ai()` or `agent.act()` where a locator and a matcher would do, or to get past the md
  and the screen disagreeing.

## Writing a case md

Write or tidy an md only when a person asks for it, or Testing an App comes to it. The natural
language belongs in `cases/<id>.md`, not only in a conversation; and its expectations come from the
author, **never from what the screen shows**. Ask when the author's words leave one open.
`npx turtle lint` checks what you wrote.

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
id: SHOP-CART-002
title: Adding an item puts it in the cart
tags: [cart, p0]
devices: [android-emu]
network: scenarios/cart.scenario.json
---
## Preconditions
- The account is logged in, and the cart is empty

## Steps
1. Tap "Cart" in the bottom navigation
   Expect: the title is "Cart" and it shows "Your cart is empty"
2. Tap "Add to cart" on the first item
   Expect: the cart count shows "1"

## Network expectations
- PUT /cart/items/{id} is sent with action equal to "add" and quantity equal to 1 in the body
```

| 中文 | English |
|---|---|
| `## 前置` | `## Preconditions` |
| `## 步骤` | `## Steps` |
| `期望：` on the line under the step, indented | `Expect:` |
| `## 网络期望` (optional) | `## Network expectations` |

- Front matter: `id`, the file's name without `.md`; `title`; `tags`, of which `p0` is a case
  `run --affected` always runs and `flaky` one that runs again after it fails; `devices`, project names
  from `turtle.config.ts`, the only projects a run runs it on (every project without it); `status: draft` while it has no ts yet; `network`, a scenario file,
  relative to the directory of `turtle.config.ts`, when the case needs rules on the tunnel;
  `settings`, what the device needs set for the case, as `settings: { animations: off }`, which
  `run` and `session open --case` set before the App starts and put back after: `animations: off`
  or `on`; `timeFormat: 12h` or `24h`, the device's clock; `timeZone`, an IANA zone such as
  `Asia/Tokyo`, with the automatic zone off while it is set. A run or a session stopped before it
  put them back leaves them on the device: `doctor`'s `settings` line says so, with the
  `device restore` that puts them back, and the next run or session that sets settings on the
  device puts them back first. One device takes one turtle's settings at a time: a run or a
  session that would set them where a run is running or a session is open that set its own is
  `DEVICE_NOT_READY`, but for a run in that session, `-s`: its case starts from what the session
  opened with and sets its own over that, and after `run -s` the device is back to the settings the
  session opened with, so what `npx turtle settings` changed in the session is set again. On iOS
  `timeZone` is the App's own, which its launch by turtle takes, as `timeFormat` is on a real
  iPhone (On a real iPhone), and `animations` is not set, which `run` and `session open` say: iOS
  has no such setting. An md you write
  has up to three more: `intent`, the behaviors it checks, `APP-X-I01#2`, several as a list,
  `[APP-X-I01#1, APP-X-I01#3]`, which `lint` holds to the intents; `source`, the person's own case
  it is written from, as they name it, `QA 用例表第 12 行`; and `reviewed`, empty till the person
  who reviews it writes their name and the date there, `reviewed: 张三 2026-11-27`. No code reads
  `source` or `reviewed`, and none of the three is part of the lock.
- **A setting changed in the case.** A step that changes a setting, "把时区改成东京，重新启动" say,
  stays a step, in one case with what comes before and after it: the case does it with
  `await device.settings({ timeZone: 'Asia/Tokyo' })`, by the names and values of `settings:`, and
  it goes back with them as the case ends. Write in `settings:` the value the case starts from, so
  that the step changes it on every device. turtle never starts the App again by itself: where the
  person's case does, the md says so, and the case has `app.launch()` after it. On Android the
  device has the setting at once; on iOS the App takes `timeZone` and `timeFormat` only
  at its next launch, and not one with `resume`: where the step does not start the App again,
  `devices:` names Android projects alone. The same thing looked at under each of two settings makes
  two cases, each with its own `settings:`, neither needing the other.
- **What the documents leave open** goes under `## 待确认` or `## Open questions`, each question a
  list item, `- Q1 …` (a line that is no list item is not read as one), in a draft: never guess it into a step or an expectation. Once the author answers, write the
  answer into the md and take the question out; `lint` warns of questions left past the draft.
- Steps are numbered from 1 without gaps, one action each. The expectation is optional.
- An expectation names something one can see: a text, an element, a state. "Works", "正常",
  "成功", "correct" are not expectations.
- Quoted text is the App's wording in one language, the `locale` of the project in
  `turtle.config.ts`: an expectation that only quotes text holds in that language alone. Where a
  number, a count or a state says the same, write that: the badge shows 7, three cards, the switch
  is off. `npx turtle lint` warns of an md whose expectations rest on quoted text alone, with the
  rule `ui-copy`, when a project it runs on (its `devices`, else every project) names no `locale`:
  nothing then checks that the device's language is the one its quotes are in.
- A network expectation names the request, its method and path, and what its body or query holds,
  one request a line. For an event an SDK uploads in batches, the upload's method and path, the
  event's name, and its properties with their values: `POST /batch carries coupon_applied with
  screen equal to "cart"`.
- **A case drives one device.** A person's test case of two devices, one account handling the same
  record on both, the server's state the result, is written for one: the other device's part is
  the scenario's, a rule that answers as the server does once that device has acted, the record
  handled already say, and the md checks what this App sends and shows then. Whether the server
  keeps one result and no duplicate is not on this device's screen or in its requests: no step
  checks it, and what you hand over at checkpoint 2, and the summary, name that part of the
  person's case as not tested.
- **A value one step takes for a later one**, a name the screen shows that a later step looks for:
  the step that reads it records it by a name in braces, `记下第一张卡的名字（记为 {A}）`, in
  English `note the first name (as {A})`, in brackets; a later step uses `{A}`. `lint` errors on a
  use no step records, a use before its record, and a name recorded twice. Braces that open JSON,
  a path's parameter, `/items/{id}`, a query's, `?cursor={cursor}`, and those in quotes are none.
  The ts declares a variable before the steps, `let a = ''`, sets it in the step that records it,
  `a = (await card.getByTestId('name').getText()) ?? ''`, and asserts on it where `{A}` is used,
  never on a text copied off the screen.
- A dialog that only turns up sometimes, a promotion or a rating prompt, is not a step: it belongs
  in the interrupt registry.

**Drafting from an intent.** A case you draft from a requirement's intents is a path a user takes,
which checks one of their behaviors or several.

- Draft every case before you open a session, from the intent and the documents its coverage
  cites alone: never from the App's screens, never from its code. An expectation is a behavior's
  words made concrete, a text the documents quote, a count, a state, a request; what they do not
  say is none.
- The documents show where the user is and what must come of it, seldom how they got there. Write
  the likeliest way the design shows, and note it under `## 待确认`, a list item naming the step
  and what it rests on: `- Q1 第 1 步怎么进列表：设计稿只画了列表页，按底部导航的 "列表" 写的`.
- Its front matter: `status: draft`, which comes out once its ts is written; `intent`; `tags`, the
  name of the requirement's directory among them, which a run selects them all by; and an empty
  `reviewed`.
- A behavior that waits on an open question gets no case yet, nor one that no case can see, what
  only the server keeps say. Each is a row under `## 没有用例的行为` of the coverage, with why,
  `待确认 Q1` or what keeps it from a case; so is one the person strikes out when they review the
  cases. Add that section once the cases are drafted, with no row if none is needed: `lint` then
  warns of a behavior that has neither a case nor a row.

  ```md
  ## 没有用例的行为
  | 行为 | 原因 |
  | --- | --- |
  | APP-X-I01#2 | 待确认 Q1 |
  ```
- Translating it, an action it lists under `## 待确认` is a guess, which the App settles: take the
  question out, and where the App reaches the same place another way, write the App's way into the
  step. A step you change in a reviewed md empties its `reviewed:`, so that the person reviews that
  line again; report the action before and after. Every other action, and every expectation, stays
  as the md says: a step the documents spell out that the App does otherwise is the md and the
  screen disagreeing.

**Writing from a person's test cases**, a sheet or a document of theirs: their case is the truth,
and its md says what it says in this form. Its front matter is a drafted one's, with `source`
naming their case in place of `intent`, and the name the person gives the batch as its tag. Add no
step and no expectation of your own. An expectation that names nothing one can see, "登录成功",
goes under `## 待确认`, and its step keeps its action alone, with no assertion, until the person
answers. A case whose md names the same `source` already is not written again.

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
  `act`, `expect` or `screenshot --scope`, and `data.interrupted` with `--json`. A run handles
  them without a word.
- **When the case is about one of those dialogs**, turn its entry off for that case, before the
  steps:

  ```ts
  test.case('SHOP-RATE-001', async ({ interrupts, screen, step }) => {
    interrupts.except('rate-us')
    // …
  })
  ```

  In a session, every call that reads the screen handles them: `observe`, `act`, `expect` on the
  screen and with `--ai`, and `screenshot --scope`; `screenshot` without a scope, and the calls on
  requests, verdicts and findings, do not. To check such a dialog in a session, `npx turtle
  interrupts off <name>` before the call that brings it up: the session's calls after it leave
  that entry be, till `interrupts on <name>`.
- **A dialog the registry does not know** fails the step it gets in the way of. When it is not part
  of the case, do not handle it in the case: report it with its text and the testID or text that
  identifies it, and suggest an entry like the one above. Change `interrupts.ts` only when the
  person asks you to: every case shares it.
- **Never an entry for the system's dialog that the App isn't responding or keeps stopping**,
  Android's, whose buttons' testIDs start with `aerr_`: never suggest one, never add one. That
  dialog is the App's failure, `APP_NOT_RESPONDING` or `APP_CRASHED`, and an entry would close every
  freeze and crash to come.
- **A dialog of one platform's**, the system's own, has `platform: 'android'` or `platform: 'ios'`
  in its entry: a case or a session on the other platform does not check it. An entry without
  one is checked on both, so its `handle` has to work on both: one that presses BACK is `USAGE`
  on iOS. Close the dialog by its own button, the same on both, or give the entry `platform`.
- **The permission prompt**: the `interrupts.ts` that `init` writes has an entry for Android's
  prompt and one for iOS's alert, commented out, which tap the deny button. When the App asks for
  a permission as it starts, and the case is neither about that permission nor needs it granted,
  suggest enabling the platform's; a case about it turns it off with
  `interrupts.except('permission-prompt')` or `interrupts.except('permission-alert')`.
