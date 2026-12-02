#!/bin/sh
# Starts the tunnel of device a or b and sets Pond's base rules.
#   scripts/tunnel.sh live a     api.pond.test goes to the Pond server on 127.0.0.1:8787
#   scripts/tunnel.sh replay a   no such rule: the host answers only from recordings and cases' rules
#   scripts/tunnel.sh stop a
# Device a: admin 8100, proxy 8990. Device b: admin 8102, proxy 8992. Each keeps its config, state
# and recordings in .tunnel/<device>, which git ignores; both sign with the machine's CA, in
# ~/.config/tunnel.
set -eu
cd "$(dirname "$0")/.."
mode=${1:-live}
device=${2:-a}
case $device in
  a) admin=8100 proxy=8990 ;;
  b) admin=8102 proxy=8992 ;;
  *) echo "device is a or b, not $device" >&2; exit 2 ;;
esac
base=http://127.0.0.1:$admin
server=${POND_SERVER:-http://127.0.0.1:8787}
tunnel() { npx --no-install tunnel --base "$base" "$@"; }

if [ "$mode" = stop ]; then
  # the tunnel serving this admin port
  lsof -ti "tcp:$admin" -sTCP:LISTEN | xargs kill 2>/dev/null || true
  exit 0
fi
# tunnel status looks for a pid file in ./.tunnel, not .tunnel/<device>: ask the admin port instead
if ! curl -sf "$base/__admin__/health" >/dev/null; then
  tunnel serve --admin-port "$admin" --proxy-port "$proxy" --config-dir ".tunnel/$device" --background
fi
tunnel ssl add api.pond.test >/dev/null
for method in GET POST PUT DELETE; do
  if [ "$mode" = live ]; then
    tunnel set "$method" 'api.pond.test/*' --target "$server" >/dev/null
  else
    tunnel rm "$method" 'api.pond.test/*' >/dev/null 2>&1 || true
  fi
done
echo "tunnel $device ($mode): admin $base, proxy port $proxy"
