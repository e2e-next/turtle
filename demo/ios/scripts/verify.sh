#!/bin/sh
# Checks Pond for iOS on a device or a simulator, each answer kept short.
#   scripts/verify.sh build device|sim     build Debug into build/ (device: signed by Local.xcconfig)
#   scripts/verify.sh install <udid>       install the last build (a simulator's udid or the iPhone's)
#   scripts/verify.sh launch <udid>        launch Pond, a fresh process
#   scripts/verify.sh ids <udid>           the ids on screen, one per line: id, type, label
#   scripts/verify.sh shot <udid> <name>   a screenshot to $SHOTS/<name>.png, and one 600 high beside
#                                          it, with Android's of the same name, to look at
#   scripts/verify.sh tap <udid> <id>      tap the middle of the element with that id
#   scripts/verify.sh type <udid> <text>   type into the focused field
#   scripts/verify.sh requests [n]         the last n (20) requests to api.pond.test, one line each
# The iPhone needs Turtle Runner (npx turtle device prepare), unlocked, with UI Automation on.
set -eu
cd "$(dirname "$0")/.."
here=$(pwd)
mobilecli=${MOBILECLI:-$here/../../node_modules/.bin/mobilecli}
shots=${SHOTS:-$here/build/shots}
prefix=$(sed -n 's/^BUNDLE_PREFIX *= *//p' Local.xcconfig 2>/dev/null | tail -1)
bundle=${prefix:-io.github.e2e-next}.pond

is_sim() { xcrun simctl list devices | grep -q "$1"; }

case ${1:-} in
build)
  if [ "${2:-}" = sim ]; then sdk=iphonesimulator dir=Debug-iphonesimulator dest="generic/platform=iOS Simulator"; else sdk=iphoneos dir=Debug-iphoneos dest=generic/platform=iOS; fi
  xcodebuild -project Pond.xcodeproj -scheme Pond -configuration Debug -sdk "$sdk" \
    -destination "$dest" -derivedDataPath build -allowProvisioningUpdates -quiet build
  echo "built build/Build/Products/$dir/Pond.app"
  ;;
install)
  if is_sim "$2"; then
    xcrun simctl install "$2" build/Build/Products/Debug-iphonesimulator/Pond.app
  else
    xcrun devicectl device install app --device "$2" build/Build/Products/Debug-iphoneos/Pond.app >/dev/null
  fi
  echo "installed $bundle on $2"
  ;;
launch)
  "$mobilecli" apps terminate "$bundle" --device "$2" >/dev/null 2>&1 || true
  "$mobilecli" apps launch "$bundle" --device "$2" >/dev/null
  echo "launched $bundle"
  ;;
ids)
  "$mobilecli" dump ui --device "$2" | node -e '
    let s = ""; process.stdin.on("data", d => (s += d)).on("end", () => {
      const out = [];
      const walk = n => {
        if (Array.isArray(n)) return n.forEach(walk);
        if (!n || typeof n !== "object") return;
        const id = n.identifier ?? n.resourceId ?? n.id;
        if (typeof id === "string" && id && !/^[0-9A-F-]{36}$/.test(id))
          out.push([id, n.type ?? "", n.label ?? n.text ?? ""].join("\t"));
        Object.values(n).forEach(walk);
      };
      walk(JSON.parse(s));
      console.log(out.join("\n"));
    });'
  ;;
tap)
  xy=$("$mobilecli" dump ui --device "$2" | ID="$3" node -e '
    let s = ""; process.stdin.on("data", d => (s += d)).on("end", () => {
      let hit;
      const walk = n => {
        if (hit || !n || typeof n !== "object") return;
        if (Array.isArray(n)) return n.forEach(walk);
        if (n.identifier === process.env.ID && n.rect) hit = n.rect;
        Object.values(n).forEach(walk);
      };
      walk(JSON.parse(s));
      if (!hit) process.exit(1);
      console.log(Math.round(hit.x + hit.width / 2) + "," + Math.round(hit.y + hit.height / 2));
    });') || { echo "no $3 on screen"; exit 1; }
  "$mobilecli" io tap "$xy" --device "$2" >/dev/null
  echo "tapped $3 at $xy"
  ;;
type)
  "$mobilecli" io text "$3" --device "$2" >/dev/null
  echo "typed"
  ;;
shot)
  mkdir -p "$shots/small"
  "$mobilecli" screenshot --device "$2" --output "$shots/$3.png" >/dev/null
  sips -Z 600 "$shots/$3.png" --out "$shots/small/$3-ios.png" >/dev/null
  android=../design/screens/$3.png
  [ -f "$android" ] && sips -Z 600 "$android" --out "$shots/small/$3-android.png" >/dev/null
  echo "$shots/small/$3-ios.png"
  [ -f "$android" ] && echo "$shots/small/$3-android.png"
  ;;
requests)
  (cd ../e2e && npx --no-install tunnel --base http://127.0.0.1:8101 requests --each --host api.pond.test --last "${2:-20}")
  ;;
*)
  sed -n '2,10p' "$0"
  exit 2
  ;;
esac
