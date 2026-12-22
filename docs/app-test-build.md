# A test build turtle can drive

What an App's test build needs so that turtle's cases run against it on an Android emulator or an
iOS simulator, on a developer's machine or in CI: sections 1 to 3 on Android, section 4 on both,
sections 5 to 9 on an iOS simulator, and section 10 on a real iPhone. Each item
says why it matters, what to do, and how to check it. None of it belongs in a release build.

## 1. Its HTTPS goes through tunnel: no certificate pinning, and user CAs trusted

turtle answers the App's requests with tunnel, a proxy that decrypts HTTPS with a CA of its own.
That CA is installed on the device as a user certificate.

- **No pinning.** A pinned App refuses tunnel's certificates, and every request it sends fails.
  Leave the `<pin-set>` out of the test build's network security config, and turn off the
  pinning library, OkHttp's `CertificatePinner` say, in that build.
- **Trust user CAs.** An App that targets API 24 or later trusts the system's CAs alone, unless
  its network security config says otherwise. In the test build:

  ```xml
  <!-- res/xml/network_security_config.xml, which the manifest names as
       android:networkSecurityConfig="@xml/network_security_config" -->
  <network-security-config>
    <debug-overrides>
      <trust-anchors>
        <certificates src="system" />
        <certificates src="user" />
      </trust-anchors>
    </debug-overrides>
  </network-security-config>
  ```

  `debug-overrides` hold only in a debuggable build, which the snapshots need anyway (section 3).
- **The system's proxy.** turtle points the device's proxy at tunnel while a run or a session
  lasts. OkHttp and `HttpURLConnection` follow it; a client that does not, a socket of its own or a stack with its
  own DNS, goes past tunnel, and nothing a case says of the network holds for it.
- **Check:** `turtle doctor` has a `proxy` and a `ca` line for each device. Under replay, a
  request whose answer is empty in tunnel's log, and not decrypted, is one the App did not let
  tunnel answer. [ca.md](ca.md) has what the `ca` line says, where the CA is and when a device
  needs it again.

## 2. Its controls have testIDs

A case finds what it taps and checks by testID first. A text changes with the language and the
copy, and a place with the layout; an id stays.

- **Views:** an `android:id` on each control a case taps or reads, and on each part of a list's
  item that it reads: the same id in every item, `item_title` say.
- **Compose:** `Modifier.testTag("…")` on the control, and at the root of the screen
  `Modifier.semantics { testTagsAsResourceId = true }`, so that UiAutomator, and turtle, see the
  tags as resource ids. A `Dialog`, a `Popup` and a bottom sheet are windows of their own: their
  content's root needs it again.
- A control a case needs with no id is no case turtle writes: the agent that translates the md
  stops and asks for one, rather than find it by its place.
- **Check:** `turtle observe` marks a control with no id `[needs a testID]`.

## 3. An emulator installs it, over itself, and turtle can save its data

- **The emulator's ABI.** arm64-v8a on an Apple silicon machine, x86_64 on most CI runners: a
  build that filters its native libraries to a phone's ABI alone does not install, or crashes as
  it loads them. Leave the emulator's in `abiFilters`, or build a universal APK.
- **One debug key.** The team's and CI's builds signed with the same debug keystore install over
  each other with the App's data kept (`adb install -r`). A build signed with another key fails
  with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, and only an uninstall, which drops the data, gets
  past it.
- **Debuggable.** turtle's snapshots save and put back the App's data with `run-as`, which works
  on a debuggable App alone: `isDebuggable = true` in the test build type. A case starts from a
  snapshot, logged in say, and a snapshot saved on one emulator works on another of the same
  system image and the same build, unless the App encrypts its session by a key of the device's
  Android Keystore, EncryptedSharedPreferences or Tink say: no other device can read it, and the
  App logs in once on each device.
- **Check:** `turtle doctor` has an `app` line for each device; `turtle snapshot save <name>`
  saves one.

## 4. Its analytics SDK uploads soon

An analytics SDK keeps the events and sends them in batches, when it has enough, after a time, or
when the App goes to the background. A case that checks an event, with `toHaveItem`, waits for
the upload in the step that makes the event, up to its timeout: each such check takes as long as
the SDK waits, and an SDK that uploads only in the background cannot be checked in a step that
does not send the App there.

- **Upload at once, or every few seconds.** In the test build, set the SDK's batch to one event, or
  its flush interval to a few seconds; most SDKs take both as options at their start.
- **Through tunnel.** The upload's host goes through the system's proxy and trusts tunnel's CA as
  the App's own requests do (section 1; on iOS, the SDK's `URLSession` goes there as the App's
  does, section 5): an SDK that pins its host, or has a client of its own, is
  one turtle sees only as a CONNECT, or not at all, and no event of it can be checked.
