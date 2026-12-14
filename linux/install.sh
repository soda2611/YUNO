#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
YUNO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "=========================================="
echo "  YUNO — Zorin OS / Linux Setup"
echo "=========================================="

# 1. Ensure Node.js (>=20) & npm are installed
NEED_NODE=0
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  NEED_NODE=1
else
  NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)"
  if [ "$NODE_MAJOR" -lt 20 ]; then
    NEED_NODE=1
  fi
fi

if [ "$NEED_NODE" -eq 1 ]; then
  echo "[YUNO] Node.js >= 20 not found."
  if command -v apt-get >/dev/null 2>&1; then
    read -r -p "Install Node.js 20 LTS automatically via apt (sudo)? [Y/n] " INSTALL_NODE
    if [[ "${INSTALL_NODE:-Y}" =~ ^[Yy]$ ]]; then
      sudo apt-get update -y
      sudo apt-get install -y curl ca-certificates
      curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
      sudo apt-get install -y nodejs
    else
      echo "[YUNO] Please install Node.js >= 20 and re-run." >&2
      exit 1
    fi
  elif command -v dnf >/dev/null 2>&1; then
    read -r -p "Install Node.js 20 automatically via dnf (sudo)? [Y/n] " INSTALL_NODE
    if [[ "${INSTALL_NODE:-Y}" =~ ^[Yy]$ ]]; then
      sudo dnf install -y nodejs20 || sudo dnf install -y nodejs
    else
      echo "[YUNO] Please install Node.js >= 20 and re-run." >&2
      exit 1
    fi
  elif command -v pacman >/dev/null 2>&1; then
    read -r -p "Install Node.js & npm automatically via pacman (sudo)? [Y/n] " INSTALL_NODE
    if [[ "${INSTALL_NODE:-Y}" =~ ^[Yy]$ ]]; then
      sudo pacman -Sy --noconfirm nodejs npm curl
    else
      echo "[YUNO] Please install Node.js >= 20 and re-run." >&2
      exit 1
    fi
  else
    echo "[YUNO] Please install Node.js >= 20 and re-run." >&2
    exit 1
  fi
fi

NODE_BIN="$(command -v node)"
echo "[YUNO] Using Node.js $(node -v) at $NODE_BIN"

# 2. Install dependencies & build if needed
cd "$YUNO_ROOT"
if [ ! -d "$YUNO_ROOT/node_modules" ]; then
  echo "[YUNO] Installing dependencies..."
  npm install
fi

if [ ! -f "$YUNO_ROOT/apps/core/dist/index.js" ] || [ ! -f "$YUNO_ROOT/apps/mobile/dist/index.html" ]; then
  echo "[YUNO] Building YUNO..."
  npm run build
fi

# 3. Register Native Messaging host & systemd user service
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

read -r -p "Enable automatic TV launch on desktop login? [y/N] " REPLY
if [[ "${REPLY:-N}" =~ ^[Yy]$ ]]; then
  sed -e "s|__YUNO_ROOT__|$YUNO_ROOT|g" \
    "$SCRIPT_DIR/yuno-screen.desktop" > "$AUTOSTART_DIR/yuno-screen.desktop"
  echo "[YUNO] Autostart desktop entry installed at $AUTOSTART_DIR/yuno-screen.desktop"
else
  echo "[YUNO] Skipped autostart. Launch TV mode anytime with: $SCRIPT_DIR/yuno-screen.sh"
fi

echo ""
echo "[YUNO] Ready! Core is running in the background."
echo "[YUNO] Check status anytime: systemctl --user status yuno-core.service"
