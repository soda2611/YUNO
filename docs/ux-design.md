# YUNO — Stage 3 UX Design Specification

## Visual System ("Nhìn là biết xài")
- **Surfaces:** Obsidian `#090A0F` canvas, Graphite `#131620` cards/sheets, Elevated `#1B1F2E` controls, `1px` hairlines `rgba(255,255,255,0.08)`.
- **Accent:** Electric Blue `#3B82F6` (hover `#60A5FA`) for primary actions, active progress, and focus states.
- **Semantic Status:** Emerald `#10B981` (Connected), Amber `#F59E0B` (Buffering / Ad / Reconnecting), Rose `#F43F5E` (Error).
- **Typography:** Clean sans-serif (`Inter` / system sans), tabular numbers (`tabular-nums`) for timecodes and pairing codes.

## 1. YUNO Mobile (One-Handed Controller)
- **Top Status Header:** Minimal `YUNO` wordmark + clickable connection pill (`TV Ready`, `Playing on TV`, `TV Offline`) opening `StatusModal` (device count, unpair, *"Made with care by Hanova."*).
- **Discover Tab:**
  - Single search & YouTube link bar at top. Pasting a YouTube link resolves immediately into a direct **Play on TV** / **Add to Queue** preview card.
  - Search results show clean cards (16:9 thumbnail + duration badge, title, channel). Tapping a card plays immediately; `+` queues to end; subtle menu/button allows Play Next.
- **Queue Tab:** Shows current track + ordered Up Next list with Play Now, Move Up/Down, Remove, and Clear Queue.
- **Persistent Mini-Player:** Docked directly above the 2-tab bottom navigation (`Discover` | `Queue`) in the thumb zone. Shows thumbnail, title, live progress bar, Play/Pause, and Next. Tapping opens the full-screen `NowPlayingSheet` (large artwork, scrubbable timeline, Previous / Play-Pause / Next, Volume slider + Mute, Stop TV).

## 2. YUNO Screen (10-Foot TV Canvas)
- **`IDLE`:** Calm obsidian canvas. Left column: `YUNO` brand + *"Entertainment, in sync."* + live status pill. Right column: high-contrast QR card (`http://<LAN-IP>:7420/?pair=CODE`) + oversized spaced pairing code (`ABC 123`) + readable LAN URL.
- **`PLAYING`:** 100% fullscreen video, cursor hidden, zero persistent UI chrome.
- **`OVERLAY`:** Restrained bottom-edge gradient HUD triggered by commands, volume changes, pause, buffering, errors, or `ping_overlay`; auto-dismisses after `3.5s` once `PLAYING`.