- **Check:** in a session, do what makes an event, then `turtle requests --key <the upload's key>`:
  the upload is listed within seconds, a `POST`, and `turtle requests <its seq>` shows the events
  in its body.

## 5. On an iOS simulator, its requests go through tunnel with no code of its own

A simulator shares the Mac's network, and turtle sets no proxy on it, which would be the whole
Mac's. Each launch turtle makes, `xcrun simctl launch`, has the App load a small library as it
starts (`DYLD_INSERT_LIBRARIES`), which sends the process's `URLSession` requests through the
simulator's own tunnel: those of the App and of its SDKs, of a default or an ephemeral
configuration and of `URLSession.shared`. The build has nothing to do for it, and nothing is left on
the simulator. turtle makes the library once, in a second or two, with Xcode's compiler, from
`assets/ios/turtle-proxy.m` in its package, and keeps it in `~/.config/turtle/ios`.

- **What goes past tunnel.** What no such `URLSession` sends: a web page in the App (`WKWebView`),
  `Data(contentsOf:)`, the downloads of a background configuration, a networking library with
  sockets of its own. turtle sees none of it, and no rule answers it. A proxy the App sets on a
  configuration itself stays the App's.
- **A WebSocket does not connect.** The App's `URLSessionWebSocketTask` goes to tunnel too, which
  carries none on a connection it reads: `ws://`, and `wss://` to a host it decrypts, fail with
  `NSURLErrorBadServerResponse` (-1011), and the request log has nothing of them. `wss://` to a host
  tunnel does not decrypt connects.
- **`127.0.0.1` goes to tunnel as well**: what the App fetches from a development server on this
  Mac, or from a server it runs itself. In replay mode, tunnel answers a request that no rule and no
  recording has with 404, there as elsewhere: a `passthrough` rule sends it on.
- **Optional: a process turtle does not start.** One started from the App's icon, by a link or by
  the system, or running already as `turtle session open --attach` finds it, has no library, and
  its requests go to their real servers. To have them go through tunnel too, the test build reads
  the argument each launch of turtle's also hands the App, `-TurtleProxy 127.0.0.1:<port>`, the
  same proxy, which iOS puts in the App's `UserDefaults`, and keeps it there for a process with no
  argument:

  ```swift
  // The test build alone: the URLSession the App sends its requests with
  #if DEBUG
  let defaults = UserDefaults.standard
  if let proxy = defaults.string(forKey: "TurtleProxy"),
     let colon = proxy.lastIndex(of: ":"),
     let port = NWEndpoint.Port(String(proxy[proxy.index(after: colon)...])) {
      defaults.set(proxy, forKey: "TurtleProxy")
      let host = NWEndpoint.Host(String(proxy[..<colon]))
      configuration.proxyConfigurations = [
          ProxyConfiguration(httpCONNECTProxy: .hostPort(host: host, port: port))
      ]
  }
  #endif
  ```

  `proxyConfigurations` is iOS 17's; before it, `connectionProxyDictionary` with `HTTPEnable`,
  `HTTPProxy`, `HTTPPort` and the same three of `HTTPS`. In such a process each `URLSession` needs
  it, those of the App's SDKs too, for tunnel to see their requests.

  The proxy kept outlives turtle: a launch of a person's goes through it, and fails once that
  tunnel is stopped. `npx turtle device restore --project <the iOS project>` takes it out of the
  App's defaults.
- **The CA.** `turtle device prepare` installs tunnel's CA in the simulator's trust store, which
  the App trusts as it trusts the system's: nothing to do in the build but no pinning, as in
  section 1. [ca.md](ca.md) has the rest.
- **Check:** in a session, `turtle requests` lists what the App sends. `turtle doctor` has a `proxy`
  line for each simulator: where turtle's launches send the App's requests, and whether a process
  started otherwise goes there, which it does where the App kept the proxy from a launch, or its
  build names `TurtleProxy`. A Release build may compile so short a name into its code, where
  turtle cannot find it till a launch of turtle's. Where the library cannot be made, as with no
  Xcode, the line is blocked, and a run and a session do not start.

## 6. On an iOS simulator, no pinning, and ATS as it is

tunnel's CA is in the simulator's trust store (section 5), so the App trusts tunnel's certificates
as it trusts any site's, unless it checks them itself.

- **No pinning.** Leave out of the test build whatever pins a certificate or a key:
  - a `URLSessionDelegate` that checks the server's trust itself;
  - Alamofire's `ServerTrustManager`, or TrustKit;
  - `NSPinnedDomains` in the Info.plist's `NSAppTransportSecurity`.

  A pinned App refuses tunnel's certificates, and every request it sends fails.
