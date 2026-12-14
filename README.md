# YUNO

**Entertainment, in sync.**  
*Made with care by Hanova.*

YUNO transforms an ordinary computer (Linux / Zorin OS or Windows) connected to a television into a coordinated three-device personal entertainment system controlled seamlessly from smartphones:

> **Mobile chooses. PC orchestrates. TV comes alive.**

---

## Features

- **Real YouTube Core + Clean YUNO UI Overlay (`apps/extension`):** Runs directly on `https://www.youtube.com/` via a zero-build Manifest V3 extension — hides cluttered YouTube chrome during playback while keeping native YouTube playback, live streams, captions, speed, and advertisements intact.
- **True Smartphone Remote (`apps/mobile`):**
  - One-handed dark-first interface with smooth shared-element morph transitions, directional tab navigation, and swipe-down minimize.
  - **YouTube Guest Mode:** Browse Home, Live, Music, Sports, News, Tech, and Channels **without any API key or Google login**.
  - **TV Home Sync:** Automatically mirrors the live YouTube homepage from the TV browser onto the mobile remote.
  - **Live Up Next & Suggestions:** Shows YouTube's related videos for whatever is currently playing on TV, with an **Autoplay Next** toggle (auto-advance to top suggestion or pause cleanly at the end of a video).
  - **Local Guest Profile:** Watch history, favorites, followed channels, and local PC media stored locally on your PC.
- **Authoritative Local Engine (`apps/core`):** Node.js + TypeScript WebSocket & HTTP server managing pairing (QR code + 6-character code), multi-controller sync, session recovery, and local media streaming — **zero cloud dependency** for LAN playback.
- **Fallback / Local Media Canvas (`apps/screen`):** Fullscreen TV canvas (`IDLE`, `PLAYING`, `OVERLAY`) for local PC media files (`.mp4`, `.webm`, `.mp3`, etc.) or standalone Chromium kiosk mode.

---

## Architecture

```text
YUNO/
├── packages/
│   └── protocol/       # Shared Zod schemas, WebSocket events & command contracts
├── apps/
│   ├── core/           # Node.js + TypeScript runtime, state machine, YouTube Guest/Search & HTTP/WS server
│   ├── mobile/         # React + Vite + Tailwind smartphone controller PWA
│   ├── screen/         # React + Vite fullscreen TV canvas (local media & kiosk fallback)
│   └── extension/      # Manifest V3 Chrome/Edge extension (YouTube TV overlay & Home sync)
├── linux/              # Non-destructive Zorin OS / systemd --user installer & kiosk launcher
└── docs/               # PRD, feasibility report, architecture & UX specifications
```

---

## Quick Start (One-Click from Browser Extension)

1. Install once (automatically builds & registers the Native Messaging host for Chrome / Edge):
   ```bash
   npm install
   ```
2. Load `apps/extension/` once in `chrome://extensions` or `edge://extensions` (**Developer mode → Load unpacked**).
3. **Click the YUNO Extension icon → `Start Server & Launch TV`** — YUNO Core starts automatically in the background and opens `https://www.youtube.com/` in TV Mode with **one click** (no terminal needed!).

> You can still run `npm start` or `npm run start:tv` from a terminal anytime if you prefer.

### Optional — YouTube Data API v3 Key

YUNO works **100% out of the box without any API key** (including keyword search, Home feed, TV Home Sync, Live, Channels, Related videos, and link pasting via YouTube Guest Mode).

If you optionally want to prioritize the official YouTube Data API v3 for keyword search (with automatic Guest Search fallback), copy `.env.example` to `.env` and add:

```env
YOUTUBE_API_KEY=your_api_key_here
```

### Manual Extension Load (Optional)

If you prefer using your existing Chrome/Edge browser instead of `npm run start:tv`:

1. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `apps/extension/`.
3. Open `https://www.youtube.com/` on the TV browser — YUNO activates automatically when Core is running.

### Pair Your Phone

Scan the QR code displayed on the TV screen (or open the LAN URL printed in the terminal and enter the 6-character pairing code).

---

## Fresh-Machine Installers (Zero Dev Tools Required)

### Windows 10 / 11

Double-click [`windows/install.bat`](windows/install.bat) (automatically installs Node.js LTS via `winget` if missing, builds YUNO, registers One-Click Extension Native Messaging, and offers to launch TV mode).

### macOS

Double-click [`macos/install.command`](macos/install.command) or run:

```bash
bash macos/install.command
```

### Linux (Zorin OS / Ubuntu / Debian / Fedora / Arch)

On a fresh Linux machine (even without Node.js or dev tools installed), run:

```bash
bash linux/install.sh
```

The installer automatically:
- Installs **Node.js 20+** via `apt`, `dnf`, or `pacman` if missing or outdated.
- Runs `npm install` and `npm run build`.
- Registers the Extension **Native Messaging** host (`One-Click Start`).
- Installs & starts `yuno-core.service` as a `systemd --user` background service.
- Optionally enables TV Mode autostart (`~/.local/share/yuno/chromium-profile`, press `Alt+F4` anytime to return to desktop).

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run build` | Build `@yuno/protocol`, `@yuno/core`, `@yuno/screen`, and `@yuno/mobile` |
| `npm start` | Start YUNO Core on port `7420` |
| `npm test` | Run Vitest unit & integration tests (`@yuno/core`) |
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
