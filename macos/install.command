#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
YUNO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "=========================================="
echo "  YUNO — macOS Setup"
echo "=========================================="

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
  if command -v brew >/dev/null 2>&1; then
    read -r -p "Install Node.js 20 automatically via Homebrew? [Y/n] " INSTALL_NODE
    if [[ "${INSTALL_NODE:-Y}" =~ ^[Yy]$ ]]; then
      brew install node@20
      brew link --overwrite --force node@20 || true
    else
      echo "[YUNO] Please install Node.js >= 20 from https://nodejs.org/ and re-run." >&2
      exit 1
    fi
  else
    echo "[YUNO] Please install Node.js >= 20 from https://nodejs.org/ (or install Homebrew) and re-run." >&2
    exit 1
  fi
fi

echo "[YUNO] Using Node.js $(node -v)"

cd "$YUNO_ROOT"
if [ ! -d "$YUNO_ROOT/node_modules" ]; then
  echo "[YUNO] Installing dependencies..."
  npm install
fi

if [ ! -f "$YUNO_ROOT/apps/core/dist/index.js" ] || [ ! -f "$YUNO_ROOT/apps/mobile/dist/index.html" ]; then
  echo "[YUNO] Building YUNO workspaces..."
  npm run build
fi

node "$YUNO_ROOT/scripts/install-native-host.mjs" || true

echo ""
echo "[YUNO] Setup complete!"
echo "  1. Load apps/extension in Chrome/Edge (Developer mode -> Load unpacked)."
echo "  2. Click the YUNO Extension icon -> Start Server & Launch TV!"
echo ""

read -r -p "Start YUNO Core & open TV browser now? [Y/n] " LAUNCH_NOW
if [[ "${LAUNCH_NOW:-Y}" =~ ^[Yy]$ ]]; then
  npm run start:tv
fi
