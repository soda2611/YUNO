# YUNO — Product Architecture & Communication Specification

## 1. System Topology
- **`packages/protocol`:** Shared TypeScript interfaces and Zod schemas (`WsEnvelope`, `MobileCommand`, `CoreToMobileMessage`, `CoreToScreenMessage`, `ScreenToCoreMessage`, `SessionState`).
- **`apps/core` (Node.js + TypeScript, Port `7420`):** Single authoritative source of truth. Serves Mobile SPA (`/`), Screen SPA (`/screen/`), REST API (`/api/*`), and WebSockets (`/ws/mobile`, `/ws/screen`).
- **`apps/screen` (React + TS + Vite):** TV canvas running in Chromium kiosk mode. Decouples UI (`IDLE`, `PLAYING`, `OVERLAY`) from playback via `PlaybackAdapter` (`YouTubeIframeAdapter` in V1).
- **`apps/mobile` (React + TS + Vite + Tailwind CSS):** One-handed controller web app.

## 2. Playback State Machine
Authoritative states owned by `PlaybackEngine` in `YUNO Core`:
- `SCREEN_DISCONNECTED` — Core running, TV screen not yet connected (or disconnected > 3s grace).
- `IDLE` — Screen connected, no active video.
- `LOADING` — Video dispatched via `screen.load`, awaiting `PLAYING` or `BUFFERING`.
- `PLAYING` — Active playback (`systemd-inhibit` active on Linux).
- `PAUSED` — Playback paused; preserves position.
- `BUFFERING` — Temporary network buffering.
- `AD_BREAK` — Best-effort detection when player `video_id` differs from active `QueueItem`; prevents false `ENDED` or scrub errors.
- `ERROR` — Playback/embed error (`101`/`150`/`100`/`153`). Auto-skips after 3s if queue is non-empty (capped at 3 consecutive errors to avoid infinite loops) or returns to `IDLE` after 4s.

## 3. Reliability & Recovery
- **Idempotent Commands:** Every mobile command carries a `commandId` UUID cached by Core (last 500 entries) so retries never double-execute.
- **Persistence:** `data/session.json` atomically persists `currentItem`, `positionSec`, `wasPlaying`, `volume`, `muted`, `queue`, and paired devices.
- **Screen Restart Recovery:** If `YUNO Screen` disconnects and reconnects, Core re-loads `currentItem` at `lastPositionSec`.
- **Phone Disconnect Independence:** Disconnecting all phones never pauses or interrupts TV playback.
