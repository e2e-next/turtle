# Pond for iOS

The iOS twin of `../android`: the same pages, texts, ids and requests, in SwiftUI (Messages and Chat in UIKit), as [`CONVENTIONS.md`](CONVENTIONS.md) says. Its accessibility identifiers are the Android ids, `page_element` in snake_case, as `../TRAITS.md` and `../android` have them. It is being built page by page; the tabs not done yet show "On its way".

## Build

Xcode 26.2, nothing else. Copy `Local.xcconfig.example` to `Local.xcconfig` (git ignores it) and set your team and a bundle id prefix of your own: explicit App IDs are unique worldwide, so `io.github.e2e-next` belongs to whoever registered it first.

```sh
scripts/verify.sh build device   # or: build sim
scripts/verify.sh install <udid> # the iPhone's or a simulator's, from mobilecli devices
```

## Network

The App calls `https://api.pond.test`, which only Pond's tunnel answers (`../e2e/scripts/tunnel.sh live`, proxy port 8990), so the tunnel's CA has to be trusted.

- **iPhone**, once: Wi-Fi → Configure Proxy → Automatic, URL `http://<the Mac's IP>:8998/pond.pac` (a PAC sending only `*.pond.test` to the tunnel), or Manual, the Mac's IP and 8990. Install the tunnel's CA (`http://<the Mac's IP>:8990/ca.pem` in Safari) and turn on full trust for it in Settings → General → About → Certificate Trust Settings.
- **Simulator**, which uses the Mac's network: Pond sends every request through the proxy in its user default `TurtleProxy`, and the simulator trusts the CA from its keychain. turtle does both: `npx turtle device prepare --project ios-sim` (in `../e2e`) installs the CA, and each launch turtle makes passes `-TurtleProxy 127.0.0.1:<port>`, the port of the simulator's own instance of the tunnel, which Pond keeps for a launch without it. By hand:

  ```sh
  xcrun simctl keychain <udid> add-root-cert ~/.config/tunnel/ca.pem
  xcrun simctl launch <udid> io.github.e2e-next.pond -TurtleProxy 127.0.0.1:8990
  ```

  `defaults write io.github.e2e-next.pond` through `simctl spawn` does not reach Pond's own defaults, which are in its data container.

## Driving it

turtle's driver, mobilecli, works on a simulator once `mobilecli agent install --device <udid>` has put its agent there. On an iPhone signed by a free personal team, `scripts/build-agent.sh` builds and installs that agent under your own prefix; the iPhone needs Settings → Developer → Enable UI Automation, and to stay unlocked. `scripts/verify.sh` (`ids`, `tap`, `shot`, `requests`) is what the port is checked with.
