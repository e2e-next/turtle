#!/usr/bin/env bash
# Build mobilecli's DeviceKit agent (devicekit-ios) from source under your own
# bundle-id prefix, so a free Apple team can sign it, and install it on an iPhone.
#
#   UDID=<device udid> scripts/build-agent.sh <work dir>
#
# The team and the prefix are DEVELOPMENT_TEAM and BUNDLE_PREFIX in demo/ios/Local.xcconfig, the
# ones Pond is signed with (see Local.xcconfig.example).
#
# Installs one App, "Turtle Runner": the XCUITest runner mobilecli starts, which
# reads and drives any App on the phone. mobilecli finds it by the id's ending
# com.mobilenext.devicekit-iosUITests.xctrunner and by its process name, so both
# stay. The host App "Turtle Agent" (<PREFIX>.turtle-agent) is built, because the
# UI-test target needs one, but not installed: the runner works without it.
set -euo pipefail
: "${UDID:?device udid}"
WORK=${1:?work dir}
LOCAL="$(cd "$(dirname "$0")/.." && pwd)/Local.xcconfig"
[ -f "$LOCAL" ] || { echo "$LOCAL not found: copy Local.xcconfig.example and fill it in" >&2; exit 1; }
setting() { sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*\([^[:space:]]*\).*/\1/p" "$LOCAL" | tail -1; }
TEAM=$(setting DEVELOPMENT_TEAM)
PREFIX=$(setting BUNDLE_PREFIX)
: "${TEAM:?DEVELOPMENT_TEAM is empty in $LOCAL}" "${PREFIX:?BUNDLE_PREFIX is empty in $LOCAL}"
TAG=0.0.38
HOST_ID="$PREFIX.turtle-agent"
TESTS_ID="$HOST_ID.com.mobilenext.devicekit-iosUITests"

mkdir -p "$WORK"
SRC="$WORK/devicekit-ios"
if [ ! -d "$SRC" ]; then
  git clone -q --depth 1 --branch "$TAG" https://github.com/mobile-next/devicekit-ios.git "$SRC"
fi
git -C "$SRC" checkout -q -- .
PBX="$SRC/devicekit-ios.xcodeproj/project.pbxproj"
sed -i '' \
  -e "s/PRODUCT_BUNDLE_IDENTIFIER = \"com.mobilenext.devicekit-ios\";/PRODUCT_BUNDLE_IDENTIFIER = \"$HOST_ID\";/" \
  -e "s/PRODUCT_BUNDLE_IDENTIFIER = \"com.mobilenext.devicekit-iosUITests\";/PRODUCT_BUNDLE_IDENTIFIER = \"$TESTS_ID\";/" \
  -e 's/INFOPLIST_KEY_CFBundleDisplayName = "Screen Stream";/INFOPLIST_KEY_CFBundleDisplayName = "Turtle Agent";/' \
  -e 's/DEVELOPMENT_TEAM = [A-Z0-9]*;/DEVELOPMENT_TEAM = "";/' \
  -e 's/CODE_SIGN_STYLE = Manual;/CODE_SIGN_STYLE = Automatic;/' \
  "$PBX"
grep -q "$TESTS_ID" "$PBX" || { echo "bundle ids not replaced: devicekit-ios $TAG changed?" >&2; exit 1; }

DD="$WORK/dd"
xcodebuild build-for-testing -quiet -project "$SRC/devicekit-ios.xcodeproj" -scheme devicekit-ios \
  -destination "id=$UDID" -derivedDataPath "$DD" DEVELOPMENT_TEAM="$TEAM" -allowProvisioningUpdates

OUT="$DD/Build/Products/Debug-iphoneos"
RUNNER="$OUT/devicekit-iosUITests-Runner.app"
# Xcode gives the runner no display name: the home screen would show its process
# name, which mobilecli needs unchanged. Add one and sign the runner again.
/usr/libexec/PlistBuddy -c "Delete :CFBundleDisplayName" "$RUNNER/Info.plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :CFBundleDisplayName string Turtle Runner" "$RUNNER/Info.plist"
IDENTITY=$(codesign -dvv "$RUNNER" 2>&1 | sed -n 's/^Authority=\(Apple Development: .*\)$/\1/p' | head -1)
codesign -d --entitlements - --xml "$RUNNER" > "$WORK/runner-entitlements.plist" 2>/dev/null
codesign --force --sign "$IDENTITY" --entitlements "$WORK/runner-entitlements.plist" "$RUNNER"

xcrun devicectl device install app --device "$UDID" "$RUNNER" > /dev/null
echo "installed $TESTS_ID.xctrunner"
