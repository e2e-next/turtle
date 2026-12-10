# Pond's turtle project

Pond's own cases, run by the turtle of this repository: `turtle-use` is `file:../..`, so build turtle first (`npm run build` at the repository's root) whenever its source changed.

## Once

1. `npm install` here, and `npm ci && npm run build` at the root.
2. Build and install Pond: `cd ../android && ./gradlew assembleDebug`, then `adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-debug.apk`.
3. Start the emulator `Pixel_8_API_35`.
4. Start the server and the tunnel (below), then `npx turtle device prepare --project android-emu`: it points the emulator's proxy at the tunnel, unless it reaches it already, and puts the tunnel's CA in its Downloads; `npx turtle device restore --project android-emu` puts the proxy back. Install the CA from Settings: Security & privacy > More security & privacy > Encryption & credentials > Install a certificate > CA certificate, then `tunnel-ca.pem` in Downloads. That is once for an emulator: once a case has gone through the tunnel, `device prepare` says there is nothing to install ([`docs/ca.md`](../../docs/ca.md)).
5. Save the App's data as just installed, at onboarding: start Pond, and once onboarding shows, `npx turtle snapshot save fresh --serial emulator-5554`. The cases of onboarding and sign in start from it.
6. Sign in once as u01 (phone `5550101`, code `246810`) and save the App's data: `npx turtle snapshot save u01 --serial emulator-5554`. The other cases start from it.

`npx turtle doctor` says what is still missing.

## Each time

```sh
(cd ../server && npm start) &          # the Pond server on 127.0.0.1:8787
scripts/tunnel.sh live                 # the tunnel, admin 8101, proxy 8990
curl -X POST http://127.0.0.1:8787/debug/reset   # the seed again, before a full run
npx turtle run --all
```

## Live and replay

The base rules send every request for `api.pond.test` to the server: `GET:api.pond.test/*` and the same for POST, PUT and DELETE, each with `--target http://127.0.0.1:8787`. A case's own rules are more specific, so its scenarios and faults still answer first. While those base rules are set, the host never answers from recordings: that is `live`, the way the cases run.

The rules are the tunnel's: each emulator goes through an instance of it of its own, which a run as it starts and a session as it opens make the same as the tunnel again, base rules included. `npx turtle doctor` prints each emulator's instance, its admin URL, for `npx tunnel --base`.

`scripts/tunnel.sh replay` takes the base rules away, for showing recording and replay: the host then answers only from recordings and from a case's rules. `scripts/tunnel.sh stop` stops the tunnel, and its instances with it.

## Pond for iOS

The project `ios-sim` runs the cases whose `devices` names it on an iPhone 16 simulator, with Pond for iOS built from [`../ios`](../ios/README.md) without a `Local.xcconfig`, as `io.github.e2e-next.pond`. Once: boot the simulator, `mobilecli agent install --device <udid>`, build and install Pond (`xcodebuild -project ../ios/Pond.xcodeproj -scheme Pond -destination 'platform=iOS Simulator,name=iPhone 16' -derivedDataPath ../ios/build build`, then `xcrun simctl install <udid> ../ios/build/Build/Products/Debug-iphonesimulator/Pond.app`), start it, and once onboarding shows, `npx turtle snapshot save fresh --project ios-sim --device <udid>`. Then `npx turtle device prepare --project ios-sim`, which installs the tunnel's CA in the simulator's trust store; no proxy is set on it, as each launch turtle makes hands Pond `-TurtleProxy 127.0.0.1:<port>`, the simulator's own instance of the tunnel. Then `npx turtle run --case POND-ONBOARDING-001 --project ios-sim`; `POND-LOGIN-002` sends a request through the tunnel. `npx turtle device restore --project ios-sim` takes the CA out again.

A case has one ts both projects run, as `POND-ONBOARDING-001` has: Pond for iOS has Android's ids. Where iOS does it another way, the case has a ts of iOS's own beside it, `tests/<id>.ios-sim.test.ts`, which `ios-sim` runs in its place: `POND-LOGIN-001` goes back with Android's BACK button, and on iOS with a swipe in from the left edge.

## Two devices

Device b is the emulator `Pixel_8_API_35_B`, the project `android-emu-b`. Like device a it goes through an instance of the tunnel of its own, with its own rules, state and request log: `npx turtle device prepare --project android-emu-b` points its proxy there, once. Both instances send to the same server, so what one device writes the other reads.

## Starting from nothing

To walk turtle's `init` the way a new user does, make an empty directory elsewhere and run `npx turtle init` there; this directory is Pond's finished project.
