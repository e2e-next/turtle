#!/bin/sh
# Starts Pond's tunnel and sets its base rules.
#   scripts/tunnel.sh live     api.pond.test goes to the Pond server on 127.0.0.1:8787
#   scripts/tunnel.sh replay   no such rule: the host answers only from recordings and cases' rules
#   scripts/tunnel.sh stop
# Admin 8101 (not 8100: mobilecli's agent takes that one, on iOS), proxy 8990, its config, state
# and recordings in .tunnel, which git ignores. Each emulator goes through an instance of it, which
# turtle asks for and makes the same as it as a run starts and a session opens: the base rules
# reach the emulators then. Every one signs with the machine's CA, in ~/.config/tunnel.
set -eu
cd "$(dirname "$0")/.."
mode=${1:-live}
admin=8101 proxy=8990
base=http://127.0.0.1:$admin
server=${POND_SERVER:-http://127.0.0.1:8787}
tunnel() { npx --no-install tunnel --base "$base" "$@"; }

if [ "$mode" = stop ]; then
  # the tunnel serving this admin port, and its instances with it
  lsof -ti "tcp:$admin" -sTCP:LISTEN | xargs kill 2>/dev/null || true
  exit 0
fi
if ! curl -sf "$base/__admin__/health" >/dev/null; then
  tunnel serve --admin-port "$admin" --proxy-port "$proxy" --config-dir .tunnel --background
fi
tunnel ssl add api.pond.test >/dev/null
for method in GET POST PUT DELETE; do
  if [ "$mode" = live ]; then
    tunnel set "$method" 'api.pond.test/*' --target "$server" >/dev/null
  else
    tunnel rm "$method" 'api.pond.test/*' >/dev/null 2>&1 || true
  fi
done
echo "tunnel ($mode): admin $base, proxy port $proxy"
