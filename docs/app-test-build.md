# A test build turtle can drive

What an App's test build needs so that turtle's cases run against it on an emulator, on a
developer's machine or in CI: sections 1 to 4 on Android, section 5 on an iOS simulator. Each item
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
- **The system's proxy.** turtle points the device's proxy at tunnel. OkHttp and
  `HttpURLConnection` follow it; a client that does not, a socket of its own or a stack with its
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
  the App's own requests do (section 1): an SDK that pins its host, or has a client of its own, is
  one turtle sees only as a CONNECT, and no event of it can be checked.
- **Check:** in a session, do what makes an event, then `turtle requests --key <the upload's key>`:
  the upload is listed within seconds, a `POST`, and `turtle requests <its seq>` shows the events
  in its body.

## 5. On an iOS simulator, its requests go through the proxy turtle hands it

A simulator shares the Mac's network, and turtle sets no proxy on it, which would be the whole
Mac's. Each launch turtle makes, `xcrun simctl launch`, hands the App the proxy of the simulator's
own tunnel as a launch argument, `-TurtleProxy 127.0.0.1:<port>`, which iOS puts in the App's
`UserDefaults`. The test build reads it and sends its requests through it.

- **Read it, and keep it.** A launch turtle does not make, a link that starts the App or the system
  starting it, has no launch argument: the App keeps the last one in its own defaults and goes by
  that.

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
  `HTTPProxy`, `HTTPPort` and the same three of `HTTPS`. Every `URLSession` of the App needs it,
  those of its SDKs too, for tunnel to see their requests.
- **Kept till restore.** The proxy kept outlives turtle: a launch of a person's goes through it,
  and fails once that tunnel is stopped. `npx turtle device restore --project <the iOS project>`
  takes it out of the App's defaults.
- **The CA.** `turtle device prepare` installs tunnel's CA in the simulator's trust store, which
  the App trusts as it trusts the system's: nothing to do in the build but no pinning, as in
  section 1. [ca.md](ca.md) has the rest.
- **Check:** `turtle doctor` has a `proxy` line for each simulator: ok where the App kept the
  proxy from a launch, or its build names `TurtleProxy`. A Release build may compile so short a
  name into its code, where turtle cannot find it: the line is degraded then until a launch of
  turtle's, and a request tunnel decrypted settles it.