- **ATS needs nothing.** App Transport Security takes the certificates tunnel makes, which its
  trusted CA signs: Pond for iOS has no ATS exception, and tunnel decrypts its requests. An
  exception, `NSExceptionDomains` or `NSAllowsArbitraryLoads`, is for a host the App calls over
  plain HTTP, in any build, not for tunnel.
- **Check:** `turtle doctor`'s `ca` line for the simulator, then in a session
  `turtle requests`: the App's requests are listed with their answers, decrypted.

## 7. On iOS, its controls have accessibility identifiers

A case finds what it taps and checks by testID first, which on iOS is the accessibility
identifier. Give each control the same name as its Android id, and one ts runs on both.

- **SwiftUI:** `.accessibilityIdentifier("login_submit")` on the control. **UIKit:**
  `view.accessibilityIdentifier = "login_submit"`.
- **A control is one element**, with its id on it. A group whose children have ids of their own,
  a row with `item_title` say, is a container: `.accessibilityElement(children: .contain)`, then
  its id. Give it `.isButton` where it is tapped as a whole.
- **A row and its text.** A button's label is its text, and the tree often has the text again
  inside it, with the same name: `getByText` takes the innermost, and a case taps the row by its id.
- **A text field has no child.** What Android shows as a label inside the field is the field's own
  accessibility label on iOS.
- **A toggle** is `.isToggle` with `.isSelected` when on, and sets no `accessibilityValue`: the tree
  then reads it as a Switch whose value is 1 or 0, which `toBeChecked` reads.
- **Icons:** `Image(decorative: "ic_close")`. A plain `Image("ic_close")` is in the tree, labelled
  with the asset's name, and on most pages `.accessibilityHidden(true)` does not take it out (the
  next point).
- **A text that is drawn and must stay out of the tree**, on a card behind another say, has no id
  and is drawn in a `Canvas`, or is a `UILabel` in a UIKit view with
  `accessibilityElementsHidden = true`. A SwiftUI `Text` hosted in such a view stays in the tree:
  draw it in a `Canvas`. `.accessibilityHidden(true)` is not enough: the tree is XCUITest's, not
  the elements VoiceOver reads.
  - `.accessibilityHidden(true)` and `.opacity(0)` took a text out of the tree only in a
    `ScrollView`, and there not in a `LazyVStack` or a container
    (`.accessibilityElement(children: .contain)`) inside it; a container around the `ScrollView`
    changed nothing. On a page with no `ScrollView`, in a `NavigationStack` or a `TabView` too, and
    in a `List`, the text stayed.
  - `.accessibilityElement(children: .ignore)`, and UIKit's `isAccessibilityElement = false`, left
    the texts in the tree, in a `ScrollView` too.
  - A text that is not to be seen at all is out of it with `.hidden()`, or UIKit's `isHidden` or
    `alpha = 0`.
- **What turtle takes as visible** is a node in the tree, with a size, on the screen, and within
  the scroll view or list it is in. So a text scrolled out of sight, one on the page under a pushed
  one, and one on another tab of a `TabView` is hidden. Where turtle and the eye differ:
  - a text another view covers is visible to turtle;
  - so is a text `.clipped()` cuts off: the tree has its whole frame, and nothing of the clip;
  - so is a text at `.opacity(0)` that stays in the tree (above);
  - a text `.accessibilityHidden(true)` takes out of the tree, in a `ScrollView` (above), is drawn,
    and hidden to turtle: `getByText` does not find it, and `toBeHidden()` holds;
  - the page behind a half-height sheet, dimmed but seen, is not in the tree, and hidden.

  All this as tried on an iOS 18.3 simulator.
- A control a case needs with no id is no case turtle writes, as on Android.
- **Check:** `turtle observe` marks a control with no id `[needs a testID]`.

## 8. A simulator build installs over itself, and turtle can save its data

- **A build for the simulator.** A device's `.ipa` does not install on a simulator:

  ```sh
  xcodebuild -scheme <scheme> -configuration Debug -sdk iphonesimulator -derivedDataPath build
  xcrun simctl install <udid> build/Build/Products/Debug-iphonesimulator/<App>.app
  ```

  An install over the App keeps its data. The project's device is the simulator's udid, which
  `xcrun simctl list devices` shows.
- **Snapshots.** `turtle snapshot save` saves the App's data container and its own keychain items,
  by the access groups Xcode's simulator build writes into its executable: no debug flag, no
  `run-as`. The keychain's items come back only on the simulator they were saved on, as each
  simulator encrypts its own: on another, turtle restores the container, clears the App's
  keychain items and says so, and the App signs in once there. An App Group's shared container
  is not in a snapshot.
