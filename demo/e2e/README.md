# Pond's turtle project

Pond's own cases, run by the turtle of this repository: `turtle-use` is `file:../..`, so build turtle first (`npm run build` at the repository's root) whenever its source changed.

## Once

1. `npm install` here, and `npm ci && npm run build` at the root.
2. Build and install Pond: `cd ../android && ./gradlew assembleDebug`, then `adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-debug.apk`.
3. Start the emulator `Pixel_8_API_35`.
4. Start the server and the tunnel (below), then `npx turtle device prepare --project android-emu`: it puts the tunnel's CA in its Downloads. Install it from Settings: Security & privacy > More security & privacy > Encryption & credentials > Install a certificate > CA certificate, then `tunnel-ca.pem` in Downloads. That is once for an emulator: once a case has gone through the tunnel, `device prepare` says there is nothing to install ([`docs/ca.md`](../../docs/ca.md)).
5. Open a session, `npx turtle session open --project android-emu`: `api.pond.test` is the tunnel's alone, and turtle points the emulator's proxy at the tunnel only while a run or a session lasts. It starts Pond; once onboarding shows, save the App's data as just installed, `npx turtle snapshot save fresh --project android-emu --device emulator-5554`. The cases of onboarding and sign in start from it.
6. Sign in once as u01 (phone `5550101`, code `246810`) and save the App's data: `npx turtle snapshot save u01 --project android-emu --device emulator-5554`. The other cases start from it. Then `npx turtle session close`, which puts the emulator's proxy back. Using Pond by hand later takes a session as well.

`npx turtle doctor` says what is still missing.

## Each time

```sh
(cd ../server && npm start) &          # the Pond server on 127.0.0.1:8787
scripts/tunnel.sh live                 # the tunnel, admin 8101, proxy 8990
curl -X POST http://127.0.0.1:8787/debug/reset   # the seed again, before a full run
npx turtle run --all
```

## AI analysis

The monitor's AI analysis of a failure, and `npx turtle explain`, ask the model the config names as `judge`, and Pond's `turtle.config.ts` names none, so the monitor says so in its place. To try it, copy the `judge` block of [`assets/templates/ai-claude.txt`](../../assets/templates/ai-claude.txt), or of [`ai-codex.txt`](../../assets/templates/ai-codex.txt) for Codex, into the config, beside `net`, and start the monitor again if one is up.

## Live and replay

The base rules send every request for `api.pond.test` to the server: `GET:api.pond.test/*` and the same for POST, PUT and DELETE, each with `--target http://127.0.0.1:8787`. A case's own rules are more specific, so its scenarios and faults still answer first. While those base rules are set, the host never answers from recordings: that is `live`, the way the cases run.

The rules are the tunnel's: each emulator goes through an instance of it of its own, which a run as it starts and a session as it opens make the same as the tunnel again, base rules included. `npx turtle doctor` prints each emulator's instance, its admin URL, for `npx tunnel --base`.

`scripts/tunnel.sh replay` takes the base rules away, for showing recording and replay: the host then answers only from recordings and from a case's rules. `scripts/tunnel.sh stop` stops the tunnel, and its instances with it.

## Pond for iOS

Every case of Pond runs on both projects, `android-emu` and `ios-sim`; `ios-sim` runs them on an iPhone 16 simulator, with Pond for iOS built from [`../ios`](../ios/README.md) without a `Local.xcconfig`, as `io.github.e2e-next.pond`. Several simulators can be booted at once. On one cloned from another, `turtle run` first puts mobilecli's agent there again, once; Pond on it is still the other's, its data with it, till you install it there again.

Once:

1. Boot the simulator, and `npx mobilecli agent install --device <udid>` (about a minute and a half; `turtle run` does it too, where it is missing or another version's). The udid is in `xcrun simctl list devices booted`.
2. Build and install Pond: `xcodebuild -project ../ios/Pond.xcodeproj -scheme Pond -destination 'platform=iOS Simulator,name=iPhone 16' -derivedDataPath ../ios/build build`, then `xcrun simctl install <udid> ../ios/build/Build/Products/Debug-iphonesimulator/Pond.app`.
3. With the server and the tunnel up, `npx turtle device prepare --project ios-sim`. It installs the tunnel's CA in the simulator's trust store. No proxy is set on the simulator, which shares the Mac's network: each launch turtle makes sends Pond's requests through the simulator's own instance of the tunnel, which takes nothing of Pond ([`docs/app-test-build.md`](../../docs/app-test-build.md), section 5).
4. Open a session, `npx turtle session open --project ios-sim`, which starts Pond; once onboarding shows, `npx turtle snapshot save fresh --project ios-sim --device <udid>`.
5. Sign in as u01 (phone `5550101`, code `246810`), `npx turtle snapshot save u01 --project ios-sim --device <udid>`, then `npx turtle session close`.

Then `npx turtle run --all --project ios-sim`; `POND-LOGIN-002` sends a request through the tunnel. `npx turtle device restore --project ios-sim` takes the CA out again, and the proxy Pond kept.

Pond started by hand, from its icon say, goes through the tunnel as well: it reads the argument each launch of turtle's hands it, `-TurtleProxy 127.0.0.1:<port>`, and keeps it.

Where the letter keyboard does not come up on a field, the simulator has taken the Mac's keyboard for a hardware one: `xcrun simctl spawn <udid> defaults write com.apple.keyboard.preferences HardwareKeyboardLastSeen -bool false`, then boot it again.

A case has one ts both projects run, as `POND-ONBOARDING-001` has: Pond for iOS has Android's ids. Where iOS does it another way, the case has a ts of iOS's own beside it, `tests/<id>.ios-sim.test.ts`, which `ios-sim` runs in its place: `POND-LOGIN-001` goes back with Android's BACK button, and on iOS with a swipe in from the left edge.

### On a real iPhone

The same cases run on an iPhone on its cable, with Pond signed by your team and turtle's agent on it ([`../ios/README.md`](../ios/README.md)). In a copy of this directory, so that no udid gets into the repository, the project `ios-sim` keeps its name, as the cases name it, and takes:

```ts
device: { type: 'real', id: '<udid>' },
bundleId: '<your prefix>.pond',
appPath: '<demo/ios>/build/Build/Products/Debug-iphoneos/Pond.app',
```

Pond reads `TurtleProxy`, so the iPhone needs no Wi-Fi proxy. Save `fresh` and `u01` as above. The camera's and the notifications' alerts are in the iPhone's language, and `interrupts.ts` knows the English ones alone.

## Two devices

Device b is the emulator `Pixel_8_API_35_B`, the project `android-emu-b`. Like device a it goes through an instance of the tunnel of its own, with its own rules, state and request log: a run and a session point its proxy there. It needs the tunnel's CA as well, once: `npx turtle device prepare --project android-emu-b`. Both instances send to the same server, so what one device writes the other reads.

## Starting from nothing

To walk turtle's `init` the way a new user does, make an empty directory elsewhere and run `npx turtle init` there; this directory is Pond's finished project.
