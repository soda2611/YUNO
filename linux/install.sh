#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
YUNO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
NODE_BIN="$(command -v node || true)"

if [ -z "$NODE_BIN" ]; then
  echo "[YUNO] Node.js (>=20) is required." >&2
  exit 1
fi

chmod +x "$SCRIPT_DIR/yuno-screen.sh"
"$NODE_BIN" "$YUNO_ROOT/scripts/install-native-host.mjs" || true

SYSTEMD_USER_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
AUTOSTART_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
mkdir -p "$SYSTEMD_USER_DIR" "$AUTOSTART_DIR"

sed -e "s|__YUNO_ROOT__|$YUNO_ROOT|g" -e "s|__NODE_BIN__|$NODE_BIN|g" \
  "$SCRIPT_DIR/yuno-core.service" > "$SYSTEMD_USER_DIR/yuno-core.service"

echo "[YUNO] Installed systemd user service at $SYSTEMD_USER_DIR/yuno-core.service"

systemctl --user daemon-reload
systemctl --user enable --now yuno-core.service

read -r -p "Enable automatic TV Screen launch on desktop login? [y/N] " REPLY
if [[ "${REPLY:-N}" =~ ^[Yy]$ ]]; then
  sed -e "s|__YUNO_ROOT__|$YUNO_ROOT|g" \
    "$SCRIPT_DIR/yuno-screen.desktop" > "$AUTOSTART_DIR/yuno-screen.desktop"
  echo "[YUNO] Autostart desktop entry installed at $AUTOSTART_DIR/yuno-screen.desktop"
else
  echo "[YUNO] Skipped autostart. Launch TV mode anytime with: $SCRIPT_DIR/yuno-screen.sh"
fi

echo ""
echo "[YUNO] Ready! Check service status with: systemctl --user status yuno-core.service"
