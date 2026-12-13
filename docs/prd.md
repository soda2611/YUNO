# YUNO — Product Requirements Document (PRD)

**Brand:** YUNO  
**Tagline:** Entertainment, in sync.  
**Category:** Personal Entertainment System  
**Credit:** Made with care by Hanova.  

## 1. Core Philosophy
**Mobile chooses. PC orchestrates. TV comes alive.**

- **Mobile (`YUNO Mobile`):** Primary controller. One-handed discovery, YouTube search/URL paste, instant play/queue, playback & volume control, live session state.
- **PC (`YUNO Core`):** Authoritative runtime engine on Linux (Zorin OS target). Owns session/queue state, pairing, LAN HTTP/WebSocket hub, YouTube API/oEmbed proxy, persistence, and TV display orchestration. Continues playback independently of phone connectivity.
- **TV (`YUNO Screen`):** Pure viewing canvas with three states: `IDLE`, `PLAYING`, and transient `OVERLAY`. Zero complex navigation.

## 2. V1 Scope
- YouTube discovery via keyword search (official Data API v3) and direct URL/ID paste (zero-key oEmbed).
- Fullscreen TV playback via compliant `PlaybackAdapter` (`YouTubeIframeAdapter`).
- Play, pause, seek, next, previous/restart, volume (0–100), mute, stop.
- Queue management: add to end, play next, play queued item, reorder, remove, clear, auto-advance.
- QR code + 6-character pairing code connection over local Wi-Fi.
- Session persistence & recovery across Core or Screen restarts.

## 3. Non-Negotiable Principles
1. No mandatory YUNO account for local LAN usage.
2. No application-injected ads.
3. No cloud dependency for household LAN control.
4. Playback does not depend on smartphones staying connected.
5. No stream extraction or bypassing YouTube playback policies.
6. Non-destructive coexistence with the Linux desktop.
