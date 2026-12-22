# turtle

E2E testing for mobile Apps, made to be driven by an AI coding agent. Android, and iOS, on a
simulator or on an iPhone on its cable.

A person, or the agent, writes a test case in plain language. The agent translates it into a
TypeScript test by working against the App on a live device. `turtle run` then runs that test
as plain code, with no model in the loop, as often as you like.

> **AI agents**, by what you are here to do:
>
> - **Installing turtle:** follow [Quick start](#quick-start) to its end. The install is not done
>   until `npx turtle init --claude` (if you are Claude Code) or `npx turtle init --codex` (if you
>   are Codex) has written the Skill, and `npx turtle doctor`'s `skill` line says so.
> - **Working on cases, intents or tests:** read the guide first. `npx turtle agents` prints the one
>   of the version the project pins; in this repository it is [`assets/SKILL.md`](assets/SKILL.md).
> - **Working on turtle itself:** read [`AGENTS.md`](AGENTS.md).

## How it works

```
cases/<id>.md         the case in natural language: the truth, reviewed by a person
      │   the agent opens a session on the device: observe → act → expect,
      │   and each command prints the line of code that does the same
      ▼
tests/<id>.test.ts    the case as code, locked to its md with turtle sync --accept
      │   turtle run: Playwright's runner on Mobilewright, no model
      ▼
runs/<time>/          trace.md with every failure classified, each step's evidence, each case's path
```

## Highlights

- **The md is the truth.** Step n of the ts is step n of the md. `turtle sync` locks the ts to the
  md's text: when the md changes, the run marks the case as behind and `sync --check` names the step.
- **A CLI made for agents.** `session open`, `observe` (the screen as an outline with refs), `act`
  and `expect` each print the code to copy into the test. `--json` gives one envelope per call,
  failures included.
- **Deterministic runs.** A translated case is plain code with Playwright-style locators and
  matchers. No sleeps: actions and matchers wait by themselves.
- **AI only where code cannot reach.** `expect.ai()` asks a judge what no matcher can read, an
  image or a web view. `agent.act()` does an action that has no locator, and caches it in
  `act-cache/` so the next run replays it in under a second. Both run through your coding agent's
  headless command, Claude Code's or Codex's.
- **The App's network under control.** Through [tunnel](https://www.npmjs.com/package/tunnel-use),
  a recording and mocking HTTPS proxy, a case runs under a scenario of rules, asserts on the
  requests the App sends (status, JSON body, headers, query, events an analytics SDK batches) and
  makes endpoints hang or fail. Each Android device and each iOS simulator has a tunnel instance of
  its own, so Android devices run in parallel. tunnel comes with turtle, and is optional: without it, the App talks to its real
  backend.
- **Dialogs that turn up anywhere** go in one registry, `interrupts.ts`, and are closed on every
  read of the screen. Cases hold no "close it if it is there" code.
- **A known start.** `turtle snapshot` saves the App's data, a signed-in account say, and a case
  starts from it.
- **Failures explained.** Each failure is classified as the App's, the test's, the environment's or
  undecided, with the md's expectation, the screen's difference, the view tree, screenshot,
  requests and logs, a patch to try and the command that reproduces it. `turtle triage`
  classifies a run again, offline.
- **From a requirement to a run.** From a PRD and a design, the agent writes intents and a coverage
  table, drafts case mds for a person to review, translates and runs them, and writes a summary.
  Or it verifies an intent straight in a session, a verdict per behavior, and turtle writes the
  acceptance report from the evidence.
- **A suite that lasts.** `run --tags`, `run --affected` (the cases a change of the App touches),
  retries for cases tagged flaky, `quarantine`, `stats`, a live `monitor` page in the browser, and
  `doctor` to say what a machine is missing.

## Quick start

You need Node 22.18 or newer, a device, and a test build of your App that turtle can drive:
[docs/app-test-build.md](docs/app-test-build.md). The device is an Android emulator or phone that
adb sees, or an iOS simulator on a Mac with Xcode, booted. Several simulators can run at once; on
one cloned from another, turtle first puts mobilecli's agent there again, once. An iPhone has a
few steps of its own ([below](#on-a-real-iphone)).

turtle is on npm as [`turtle-use`](https://www.npmjs.com/package/turtle-use). In your App's repository:

```sh
mkdir turtle && cd turtle
printf '{ "private": true, "type": "module" }\n' > package.json
npm i -D --save-exact turtle-use
npx turtle init --claude --bundle-id <App id> --device-name '<emulator name>'   # or --codex
npx turtle doctor
```

On an iOS simulator, give `init` the simulator's udid, which `xcrun simctl list devices booted`
shows, in place of the emulator's name: it writes the project `ios-sim`.

```sh
npx turtle init --claude --bundle-id <App's bundle id> --device-id <udid>
npx turtle device prepare --project ios-sim   # with a tunnel: its CA in the simulator's trust store
npx turtle doctor
```

In the order of the commands:

1. The project is a directory of its own, `turtle/`, with its own `package.json`: nothing of
   turtle's goes into the rest of the repository.
2. `npm i` installs the latest `turtle-use` from npm, and `--save-exact` pins that version.
3. `init` writes the config, the interrupt registry, an example case and the Skill for your agent:
   `--claude` for Claude Code, `--codex` for Codex, or both. Do not leave it out: without the
   Skill, an agent does not know turtle. After an upgrade of turtle,
   `npm i -D --save-exact turtle-use@latest`, run it again: it upgrades the Skill and leaves the
   files the project already has as they are.
4. `doctor` says, check by check, what is still missing: the device, the App, the Skill, and the
   tunnel once the config names one. On a simulator it also checks Xcode, mobilecli's agent,
   which `turtle run` installs the first time (about a minute and a half), the proxy and the CA.

Then ask the agent to translate a case, or to test the App against a requirement, and run the cases
with `npx turtle run --all`.

### On a real iPhone

It has been tried with iOS 27 and Xcode 27.3, on the cable alone: not over Wi-Fi, not on an iPad,
and one iPhone at a time.

1. In `turtle.config.ts`, the project takes `platform: 'ios'` and
   `device: { type: 'real', id: '<udid>' }`; `init` does not write it. `npx mobilecli devices` lists
   the udid. To put snapshots back it needs `appPath` as well, the App's `.app` on this Mac
   ([docs/app-test-build.md](docs/app-test-build.md), section 10).
2. Turn on Developer Mode on the iPhone, and log in to Xcode with an Apple account.
3. Build and sign mobilecli's agent, and install it, with your team's id and a reverse domain of your
   own, both needed the first time alone:

   ```sh
   npx turtle device prepare --project <p> --team <team> --prefix <prefix>
   ```

   A free Apple account will do. It signs for 3 devices at most and for 7 days: after that, run the
   same command again, and build and install the App again as well. A prepare before then keeps that
   day, as Xcode keeps its profile till it has run out.

   It downloads mobilecli's source from GitHub, over HTTPS, by the tag of the version turtle uses,
   and checks no checksum of it; Xcode then fetches the one package it names, FlyingFox, at the
   commit it names. The source, the build and `build.log`, which may have your Apple account's name,
   stay in `~/.cache/turtle/ios-agent` till the next time. Run one at a time.
4. On the iPhone, trust the developer (Settings > General > VPN & Device Management), turn on
   Settings > Developer > Enable UI Automation, and keep it unlocked while turtle drives it.
5. `npx turtle doctor` says what is missing, and till when the agent and the App are signed.
6. For the App's requests to go through tunnel, install tunnel's CA on the iPhone, and, unless the
   App reads `TurtleProxy`, set the iPhone's Wi-Fi proxy to this Mac: `doctor` has the address and
   the port, [docs/ca.md](docs/ca.md#on-a-real-iphone) the steps.

A fill on iOS checks that its field took the focus before it types, and returns once the keyboard is
back, which typing on an iPhone puts away for about 2 s.

On an iPhone sold in mainland China, iOS asks whether the App may use wireless data the first time
it goes online after a fresh install, and every case stops at that alert till it is answered on the
phone. An install over the App, as putting a snapshot back with `appPath` does, keeps the answer.
turtle does not answer it for you: granting a permission is yours to do.

After the cable has been out, iOS may ask on the iPhone for its passcode before XCTest can drive it
again: the first commands wait till it is entered on the phone.

Use a test phone. On a person's own, AutoFill may show their phone number, or other details of
theirs, over a field: a screenshot then has it, and so do a run's report and what an AI step gives
its model. Or turn AutoFill off in Settings. Reports name an iPhone by its model and its udid, not by
the name it was given.

## A case and its test

From Pond, turtle's demo App, [`demo/e2e/cases/POND-CHECKOUT-001.md`](demo/e2e/cases/POND-CHECKOUT-001.md):

```md
---
id: POND-CHECKOUT-001
title: An order the server fails says it didn't go through
tags: [checkout, cart, p0]
network: scenarios/order-fails.scenario.json
---
## Preconditions
- Signed in as u01 (the snapshot u01), whose cart holds three items
- The server answers every order with 500 (the scenario)

## Steps
1. Start Pond
   Expect: "Discover" is selected in the bottom bar
…
9. Tap "Place order"
   Expect: a dialog says "Your order didn't go through"

## Network expectations
- POST /orders is sent with address.city equal to "Portland" in the body
```

and part of its translation, [`demo/e2e/tests/POND-CHECKOUT-001.test.ts`](demo/e2e/tests/POND-CHECKOUT-001.test.ts):

```ts
test.case('POND-CHECKOUT-001', async ({ app, screen, step, net }) => {
  await step(1, async () => {
    await app.launch({ snapshot: 'u01' })
    await expect(screen.getByTestId('tab_discover')).toBeSelected({ timeout: 45_000 })
  })
  // …
  await step(9, async () => {
    await screen.getByTestId('checkout_submit').tap()
    await expect(screen.getByTestId('checkout_error_title')).toHaveText("Your order didn't go through")
    await expect(net!.request('POST:api.pond.test/orders')).toHaveJson({ address: { city: 'Portland' } })
  })
})
```

## A turtle project

```
turtle.config.ts     the config, also the Playwright config: device, App, tunnel, AI judge and executor
interrupts.ts        the dialogs that can turn up anywhere, and what closes each
cases/<id>.md        the cases, in natural language
tests/<id>.test.ts   their translations
scenarios/           the tunnel rules a case runs under
intents/             a requirement's intents and its coverage.md
act-cache/           the actions agent.act settled, which later runs replay: committed
.turtle/             saved App data and sessions: never committed
runs/<time>/         what each run leaves: run.json, trace.md, evidence, each case's path.md
```

## Commands

| For | Commands |
| --- | --- |
| Setting up | `init`, `doctor`, `device prepare`, `device restore`, `snapshot` |
| Working on the device, in a session | `session`, `observe`, `act`, `expect`, `requests`, `logs`, `fault`, `scenario`, `settings`, `screenshot`, `interrupts` |
| Verifying an intent | `verdict`, `finding`, `note`, `session report` |
| Cases | `lint`, `sync` |
| Runs | `run`, `triage`, `monitor`, `quarantine`, `stats` |
| Agents | `agents`, which prints the guide |

`npx turtle --help` lists every option.

## Documentation

| | |
| --- | --- |
| [assets/SKILL.md](assets/SKILL.md) | The guide for coding agents: testing an App, translating a case, locators, assertions, every command, errors, triage, reviewing a run, verifying and writing intents, writing a case md |
| [docs/app-test-build.md](docs/app-test-build.md) | What an App's test build needs for turtle to drive it, on Android, on an iOS simulator and on an iPhone |
| [docs/ca.md](docs/ca.md) | tunnel's CA on a device: installing it, and when it is needed again |
| [demo/README.md](demo/README.md) | Pond, the demo App, end to end: server, tunnel, emulator or simulator, sign-in, run |
| [demo/e2e/README.md](demo/e2e/README.md) | Pond's turtle project: live and replay, two devices |
| [demo/TRAITS.md](demo/TRAITS.md) | What Pond's pages keep on purpose for turtle to show |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Setting up, where examples come from, tree fixtures, versions |
| [AGENTS.md](AGENTS.md) | Rules for agents working on turtle itself |

## Repository

```
src/       the package, turtle-use, and its CLI, turtle
assets/    the Skill, the prompts of expect.ai and agent.act, and what init writes
docs/      the docs shipped in the package
demo/      Pond: its Android and iOS Apps, server, design and turtle project
tests/     turtle's tests, with fixtures captured from Pond
scripts/   capture-tree.ts and check-install.ts
```

`npm test`, `npm run typecheck` and `npm run format:check` pass before every commit.
