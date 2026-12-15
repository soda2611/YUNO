# YUNO

**Entertainment, in sync.**  
*Made with care by Hanova.*

YUNO turns a computer (Linux, Windows, or macOS) connected to a TV or monitor into a coordinated entertainment system controlled from your smartphone:

> **Mobile chooses. Core orchestrates. TV comes alive.**

---

## Features

- **YUNO TV OS Browser Extension (`apps/extension`):** Zero-build Manifest V3 extension for Chrome / Edge:
  - **YouTube TV Mode (`content.js`, `cinema.css`):** Runs directly on `https://www.youtube.com/` — hides cluttered chrome during playback while keeping native YouTube playback, live streams, captions, speed, and ads intact, and mirrors the live TV Home feed to the mobile remote.
  - **YouTube Music Adapter (`web_adapter.js`):** Bridges `https://music.youtube.com/` with YUNO controls.
  - **Screen & Web/Game Bridges (`screen_bridge.js`, `game_bridge.js`):** Connects `/screen/*` and general web pages/games to the YUNO controller.
  - **Extension Popup (`popup.html`, `popup.js`):** View connection status and 6-character pairing code, toggle Auto-Attach, and Launch/Exit TV Mode.
- **Smartphone Remote (`apps/mobile`):**
  - React + Vite + Tailwind PWA with dark-first one-handed UI.
  - **YouTube Guest Mode:** Browse Home, Live, Music, Sports, News, Tech, and Channels without an API key or Google login, plus TV Home Sync and live Up Next / related suggestions.
  - **Local Guest Profile:** Watch history, favorites, followed channels, and local PC media stored locally.
- **Authoritative Core Engine (`apps/core`):**
  - Node.js + TypeScript HTTP & WebSocket server (default port `7420`) with playback state machine, multi-room support (`RoomManager`), QR + 6-character pairing, mDNS advertisement, sleep inhibitor, and local media streaming (`YUNO_MEDIA_DIR`).
  - Supports both **zero-cloud LAN mode** and **cloud relay mode** (Render + Vercel + optional Ably Realtime).
- **Fullscreen TV Canvas (`apps/screen`):**
  - React + Vite canvas served at `/screen/` (`IDLE`, `PLAYING`, `OVERLAY`) for local PC media playback and standalone kiosk/fallback mode.

---

## Architecture

```text
YUNO/
├── packages/
│   └── protocol/       # Shared Zod schemas, WebSocket events & command contracts (@yuno/protocol)
├── apps/
│   ├── core/           # Node.js + TypeScript runtime, state machine, rooms, YouTube Guest/API & HTTP/WS server (@yuno/core)
│   ├── mobile/         # React + Vite + Tailwind smartphone remote PWA (@yuno/mobile)
│   ├── screen/         # React + Vite fullscreen TV canvas (@yuno/screen)
│   └── extension/      # Manifest V3 Chrome/Edge extension ("YUNO TV OS")
├── scripts/            # Startup & Native Messaging host scripts (start.mjs, native-host.mjs, install-native-host.mjs)
├── linux/              # Linux / Zorin OS installer, systemd --user service & kiosk launcher
├── windows/            # Windows 10/11 installer (install.bat / install.ps1)
├── macos/              # macOS installer (install.command)
└── docs/               # PRD, feasibility report, architecture & UX specifications
```

---

## Quick Start

**Requirements:** Node.js `>= 20.0.0`

1. Install dependencies and build all workspaces:
   ```bash
   npm install
   npm run build
   ```
2. Start YUNO Core:
   ```bash
   npm start
   ```
   Or start Core **and** automatically launch Chrome/Edge in fullscreen TV Mode (`https://www.youtube.com/` with `apps/extension` loaded):
   ```bash
   npm run start:tv
   ```
   *(Note: `scripts/start.mjs` automatically runs `npm install` or `npm run build` on first run if dependencies or build artifacts are missing.)*
3. **Load the Extension in your regular browser (optional):**
   - Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
   - Click **Load unpacked** and select `apps/extension/`.
   - Open `https://www.youtube.com/` (or `https://music.youtube.com/`).
4. **Pair your phone:**
   - Scan the QR code shown on the TV screen, or open the LAN URL printed by Core and enter the 6-character pairing code.

---

## Fresh-Machine Installers

- **Windows 10 / 11:** Double-click [`windows/install.bat`](windows/install.bat) (runs [`windows/install.ps1`](windows/install.ps1)).
- **macOS:** Double-click [`macos/install.command`](macos/install.command) or run:
  ```bash
  bash macos/install.command
  ```
- **Linux (Zorin OS / Ubuntu / Debian / Fedora / Arch):**
  ```bash
  bash linux/install.sh
  ```
  Installs Node.js 20+ if needed, builds the monorepo, registers the Native Messaging host, sets up `yuno-core.service` (`systemd --user`), and optionally enables TV Mode autostart (`yuno-screen.sh` / `yuno-screen.desktop`).

---

## Configuration (`.env`)

YUNO works out of the box without any API keys. To customize settings, copy `.env.example` to `.env`:

| Variable | Default | Description |
| --- | --- | --- |
| `YUNO_PORT` | `7420` | HTTP / WebSocket server port (`PORT` also supported) |
| `YUNO_DEVICE_NAME` | `Living Room TV` | Display name for the TV/screen |
| `YUNO_DATA_DIR` | `./data` | Directory for persisted sessions, pairing, and library data |
| `YUNO_MEDIA_DIR` | `./media` | Directory scanned for local media playback |
| `YUNO_REGION` | `VN` | 2-letter region code for YouTube feeds |
| `YOUTUBE_API_KEY` | *(empty)* | Optional YouTube Data API v3 key (falls back to Guest Mode) |
| `ABLY_API_KEY` | *(empty)* | Optional Ably Realtime API key for low-latency remote relay |
| `PUBLIC_URL` | *(empty)* | Public base URL when hosting Core remotely |
| `PUBLIC_REMOTE_URL` | *(empty)* | Public URL of the hosted mobile remote (e.g. Vercel) |

---

## Cloud / Relay Deployment

- **Core Relay (`Dockerfile`, `render.yaml`):** Ready to deploy `apps/core` as a Docker web service (e.g., Render `yuno-tv-relay` with health check at `/api/health`).
- **Mobile Remote (`vercel.json`):** Configured to build `@yuno/protocol` + `@yuno/mobile` and serve `apps/mobile/dist` as a static SPA.

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run build` | Build `@yuno/protocol`, `@yuno/core`, `@yuno/screen`, and `@yuno/mobile` |
| `npm start` | Start YUNO Core (`scripts/start.mjs`) |
| `npm run start:tv` | Start YUNO Core and launch fullscreen TV browser with `apps/extension` |
| `npm run dev:core` | Run `@yuno/core` in dev mode |
| `npm run dev:screen` | Run `@yuno/screen` Vite dev server |
| `npm run dev:mobile` | Run `@yuno/mobile` Vite dev server |
| `npm test` | Run Vitest tests (`@yuno/core`) |
| `npm run typecheck` | Run TypeScript checks across all workspaces |

---

## Documentation

- [Product Requirements](docs/prd.md)
- [Technical Feasibility Report](docs/feasibility.md)
- [Architecture & Communication](docs/architecture.md)
- [UX Design Specification](docs/ux-design.md)
- [Contributing Guide](CONTRIBUTING.md)

---

## License

Released under the [MIT License](LICENSE).