- **Permissions.** `app.grantPermissions(['location'])` grants by `xcrun simctl privacy`, before
  `app.launch()`. Camera and notifications cannot be granted so: their alert is closed by an
  interrupt.
- **Check:** `turtle doctor` has an `app` line for each simulator, the App and its version;
  `npx turtle snapshot save <name> --project <the iOS project>` saves one.

## 9. On iOS, it logs with Logger, and takes the launch turtle makes

- **Logs.** turtle reads the App's lines from the simulator's log: those of `Logger` and `os_log`,
  `NSLog`, Swift's fatal errors and an uncaught exception. `print()` writes nowhere turtle reads:
  a test build that wants its lines in a failure's evidence logs with `Logger`.
- **The launch.** turtle starts the App itself, `xcrun simctl launch`, and hands it the project's
  language as `-AppleLanguages` and `-AppleLocale`, the proxy of section 5, and a case's time zone
  as `TZ`. An App that reads its language and time zone as iOS gives them needs nothing more. A
  launch turtle does not make, a link or the system, has none of these but the proxy the App
  kept.
- **Check:** `turtle logs` in a session lists the App's lines.

## 10. On a real iPhone, it is signed for development, and reads `TurtleProxy`

Sections 4 and 7 hold here as on a simulator. The rest is another way, as tried with iOS 27 and Xcode
27.3 on the cable.

- **A development build.** Xcode's Debug configuration, `-sdk iphoneos`, signed by a team the iPhone
  trusts. A build for distribution keeps its data out of this Mac's reach, and turtle then saves no
  snapshot of it and puts none back. With a free Apple account it starts for 7 days, then is built
  and installed again.
- **`TurtleProxy`.** turtle can load no library into an App there, so the App sends its requests
  through tunnel itself. Each launch turtle makes hands it the argument `-TurtleProxy <host>:<port>`,
  which section 5's code reads. The host is this Mac's address over the cable, an IPv6 one with no
  brackets: **split at the last colon**, as that code does, not at the first. An App that does not
  read it talks to its real backend, unless a person sets the iPhone's Wi-Fi proxy, step by step in
  [ca.md](ca.md#on-a-real-iphone). The address leads to tunnel only while the run or the session lasts: an App that
  keeps it, with that code's `defaults.set`, reaches nothing when started by hand afterwards.
- **No pinning, and ATS as it is**, as in section 6. tunnel's CA a person installs and trusts
  ([ca.md](ca.md)).
- **Snapshots.** `turtle snapshot save` saves the App's data container, after 11 s in which iOS writes
  what the App saved last. Putting one back takes the build as well, as iOS keeps the App's
  `UserDefaults` in memory till the App is installed again. So the project in `turtle.config.ts` names
  it, relative to the config:

  ```ts
  device: { type: 'real', id: '<udid>' },
  appPath: '../build/Build/Products/Debug-iphoneos/<App>.app',
  ```

  - turtle installs it over the App that is there, and never uninstalls. **The iPhone has the build
    `appPath` names from then on**: build it again before a run that is to test a change. Where its
    version is another than the one it replaces, turtle says so.
  - It takes 2.6 to 4.9 s for an App of 16 MB. The permissions the App has stay.
  - The keychain is neither saved nor checked. An App that keeps its sign-in there is not signed in by
    a snapshot.
  - A snapshot holds the whole container, the pictures iOS takes of the App's screens for its launch
    among it (`Library/SplashBoard`): what was on the screen may be in it.
  - On a simulator and on Android `appPath` does nothing.
- **Its clock and language.** `-AppleLanguages` and `-AppleLocale` as on a simulator, and a case's
  `timeZone` as `TZ`. A case's `timeFormat` goes in the locale, for this App alone: it reads
  `en-US@hours=h23` say, and sends that one if it sends its locale to a server.
- **Permissions.** No command grants one: `app.grantPermissions()` is `USAGE`, and an interrupt closes
  the alert, which is in the iPhone's language.
- **Logs**, as in section 9, but the iPhone keeps none to read later: turtle listens from the
  session's or the run's start. Till the session closes, what it heard is in the session's directory
  as it came, for its user alone to read; `logs.txt` has it redacted. Where `logs.txt` cannot be
  written, `turtle session close` leaves what was heard as it came and says where: delete it once you
  have read it, as turtle does not.
- **Check:** `turtle doctor` has an `iphone`, an `agent` and an `app` line for it; `turtle requests`
  in a session lists the App's requests.
