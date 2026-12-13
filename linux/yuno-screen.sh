#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
YUNO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
EXT_DIR="$YUNO_ROOT/apps/extension"
YUNO_URL="${YUNO_SCREEN_URL:-https://www.youtube.com/}"
PROFILE_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/yuno/chromium-profile"
mkdir -p "$PROFILE_DIR"

EXT_ARGS=()
if [ -f "$EXT_DIR/manifest.json" ] && [ "${YUNO_DISABLE_EXTENSION:-0}" != "1" ]; then
  EXT_ARGS=(--load-extension="$EXT_DIR")
fi

BROWSER_BIN=""
for candidate in chromium chromium-browser google-chrome microsoft-edge brave-browser; do
  if command -v "$candidate" >/dev/null 2>&1; then
    BROWSER_BIN="$candidate"
    break
  fi
done

if [ -z "$BROWSER_BIN" ]; then
  echo "[YUNO Screen] No Chromium or Google Chrome binary found in PATH." >&2
  echo "Install Chromium or Google Chrome on Zorin OS, then re-run." >&2
  exit 1
fi

# Start YUNO Core automatically if not already running
if ! curl -fsS "http://127.0.0.1:7420/api/health" >/dev/null 2>&1; then
  NODE_BIN="$(command -v node || true)"
  if [ -n "$NODE_BIN" ] && [ -f "$YUNO_ROOT/scripts/start.mjs" ]; then
    mkdir -p "$YUNO_ROOT/data"
    nohup "$NODE_BIN" "$YUNO_ROOT/scripts/start.mjs" >> "$YUNO_ROOT/data/yuno-core.log" 2>&1 &
  fi
fi

# Wait briefly for YUNO Core to become reachable
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:7420/api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

echo "[YUNO Screen] Launching $BROWSER_BIN in isolated kiosk mode ($YUNO_URL)"
echo "[YUNO Screen] Press Alt+F4 at any time to exit TV mode back to your desktop."

exec "$BROWSER_BIN" \
  --kiosk \
  --user-data-dir="$PROFILE_DIR" \
  --autoplay-policy=no-user-gesture-required \
  --ozone-platform-hint=auto \
  --no-first-run \
  --noerrdialogs \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --check-for-update-interval=31536000 \
  "${EXT_ARGS[@]}" \
  "$YUNO_URL"
