# The three films in the README

`run.gif`, `mock.gif` and `failure.gif`, about 15 s each, with the same films as `run.mp4`, `mock.mp4` and `failure.mp4`. They are recordings of turtle and Pond, edited: `stage.html` draws the captions, the window frames, the click's ring, and the case and the test, from the files the agent wrote; `compose.mjs` scrolls through AI analysis's answer. Each run starts part-way, and a tag gives the speed where it is not the real one, and what was cut. `record.mjs` takes the Device line, with its udid, out of the monitor's page.

- `run`: one sentence to Claude Code, the case and the test it wrote, and `turtle run` playing the test.
- `mock`: one sentence that needs the server to fail, the case and the test it became, the mock in both, and the run on a real iPhone, where the monitor says that a mock answered.
- `failure`: the test of `run` on a build of Pond with a planted crash (`failure.patch`), the category turtle gave the failure, and AI analysis, its answer as it came.

| File | What it does |
|---|---|
| `terminal.tape` | Records Claude Code, with [vhs](https://github.com/charmbracelet/vhs) |
| `record.mjs` | Records one run: the monitor's page and the device's screen, on one clock |
| `run.json`, `mock.json`, `failure.json` | What each film shows, scene by scene, in seconds of the recordings |
| `compose.mjs`, `stage.html` | Draw the films from the recordings: the mp4 at 1920x1200, the GIF at 1200x750 |

The recordings themselves are not in the repository: they are large, and hold what the films leave out.

## Recording again

It takes a Mac with Xcode, `vhs` and `ffmpeg`, Pond's server and tunnel up ([`../README.md`](../README.md)), and, at the root, `npm ci && npm run build` and `npx playwright install chromium`.

1. **The simulator.** One of its own, as its home screen shows once Pond has crashed: `xcrun simctl create "Pond film" "iPhone 16"`. Boot it, install Pond, then:

   ```sh
   xcrun simctl status_bar <udid> override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4 --operatorName ""
   xcrun simctl spawn <udid> defaults write com.apple.keyboard.preferences HardwareKeyboardLastSeen -bool false   # after each boot
   ```

2. **The project.** Its path shows in the terminal, so it is `/private/tmp/pond`, not one under your home: a copy of `demo/e2e` with three of its cases, a git repository of its own, turtle installed from `npm pack`, `init --claude` run, the one project `ios-sim`, which names that simulator, and a `judge` for AI analysis. Run `npx turtle device prepare --project ios-sim`, save the snapshot `u01`, and leave `npx turtle monitor` running. Its `CLAUDE.md` tells Claude Code what the sentence in the film leaves out:

   > Pond is the App under test: a demo social App. The project in turtle.config.ts is `ios-sim`; the snapshot `u01` is a signed-in account, who has a chat with Owen Kessler. The server keeps what earlier runs sent in a chat: a case sends the same plain words each time, and checks the last message. Case ids are POND-\<AREA>-nnn, and the md's words are English.
   >
   > For a request of one sentence, work without stopping for questions or for a review: write the case md, five steps or fewer, with a title of eight words or fewer; translate it in a session on the device; lint, sync and run it once. Keep the test short and plain, with no comments. When its run has passed, close the session and stop there.

3. **The terminal.** In the project, `mkdir -p ../promo-raw/files && vhs <this directory>/terminal.tape`, about 5 minutes. Then copy the case and the test it wrote to `../promo-raw/files/cases` and `../promo-raw/files/tests`.
4. **The run.** Before each recording, put the server's data back: `curl -X POST http://127.0.0.1:8787/debug/reset`. Then, in the project: `node <this directory>/record.mjs --case <id> --udid <udid> --out ../promo-raw/run`.
5. **The failure.** At the root of a checkout, `git apply demo/promo/failure.patch`, build Pond and install it; `git apply -R` takes it out again. Then record with `--out ../promo-raw/failure --analyse`.
6. **The timelines.** Set the seconds in `run.json` and `failure.json` to the new recordings. A scene of a run counts from the first event in its `events.jsonl`, one of the terminal from the start of `terminal.mp4`.
7. **The films.** `node demo/promo/compose.mjs demo/promo/run.json /private/tmp/promo-raw`, and the same with the other two: half a minute each. `--still <second> …` writes single pictures instead, to look at a scene.

### `mock`, on an iPhone

The same steps, but for these:

- The project names an iPhone, as [`../e2e/README.md`](../e2e/README.md#on-a-real-iphone) says, and is `iphone`. It has two of Pond's cases, neither with a mock, and no scenario: the agent finds out by itself that the server has to fail, and how. Its `CLAUDE.md` says that the snapshot `u01` is an account whose cart holds three items, that an address is an American one, and, of the length, "as few steps as it takes". It says nothing of a mock.
- The sentence in `terminal.tape` is "Test that a failed order tells the user", and its last `Sleep` is 260 s: the agent took 3 min 57 s.
- `record.mjs` takes `--iphone`, and records with `devicectl`, at the phone's own size.
- On the phone, turn on Do Not Disturb, and put its keyboard in English, with the globe key in one of Pond's fields. A notification over the App is in the recording: look at the whole of it.

The films are public. Before committing them, look through every scene for a username, a path under your home, an email, a plan's name (Claude Code's banner has it), a udid, a time zone (`session open` prints both), and any App that is not Pond.
