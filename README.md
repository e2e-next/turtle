# turtle

E2E testing for mobile Apps, made to be driven by an AI coding agent. Android, and iOS, on a
simulator or on an iPhone on its cable.

Say what to test in one sentence. Your agent, Claude Code or Codex, works it out on a live device and
writes two files: the case in plain language, for you to review, and its test in TypeScript. From then
on, `turtle run` runs that test as plain code, with no model in the loop, as often as you like.

![One sentence typed into Claude Code becomes a test case and its TypeScript test; turtle run then plays the test on an iPhone simulator, step by step, till it has passed](https://raw.githubusercontent.com/e2e-next/turtle/main/demo/promo/run.gif)

> **AI agents**, by what you are here to do:
>
> - **Installing turtle:** follow [Quick start](#quick-start) to its end. The install is not done
>   until `npx turtle init --claude` (if you are Claude Code) or `npx turtle init --codex` (if you
>   are Codex) has written the Skill, and `npx turtle doctor`'s `skill` line says so.
> - **Working on cases, intents or tests:** read the guide first. `npx turtle agents` prints the one
>   of the version the project pins; in this repository it is [`assets/SKILL.md`](assets/SKILL.md).
> - **Working on turtle itself:** read [`AGENTS.md`](AGENTS.md).

## Why turtle

**No model when it runs.** A test is code, with Playwright-style locators and matchers that wait by
themselves: no sleeps, no tokens, no agent guessing its way through your App in CI. AI is there only
where a case asks for it by name: `expect.ai()` for what no matcher can read, an image say, and
`agent.act()` for an action with no locator, which later runs replay from a cache.

**You review the case, not the code.** The case is a short Markdown file, and the test follows it
step by step. `turtle sync` locks the two together, so when the case changes, turtle names the step
whose code is behind.

**The server does what the case needs.** An order that fails, a list that comes back empty: say so,
and your agent writes the mock with the test. turtle has it in place while the case runs and takes it
out after. The App has no mock in it, and your server never sees the request.

![One sentence, that a failed order tells the user, becomes a case and a test with the server's 500 in it; on an iPhone the order fails, the App says so, and turtle's monitor says the 500 came from a mock](https://raw.githubusercontent.com/e2e-next/turtle/main/demo/promo/mock.gif)

**A failure comes with its reason.** turtle puts each failure down to the App, the test or the
environment, or says it cannot tell, and keeps the evidence: screens, view trees, requests, logs, and
the command that reproduces it. For the why, click AI analysis in `turtle monitor`: the model your
config names as `judge` reads that evidence, and cites it for what it says. It can still be wrong,
so each citation leads to the evidence.

![The first film's test on a build of the App with a bug: a step fails, turtle puts it down to the App, and AI analysis names the crash and the line of code behind it](https://raw.githubusercontent.com/e2e-next/turtle/main/demo/promo/failure.gif)

<sub>The films are recordings of turtle and of [Pond](demo/README.md), its demo App; the bug in the
last was planted for it. They are edited: the case and the test are drawn from the files the agent
wrote, each run starts part-way, and tags give the speed and what was cut.
[How they were made](demo/promo/README.md).</sub>

Also in turtle:

- **One case for Android and iOS.** Where the App has the same ids on both, one md and one test run on
  both. Where iOS does a thing its own way, the case has a second test for it.
- **The App's network under control.** The mocks go through
  [tunnel](https://www.npmjs.com/package/tunnel-use), a recording and mocking HTTPS proxy. A case can
  also make an endpoint slow, or hang, and asserts on the requests the App sends. On an iOS simulator
  the App needs no code for it; on Android turtle sets the device's proxy while a run or a session
  lasts, then puts back what was there. tunnel comes with turtle, and is optional.
- **A known start.** `turtle snapshot` saves the App's data, a signed-in account say, and a case
  starts from it, with the time zone and the 12- or 24-hour clock it names. A step can change them
  half way.
- **Dialogs that turn up anywhere** are closed by one registry, not by code in every case.
- **From a requirement to a run.** From a PRD and a design, the agent writes intents, high-level cases
  that say what the App should do, and from them the cases, for you to review; then it translates and
  runs them, and writes the summary.
- **Suites.** Tags, only the p0 cases and those a change touches (`--affected`), retries for cases
  tagged flaky, quarantine, history, and devices in parallel (`--workers`).
- **A live page of the runs**, `turtle monitor`: what each step did, in words, and a button to run a
  case again.
- **English or Chinese.** Write a case in either, and its reports are in the same language. The
  monitor is in English, with a switch to Chinese.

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

## Quick start

You need Node 22.18 or newer, a device, and a test build of your App that turtle can drive:
[docs/app-test-build.md](docs/app-test-build.md). The device is an Android emulator or phone that
adb sees, or an iOS simulator on a Mac with Xcode, booted. Several simulators can run at once; on
one cloned from another, turtle first puts mobilecli's agent there again, once. An iPhone has a
few steps of its own: [docs/real-iphone.md](docs/real-iphone.md).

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

For a case to use tunnel, name it as `net` in the config, and have the device trust tunnel's CA, once.
`npx turtle device prepare` installs it on an iOS simulator; on Android it puts the file in Downloads,
for you to install from Settings. On an iPhone you install it by hand, as there `device prepare` is for
mobilecli's agent. [docs/ca.md](docs/ca.md) has the steps.

Then ask the agent to translate a case, or to test the App against a requirement, and run the cases
with `npx turtle run --all`.

## A turtle project

```
turtle.config.ts     the config, also the Playwright config: device, App, tunnel, AI judge and executor
interrupts.ts        the dialogs that can turn up anywhere, and what closes each
cases/<id>.md        the cases, in natural language
tests/<id>.test.ts   their translations; <id>.<project>.test.ts, one project's own
names.json           what the monitor calls a testID or a request: optional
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
| Runs | `run`, `triage`, `explain` (AI analysis), `monitor`, `quarantine`, `stats` |
| Agents | `agents`, which prints the guide |

`npx turtle --help` lists every option. With `--json`, a command answers in JSON.

## Documentation

| | |
| --- | --- |
| [assets/SKILL.md](assets/SKILL.md) | The guide for coding agents: testing an App, translating a case, locators, assertions, every command, errors, triage, reviewing a run, verifying and writing intents, writing a case md |
| [docs/app-test-build.md](docs/app-test-build.md) | What an App's test build needs for turtle to drive it, on Android, on an iOS simulator and on an iPhone |
| [docs/real-iphone.md](docs/real-iphone.md) | Setting up a real iPhone: signing mobilecli's agent, what to turn on, what to expect |
| [docs/ca.md](docs/ca.md) | tunnel's CA on a device: installing it, and when it is needed again; the proxy of an Android device, and of an iPhone's Wi-Fi |
| [demo/README.md](demo/README.md) | Pond, the demo App, end to end: server, tunnel, emulator or simulator, sign-in, run |
| [demo/e2e/README.md](demo/e2e/README.md) | Pond's turtle project: on Android, an iOS simulator and an iPhone, live and replay, two devices |
| [demo/TRAITS.md](demo/TRAITS.md) | What Pond's pages keep on purpose for turtle to show |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Setting up, where examples come from, tree fixtures, versions |
| [AGENTS.md](AGENTS.md) | Rules for agents working on turtle itself |
