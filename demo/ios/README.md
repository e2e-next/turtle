# Pond for iOS

The iOS twin of `../android`: every page, text, id and request of Android's Pond, in SwiftUI, with Messages and Chat in UIKit. Its accessibility identifiers are the Android ids, `page_element` in snake_case, so one turtle case can run on both. It talks to the same server, `../server`, through the same tunnel.

## What to read

- Building it and running it on a simulator or an iPhone: this file.
- Changing a page: [`CONVENTIONS.md`](CONVENTIONS.md), then [`../TRAITS.md`](../TRAITS.md), whose "On iOS" says where iOS does a trait another way.
- Running Pond's cases on a simulator: [`../e2e/README.md`](../e2e/README.md#pond-for-ios).
- What each screen follows: [`../design/README.md`](../design/README.md), with the screenshots in `../design/screens/ios/`.

## What it needs

A Mac with Xcode 26.2 and nothing else: no packages, no third-party code. Pond runs on iOS 17 and up, iPhone only. The server and the tunnel are up, as [`../README.md`](../README.md) steps 1 to 3 say: Pond calls `https://api.pond.test`, which only the tunnel answers. The scripts need Node 22.18 or newer.

## 1. Sign it

A simulator build needs no signing: skip to step 2. Its bundle id is `io.github.e2e-next.pond`, the one Pond's turtle project expects.

For an iPhone, copy `Local.xcconfig.example` to `Local.xcconfig` (git ignores it) and fill in:

- `DEVELOPMENT_TEAM`: your Apple team's id. A free personal team works. The team id never goes in the repository.
- `BUNDLE_PREFIX`: a reverse domain of your own. Pond is then `<prefix>.pond`. A bundle id belongs to one team worldwide, and `io.github.e2e-next` is taken.

`Pond.xcconfig` includes `Local.xcconfig` last, so it overrides the defaults for every build, a simulator's too; the simulator's command below sets `BUNDLE_PREFIX` back on the command line, which wins over both.

## 2. Build it

From `demo/ios`, for an iPhone:

```sh
xcodebuild -project Pond.xcodeproj -scheme Pond -configuration Debug -sdk iphoneos \
  -destination generic/platform=iOS -derivedDataPath build -allowProvisioningUpdates build
```

For a simulator:

```sh
xcodebuild -project Pond.xcodeproj -scheme Pond -configuration Debug -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath build \
  BUNDLE_PREFIX=io.github.e2e-next build
```

`scripts/verify.sh build device` and `scripts/verify.sh build sim` run the same, but keep `Local.xcconfig`'s prefix on the simulator as well. The App is `build/Build/Products/Debug-iphoneos/Pond.app` or `Debug-iphonesimulator/Pond.app`. A free team's provisioning profile lasts 7 days: build and install again when it runs out.

## 3. Install it

```sh
xcrun devicectl device install app --device <udid> build/Build/Products/Debug-iphoneos/Pond.app
xcrun simctl install <udid> build/Build/Products/Debug-iphonesimulator/Pond.app
```

`scripts/verify.sh install <udid>` does whichever fits. `xcrun devicectl list devices` and `xcrun simctl list devices booted` give the udids. On an iPhone, the first install needs Developer Mode on, and your developer trusted in Settings → General → VPN & Device Management.

## 4. Its network

Pond sends every request, the API's and the images', through one `URLSession`, which takes the system's proxy. The tunnel's proxy listens on port 8990 of the Mac; its CA is `~/.config/tunnel/ca.pem` ([`../../docs/ca.md`](../../docs/ca.md)).

### On an iPhone, once

Driven by turtle on the cable, Pond needs no proxy set: each launch hands it `TurtleProxy`, as on a simulator. It keeps the last one, which leads nowhere once turtle is done: to use Pond by hand after that, delete it from the iPhone and install it again. Started by hand, it needs the iPhone and the Mac on the same Wi-Fi:

1. Wi-Fi → the network → Configure Proxy. Either Manual, the Mac's address and 8990, which sends everything through the tunnel and leaves the iPhone offline while the tunnel is down; or Automatic, the URL of a PAC file served from the Mac that sends only `*.pond.test` to the tunnel:

   ```js
   function FindProxyForURL(url, host) {
     return dnsDomainIs(host, ".pond.test") ? "PROXY <the Mac's address>:8990" : "DIRECT"
   }
   ```

2. In Safari, open `http://<the Mac's address>:8990/ca.pem` and install the profile it downloads (Settings → General → VPN & Device Management).
3. Settings → General → About → Certificate Trust Settings: turn on full trust for the tunnel's CA.

On cellular, with no PAC to read, Pond reaches nothing. To give the iPhone back its usual network, turn the proxy off.

### On a simulator

A simulator shares the Mac's network, so no proxy is set on it. Pond reads the user default `TurtleProxy` (`host:port`) and sends every request through it; a launch argument sets it, and Pond keeps it for later launches without one. The simulator trusts the CA from its own keychain.

```sh
xcrun simctl keychain <udid> add-root-cert ~/.config/tunnel/ca.pem
xcrun simctl launch <udid> io.github.e2e-next.pond -TurtleProxy 127.0.0.1:8990
```

That is for a launch by hand. For Pond's cases turtle does both: `npx turtle device prepare --project ios-sim` in `../e2e` installs the CA, and each launch it makes sends Pond's requests through the simulator's own instance of the tunnel, whether Pond reads `TurtleProxy` or not; it passes that instance's port too, which Pond keeps. `defaults write` through `simctl spawn` does not reach Pond's own defaults, which are in its data container.

## 5. Drive it

turtle's driver, mobilecli, works on a simulator once `npx mobilecli agent install --device <udid>` has put its agent there. Several simulators can be booted at once. One cloned from another needs its own put there, once, with `--force` added to that command, or what is sent to the other can reach it; turtle does that itself.

On an iPhone, turtle builds the agent from mobilecli's source, signs it for your team and installs it. Where the project is one of a real iPhone, with `device: { type: 'real', id: '<udid>' }` in its `turtle.config.ts`:

```sh
npx turtle device prepare --project <the project> --team <your team's id> --prefix <your prefix>
```

`--team` and `--prefix` are the values of `Local.xcconfig`, and needed the first time alone: turtle keeps them in `~/.config/turtle/ios-signing.json`. It installs one App, Turtle Runner, the XCUITest runner mobilecli starts, and says till when it is signed; run it again before that. On the iPhone, turn on Settings → Developer → Enable UI Automation, and keep it unlocked while it is driven. `npx turtle doctor` says what is missing.

## Sign in

Any seed account of [`../server/README.md`](../server/README.md): u01 is phone `5550101`, code `246810`. `curl -X POST http://127.0.0.1:8787/debug/reset` puts the seed back.

## The scripts

- `verify.sh`: build, install and launch Pond, list the ids on screen, tap one, type, take a screenshot beside Android's of the same name, and list the last requests the tunnel saw, each answer short. What the port is checked with.
- `check-ids.ts`: compares the ids of Android's sources with iOS's, page by page; prints the differences and fails on any.
- `strings.ts`: writes `Pond/Resources/en.lproj/*.strings` and `*.stringsdict` from Android's `strings_*.xml`.
- `icons.ts`: writes an imageset in `Assets.xcassets` for each of Android's `ic_*.xml` icons.
- `app-icon.ts`: writes the App icon from Android's adaptive icon, drawn by `svg-to-png.swift`.
- `common.ts`, `vector.ts`: what the generating scripts share, and Android's vectors as SVG.

Run them with `node`, from `demo/ios`. The three that generate files take `--check`, which fails when what is committed is out of date; their output is never edited by hand.
