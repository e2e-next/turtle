# Pond's turtle project

Pond's own cases, run by the turtle of this repository: `turtle-use` is `file:../..`, so build turtle first (`npm run build` at the repository's root) whenever its source changed.

## Once

1. `npm install` here, and `npm ci && npm run build` at the root.
2. Build and install Pond: `cd ../android && ./gradlew assembleDebug`, then `adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-debug.apk`.
3. Start the emulator `Pixel_8_API_35`.
4. Start the server and the tunnel (below), then `npx turtle device prepare`: it points the emulator's proxy at the tunnel and puts the tunnel's CA in its Downloads. Install the CA from Settings: Security & privacy > More security & privacy > Encryption & credentials > Install a certificate > CA certificate, then `tunnel-ca.pem` in Downloads. That is once for an emulator: once a case has gone through the tunnel, `device prepare` says there is nothing to install ([`docs/ca.md`](../../docs/ca.md)).
5. Sign in once as u01 (phone `5550101`, code `246810`) and save the App's data: `npx turtle snapshot save u01 --serial emulator-5554`. The cases start from it.

`npx turtle doctor` says what is still missing.

## Each time

```sh
(cd ../server && npm start) &          # the Pond server on 127.0.0.1:8787
scripts/tunnel.sh live a               # device a's tunnel, admin 8100, proxy 8990
curl -X POST http://127.0.0.1:8787/debug/reset   # the seed again, before a full run
npx turtle run --all
```

## Live and replay

The base rules send every request for `api.pond.test` to the server: `GET:api.pond.test/*` and the same for POST, PUT and DELETE, each with `--target http://127.0.0.1:8787`. A case's own rules are more specific, so its scenarios and faults still answer first. While those base rules are set, the host never answers from recordings: that is `live`, the way the cases run.

`scripts/tunnel.sh replay a` takes the base rules away, for showing recording and replay: the host then answers only from recordings and from a case's rules. `scripts/tunnel.sh stop a` stops the tunnel.

## Two devices

Device b is the emulator `Pixel_8_API_35_B` with a tunnel of its own (`scripts/tunnel.sh live b`, admin 8102, proxy 8992), named in `turtle.config.ts`'s `net.devices`. Both tunnels send to the same server, so what one device writes the other reads.

## Starting from nothing

To walk turtle's `init` the way a new user does, make an empty directory elsewhere and run `npx turtle init` there; this directory is Pond's finished project.
