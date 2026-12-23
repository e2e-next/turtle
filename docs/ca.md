# tunnel's CA on a device

turtle answers an App's requests with tunnel, a proxy that decrypts HTTPS with a certificate
authority of its own. A device has to trust that CA, and a person installs it, once: on an
Android device, as this page says, and on an iPhone ([below](#on-a-real-iphone)); on an iOS
simulator turtle installs it itself ([below](#on-an-ios-simulator)). This page says
where the CA is, when a device needs it again, what `turtle doctor` and `turtle device prepare` say
of it, and what to keep safe.

## Installed once

A device that has decrypted HTTPS through tunnel's CA once is not asked for it again, in any
project on this machine, as long as tunnel signs with the same CA and the device still has it.

"Installed" means more than the tap in Settings. Both of these are needed, each once:

- the CA is installed on the device as a user certificate (`turtle device prepare` puts the file in
  Downloads and prints the steps);
- the App's test build trusts user CAs and pins no certificate
  ([app-test-build.md](app-test-build.md), section 1).

The device's proxy is not among them: turtle sets it while a run or a session lasts
([below](#the-proxy-of-an-android-device)).

What proves it is a request: one HTTPS request of the device that tunnel decrypted.

## What turtle knows of a device

`doctor`'s `ca` line and `device prepare` go by the same three things, the surest first.

| What turtle has | `doctor`'s `ca` line | `device prepare` |
| --- | --- | --- |
| adb reads the device's user certificates, and tunnel's CA is among them | ok: `tunnel's CA is installed` | pushes nothing: `nothing to install` |
| adb reads them, and it is not | degraded: `is not among its user certificates` | puts the CA in Downloads, with the steps |
| adb cannot read them, and turtle saw tunnel decrypt the device's HTTPS through this CA | ok: `tunnel decrypted its HTTPS through this CA, …, last on <day>` | pushes nothing: `nothing to install` |
| adb cannot read them, and turtle saw nothing, or other CAs alone | degraded: `turtle cannot tell whether it trusts tunnel's CA` | puts the CA in Downloads, says why, and says what to do where it is installed already |
| adb cannot read them, turtle saw nothing, or other CAs alone, and the device refused tunnel's certificate | degraded: `the device refused tunnel's certificate for <host> at <time>` | puts the CA in Downloads, with the refusal for why |

Where adb may read the user certificates, turtle goes by them. On a phone's user build and on a
Play image it may not, and neither may a debuggable App's identity: there, turtle goes by what it
saw.

**What turtle saw.** As a case ends and as a session closes, turtle looks in tunnel's log for an
HTTPS request tunnel decrypted since the case or the session began. Where there is one, it keeps
the device's id with the CA's fingerprint and the time in `~/.config/turtle/devices.json`
(`$XDG_CONFIG_HOME/turtle/devices.json` where that is set), each CA the device decrypted through,
as a device keeps several. The file is the machine's, not the project's: another project's turtle
reads it. Deleting it loses nothing but what turtle knows; the next case or session writes it
again.

tunnel's log does not say which device sent a request, so turtle keeps nothing where another device
may have sent it: in a run, another of the run's devices on the same tunnel; in a session, another
session of the same directory with another device on the same tunnel while it was open. A turtle in
another directory that drives another device through the same tunnel at the same time, it cannot
see. Each Android device has a tunnel of its own by default, its instance of the project's tunnel,
whose log has its requests alone; devices share one only with a `tunnel-use` before 3.3.0, which
opens no instances, or where `net.devices` gives several the same tunnel.

**A refused certificate.** tunnel logs a handshake on a host it decrypts that failed, with the
client's address; turtle takes one the client ended with an alert as a refusal of tunnel's
certificate. A refusal on the device's tunnel says what turtle holds, or could not tell, otherwise:

- **turtle saw the device decrypt**: a refusal after the last time it saw that, through any tunnel,
  with no HTTPS of the device decrypted since, makes the `ca` line degraded. It names the host, the
  time and the causes: the device does not trust tunnel's CA any more (removed, or the device
  wiped), or the App's test build trusts no user CA or pins its server's certificate
  ([app-test-build.md](app-test-build.md), section 1). `device prepare` puts the CA in Downloads
  again, `reason: refused`.
- **adb reads the CA among the device's certificates**: the line stays ok and says what the refusal
  may be: one from before the CA went on, as a run or a session may come first, or the App's.
  Nothing is pushed.
- **turtle cannot tell otherwise**: a refusal, whenever it was, is what turtle knows. The `ca` line
  is degraded and says the device refused, for which host and when, that it does not trust
  tunnel's CA or the App's test build does not, and the CA turtle last saw it decrypt through
  where that is another. `device prepare` puts the CA in Downloads, `reason: refused`. Where the
  CA went on after the refusal, the next HTTPS tunnel decrypts of the device ends it.

A refusal is the device's where its requests come from that address, this machine's own, as those
of a run and a session do, or the device's on the network where its proxy is this machine's address
there, and where no other Android device online goes through the same tunnel. The next HTTPS tunnel
decrypts of the device ends it.

**"Cannot tell" is not "not installed".** A phone that has the CA from before turtle kept this, or
installed by hand, reads as one turtle cannot tell of until its first case or session. To check by
eye meanwhile, compare the fingerprint `doctor` and `device prepare` print (SHA-256, whole) with
the one the device shows, then the certificate: on a Pixel, Settings > Security & privacy > More
security & privacy > Encryption & credentials > Trusted credentials > User; on a Galaxy, Settings >
Security and privacy > More security settings > View security certificates > User. Other makers
name these screens otherwise.

In a sandbox that keeps turtle out of `~/.config/turtle`, nothing is kept, and every such device
stays one turtle cannot tell of; a run or a session with a tunnel does not start on an Android
device there, as turtle keeps what its proxy was before it sets its own. `turtle init --codex`
writes a permission profile that lets Codex write there.

## The proxy of an Android device

A run as it starts and a session as it opens point the device's proxy at its own tunnel, where
`turtle.config.ts` names one: an emulator's at `10.0.2.2`, a phone's at `127.0.0.1`, which
`adb reverse` forwards to this machine. As the run ends, however it is stopped but by a `kill -9`,
or the session closes, the proxy and the forwarded port are back as they were. Runs and sessions of one project on one
device share them, and the last to end puts them back. It is the whole device's proxy: every App's
requests go through tunnel meanwhile.

- **Between runs the App goes to its real backend.** To use it by hand through tunnel, to sign in
  for a snapshot say, open a session first, `npx turtle session open`, and close it after.
- **A proxy of your own**, for the whole device or on its Wi-Fi network, is back as it was after.
  One that reaches the device's own tunnel already is left as it is.
- **A phone taken off its cable** puts its own proxy back, within some 15 s: a run killed, a session
  still open or this machine turned off leaves it with no dead proxy. A few lines of shell do it,
  which turtle starts on the phone as it sets the proxy, and which end with it; a phone restarted
  before then has them no more. Back on the cable, a run or a session that goes on sets tunnel's
  again, and says that what the App asked meanwhile went to its real backend.
- **A run killed with `kill -9`, or a session never closed**, leaves its proxy on a phone that stays
  on its cable, and on an emulator, which has no network then once the tunnel stops. `turtle
  doctor`'s `proxy` line says so; `npx turtle device restore --device <id>` puts back what it was,
  and so does the next run or session before it sets its own. turtle keeps what it was in
  `~/.config/turtle/proxy/`, a file a device.
- **A phone with no network** after turtle was on it: plug it in and run that `device restore`, or
  `adb -s <serial> shell settings put global http_proxy :0`. The proxy is the whole phone's, which
  its Wi-Fi settings do not show, and it is there after a restart. Then join the Wi-Fi network by
  hand once: Android may have stopped joining it by itself, as it found no internet there.
- **A turtle before this one** set the proxy for good, with `device prepare`: the next run, session
  or `device restore` puts back what it was then. A port it forwarded for a proxy of your own stays
  forwarded.
- **Playwright run without `turtle run`** sets no proxy: turtle does not know which device it
  takes.

## Where the CA is

tunnel keeps the CA as two files: `ca.pem`, the certificate a device installs, and `ca-key.pem`,
its private key. `npx tunnel ca info` prints the fingerprint, the day it expires and both paths;
tunnel's health has the fingerprint, which turtle reads.

There is one CA a machine. It lives in the user's config directory, `~/.config/tunnel/`
(`$XDG_CONFIG_HOME/tunnel/`), whatever config directory a tunnel runs with: every project's
`.tunnel/`, every `--config-dir`, and each device's own tunnel, its instance of the project's or
the one `net.devices` names, sign with it. tunnel makes it the first time it is needed and leaves it there; deleting a project's
`.tunnel/` does not take it away.

- **A project that had a CA of its own**, from an older tunnel, in `.tunnel/`: on a machine with no
  CA yet, the first tunnel started in such a project takes its CA over as the machine's, so the
  devices that trust it install nothing. Whichever project starts first, its CA is the machine's:
  start the one whose CA the devices trust first. Once the machine has a CA, a project's own is no longer signed with;
  where it differs, tunnel says so at each start with both fingerprints. Delete the project's two
  files to stop that, or keep signing with them: `npx tunnel serve --ca-dir .tunnel`.
- **Another place**: `--ca-dir <dir>` on `tunnel serve`, or `TUNNEL_CA_DIR`, keeps the CA there; a
  CI image built with one CA points at it.

## When a device needs it again

Three things, and nothing else, take the CA from a device that had it:

1. **The device forgot it.** A factory reset; the certificate removed in Settings, or all of them
   with Clear credentials; an emulator wiped, made anew, or put back to a snapshot from before the
   install.
2. **The machine's CA is another.** `npx tunnel ca reset`; `ca.pem` and `ca-key.pem` deleted
   from `~/.config/tunnel/`; a tunnel started with another `--ca-dir` or `TUNNEL_CA_DIR`; the CA
   expired, ten years after it was made.
3. **Another machine.** Each machine has a CA of its own, so a phone used from two machines
   installs two. They live side by side on the device.

`device prepare` says which it sees: a device it has not seen decrypt on this machine, or one it
saw decrypt through other CAs alone, the last of them named.

**The first, turtle cannot see.** What it saw stays in `devices.json` after the device forgot the
CA, and a device keeps its id through a wipe: `doctor` and `device prepare` say it trusts the CA,
and its cases' HTTPS fails. For such a device, `device prepare` prints tunnel's own command, which
puts the CA in Download again whatever turtle saw:

```sh
ANDROID_SERIAL=<serial> npx tunnel ca install --android --base <tunnel's admin URL>
```

Then install it from Settings as a CA certificate, as the first time.

A team that wants one install for a phone that moves between machines can copy `ca.pem` and
`ca-key.pem` into each machine's `~/.config/tunnel/`. That is a decision about the private key,
below, and turtle does nothing for it.

## On an iOS simulator

A simulator trusts tunnel's CA from its own trust store, and turtle installs it there itself:
`npx turtle device prepare --project <the iOS project>` runs `xcrun simctl keychain <udid>
add-root-cert` with the CA of the simulator's tunnel, an instance of the project's, the simulator
booted. It reads the trust store first, by the certificate's SHA-256, which is tunnel's
`ca_fingerprint`, and installs nothing where the CA is there already. The App sees it at its next
HTTPS request, with no relaunch.

- `turtle doctor` has a `ca` line for each simulator: the CA among its trusted roots, or not, with
  `device prepare` to install it.
- No proxy is set on a simulator, which shares the Mac's network: each launch turtle makes sends the
  App's requests through the simulator's tunnel, with no code of the App's
  ([app-test-build.md](app-test-build.md), section 5). `doctor`'s `proxy` line says where to, and
  what becomes of a process turtle does not start.
- `npx turtle device restore --project <the iOS project>` takes out the CA `device prepare`
  installed, and leaves one that was there before it; it also takes the proxy the App kept from
  turtle's launches out of the App's defaults.
- Erasing the simulator, `xcrun simctl erase`, empties its trust store: `device prepare` again.

## On a real iPhone

No command puts a CA on an iPhone: a person does it once, with the iPhone and this Mac on the same
Wi-Fi. Open `http://<the Mac's address>:<tunnel's port>/ca.pem` in Safari, install the profile it
downloads, and trust the CA in Settings > General > About > Certificate Trust Settings. `turtle device
prepare` there puts mobilecli's agent on the iPhone, and no CA. To take the CA off, remove its
profile in Settings > General > VPN & Device Management.

An App that reads `TurtleProxy` ([app-test-build.md](app-test-build.md), section 10) then needs no
proxy set on the iPhone: each launch turtle makes sends its requests over the cable. One that does
not read it needs the iPhone's Wi-Fi proxy, which you set as for Charles or Proxyman:

1. Put the iPhone on the Wi-Fi network this Mac is on.
2. `npx turtle doctor` has the address and the port to set in its `proxy` line, and so has `device
   prepare`.
3. On the iPhone, Settings > Wi-Fi > (i) beside the network > Configure Proxy > Manual: Server is
   that address, Port that port, Authentication off. Save.
4. Open any page in Safari on the iPhone. `npx tunnel requests --each --last 5`, at the project's
   tunnel, then has a request whose client is the iPhone. Where Safari hangs instead, the iPhone
   does not reach this Mac: it is on another network, or the network keeps its devices apart, as a
   guest or an office network may.
5. Once you are done, set Configure Proxy back to Off.

While it is set, all the iPhone sends on that network goes through tunnel, which reads the hosts it
decrypts alone. **With tunnel stopped, or this Mac asleep or away, the iPhone has no internet on that
network** till the proxy is Off or tunnel is back. The proxy is that network's: on another, or on
cellular, the App goes to its real backend. Where this Mac's address changes, `doctor` has the new
one, to set again.

Where tunnel has had no request at all, a session's commands say so, and a run does, in its output,
in the failed step's `logs.txt` and in `trace.md`: look at the proxy, the network and the address
first. It fails nothing by itself, as an App may have made no request.

Both ways go through the project's tunnel, not an instance.

## The private key

Whoever has `ca-key.pem` can read the HTTPS of every device that trusts this CA, on any network
they share with it: the App under test, the browser, and every other App that trusts user CAs.

- Keep it out of git. It is in `~/.config/tunnel/`, outside every project; a project's `.tunnel/`
  that an older tunnel gave a CA of its own still holds a key, and is not committed: check that
  `.gitignore` has it, or delete its two CA files.
- Do not send it with the repository, in an archive of it, or to another person, unless sharing the
  CA is what the team decided.
- Use the devices that trust it for testing.
- If it got out: `npx tunnel ca reset` makes a new CA for the machine; the tunnel it reaches signs
  with the new one at once, its devices' instances too, and a tunnel running on another admin port
  with the old one until it is started again. Every other machine that
  holds a copy of the old key needs the new one, or a reset of its own, and every device removes
  the old CA and installs the new.

## Taking the CA off a device

When a device is no longer used for testing, on a Pixel: Settings > Security & privacy > More
security & privacy > Encryption & credentials > Trusted credentials > User, the certificate, then
remove it. Clear credentials, on the Encryption & credentials screen, removes every user
certificate. Its proxy needs nothing: with no run and no session on the device, it is the device's
own.
