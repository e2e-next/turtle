# Pond

Pond (池塘) is turtle's own demo App: an interest community with a small shop. It exists so that turtle's examples, fixtures, docs and first runs have an App anyone may capture and quote.

- `server/`: the backend on this machine, `npm start`
- `android/`: the Android App, `./gradlew assembleDebug`
- `e2e/`: Pond's own turtle project
- `design/`: what the screens follow, their screenshots, and where every image, font and icon comes from
- `TRAITS.md`: the structures kept on purpose for turtle to show; read it before changing a page
- `ios/`: later

## Running it end to end

From the repository's root, with Node 24, an Android SDK with JDK 17, and an emulator `Pixel_8_API_35` (API 35). [`e2e/README.md`](e2e/README.md) has each step in more detail, a second device, and live and replay.

1. turtle and Pond's project: `npm ci && npm run build` at the root, then `npm install` in `demo/e2e`.
2. The server: `cd demo/server && npm start` (127.0.0.1:8787). `curl -X POST http://127.0.0.1:8787/debug/reset` puts the seed back.
3. The tunnel: `cd demo/e2e && scripts/tunnel.sh live`. It sends every request for `api.pond.test` to the server.
4. The emulator: start `Pixel_8_API_35`, then `npx turtle device prepare` in `demo/e2e`. It points the emulator's proxy at its own instance of the tunnel and puts the tunnel's CA in Downloads; install it from Settings as a CA certificate (the path is in `e2e/README.md`), once: [`docs/ca.md`](../docs/ca.md) says when a device needs it again.
5. Build and install: `cd demo/android && ./gradlew assembleDebug`, then `adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-debug.apk`.
6. Sign in once as u01, phone `5550101`, code `246810` (the other seed accounts are in [`server/README.md`](server/README.md)), and save the App's data for the cases to start from: `npx turtle snapshot save u01 --serial emulator-5554` in `demo/e2e`.
7. Run the cases: in `demo/e2e`, `npx turtle doctor` says what is still missing; then reset the server and `npx turtle run --all`.
