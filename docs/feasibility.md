# YUNO — Technical Feasibility Report

## 1. YouTube Playback (`YouTube IFrame Player API`)
### Verified Facts
- **Controls:** `loadVideoById`, `playVideo`, `pauseVideo`, `seekTo`, `setVolume`, `mute`, `unMute`, `getCurrentTime`, `getDuration`, `getPlayerState`, `onStateChange`, `onError`.
- **Error 153 / Referer Requirement:** Embedded players must be served over HTTP(S) (never `file://`) with `Referrer-Policy: strict-origin-when-cross-origin`, iframe `referrerpolicy="strict-origin-when-cross-origin"`, and `origin: window.location.origin` in `playerVars`.
- **Policy & Limitations:** Stream extraction violates YouTube ToS. Creator-restricted videos (`101`/`150`) and private/missing videos (`100`) cannot be bypassed. Ads cannot be skipped or muted programmatically via IFrame API; `getCurrentTime()` and `getDuration()` may reflect ad timelines during an ad break.

## 2. YouTube Discovery (`Data API v3` + `oEmbed`)
### Verified Facts
- **Pricing:** Free (no paid tier).
- **Quotas:** Default free allocation is `100` `search.list` requests/day and `10,000` units/day for other read endpoints (`videos.list` = `1` unit).
- **Zero-Key Fallback:** `https://www.youtube.com/oembed` resolves public video metadata without an API key or quota.
- **V1 Mitigation:** Explicit-submit search (no live typeahead), local TTL cache, batched `videos.list` to enrich duration & filter `embeddable: true`, plus instant direct URL paste.

## 3. Linux Chromium Kiosk (Zorin OS)
### Verified Facts
- `--autoplay-policy=no-user-gesture-required` + iframe `allow="autoplay"` enables unmuted programmatic playback in Chromium kiosk mode.
- `--user-data-dir` isolates YUNO cookies/session from the user's personal browser.
- `--ozone-platform-hint=auto` supports both Wayland and X11; CSS `cursor: none` hides the cursor reliably on both.
- `systemd-inhibit --what=idle:sleep` prevents display sleep only during active playback without mutating `/etc/systemd/logind.conf`.

### Hardware Assumptions to Verify on Target Zorin OS
- Snap/Flatpak vs `.deb` Chromium/Chrome path and hardware video acceleration.
- PipeWire (`wpctl`) vs PulseAudio (`pactl`) HDMI routing for optional OS-level master volume.
- Multi-monitor HDMI window placement when a laptop panel is attached.

## 4. Mobile LAN Connectivity & PWA
### Verified Facts
- Android Chrome does not reliably resolve `.local` mDNS hostnames natively; TV QR codes must encode the direct LAN IPv4 URL (`http://<LAN-IP>:7420/?pair=CODE`).
- Plain LAN HTTP is not a Secure Context, which blocks Service Workers and `navigator.mediaDevices.getUserMedia` in mobile browsers. Therefore, pairing uses the phone's **native camera app** to scan the TV QR code (or manual URL + code entry).
