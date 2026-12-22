# Pond

Pond (池塘) is turtle's own demo App: an interest community with a small shop. It exists so that turtle's examples, fixtures, docs and first runs have an App anyone may capture and quote.

- `server/`: the backend on this machine, `npm start`
- `android/`: the Android App, `./gradlew assembleDebug`
- `ios/`: the iOS App, the Android App's twin with the same pages, ids, texts and requests: [`ios/README.md`](ios/README.md)
- `e2e/`: Pond's own turtle project
- `design/`: what the screens follow, their screenshots, and where every image, font and icon comes from
- `promo/`: the two films in the repository's README, and how they are recorded and composed: [`promo/README.md`](promo/README.md)
- `TRAITS.md`: the structures kept on purpose for turtle to show; read it before changing a page

## Running it end to end

From the repository's root, with Node 24, an Android SDK with JDK 17, and an emulator `Pixel_8_API_35` (API 35). [`e2e/README.md`](e2e/README.md) has each step in more detail, a second device, and live and replay.

1. turtle and Pond's project: `npm ci && npm run build` at the root, then `npm install` in `demo/e2e`.
2. The server: `cd demo/server && npm start` (127.0.0.1:8787). `curl -X POST http://127.0.0.1:8787/debug/reset` puts the seed back.
3. The tunnel: `cd demo/e2e && scripts/tunnel.sh live`. It sends every request for `api.pond.test` to the server.
4. The emulator: start `Pixel_8_API_35`, then `npx turtle device prepare` in `demo/e2e`. It puts the tunnel's CA in Downloads; install it from Settings as a CA certificate (the path is in `e2e/README.md`), once: [`docs/ca.md`](../docs/ca.md) says when a device needs it again.
5. Build and install: `cd demo/android && ./gradlew assembleDebug`, then `adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-debug.apk`.
6. Save the App's data for the cases to start from, in `demo/e2e`. Pond reaches its server only through the tunnel, and turtle points the emulator's proxy there only while a run or a session lasts: `npx turtle session open --project android-emu`, then `npx turtle snapshot save fresh --project android-emu --device emulator-5554` at onboarding. Sign in as u01, phone `5550101`, code `246810` (the other seed accounts are in [`server/README.md`](server/README.md)), `npx turtle snapshot save u01 --project android-emu --device emulator-5554`, and `npx turtle session close`.
7. Run the cases: in `demo/e2e`, `npx turtle doctor` says what is still missing; then reset the server and `npx turtle run --all`.

### On an iOS simulator

On a Mac with Xcode 26.2 and an iPhone 16 simulator, after steps 1 to 3. Several simulators can be booted at once; on one cloned from another, turtle first puts mobilecli's agent there again, once. [`e2e/README.md`](e2e/README.md#pond-for-ios) has each step in more detail.

1. Boot the simulator, and put mobilecli's agent on it, once: `npx mobilecli agent install --device <udid>` in `demo/e2e` (about a minute and a half).
2. Build and install: `xcodebuild -project demo/ios/Pond.xcodeproj -scheme Pond -destination 'platform=iOS Simulator,name=iPhone 16' -derivedDataPath demo/ios/build build`, then `xcrun simctl install <udid> demo/ios/build/Build/Products/Debug-iphonesimulator/Pond.app`.
3. `npx turtle device prepare --project ios-sim` in `demo/e2e`: it installs the tunnel's CA in the simulator's trust store. No proxy is set on the simulator: each launch turtle makes sends Pond's requests through the simulator's own instance of the tunnel.
4. Save Pond's data for the cases to start from: `npx turtle session open --project ios-sim`, then at onboarding `npx turtle snapshot save fresh --project ios-sim --device <udid>`. Sign in as u01, `npx turtle snapshot save u01 --project ios-sim --device <udid>`, and `npx turtle session close`.
5. Run the cases, every one of which runs on both: `npx turtle run --all --project ios-sim`.

On a real iPhone, Pond for iOS is signed by your own team, and turtle hands it the way to the tunnel over the cable: [`ios/README.md`](ios/README.md) has the steps. Pond's turtle project names a simulator; [`e2e/README.md`](e2e/README.md#on-a-real-iphone) says what to change for an iPhone.
