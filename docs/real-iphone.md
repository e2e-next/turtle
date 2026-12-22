# turtle on a real iPhone

It has been tried with iOS 27 and Xcode 27.3, on the cable alone: not over Wi-Fi, not on an iPad,
and one iPhone at a time.

1. In `turtle.config.ts`, the project takes `platform: 'ios'` and
   `device: { type: 'real', id: '<udid>' }`; `init` does not write it. `npx mobilecli devices` lists
   the udid. To put snapshots back it needs `appPath` as well, the App's `.app` on this Mac
   ([docs/app-test-build.md](app-test-build.md), section 10).
2. Turn on Developer Mode on the iPhone, and log in to Xcode with an Apple account.
3. Build and sign mobilecli's agent, and install it, with your team's id and a reverse domain of your
   own, both needed the first time alone:

   ```sh
   npx turtle device prepare --project <p> --team <team> --prefix <prefix>
   ```

   A free Apple account will do. It signs for 3 devices at most and for 7 days: after that, run the
   same command again, and build and install the App again as well. A prepare before then keeps that
   day, as Xcode keeps its profile till it has run out.

   It downloads mobilecli's source from GitHub, over HTTPS, by the tag of the version turtle uses,
   and checks no checksum of it; Xcode then fetches the one package it names, FlyingFox, at the
   commit it names. The source, the build and `build.log`, which may have your Apple account's name,
   stay in `~/.cache/turtle/ios-agent` till the next time. Run one at a time.
4. On the iPhone, trust the developer (Settings > General > VPN & Device Management), turn on
   Settings > Developer > Enable UI Automation, and keep it unlocked while turtle drives it.
5. `npx turtle doctor` says what is missing, and till when the agent and the App are signed.
6. For the App's requests to go through tunnel, install tunnel's CA on the iPhone, and, unless the
   App reads `TurtleProxy`, set the iPhone's Wi-Fi proxy to this Mac: `doctor` has the address and
   the port, [docs/ca.md](ca.md#on-a-real-iphone) the steps.

A fill on iOS checks that its field took the focus before it types, and returns once the keyboard is
back, which typing on an iPhone puts away for about 2 s.

On an iPhone sold in mainland China, iOS asks whether the App may use wireless data the first time
it goes online after a fresh install, and every case stops at that alert till it is answered on the
phone. An install over the App, as putting a snapshot back with `appPath` does, keeps the answer.
turtle does not answer it for you: granting a permission is yours to do.

After the cable has been out, iOS may ask on the iPhone for its passcode before XCTest can drive it
again: the first commands wait till it is entered on the phone.

Use a test phone. On a person's own, AutoFill may show their phone number, or other details of
theirs, over a field: a screenshot then has it, and so do a run's report and what an AI step gives
its model. Or turn AutoFill off in Settings. Reports name an iPhone by its model and its udid, not by
the name it was given.
