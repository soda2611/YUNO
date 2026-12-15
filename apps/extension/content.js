(() => {
  let active = false;
  let currentVideoId = null;
  let latestSession = null;
  let latestQrSvg = '';
  let pendingLoad = null;
  let boundVideo = null;
  let telemetryTimer = null;
  let clockTimer = null;
  let overlayTimer = null;
  let adObserver = null;
  let domObserver = null;
  let overlayVisible = false;
  let overlayCustomMessage = null;
  let unmuteRequired = false;
  let desiredPlaybackRate = 1;
  let desiredCaptions = false;
  let desiredAutoplay = true;
  let sponsorBlockEnabled = true;
  const sponsorSegmentsCache = new Map();
  const sponsorFetchInFlight = new Set();
  let skippedSponsorVideoId = null;
  const skippedSponsorUuids = new Set();
  let hudRefs = null;
  let idleRefs = null;
  let autonavFallbackTimer = null;
  let lastSyncedAutoplayId = null;
  let homeFeedTimer = null;
  let lastHomeFeedSig = '';
  let relatedFeedTimer = null;
  let lastRelatedFeedSig = '';
  let lastHomeFetchAt = 0;
  let homeFetchInFlight = false;
  let lastAdActive = false;
  let pausedByNoController = false;
  let adSkipTimer = null;
  let autoplaySyncTimer = null;
  let lastIdleQrSvg = '';
  let lastPopoverQrSvg = '';
  let lastPairingRefreshAt = 0;

  function isWatchPage() {
    const p = window.location.pathname;
    return p === '/watch' || /^\/(live|shorts)\/[A-Za-z0-9_-]{11}/.test(p);
  }

  function getVideoIdFromUrl() {
    try {
      const url = new URL(window.location.href);
      const v = url.searchParams.get('v');
      if (v) return v;
      const match = /^\/(?:live|shorts)\/([A-Za-z0-9_-]{11})/.exec(url.pathname);
      return match ? match[1] : null;
    } catch {
      return null;
    }
  }

  function formatTime(sec) {
    if (sec === null || sec === undefined || !Number.isFinite(sec)) return '--:--';
    const total = Math.max(0, Math.floor(sec));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function formatClock() {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function sendPlayerEvent(eventType, payload) {
    if (!active) return;
    chrome.runtime.sendMessage({
      type: 'yuno.player_event',
      eventType,
      payload,
    });
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  }

  function isLiveStream(video) {
    if (latestSession?.playback?.currentItem?.track?.isLive) return true;
    if (video && video.readyState > 0 && !Number.isFinite(video.duration)) {
      return true;
    }
    const badge = document.querySelector('.ytp-live-badge');
    return Boolean(badge && !badge.hidden && badge.offsetParent !== null);
  }

  function getReportedDuration(video) {
    if (!video || isLiveStream(video)) return null;
    return Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : null;
  }

  function removeIdleCanvas() {
    document.documentElement.classList.remove('yuno-tv-idle');
    if (idleRefs?.host) {
      const oldHost = idleRefs.host;
      const wrap = oldHost.shadowRoot?.querySelector('.wrap');
      idleRefs = null;
      if (wrap) {
        wrap.style.opacity = '0';
        wrap.style.transform = 'scale(0.985)';
        window.setTimeout(() => {
          oldHost.remove();
        }, 220);
      } else {
        oldHost.remove();
      }
    }
  }

  function ensureIdleCanvas() {
    if (idleRefs) return idleRefs;
    const host = document.createElement('div');
    host.id = 'yuno-tv-idle-host';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;';
    const shadow = host.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        @keyframes yunoFadeIn {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .wrap {
          position: fixed;
          inset: 0;
          background: #0A0A0C;
          color: #FFFFFF;
          font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: clamp(32px, 5vw, 96px);
          padding: clamp(40px, 5vh, 80px) clamp(48px, 6vw, 120px);
          overflow: hidden;
          transition: opacity 220ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
          animation: yunoFadeIn 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .glow {
          position: absolute;
          left: -160px;
          top: -160px;
          width: clamp(460px, 42vw, 820px);
          height: clamp(460px, 42vw, 820px);
          border-radius: 9999px;
          background: radial-gradient(circle, rgba(255, 0, 51, 0.22) 0%, transparent 70%);
          filter: blur(90px);
          pointer-events: none;
        }
        .top-actions {
          position: fixed;
          top: clamp(28px, 4vh, 52px);
          right: clamp(40px, 5vw, 96px);
          display: flex;
          align-items: center;
          gap: 12px;
          z-index: 2;
        }
        .clock {
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: clamp(18px, 1.8vw, 30px);
          color: #A1A1AA;
          margin-right: 4px;
        }
        .btn {
          border: 1px solid rgba(255, 255, 255, 0.12);
          background: #141418;
          color: #E4E4E7;
          border-radius: 9999px;
          padding: 9px 16px;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
        }
        .btn:hover { border-color: rgba(255, 0, 51, 0.55); color: #fff; }
        .left { position: relative; z-index: 1; max-width: min(740px, 50vw); }
        .brand-row {
          display: flex;
          align-items: center;
          gap: 12px;
          font-size: clamp(13px, 1.15vw, 20px);
          letter-spacing: 0.22em;
          text-transform: uppercase;
          color: #A1A1AA;
        }
        .dot {
          width: 11px;
          height: 11px;
          border-radius: 9999px;
          background: #FF0033;
          box-shadow: 0 0 12px rgba(255, 0, 51, 0.8);
        }
        h1 { margin: 18px 0 0; font-size: clamp(52px, 5.5vw, 96px); font-weight: 700; letter-spacing: -0.02em; }
        .yt-logo-svg { width: clamp(50px, 5vw, 88px); height: clamp(50px, 5vw, 88px); flex-shrink: 0; }
        .tag { margin: 12px 0 0; font-size: clamp(20px, 2vw, 34px); color: #D4D4D8; }
        .status-pill {
          margin-top: clamp(28px, 4vh, 52px);
          display: inline-flex;
          align-items: center;
          gap: 12px;
          padding: clamp(10px, 1.1vw, 16px) clamp(18px, 1.8vw, 28px);
          border-radius: 9999px;
          border: 1px solid rgba(255, 255, 255, 0.1);
          background: #141418;
          font-size: clamp(14px, 1.25vw, 22px);
          color: #E4E4E7;
        }
        .green-dot { width: 9px; height: 9px; border-radius: 9999px; background: #34D399; }
        .card {
          position: relative;
          z-index: 1;
          background: #141418;
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: clamp(24px, 2.2vw, 36px);
          padding: clamp(24px, 2.4vw, 40px);
          text-align: center;
          width: clamp(300px, 24vw, 440px);
          flex-shrink: 0;
        }
        .qr-box {
          width: clamp(230px, 18.5vw, 350px);
          height: clamp(230px, 18.5vw, 350px);
          margin: 0 auto;
          background: #fff;
          border-radius: clamp(14px, 1.4vw, 24px);
          padding: clamp(10px, 1vw, 18px);
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .qr-box svg { width: 100%; height: 100%; display: block; }
        .card-label {
          margin-top: clamp(16px, 1.6vw, 26px);
          font-size: clamp(11px, 0.95vw, 15px);
          letter-spacing: 0.2em;
          text-transform: uppercase;
          color: #A1A1AA;
        }
        .code {
          margin-top: 8px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: clamp(36px, 3vw, 56px);
          font-weight: 700;
          letter-spacing: 0.2em;
        }
        .refresh-btn {
          margin-top: 14px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          border: 1px solid rgba(255, 255, 255, 0.12);
          background: #1B1B21;
          color: #D4D4D8;
          border-radius: 9999px;
          padding: 7px 16px;
          font-size: clamp(11px, 0.95vw, 15px);
          font-weight: 500;
          cursor: pointer;
          transition: border-color 180ms ease, color 180ms ease;
        }
        .refresh-btn:hover { border-color: rgba(255, 0, 51, 0.6); color: #fff; }
      </style>
      <div class="wrap">
        <div class="glow"></div>
        <div class="top-actions">
          <span class="clock" id="idleClock">${formatClock()}</span>
        </div>

        <div class="left">
          <div class="brand-row">
            <span id="deviceName">YouTube TV</span>
          </div>
          <h1 style="display:flex;align-items:center;gap:clamp(14px, 1.6vw, 26px);">
            <svg viewBox="0 0 24 24" class="yt-logo-svg" aria-hidden="true">
              <path fill="#FF0033" d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"></path>
              <polygon points="9.545 15.568 15.818 12 9.545 8.432" fill="#FFFFFF"></polygon>
            </svg>
            <span>YouTube</span>
          </h1>
          <p class="tag">Entertainment, in sync.</p>
          <div class="status-pill">
            <span id="idleStatus">Ready — scan QR or pick a video on your phone</span>
          </div>
        </div>

        <div class="card">
          <div class="qr-box" id="qrBox"></div>
          <div class="card-label">Scan or enter code</div>
          <div class="code" id="idleCode">--- ---</div>
          <div><button class="refresh-btn" id="idleRefreshBtn" type="button">Refresh code</button></div>
        </div>
      </div>
    `;

    document.documentElement.appendChild(host);
    shadow.getElementById('idleRefreshBtn').addEventListener('click', () => {
      requestRotatePairing();
    });

    idleRefs = {
      host,
      deviceName: shadow.getElementById('deviceName'),
      idleClock: shadow.getElementById('idleClock'),
      idleStatus: shadow.getElementById('idleStatus'),
      idleCode: shadow.getElementById('idleCode'),
      qrBox: shadow.getElementById('qrBox'),
    };
    return idleRefs;
  }

  function renderIdleCanvas() {
    if (!active || isWatchPage()) return;
    const refs = ensureIdleCanvas();
    refs.idleClock.textContent = formatClock();
    if (latestSession?.deviceName) {
      refs.deviceName.textContent = latestSession.deviceName;
    }
    const code = latestSession?.pairing?.code;
    if (code) {
      refs.idleCode.textContent = `${code.slice(0, 3)} ${code.slice(3)}`;
    }
    if (latestQrSvg && latestQrSvg !== lastIdleQrSvg) {
      lastIdleQrSvg = latestQrSvg;
      refs.qrBox.innerHTML = latestQrSvg;
    }
    const paired = latestSession?.connectedDevices?.length ?? 0;
    const online =
      latestSession?.connectedDevices?.filter((d) => d.connected).length ?? 0;
    refs.idleStatus.textContent =
      online > 0
        ? 'Connected — pick a video on your phone'
        : paired > 0
          ? 'Ready — pick a video on your phone'
          : 'Ready — scan QR with your phone';
  }

  function removeHud() {
    if (hudRefs?.host) {
      hudRefs.host.remove();
      hudRefs = null;
    }
  }

  function ensureHud() {
    if (hudRefs) return hudRefs;
    const host = document.createElement('div');
    host.id = 'yuno-tv-hud-host';
    host.style.cssText =
      'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    const shadow = host.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .hud {
          position: fixed;
          inset: 0;
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
          font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
          color: #fff;
          opacity: 0;
          transform: translateY(10px);
          transition: opacity 260ms cubic-bezier(0.22, 1, 0.36, 1), transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
          pointer-events: none;
        }
        .hud.visible { opacity: 1; transform: translateY(0); }
        .unmute-btn {
          position: fixed;
          top: clamp(24px, 3.5vh, 48px);
          left: 50%;
          transform: translate(-50%, -6px);
          background: rgba(20, 20, 24, 0.94);
          border: 1px solid rgba(255, 0, 51, 0.65);
          color: #fff;
          border-radius: 9999px;
          padding: clamp(12px, 1.2vw, 18px) clamp(22px, 2.2vw, 34px);
          font-size: clamp(14px, 1.25vw, 20px);
          font-weight: 500;
          cursor: pointer;
          pointer-events: none;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
          display: block;
          opacity: 0;
          transition: opacity 220ms ease, transform 220ms ease;
          z-index: 4;
        }
        .unmute-btn.show {
          opacity: 1;
          pointer-events: auto;
          transform: translate(-50%, 0);
        }
        .vol-pill {
          position: fixed;
          top: clamp(28px, 4vh, 52px);
          right: clamp(36px, 4.5vw, 84px);
          background: rgba(20, 20, 24, 0.94);
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: clamp(14px, 1.4vw, 22px);
          padding: clamp(12px, 1.1vw, 18px) clamp(18px, 1.8vw, 28px);
          display: flex;
          opacity: 0;
          pointer-events: none;
          transform: translateY(-6px) scale(0.96);
          transition: opacity 200ms ease, transform 200ms ease;
          align-items: center;
          gap: clamp(12px, 1.2vw, 18px);
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
        }
        .vol-pill.show {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
        .vol-track {
          width: clamp(120px, 11vw, 200px);
          height: clamp(6px, 0.55vw, 10px);
          border-radius: 9999px;
          background: rgba(255, 255, 255, 0.15);
          overflow: hidden;
        }
        .vol-fill { height: 100%; background: #FF0033; border-radius: 9999px; transition: width 150ms ease; }
        .bar {
          background: linear-gradient(to top, rgba(0,0,0,0.94) 0%, rgba(0,0,0,0.62) 60%, transparent 100%);
          padding: clamp(80px, 9vh, 140px) clamp(44px, 5vw, 96px) clamp(32px, 4.5vh, 64px);
        }
        .row {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: clamp(24px, 3vw, 48px);
        }
        .status {
          font-size: clamp(13px, 1.1vw, 18px);
          font-weight: 700;
          letter-spacing: 0.18em;
          text-transform: uppercase;
          color: #FF2A4B;
        }
        .title {
          margin: 8px 0 0;
          font-size: clamp(26px, 2.6vw, 46px);
          font-weight: 600;
          line-height: 1.2;
          max-width: 68vw;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .channel { margin: 6px 0 0; font-size: clamp(16px, 1.45vw, 24px); color: #D4D4D8; }
        .upnext {
          background: rgba(20, 20, 24, 0.92);
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: clamp(14px, 1.4vw, 22px);
          padding: clamp(12px, 1.2vw, 20px) clamp(18px, 1.8vw, 28px);
          max-width: clamp(280px, 24vw, 440px);
        }
        .upnext-label {
          font-size: clamp(11px, 0.9vw, 15px);
          letter-spacing: 0.16em;
          text-transform: uppercase;
          color: #A1A1AA;
        }
        .upnext-title {
          margin-top: 4px;
          font-size: clamp(14px, 1.25vw, 20px);
          font-weight: 500;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .progress-wrap {
          margin-top: clamp(16px, 2vh, 28px);
          display: flex;
          align-items: center;
          gap: clamp(14px, 1.4vw, 22px);
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: clamp(14px, 1.25vw, 20px);
          color: #E4E4E7;
        }
        .track {
          position: relative;
          flex: 1;
          height: clamp(6px, 0.6vw, 10px);
          border-radius: 9999px;
          background: rgba(255, 255, 255, 0.22);
        }
        .fill {
          position: relative;
          height: 100%;
          border-radius: 9999px;
          background: #FF0033;
          transition: width 260ms linear;
        }
        .dot-head {
          position: absolute;
          right: -6px;
          top: 50%;
          transform: translateY(-50%);
          width: clamp(12px, 1vw, 18px);
          height: clamp(12px, 1vw, 18px);
          border-radius: 9999px;
          background: #fff;
        }
        .pair-backdrop {
          position: fixed;
          inset: 0;
          z-index: 6;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 24px;
          background: rgba(10, 10, 12, 0.72);
          backdrop-filter: blur(12px);
          opacity: 0;
          pointer-events: none;
          transition: opacity 240ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .pair-backdrop.show {
          opacity: 1;
          pointer-events: auto;
        }
        .pair-popover {
          width: clamp(300px, 26vw, 440px);
          border-radius: clamp(22px, 2vw, 34px);
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(20, 20, 24, 0.96);
          padding: clamp(24px, 2.4vw, 38px);
          text-align: center;
          box-shadow: 0 28px 80px rgba(0, 0, 0, 0.75);
          transform: scale(0.94) translateY(8px);
          transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .pair-backdrop.show .pair-popover {
          transform: scale(1) translateY(0);
        }
        .pair-kicker {
          font-size: clamp(11px, 0.95vw, 15px);
          font-weight: 700;
          letter-spacing: 0.18em;
          text-transform: uppercase;
          color: #FF2A4B;
        }
        .pair-sub {
          margin-top: 6px;
          font-size: clamp(13px, 1.1vw, 18px);
          color: #D4D4D8;
        }
        .pair-qr {
          width: clamp(190px, 16vw, 280px);
          height: clamp(190px, 16vw, 280px);
          margin: clamp(16px, 1.6vw, 24px) auto 0;
          background: #fff;
          border-radius: clamp(14px, 1.2vw, 20px);
          padding: clamp(10px, 0.9vw, 14px);
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .pair-qr svg { width: 100%; height: 100%; display: block; }
        .pair-code {
          margin-top: clamp(14px, 1.4vw, 22px);
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: clamp(32px, 2.8vw, 50px);
          font-weight: 700;
          letter-spacing: 0.2em;
          color: #fff;
        }
        .pair-refresh {
          margin-top: 14px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: #1E1E24;
          color: #E4E4E7;
          border-radius: 9999px;
          padding: 8px 18px;
          font-size: clamp(12px, 1vw, 16px);
          font-weight: 500;
          cursor: pointer;
        }
        .pair-refresh:hover { border-color: rgba(255, 0, 51, 0.65); color: #fff; }
      </style>

      <div class="pair-backdrop" id="pairBackdrop">
        <div class="pair-popover">
          <div class="pair-kicker">Connect Your Phone</div>
          <div class="pair-sub">Scan QR or enter code to resume</div>
          <div class="pair-qr" id="pairQr"></div>
          <div class="pair-code" id="pairCode">--- ---</div>
          <div><button class="pair-refresh" id="pairRefreshBtn" type="button">Refresh code</button></div>
        </div>
      </div>

      <button class="unmute-btn" id="unmuteBtn">Click anywhere to unmute</button>

      <div class="hud" id="hud">
        <div class="vol-pill" id="volPill">
          <span style="font-size:13px;font-weight:600;color:#FF2A4B">VOL</span>
          <div class="vol-track"><div class="vol-fill" id="volFill" style="width:80%"></div></div>
          <span id="volText" style="font-family:monospace;font-size:14px">80%</span>
        </div>

        <div class="bar">
          <div id="customMsgPill" style="display:none;margin-bottom:10px;width:fit-content;padding:6px 14px;border-radius:9999px;background:rgba(20,20,24,0.92);border:1px solid rgba(255,255,255,0.12);font-size:13px;font-weight:500;color:#E4E4E7"></div>
          <div class="row">
            <div>
              <div class="status" id="statusLabel">Now Playing</div>
              <h2 class="title" id="trackTitle">Loading…</h2>
              <p class="channel" id="trackChannel"></p>
            </div>
            <div class="upnext" id="upNextBox" style="display:none">
              <div class="upnext-label">Up Next</div>
              <div class="upnext-title" id="upNextTitle"></div>
            </div>
          </div>

          <div class="progress-wrap">
            <span id="posText">0:00</span>
            <div class="track"><div class="fill" id="progressFill" style="width:0%"><span class="dot-head"></span></div></div>
            <span id="durText">--:--</span>
          </div>
        </div>
      </div>
    `;

    document.documentElement.appendChild(host);
    const unmuteBtn = shadow.getElementById('unmuteBtn');
    shadow.getElementById('pairRefreshBtn').addEventListener('click', () => {
      requestRotatePairing();
    });
    unmuteBtn.addEventListener('click', () => {
      if (boundVideo && latestSession) {
        boundVideo.muted = false;
        boundVideo.volume = Math.max(
          0,
          Math.min(1, (latestSession.playback?.volume ?? 80) / 100),
        );
      }
      unmuteRequired = false;
      unmuteBtn.classList.remove('show');
    });

    hudRefs = {
      host,
      hud: shadow.getElementById('hud'),
      unmuteBtn,
      customMsgPill: shadow.getElementById('customMsgPill'),
      volPill: shadow.getElementById('volPill'),
      volFill: shadow.getElementById('volFill'),
      volText: shadow.getElementById('volText'),
      statusLabel: shadow.getElementById('statusLabel'),
      trackTitle: shadow.getElementById('trackTitle'),
      trackChannel: shadow.getElementById('trackChannel'),
      upNextBox: shadow.getElementById('upNextBox'),
      upNextTitle: shadow.getElementById('upNextTitle'),
      posText: shadow.getElementById('posText'),
      durText: shadow.getElementById('durText'),
      progressFill: shadow.getElementById('progressFill'),
      pairBackdrop: shadow.getElementById('pairBackdrop'),
      pairQr: shadow.getElementById('pairQr'),
      pairCode: shadow.getElementById('pairCode'),
    };
    return hudRefs;
  }

  function onlineControllerCount() {
    if (!latestSession || !Array.isArray(latestSession.connectedDevices)) return null;
    return latestSession.connectedDevices.length;
  }

  function renderHud(reason) {
    if (!active || !isWatchPage()) return;
    const refs = ensureHud();

    const pb = latestSession?.playback;
    const track = pb?.currentItem?.track;
    const status = pb?.status || 'PLAYING';
    const pos = boundVideo ? boundVideo.currentTime : pb?.positionSec || 0;
    const live = isLiveStream(boundVideo);
    const dur = live
      ? null
      : boundVideo && Number.isFinite(boundVideo.duration) && boundVideo.duration > 0
        ? boundVideo.duration
        : pb?.durationSec ?? track?.durationSec ?? null;

    refs.statusLabel.textContent =
      status === 'PAUSED'
        ? 'Paused'
        : status === 'BUFFERING' || status === 'LOADING'
          ? 'Loading'
          : status === 'AD_BREAK'
            ? 'Ad Playing'
            : live
              ? '● LIVE'
              : 'Now Playing';

    if (track) {
      refs.trackTitle.textContent = track.title;
      const resolvedChannel =
        track.channelTitle && track.channelTitle !== 'YouTube'
          ? track.channelTitle
          : getWatchPageChannelName() || track.channelTitle || 'YouTube';
      refs.trackChannel.textContent = resolvedChannel;
    }

    const nativeUpNext =
      document.querySelector('.ytp-autonav-endscreen-upnext-title')?.textContent?.trim() ||
      document.querySelector('#related ytd-compact-video-renderer #video-title')?.textContent?.trim() ||
      '';
    const next = latestSession?.queue?.[0]?.track;
    const upNextTitle = nativeUpNext || next?.title || '';
    if (upNextTitle) {
      refs.upNextBox.style.display = 'block';
      refs.upNextTitle.textContent = upNextTitle;
    } else {
      refs.upNextBox.style.display = 'none';
    }

    const pct = live
      ? 100
      : dur && dur > 0
        ? Math.min(100, Math.max(0, (pos / dur) * 100))
        : 0;
    refs.posText.textContent = formatTime(pos);
    refs.durText.textContent = live ? 'LIVE' : formatTime(dur);
    refs.progressFill.style.width = `${pct}%`;

    const vol = pb?.muted ? 0 : pb?.volume ?? 80;
    refs.volFill.style.width = `${vol}%`;
    refs.volText.textContent = `${vol}%`;
    refs.volPill.classList.toggle('show', reason === 'volume');
    refs.unmuteBtn.classList.toggle('show', unmuteRequired);
    if (overlayCustomMessage) {
      refs.customMsgPill.textContent = overlayCustomMessage;
      refs.customMsgPill.style.display = 'inline-block';
    } else {
      refs.customMsgPill.style.display = 'none';
    }

    const adNow = isAdActive();
    const online = onlineControllerCount();
    const hasContent = isWatchPage() && Boolean(boundVideo || currentVideoId);
    const showPairPopover = active && hasContent && online === 0;

    if (showPairPopover) {
      const code = latestSession?.pairing?.code;
      if (code) {
        refs.pairCode.textContent = `${code.slice(0, 3)} ${code.slice(3)}`;
      }
      if (latestQrSvg && latestQrSvg !== lastPopoverQrSvg) {
        lastPopoverQrSvg = latestQrSvg;
        refs.pairQr.innerHTML = latestQrSvg;
      }
      if (boundVideo && !boundVideo.paused && !boundVideo.ended) {
        pausedByNoController = true;
        boundVideo.pause();
      }
    } else if (online !== null && online > 0 && pausedByNoController) {
      pausedByNoController = false;
      if (boundVideo && boundVideo.paused && !boundVideo.ended) {
        attemptPlayVideo(boundVideo, boundVideo.muted);
      }
    }

    refs.pairBackdrop.classList.toggle('show', showPairPopover);
    const shouldStayVisible = status === 'PAUSED' || status === 'LOADING';
    refs.hud.classList.toggle('visible', !adNow && !showPairPopover && (overlayVisible || shouldStayVisible));
    document.documentElement.classList.toggle(
      'yuno-cursor-hidden',
      active && !adNow && !showPairPopover && status === 'PLAYING' && !overlayVisible && !unmuteRequired,
    );
  }

  function showOverlay(autoHideMs, reason = 'command', message = null) {
    if (!isWatchPage()) return;
    if (overlayTimer) {
      clearTimeout(overlayTimer);
      overlayTimer = null;
    }
    overlayCustomMessage = message || null;
    overlayVisible = true;
    renderHud(reason);
    if (autoHideMs > 0) {
      overlayTimer = setTimeout(() => {
        overlayVisible = false;
        overlayCustomMessage = null;
        overlayTimer = null;
        renderHud();
      }, autoHideMs);
    }
  }

  function isAdActive() {
    if (!isWatchPage()) return false;
    const mp = document.getElementById('movie_player');
    const hasAdClass = Boolean(
      mp &&
        (mp.classList.contains('ad-showing') ||
          mp.classList.contains('ad-interrupting')),
    );
    const adOverlay = document.querySelector(
      '#movie_player .ytp-ad-player-overlay, #movie_player .ytp-ad-player-overlay-layout, #movie_player .ytp-ad-skip-button-modern, #movie_player .ytp-skip-ad-button',
    );
    const hasVisibleOverlay = Boolean(
      adOverlay && adOverlay.offsetParent !== null,
    );
    const ad = hasAdClass || hasVisibleOverlay;
    document.documentElement.classList.toggle('yuno-ad-playing', ad);
    return ad;
  }

  function tryAutoSkipAd() {
    if (!active || !isWatchPage() || !isAdActive()) return false;
    const skipBtn = document.querySelector(
      '#movie_player .ytp-skip-ad-button, #movie_player .ytp-ad-skip-button-modern, #movie_player .ytp-ad-skip-button, #movie_player button[id^="skip-button"]',
    );
    if (skipBtn && skipBtn.offsetParent !== null && !skipBtn.disabled) {
      skipBtn.click();
      return true;
    }
    return false;
  }

  function syncAdState() {
    if (!active || !isWatchPage()) return;
    const ad = isAdActive();
    if (ad) {
      tryAutoSkipAd();
      if (!adSkipTimer) {
        adSkipTimer = setInterval(() => {
          if (!active || !isWatchPage() || !isAdActive()) {
            clearInterval(adSkipTimer);
            adSkipTimer = null;
            return;
          }
          tryAutoSkipAd();
        }, 600);
      }
    } else if (adSkipTimer) {
      clearInterval(adSkipTimer);
      adSkipTimer = null;
    }
    if (ad === lastAdActive) return;
    lastAdActive = ad;

    if (!ad && boundVideo) {
      syncExternalAutoplayTrack(boundVideo);
    }

    sendPlayerEvent('screen.player_state', {
      ytState: ad ? 1 : boundVideo?.paused ? 2 : 1,
      videoId: ad ? '__ad__' : getVideoIdFromUrl() || currentVideoId,
      positionSec: ad ? 0 : Math.max(0, boundVideo?.currentTime || 0),
      durationSec: ad ? null : getReportedDuration(boundVideo),
    });
    renderHud();
  }

  function isYouTubeAutoplayEnabled() {
    const btn = document.querySelector('#movie_player .ytp-autonav-toggle-button');
    return btn?.getAttribute('aria-checked') === 'true';
  }

  function syncYouTubeAutoplayPreference() {
    const shouldBeOn =
      desiredAutoplay && latestSession?.playback?.repeatMode !== 'one';
    const btn = document.querySelector('#movie_player .ytp-autonav-toggle-button');
    if (!btn || typeof btn.click !== 'function') return;
    const isCurrentlyOn = btn.getAttribute('aria-checked') === 'true';
    if (isCurrentlyOn !== shouldBeOn) {
      btn.click();
    }
  }

  function parseDurationLabel(text) {
    if (!text) return null;
    const clean = text.trim();
    if (!/^\d{1,2}(:\d{2}){1,2}$/.test(clean)) return null;
    return clean
      .split(':')
      .map((n) => Number(n))
      .reduce((acc, v) => acc * 60 + v, 0);
  }

  function getPlaylistIdFromUrl() {
    try {
      const list = new URL(window.location.href).searchParams.get('list');
      return list && list.length >= 2 ? list : undefined;
    } catch {
      return undefined;
    }
  }

  function getWatchPageChannelName() {
    const mediaArtist = navigator.mediaSession?.metadata?.artist?.trim();
    if (mediaArtist && mediaArtist !== 'YouTube') return mediaArtist;

    const microdataName = document
      .querySelector('span[itemprop="author"] link[itemprop="name"], span[itemprop="author"] meta[itemprop="name"]')
      ?.getAttribute('content')
      ?.trim();
    if (microdataName && microdataName !== 'YouTube') return microdataName;

    const selectors = [
      '#owner #channel-name #text a',
      '#owner #channel-name a',
      '#owner ytd-channel-name #text',
      'ytd-video-owner-renderer #channel-name yt-formatted-string',
      'ytd-video-owner-renderer #channel-name #text a',
      'ytd-video-owner-renderer #channel-name a',
      '#upload-info #channel-name a',
      'ytd-watch-metadata #channel-name #text',
      'ytd-watch-metadata ytd-channel-name a',
      '.ytp-title-channel-name',
    ];
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const el of nodes) {
        const txt = el?.textContent?.trim();
        if (txt && txt !== 'YouTube') return txt;
      }
    }
    return '';
  }

  function pickChannelFromCard(card) {
    const selectors = [
      'ytd-channel-name #text a',
      'ytd-channel-name #text',
      '#channel-name #text a',
      '#channel-name a',
      '.yt-content-metadata-view-model__metadata-row a',
      '.yt-content-metadata-view-model__metadata-row span.yt-core-attributed-string',
      'ytd-channel-name yt-formatted-string',
      '#channel-name yt-formatted-string',
    ];
    for (const sel of selectors) {
      const nodes = card.querySelectorAll(sel);
      for (const el of nodes) {
        const txt = el?.textContent?.trim();
        if (txt) {
          return { text: txt, el };
        }
      }
    }
    return { text: 'YouTube', el: null };
  }

  function extractChannelFromLockup(meta, isMix) {
    const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
    for (const row of rows) {
      const parts = Array.isArray(row?.metadataParts) ? row.metadataParts : [];
      for (const part of parts) {
        const txt = extractTextFromRuns(part?.text);
        if (txt && !/^\d[\d.,\s]*[KMBNTkmbnt]?\s*(views|lượt xem|watching)/i.test(txt)) {
          return txt;
        }
      }
    }
    return isMix ? 'YouTube Mix' : 'YouTube';
  }

  function extractTrackFromElement(card, seen) {
    const link = card.querySelector('a[href*="/watch?v="]');
    if (!link) return null;

    let videoId = null;
    let playlistId;
    try {
      const parsedUrl = new URL(link.href, window.location.origin);
      videoId = parsedUrl.searchParams.get('v');
      const list = parsedUrl.searchParams.get('list');
      if (list && list.length >= 2) playlistId = list;
    } catch {
      return null;
    }
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) {
      return null;
    }
    seen.add(videoId);

    const titleEl = card.querySelector(
      '#video-title, #video-title-link, .yt-lockup-metadata-view-model__title, h3 a, h3',
    );
    const title =
      titleEl?.textContent?.trim() ||
      link.getAttribute('title')?.trim() ||
      link.getAttribute('aria-label')?.trim() ||
      'YouTube Video';

    const { text: channelTitle, el: chEl } = pickChannelFromCard(card);
    let channelId;
    const chHref = chEl?.getAttribute?.('href') || '';
    const chMatch = /\/channel\/(UC[A-Za-z0-9_-]+)/.exec(chHref);
    if (chMatch) channelId = chMatch[1];

    const avatarImg = card.querySelector(
      'yt-decorated-avatar-view-model img, #avatar-link img, #channel-thumbnail img, ytd-channel-name img',
    );
    const avatarSrc = avatarImg?.getAttribute('src') || '';
    const channelThumbnailUrl = avatarSrc.startsWith('http') ? avatarSrc : undefined;

    const img = card.querySelector('img');
    const thumbSrc = img?.getAttribute('src') || '';
    const thumbnailUrl = thumbSrc.startsWith('http')
      ? thumbSrc
      : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    const badgeText =
      card
        .querySelector(
          'ytd-thumbnail-overlay-time-status-renderer #text, .badge-shape-wiz__text, .yt-badge-shape__text',
        )
        ?.textContent?.trim() || '';
    const isLive = /^(LIVE|TRỰC TIẾP)$/i.test(badgeText);
    const durationSec = isLive ? null : parseDurationLabel(badgeText);

    return {
      videoId,
      ...(playlistId ? { playlistId } : {}),
      source: 'youtube',
      title,
      channelTitle,
      ...(channelId ? { channelId } : {}),
      ...(channelThumbnailUrl ? { channelThumbnailUrl } : {}),
      thumbnailUrl,
      durationSec,
      isLive,
      embeddable: true,
    };
  }

  function extractTextFromRuns(node) {
    if (!node) return '';
    if (typeof node.simpleText === 'string') return node.simpleText.trim();
    if (typeof node.content === 'string') return node.content.trim();
    if (Array.isArray(node.runs)) {
      return node.runs.map((r) => r?.text ?? '').join('').trim();
    }
    return '';
  }

  function extractTracksFromInitialData(root, seen, limit = 60) {
    const tracks = [];
    const stack = [root];
    let visited = 0;

    while (stack.length > 0 && tracks.length < limit && visited < 15000) {
      const node = stack.pop();
      visited += 1;
      if (!node || typeof node !== 'object') continue;

      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i -= 1) {
          stack.push(node[i]);
        }
        continue;
      }

      const vr =
        node.videoRenderer ||
        node.compactVideoRenderer ||
        node.playlistPanelVideoRenderer;
      if (vr && typeof vr.videoId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(vr.videoId)) {
        if (!seen.has(vr.videoId)) {
          seen.add(vr.videoId);
          const title = extractTextFromRuns(vr.title) || 'YouTube Video';
          const channelTitle =
            extractTextFromRuns(vr.ownerText) ||
            extractTextFromRuns(vr.shortBylineText) ||
            extractTextFromRuns(vr.longBylineText) ||
            'YouTube';
          const browseId =
            vr.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
            vr.shortBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;
          const vrPlaylistId = vr.navigationEndpoint?.watchEndpoint?.playlistId;
          const lengthText = extractTextFromRuns(vr.lengthText);
          const badges = Array.isArray(vr.badges) ? vr.badges : [];
          const isLive =
            !lengthText &&
            badges.some(
              (b) =>
                b?.metadataBadgeRenderer?.style === 'BADGE_STYLE_TYPE_LIVE_NOW' ||
                /LIVE|TRỰC TIẾP/i.test(b?.metadataBadgeRenderer?.label || ''),
            );
          const thumbs = vr.thumbnail?.thumbnails;
          const lastThumb = Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : '';
          const chThumbs =
            vr.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails;
          const chAvatar =
            Array.isArray(chThumbs) && chThumbs.length > 0
              ? chThumbs[chThumbs.length - 1]?.url || chThumbs[0]?.url
              : '';
          tracks.push({
            videoId: vr.videoId,
            ...(typeof vrPlaylistId === 'string' && vrPlaylistId.length >= 2 ? { playlistId: vrPlaylistId } : {}),
            source: 'youtube',
            title,
            channelTitle,
            ...(typeof browseId === 'string' && browseId.startsWith('UC') ? { channelId: browseId } : {}),
            ...(typeof chAvatar === 'string' && chAvatar.startsWith('http') ? { channelThumbnailUrl: chAvatar } : {}),
            thumbnailUrl: lastThumb || `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`,
            durationSec: isLive ? null : parseDurationLabel(lengthText),
            isLive,
            embeddable: true,
          });
        }
      }

      const rr = node.radioRenderer || node.compactRadioRenderer || node.playlistRenderer || node.compactPlaylistRenderer;
      if (rr) {
        const rrWatch = rr.navigationEndpoint?.watchEndpoint;
        const rrVid = rrWatch?.videoId;
        const rrPid = rrWatch?.playlistId || rr.playlistId;
        if (typeof rrVid === 'string' && /^[A-Za-z0-9_-]{11}$/.test(rrVid) && !seen.has(rrVid)) {
          seen.add(rrVid);
          const rrThumbs = rr.thumbnail?.thumbnails || rr.thumbnails?.[0]?.thumbnails;
          const rrThumb = Array.isArray(rrThumbs) && rrThumbs.length > 0 ? rrThumbs[rrThumbs.length - 1]?.url : '';
          tracks.push({
            videoId: rrVid,
            ...(typeof rrPid === 'string' && rrPid.length >= 2 ? { playlistId: rrPid } : {}),
            source: 'youtube',
            title: extractTextFromRuns(rr.title) || 'YouTube Mix',
            channelTitle: extractTextFromRuns(rr.longBylineText) || extractTextFromRuns(rr.shortBylineText) || 'YouTube Mix',
            thumbnailUrl: rrThumb || `https://i.ytimg.com/vi/${rrVid}/hqdefault.jpg`,
            durationSec: null,
            isLive: false,
            embeddable: true,
          });
        }
      }

      const lvm = node.lockupViewModel;
      if (
        lvm &&
        (lvm.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' ||
          lvm.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' ||
          lvm.contentType === 'LOCKUP_CONTENT_TYPE_PODCAST')
      ) {
        const tapWatch =
          lvm.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint ||
          lvm.rendererContext?.commandContext?.onTap?.watchEndpoint;
        const lvmVid =
          typeof tapWatch?.videoId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(tapWatch.videoId)
            ? tapWatch.videoId
            : typeof lvm.contentId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(lvm.contentId)
              ? lvm.contentId
              : null;
        const lvmPid =
          typeof tapWatch?.playlistId === 'string' && tapWatch.playlistId.length >= 2
            ? tapWatch.playlistId
            : lvm.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' && typeof lvm.contentId === 'string'
              ? lvm.contentId
              : undefined;
        if (lvmVid && !seen.has(lvmVid)) {
          seen.add(lvmVid);
          const meta = lvm.metadata?.lockupMetadataViewModel;
          const title = extractTextFromRuns(meta?.title) || 'YouTube Video';
          const channelTitle = extractChannelFromLockup(meta, Boolean(lvmPid));
          const avatarSources =
            meta?.image?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources;
          const lvmAvatar =
            Array.isArray(avatarSources) && avatarSources.length > 0
              ? avatarSources[avatarSources.length - 1]?.url || avatarSources[0]?.url
              : '';
          const lvmChannelId =
            meta?.image?.decoratedAvatarViewModel?.rendererContext?.commandContext
              ?.onTap?.innertubeCommand?.browseEndpoint?.browseId;
          const overlays =
            lvm.contentImage?.thumbnailViewModel?.overlays || [];
          let badgeText = '';
          for (const ov of overlays) {
            const badges = ov?.thumbnailOverlayBadgeViewModel?.thumbnailBadges || [];
            for (const b of badges) {
              const t = b?.thumbnailBadgeViewModel?.text;
              if (t) {
                badgeText = String(t).trim();
                break;
              }
            }
            if (badgeText) break;
          }
          const isLive = /^(LIVE|TRỰC TIẾP)$/i.test(badgeText);
          const sources =
            lvm.contentImage?.thumbnailViewModel?.image?.sources ||
            lvm.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.image?.sources;
          const thumbUrl =
            Array.isArray(sources) && sources.length > 0
              ? sources[sources.length - 1]?.url
              : '';
          tracks.push({
            videoId: lvmVid,
            ...(lvmPid ? { playlistId: lvmPid } : {}),
            source: 'youtube',
            title,
            channelTitle,
            ...(typeof lvmChannelId === 'string' && lvmChannelId.startsWith('UC')
              ? { channelId: lvmChannelId }
              : {}),
            ...(typeof lvmAvatar === 'string' && lvmAvatar.startsWith('http')
              ? { channelThumbnailUrl: lvmAvatar }
              : {}),
            thumbnailUrl: thumbUrl || `https://i.ytimg.com/vi/${lvmVid}/hqdefault.jpg`,
            durationSec: isLive ? null : parseDurationLabel(badgeText),
            isLive,
            embeddable: true,
          });
        }
      }

      const keys = Object.keys(node);
      for (let i = keys.length - 1; i >= 0; i -= 1) {
        const val = node[keys[i]];
        if (val && typeof val === 'object') {
          stack.push(val);
        }
      }
    }

    return tracks;
  }

  function parseYtInitialDataFromHtml(html) {
    const marker = 'var ytInitialData = ';
    const idx = html.indexOf(marker);
    if (idx === -1) return null;
    const start = idx + marker.length;
    const end = html.indexOf(';</script>', start);
    if (end === -1) return null;
    try {
      return JSON.parse(html.slice(start, end));
    } catch {
      return null;
    }
  }

  function sendHomeFeedIfChanged(tracks) {
    if (!tracks || tracks.length === 0) return;
    const sliced = tracks.slice(0, 60);
    const sig = sliced.map((t) => t.videoId).join(',');
    if (sig === lastHomeFeedSig) return;
    lastHomeFeedSig = sig;
    chrome.runtime.sendMessage({
      type: 'yuno.tv_home_feed',
      tracks: sliced,
    });
  }

  async function fetchPersonalizedHomeFeedFromYouTube(force = false) {
    if (!active || homeFetchInFlight) return;
    const now = Date.now();
    if (!force && lastHomeFeedSig && now - lastHomeFetchAt < 20_000) return;
    homeFetchInFlight = true;
    lastHomeFetchAt = now;
    try {
      const res = await fetch('https://www.youtube.com/', { credentials: 'include' });
      if (!res.ok) return;
      const html = await res.text();
      const data = parseYtInitialDataFromHtml(html);
      if (!data) return;
      const tracks = extractTracksFromInitialData(data, new Set(), 60);
      sendHomeFeedIfChanged(tracks);
    } catch {
      // Ignore network errors on background home feed refresh
    } finally {
      homeFetchInFlight = false;
    }
  }

  function extractAndSyncHomeFeed() {
    if (!active) return;
    if (isWatchPage()) {
      void fetchPersonalizedHomeFeedFromYouTube(false);
      return;
    }
    const path = window.location.pathname;
    if (path !== '/' && path !== '/feed/subscriptions') return;

    const cards = document.querySelectorAll(
      'ytd-rich-item-renderer, ytd-rich-grid-media, yt-lockup-view-model',
    );
    const seen = new Set();
    const tracks = [];

    for (const card of cards) {
      if (tracks.length >= 60) break;
      const track = extractTrackFromElement(card, seen);
      if (track) tracks.push(track);
    }

    if (tracks.length > 0) {
      sendHomeFeedIfChanged(tracks);
    }
    if (tracks.length < 24) {
      void fetchPersonalizedHomeFeedFromYouTube(false);
    }
  }

  function scheduleHomeFeedSync(delayMs = 900) {
    if (!active) return;
    if (homeFeedTimer) clearTimeout(homeFeedTimer);
    homeFeedTimer = setTimeout(() => {
      homeFeedTimer = null;
      extractAndSyncHomeFeed();
    }, delayMs);
  }

  let relatedFetchKey = null;

  async function fetchPersonalizedRelatedFromYouTube(videoId, playlistId) {
    const fetchKey = `${videoId}:${playlistId || ''}`;
    if (!active || !videoId || relatedFetchKey === fetchKey) return;
    relatedFetchKey = fetchKey;
    try {
      const listPart = playlistId ? `&list=${encodeURIComponent(playlistId)}` : '';
      const res = await fetch(
        `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}${listPart}`,
        { credentials: 'include' },
      );
      if (!res.ok) return;
      const html = await res.text();
      const data = parseYtInitialDataFromHtml(html);
      if (!data) return;

      const watchNext = data?.contents?.twoColumnWatchNextResults;
      const playlistObj = watchNext?.playlist?.playlist;
      const playlistTitle =
        extractTextFromRuns(playlistObj?.titleText) ||
        playlistObj?.title ||
        undefined;
      const playlistTracks = playlistObj
        ? extractTracksFromInitialData(playlistObj, new Set(), 60)
        : [];

      const secondary = watchNext?.secondaryResults?.secondaryResults;
      const tracks = extractTracksFromInitialData(
        secondary || data,
        new Set([videoId]),
        30,
      );
      if (tracks.length === 0 && playlistTracks.length === 0) return;

      const sig = `${videoId}:${playlistId || ''}:${playlistTracks.map((t) => t.videoId).join(',')}:${tracks.map((t) => t.videoId).join(',')}`;
      if (sig === lastRelatedFeedSig) return;
      lastRelatedFeedSig = sig;
      chrome.runtime.sendMessage({
        type: 'yuno.tv_related_feed',
        videoId,
        ...(playlistId ? { playlistId } : {}),
        ...(playlistTitle ? { playlistTitle } : {}),
        ...(playlistTracks.length > 0 ? { playlistTracks } : {}),
        tracks,
      });
    } catch {
      // Ignore network errors
    }
  }

  function extractAndSyncRelatedFeed() {
    if (!active || !isWatchPage()) return;
    const videoId = getVideoIdFromUrl() || currentVideoId;
    if (!videoId) return;
    const playlistId = getPlaylistIdFromUrl();

    const plPanel = document.querySelector('ytd-playlist-panel-renderer#playlist');
    const plTitleEl = plPanel?.querySelector('#header-description h3, .title');
    const playlistTitle = plTitleEl?.textContent?.trim() || undefined;
    const plCards = plPanel
      ? plPanel.querySelectorAll('ytd-playlist-panel-video-renderer')
      : [];
    const plSeen = new Set();
    const playlistTracks = [];
    for (const card of plCards) {
      if (playlistTracks.length >= 60) break;
      const track = extractTrackFromElement(card, plSeen);
      if (track) playlistTracks.push(track);
    }

    const cards = document.querySelectorAll(
      '#related ytd-compact-video-renderer, #related ytd-compact-radio-renderer, #related ytd-compact-playlist-renderer, #related yt-lockup-view-model, ytd-watch-next-secondary-results-renderer ytd-compact-video-renderer, ytd-watch-next-secondary-results-renderer yt-lockup-view-model',
    );
    const seen = new Set([videoId]);
    const tracks = [];
    for (const card of cards) {
      if (tracks.length >= 30) break;
      const track = extractTrackFromElement(card, seen);
      if (track) tracks.push(track);
    }

    if (tracks.length < 5 || (playlistId && playlistTracks.length === 0)) {
      void fetchPersonalizedRelatedFromYouTube(videoId, playlistId);
    }
    if (tracks.length === 0 && playlistTracks.length === 0) return;

    const sig = `${videoId}:${playlistId || ''}:${playlistTracks.map((t) => t.videoId).join(',')}:${tracks.map((t) => t.videoId).join(',')}`;
    if (sig === lastRelatedFeedSig) return;
    lastRelatedFeedSig = sig;

    chrome.runtime.sendMessage({
      type: 'yuno.tv_related_feed',
      videoId,
      ...(playlistId ? { playlistId } : {}),
      ...(playlistTitle ? { playlistTitle } : {}),
      ...(playlistTracks.length > 0 ? { playlistTracks } : {}),
      tracks,
    });
  }

  function scheduleRelatedFeedSync(delayMs = 900) {
    if (!active || !isWatchPage()) return;
    if (relatedFeedTimer) clearTimeout(relatedFeedTimer);
    relatedFeedTimer = setTimeout(() => {
      relatedFeedTimer = null;
      extractAndSyncRelatedFeed();
    }, delayMs);
  }

  function syncExternalAutoplayTrack(video, retryCount = 0) {
    if (!active || !isWatchPage() || pendingLoad || isAdActive()) return;
    const urlVid = getVideoIdFromUrl();
    const prevTrack = latestSession?.playback?.currentItem?.track;
    const sessionVid = prevTrack?.videoId || null;
    if (!urlVid || urlVid === sessionVid || lastSyncedAutoplayId === urlVid) {
      return;
    }

    const titleEl = document.querySelector(
      'h1.ytd-watch-metadata yt-formatted-string, #title h1 yt-formatted-string',
    );
    const rawTitle =
      titleEl?.textContent?.trim() ||
      document.title.replace(/\s*-\s*YouTube$/, '').trim() ||
      'YouTube Video';
    const channelTitle = getWatchPageChannelName() || 'YouTube';

    if (
      retryCount < 3 &&
      ((prevTrack?.title && rawTitle === prevTrack.title) ||
        rawTitle === 'YouTube' ||
        channelTitle === 'YouTube')
    ) {
      if (autoplaySyncTimer) clearTimeout(autoplaySyncTimer);
      autoplaySyncTimer = setTimeout(() => {
        autoplaySyncTimer = null;
        syncExternalAutoplayTrack(video, retryCount + 1);
      }, 400);
      return;
    }

    lastSyncedAutoplayId = urlVid;
    currentVideoId = urlVid;

    chrome.runtime.sendMessage(
      {
        type: 'yuno.tv_command',
        commandType: 'cmd.play_now',
        payload: {
          track: {
            videoId: urlVid,
            ...(getPlaylistIdFromUrl() ? { playlistId: getPlaylistIdFromUrl() } : {}),
            title: rawTitle,
            channelTitle,
            thumbnailUrl: `https://i.ytimg.com/vi/${urlVid}/hqdefault.jpg`,
            durationSec: video ? getReportedDuration(video) : null,
            isLive: video ? isLiveStream(video) : false,
            source: 'youtube',
          },
        },
      },
      (resp) => {
        if (resp?.state) latestSession = resp.state;
      },
    );
    scheduleRelatedFeedSync(600);
    void fetchPersonalizedHomeFeedFromYouTube(true);
  }

  function getReportedVideoId() {
    if (isAdActive()) return '__ad__';
    return getVideoIdFromUrl() || currentVideoId;
  }

  function attemptPlayVideo(video, shouldMute) {
    video.muted = Boolean(shouldMute);
    const p = video.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (!shouldMute) {
          video.muted = true;
          unmuteRequired = true;
          void video.play().catch(() => {});
          renderHud();
        }
      });
    }
  }

  const SPONSOR_CATEGORY_LABELS = {
    sponsor: 'Skipped Sponsor',
    selfpromo: 'Skipped Self-Promo',
    intro: 'Skipped Intro',
    outro: 'Skipped Outro',
    interaction: 'Skipped Reminder',
  };

  function ensureSponsorSegments(videoId) {
    if (!sponsorBlockEnabled || !videoId || videoId === '__ad__') return;
    if (sponsorSegmentsCache.has(videoId) || sponsorFetchInFlight.has(videoId)) return;
    sponsorFetchInFlight.add(videoId);
    const categories = encodeURIComponent(
      JSON.stringify(['sponsor', 'selfpromo', 'intro', 'outro', 'interaction']),
    );
    fetch(
      `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${categories}`,
    )
      .then((res) => (res.ok ? res.json() : []))
      .then((items) => {
        const clean = Array.isArray(items)
          ? items
              .filter(
                (it) =>
                  it &&
                  typeof it.UUID === 'string' &&
                  Array.isArray(it.segment) &&
                  it.segment.length >= 2 &&
                  Number.isFinite(it.segment[0]) &&
                  Number.isFinite(it.segment[1]) &&
                  it.segment[1] > it.segment[0],
              )
              .map((it) => ({
                uuid: it.UUID,
                start: Number(it.segment[0]),
                end: Number(it.segment[1]),
                category: String(it.category || 'sponsor'),
              }))
          : [];
        sponsorSegmentsCache.set(videoId, clean);
      })
      .catch(() => {
        sponsorSegmentsCache.set(videoId, []);
      })
      .finally(() => {
        sponsorFetchInFlight.delete(videoId);
      });
  }

  function checkAndSkipSponsorSegment(video) {
    if (!sponsorBlockEnabled || !video || video.paused || video.ended || isAdActive()) {
      return;
    }
    const vid = getVideoIdFromUrl() || currentVideoId;
    if (!vid) return;
    if (skippedSponsorVideoId !== vid) {
      skippedSponsorVideoId = vid;
      skippedSponsorUuids.clear();
    }
    ensureSponsorSegments(vid);
    const segments = sponsorSegmentsCache.get(vid);
    if (!segments || segments.length === 0) return;

    const nowSec = video.currentTime || 0;
    for (const seg of segments) {
      if (skippedSponsorUuids.has(seg.uuid)) continue;
      if (nowSec >= seg.start && nowSec < seg.end - 0.35) {
        skippedSponsorUuids.add(seg.uuid);
        video.currentTime = seg.end;
        showOverlay(
          2400,
          'command',
          SPONSOR_CATEGORY_LABELS[seg.category] || 'Skipped Segment',
        );
        break;
      }
    }
  }

  function applyCaptionsState(enabled) {
    const btn = document.querySelector('#movie_player .ytp-subtitles-button');
    if (!btn) return;
    const isPressed = btn.getAttribute('aria-pressed') === 'true';
    if (isPressed !== Boolean(enabled)) {
      btn.click();
    }
  }

  function applyPendingLoad(video) {
    if (!pendingLoad) return;
    const urlVid = getVideoIdFromUrl();
    if (urlVid && urlVid !== pendingLoad.videoId) return;

    const req = pendingLoad;
    pendingLoad = null;
    const alreadyPlayingSame =
      currentVideoId === req.videoId &&
      !video.paused &&
      req.startSec === 0 &&
      (video.currentTime || 0) > 0.5;
    currentVideoId = req.videoId;
    unmuteRequired = false;

    video.volume = Math.max(0, Math.min(1, req.volume / 100));
    video.playbackRate = desiredPlaybackRate;
    if (!alreadyPlayingSame) {
      if (req.startSec > 0) {
        video.currentTime = req.startSec;
      }
      if (req.autoplay) {
        video.autoplay = true;
        attemptPlayVideo(video, req.muted);
        window.setTimeout(() => {
          if (active && isWatchPage() && video.paused && !video.ended) {
            attemptPlayVideo(video, video.muted || req.muted);
          }
        }, 450);
      } else {
        video.muted = Boolean(req.muted);
        video.pause();
      }
    } else {
      video.muted = Boolean(req.muted);
    }
    applyCaptionsState(desiredCaptions);
    if (!video.paused && !video.ended && video.readyState >= 2) {
      sendPlayerEvent('screen.player_state', {
        ytState: 1,
        videoId: getReportedVideoId(),
        positionSec: Math.max(0, video.currentTime || 0),
        durationSec: getReportedDuration(video),
      });
    }
    showOverlay(3500, 'command');
  }

  function bindVideoElement() {
    if (!isWatchPage()) return;
    syncYouTubeAutoplayPreference();
    const video = document.querySelector('#movie_player video.html5-main-video');
    if (!video || video === boundVideo) return;
    boundVideo = video;

    video.addEventListener('playing', () => {
      if (!active || !isWatchPage()) return;
      if (autonavFallbackTimer) {
        clearTimeout(autonavFallbackTimer);
        autonavFallbackTimer = null;
      }
      if (!isAdActive() && currentVideoId === null) {
        currentVideoId = getVideoIdFromUrl();
      }
      if (onlineControllerCount() === 0 && !video.ended) {
        pausedByNoController = true;
        video.pause();
        renderHud();
        return;
      }
      syncExternalAutoplayTrack(video);
      sendPlayerEvent('screen.player_state', {
        ytState: 1,
        videoId: getReportedVideoId(),
        positionSec: Math.max(0, video.currentTime || 0),
        durationSec: getReportedDuration(video),
      });
      renderHud();
    });

    video.addEventListener('pause', () => {
      if (!active || !isWatchPage() || video.ended) return;
      sendPlayerEvent('screen.player_state', {
        ytState: 2,
        videoId: getReportedVideoId(),
        positionSec: Math.max(0, video.currentTime || 0),
        durationSec: getReportedDuration(video),
      });
      renderHud();
    });

    video.addEventListener('waiting', () => {
      if (!active || !isWatchPage()) return;
      sendPlayerEvent('screen.player_state', {
        ytState: 3,
        videoId: getReportedVideoId(),
        positionSec: Math.max(0, video.currentTime || 0),
        durationSec: getReportedDuration(video),
      });
    });

    video.addEventListener('timeupdate', () => {
      if (!active || !isWatchPage()) return;
      checkAndSkipSponsorSegment(video);
    });

    video.addEventListener('ended', () => {
      if (!active || !isWatchPage()) return;
      if (autonavFallbackTimer) {
        clearTimeout(autonavFallbackTimer);
        autonavFallbackTimer = null;
      }
      const shouldAutoplay =
        desiredAutoplay && latestSession?.playback?.repeatMode !== 'one';

      if (shouldAutoplay && isYouTubeAutoplayEnabled()) {
        showOverlay(4500, 'command', 'YouTube Autoplay — Next up');
        autonavFallbackTimer = setTimeout(() => {
          autonavFallbackTimer = null;
          if (!active || !isWatchPage()) return;
          sendPlayerEvent('screen.player_state', {
            ytState: 0,
            videoId: getReportedVideoId(),
            positionSec: Math.max(0, video.currentTime || 0),
            durationSec: getReportedDuration(video),
          });
        }, 12000);
        return;
      }

      sendPlayerEvent('screen.player_state', {
        ytState: 0,
        videoId: getReportedVideoId(),
        positionSec: Math.max(0, video.currentTime || 0),
        durationSec: getReportedDuration(video),
      });
    });

    const mp = document.getElementById('movie_player');
    if (mp && !adObserver) {
      adObserver = new MutationObserver(() => {
        if (!active || !isWatchPage()) return;
        syncAdState();
      });
      adObserver.observe(mp, { attributes: true, attributeFilter: ['class'] });
    }

    if (pendingLoad) {
      applyPendingLoad(video);
    } else if (!video.paused) {
      sendPlayerEvent('screen.player_state', {
        ytState: 1,
        videoId: getReportedVideoId(),
        positionSec: Math.max(0, video.currentTime || 0),
        durationSec: getReportedDuration(video),
      });
    }
  }

  // --- 10-Foot TV Navigation Rail, Search Modal & Hero Banner (YouTube Browse) ---
  let navRailHost = null;
  let navRailShadow = null;
  let railFocused = false;
  let railIndex = 0;
  let heroHost = null;
  let heroShadow = null;
  let heroFocused = false;
  let heroData = null;
  let heroSyncTimer = null;
  let searchOverlayHost = null;
  let searchOverlayOpen = false;

  const YT_NAV_ITEMS = [
    { id: 'home', label: 'Home', path: '/', icon: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z"/>' },
  ];

  function getActiveNavId() {
    const p = window.location.pathname;
    if (p.startsWith('/feed/explore') || p.startsWith('/gaming') || p.startsWith('/feed/trending')) return 'explore';
    if (p.startsWith('/feed/subscriptions')) return 'subscriptions';
    if (p.startsWith('/feed/you') || p.startsWith('/feed/library') || p.startsWith('/feed/history')) return 'library';
    if (p.startsWith('/results')) return 'search';
    return 'home';
  }

  function openTvSearchOverlay() {
    if (searchOverlayOpen) return;
    searchOverlayOpen = true;
    if (searchOverlayHost) searchOverlayHost.remove();
    searchOverlayHost = document.createElement('div');
    searchOverlayHost.id = 'yuno-tv-search-host';
    searchOverlayHost.style.cssText = 'position:fixed;inset:0;z-index:2147483200;';
    const shadow = searchOverlayHost.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        .backdrop {
          position: fixed; inset: 0;
          background: rgba(9, 10, 13, 0.88);
          backdrop-filter: blur(20px);
          display: flex; align-items: flex-start; justify-content: center;
          padding-top: 110px;
          font-family: 'Inter', 'Roboto', -apple-system, sans-serif;
          color: #f5f6f8;
        }
        .panel {
          width: min(760px, 88vw);
          background: #111318;
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 24px;
          padding: 32px;
          box-shadow: 0 32px 80px rgba(0,0,0,0.85);
        }
        .eyebrow {
          font-size: 13px; font-weight: 600; letter-spacing: 0.14em;
          text-transform: uppercase; color: #ff334f; margin-bottom: 12px;
        }
        .row { display: flex; gap: 14px; }
        input {
          flex: 1; height: 58px; border-radius: 14px;
          border: 2px solid rgba(255,255,255,0.14);
          background: #191d24; color: #f5f6f8;
          font-size: 22px; padding: 0 20px; outline: none;
        }
        input:focus { border-color: #ff334f; }
        button.go {
          height: 58px; padding: 0 28px; border-radius: 14px; border: none;
          background: #ff334f; color: #fff; font-size: 18px; font-weight: 600; cursor: pointer;
        }
        .hint {
          margin-top: 16px; font-size: 14px; color: #a5aab4;
        }
      </style>
      <div class="backdrop">
        <div class="panel">
          <div class="eyebrow">YouTube TV Search</div>
          <form class="row">
            <input type="text" placeholder="Search videos, channels, or use your phone..." autofocus />
            <button type="submit" class="go">Search</button>
          </form>
          <div class="hint">Tip: Press Enter to search · Press Esc / Back to close · Or search directly from Mobile Remote</div>
        </div>
      </div>
    `;
    document.documentElement.appendChild(searchOverlayHost);
    const input = shadow.querySelector('input');
    const form = shadow.querySelector('form');
    const backdrop = shadow.querySelector('.backdrop');
    setTimeout(() => input && input.focus(), 30);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = (input.value || '').trim();
      closeTvSearchOverlay();
      if (q) {
        window.location.assign('/results?search_query=' + encodeURIComponent(q));
      }
    });
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeTvSearchOverlay();
    });
  }

  function closeTvSearchOverlay() {
    searchOverlayOpen = false;
    if (searchOverlayHost) {
      searchOverlayHost.remove();
      searchOverlayHost = null;
    }
  }

  function activateNavItem(item) {
    if (!item) return;
    railFocused = false;
    renderNavRail();
    if (item.id === 'search') {
      openTvSearchOverlay();
      return;
    }
    if (item.url) {
      window.location.assign(item.url);
      return;
    }
    if (item.path && window.location.pathname !== item.path) {
      window.location.assign(item.path);
    }
  }

  let sloganTimer = null;
  let sloganIndex = 0;
  const YT_SLOGANS = [
    'Cinema on your sofa.',
    'Big screen. Zero clutter.',
    'Press play, lean back.',
    'Your living room stage.',
    'Crafted for ten-foot viewing.',
  ];

  function ensureNavRail() {
    if (navRailHost && document.documentElement.contains(navRailHost)) return;
    navRailHost = document.createElement('div');
    navRailHost.id = 'yuno-tv-nav-host';
    navRailHost.style.cssText = 'position:fixed;top:0;left:0;right:0;height:68px;z-index:2147482900;pointer-events:none;';
    navRailShadow = navRailHost.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(navRailHost);
    renderNavRail();
    if (!sloganTimer) {
      sloganTimer = setInterval(() => {
        if (!navRailShadow) return;
        const el = navRailShadow.getElementById('yuno-tv-slogan');
        if (!el) return;
        el.style.opacity = '0';
        setTimeout(() => {
          sloganIndex = (sloganIndex + 1 + Math.floor(Math.random() * (YT_SLOGANS.length - 1))) % YT_SLOGANS.length;
          el.textContent = YT_SLOGANS[sloganIndex];
          el.style.opacity = '1';
        }, 220);
      }, 7000);
    }
  }

  function removeNavRail() {
    railFocused = false;
    closeTvSearchOverlay();
    if (sloganTimer) {
      clearInterval(sloganTimer);
      sloganTimer = null;
    }
    if (navRailHost) {
      navRailHost.remove();
      navRailHost = null;
      navRailShadow = null;
    }
  }

  function syncTopbarScrollState() {
    if (!navRailShadow) return;
    const bar = navRailShadow.querySelector('.topbar');
    if (bar) {
      bar.classList.toggle('scrolled', window.scrollY > 16);
    }
  }

  window.addEventListener('scroll', syncTopbarScrollState, { passive: true });

  function renderNavRail() {
    if (!navRailShadow) return;
    const isScrolled = window.scrollY > 16;
    navRailShadow.innerHTML = `
      <style>
        :host { all: initial; }
        .topbar {
          height: 68px;
          width: 100%;
          padding: 0 48px;
          box-sizing: border-box;
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: transparent;
          border-bottom: 1px solid transparent;
          transition: background-color 220ms ease, border-color 220ms ease, backdrop-filter 220ms ease;
          font-family: 'Inter', 'Roboto', -apple-system, sans-serif;
        }
        .topbar.scrolled {
          background: rgba(9, 10, 13, 0.92);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          border-bottom-color: rgba(255, 255, 255, 0.06);
        }
        .logo-btn {
          pointer-events: auto;
          background: transparent;
          border: none;
          padding: 4px 0;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
        }
        .logo-btn svg {
          height: 30px !important;
          width: auto !important;
          display: block !important;
        }
        .logo-btn svg path:not([fill="#FF0000"]):not([fill="#ff0000"]):not([fill="#FF0033"]):not([fill="#ff0033"]):not([fill="#FFFFFF"]):not([fill="#ffffff"]):not([fill="#fff"]) {
          fill: #f5f6f8 !important;
        }
        .slogan {
          font-size: 15px;
          font-weight: 500;
          letter-spacing: 0.03em;
          color: #a5aab4;
          transition: opacity 220ms ease;
          white-space: nowrap;
        }
      </style>
      <div class="topbar ${isScrolled ? 'scrolled' : ''}">
        <button type="button" class="logo-btn" id="yuno-yt-official-logo" title="YouTube Home"></button>
        <div class="slogan" id="yuno-tv-slogan">${YT_SLOGANS[sloganIndex]}</div>
      </div>
    `;
    const logoSlot = navRailShadow.getElementById('yuno-yt-official-logo');
    const sourceSvg = document.querySelector(
      'ytd-topbar-logo-renderer #logo-icon svg, #masthead-container yt-icon#logo-icon svg, a#logo svg',
    );
    if (logoSlot && sourceSvg) {
      const cloned = sourceSvg.cloneNode(true);
      cloned.removeAttribute('id');
      logoSlot.replaceChildren(cloned);
    }
    if (logoSlot) {
      logoSlot.addEventListener('click', () => {
        if (window.location.pathname !== '/') window.location.assign('/');
      });
    }
  }

  let homeShowcaseModel = null; // { heroes: [], shelves: [{ title, items }] }
  let homeRowIdx = -1; // -1 = hero, >=0 = shelf index
  let homeColIdx = 0;
  let heroSlideIdx = 0;
  let heroTier = 'actions'; // 'actions' | 'thumbs'
  let heroActionIdx = 0; // 0: play, 1: channel
  let heroCarouselTimer = null;

  let chHost = null;
  let chShadow = null;
  let chModel = null; // { name, meta, avatar, banner, subText, subscribed, shelves }
  let chFocused = false;
  let chRowIdx = -1; // -1 = header buttons [0: subscribe, 1: back], >=0 = shelf
  let chColIdx = 0;
  let chSubBtnRef = null;

  function extractHomeFeedCards() {
    if (window.location.pathname !== '/' || isWatchPage()) return [];
    const grid =
      document.querySelector('ytd-browse[page-subtype="home"]:not([hidden]) ytd-rich-grid-renderer') ||
      document.querySelector('ytd-browse:not([hidden]) ytd-rich-grid-renderer') ||
      document.querySelector('ytd-rich-grid-renderer');
    if (!grid) return [];
    const nodes = Array.from(grid.querySelectorAll('ytd-rich-item-renderer'));
    const seen = new Set();
    const out = [];
    for (const card of nodes) {
      const link = card.querySelector(
        'a#thumbnail, a#video-title-link, a.yt-lockup-metadata-view-model__title, a[href*="/watch"]',
      );
      const href = link?.getAttribute('href');
      if (!href || !href.includes('/watch') || seen.has(href)) continue;
      const titleEl = card.querySelector(
        '#video-title, .yt-lockup-metadata-view-model__title, .yt-lockup-metadata-view-model-wiz__title, h3 a, h3, a[href*="/watch"][title]',
      );
      const title = (titleEl?.textContent || titleEl?.getAttribute('title') || '').trim();
      if (!title) continue;
      const channelCandidates = Array.from(
        card.querySelectorAll(
          'ytd-channel-name #text, #channel-name, .yt-content-metadata-view-model__metadata-row a, .yt-content-metadata-view-model__metadata-row span, .yt-content-metadata-view-model-wiz__metadata-row a, .yt-content-metadata-view-model-wiz__metadata-row span, a[href*="/@"], a[href*="/channel/"], a[href*="/c/"], a[href*="/user/"]',
        ),
      );
      const channelName =
        channelCandidates.map((el) => el.textContent?.trim()).find((t) => Boolean(t)) || 'YouTube';
      const channelLinkEl = card.querySelector(
        'a[href*="/@"], a[href*="/channel/"], a[href*="/c/"], a[href*="/user/"]',
      );
      const metaRows = Array.from(
        card.querySelectorAll('#metadata-line span, .yt-content-metadata-view-model__metadata-row, .yt-content-metadata-view-model-wiz__metadata-row'),
      )
        .map((n) => n.textContent?.trim())
        .filter(Boolean);
      const viewsMeta =
        metaRows.find((t) => t !== channelName && /\d/.test(t)) || '';
      const imgEl = card.querySelector('ytd-thumbnail img, yt-image img, img');
      const durEl = card.querySelector(
        'ytd-thumbnail-overlay-time-status-renderer, badge-shape .badge-shape-wiz__text, .yt-badge-shape__text',
      );
      const rawThumb = imgEl?.getAttribute('src') || imgEl?.src || '';
      let thumb = rawThumb.startsWith('data:') ? '' : rawThumb;
      if (!thumb) {
        try {
          const u = new URL(href, window.location.origin);
          const vid = u.searchParams.get('v');
          if (vid) thumb = `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`;
        } catch {
          // ignore
        }
      }
      if (!thumb) continue;
      seen.add(href);
      out.push({
        href,
        title,
        channel: channelName,
        channelHref: channelLinkEl?.getAttribute('href') || '',
        viewsMeta,
        thumb,
        duration: durEl?.textContent?.trim() || '',
      });
      if (out.length >= 120) break;
    }
    return out;
  }

  function buildCategorizedShelves(cards) {
    if (cards.length < 4) return null;
    const heroCount = cards.length >= 10 ? 4 : cards.length >= 6 ? 3 : 1;
    const heroes = cards.slice(0, heroCount);
    const rest = cards.slice(heroCount);
    const used = new Set();

    const recommended = rest.slice(0, 8);
    recommended.forEach((c) => used.add(c.href));

    const musicRegex = /(official|mv|m\/v|audio|music|live|acoustic|mix|remix|cover|nhạc|ca khúc|lyric|♪)/i;
    const music = rest.filter((c) => !used.has(c.href) && musicRegex.test(`${c.title} ${c.channel}`)).slice(0, 10);
    music.forEach((c) => used.add(c.href));

    const entRegex = /(game|gaming|gameplay|minecraft|anime|trailer|review|funny|ep\.|tập|vs|context|highlight|film|movie|kamen|sentai|power rangers)/i;
    const entertainment = rest.filter((c) => !used.has(c.href) && entRegex.test(`${c.title} ${c.channel}`)).slice(0, 10);
    entertainment.forEach((c) => used.add(c.href));

    const techRegex = /(windows|mac|iphone|ios|android|pc|cpu|gpu|code|ai|tech|setup|laptop|review|công nghệ|máy tính|lập trình)/i;
    const tech = rest.filter((c) => !used.has(c.href) && techRegex.test(`${c.title} ${c.channel}`)).slice(0, 10);
    tech.forEach((c) => used.add(c.href));

    const discover = rest.filter((c) => !used.has(c.href));

    const shelves = [];
    if (recommended.length > 0) shelves.push({ title: 'Đề xuất cho bạn', items: recommended });
    if (music.length >= 4) shelves.push({ title: 'Âm nhạc & MV', items: music });
    if (entertainment.length >= 4) shelves.push({ title: 'Giải trí & Trò chơi', items: entertainment });
    if (tech.length >= 4) shelves.push({ title: 'Công nghệ & Kiến thức', items: tech });

    const shownHrefs = new Set(shelves.flatMap((s) => s.items.map((i) => i.href)));
    const remaining = rest.filter((c) => !shownHrefs.has(c.href));
    if (remaining.length > 0) {
      shelves.push({
        title: shelves.length > 1 ? 'Khám phá thêm' : 'Phổ biến trên YouTube',
        items: remaining,
      });
    }
    return { heroes, shelves };
  }

  function ensureHeroBanner() {
    if (!active || isWatchPage() || window.location.pathname !== '/') {
      removeHeroBanner();
      return;
    }
    if (navRailShadow && !navRailShadow.querySelector('#yuno-yt-official-logo svg')) {
      renderNavRail();
    }
    const grid =
      document.querySelector('ytd-browse[page-subtype="home"]:not([hidden]) ytd-rich-grid-renderer') ||
      document.querySelector('ytd-browse:not([hidden]) ytd-rich-grid-renderer') ||
      document.querySelector('ytd-rich-grid-renderer');
    const container = grid?.parentElement;
    if (!container || !grid) return;

    const cards = extractHomeFeedCards();
    const model = buildCategorizedShelves(cards);
    if (!model) return;

    const prevCount = homeShowcaseModel
      ? homeShowcaseModel.shelves.reduce((a, s) => a + s.items.length, 0)
      : 0;
    const nextCount = model.shelves.reduce((a, s) => a + s.items.length, 0);
    const changed =
      !homeShowcaseModel ||
      homeShowcaseModel.heroes[0]?.href !== model.heroes[0]?.href ||
      homeShowcaseModel.heroes[0]?.channel !== model.heroes[0]?.channel ||
      homeShowcaseModel.heroes[0]?.channelHref !== model.heroes[0]?.channelHref ||
      prevCount !== nextCount;

    homeShowcaseModel = model;
    if (heroSlideIdx >= model.heroes.length) heroSlideIdx = 0;
    heroData = model.heroes[heroSlideIdx] || null;
    document.documentElement.classList.add('yuno-tv-home-showcase');

    if (!heroCarouselTimer && model.heroes.length > 1) {
      heroCarouselTimer = setInterval(() => {
        if (!active || isWatchPage() || window.location.pathname !== '/') return;
        if (!homeShowcaseModel || homeShowcaseModel.heroes.length <= 1) return;
        if (heroFocused && homeRowIdx === -1) return;
        heroSlideIdx = (heroSlideIdx + 1) % homeShowcaseModel.heroes.length;
        updateHeroSlideOnly();
      }, 7000);
    }

    if (!heroHost || !container.contains(heroHost)) {
      if (heroHost) heroHost.remove();
      heroHost = document.createElement('div');
      heroHost.id = 'yuno-tv-hero-host';
      heroHost.style.cssText = 'display:block;padding:12px 56px 72px 48px;box-sizing:border-box;';
      heroShadow = heroHost.attachShadow({ mode: 'open' });
      container.insertBefore(heroHost, grid);
      renderHeroBanner();
    } else if (changed) {
      renderHeroBanner();
    }
  }

  function removeHeroBanner() {
    heroFocused = false;
    heroData = null;
    homeShowcaseModel = null;
    homeRowIdx = -1;
    homeColIdx = 0;
    heroSlideIdx = 0;
    if (heroCarouselTimer) {
      clearInterval(heroCarouselTimer);
      heroCarouselTimer = null;
    }
    document.documentElement.classList.remove('yuno-tv-home-showcase');
    if (heroHost) {
      heroHost.remove();
      heroHost = null;
      heroShadow = null;
    }
  }

  function getHeroHighResThumb(hero) {
    if (!hero) return '';
    try {
      const u = new URL(hero.href, window.location.origin);
      const vid = u.searchParams.get('v');
      if (vid) return `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/maxresdefault.jpg`;
    } catch {
      // ignore
    }
    return hero.thumb || '';
  }

  function updateHeroSlideOnly() {
    if (!heroShadow || !homeShowcaseModel) return;
    const hero = homeShowcaseModel.heroes[heroSlideIdx];
    if (!hero) return;
    heroData = hero;
    const bgEl = heroShadow.querySelector('.hero-bg');
    const ambEl = heroShadow.querySelector('.ambient-bg');
    const titleEl = heroShadow.querySelector('.hero-title');
    const metaEl = heroShadow.querySelector('.hero-meta');
    const cardEl = heroShadow.querySelector('.hero-card');
    const chBtn = heroShadow.querySelector('.hero-channel-btn');
    if (bgEl) {
      bgEl.dataset.fallback = hero.thumb || '';
      bgEl.src = getHeroHighResThumb(hero);
    }
    if (ambEl) ambEl.src = hero.thumb;
    if (titleEl) titleEl.textContent = hero.title;
    if (metaEl) {
      metaEl.textContent = [hero.channel, hero.viewsMeta, hero.duration].filter(Boolean).join(' · ');
    }
    if (cardEl) cardEl.setAttribute('data-href', hero.href);
    if (chBtn) {
      if (hero.channelHref) {
        chBtn.style.display = 'inline-flex';
        chBtn.setAttribute('data-href', hero.channelHref);
      } else {
        chBtn.style.display = 'none';
      }
    }
    heroShadow.querySelectorAll('.hero-thumb-pill').forEach((pill, idx) => {
      pill.classList.toggle('active', idx === heroSlideIdx);
    });
  }

  function updateHomeFocusOnly() {
    if (!heroShadow) return;
    heroShadow
      .querySelectorAll('.card.focused, .hero-card.focused, .btn-focused')
      .forEach((el) => el.classList.remove('focused', 'btn-focused'));
    if (!heroFocused) return;
    if (homeRowIdx === -1) {
      const heroCard = heroShadow.querySelector('.hero-card');
      if (heroCard) {
        heroCard.classList.add('focused');
        heroCard.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
      }
      const hero = homeShowcaseModel?.heroes?.[heroSlideIdx];
      if (heroTier === 'thumbs' && (homeShowcaseModel?.heroes?.length || 0) > 1) {
        heroShadow.querySelector(`.hero-thumb-pill[data-slide="${heroSlideIdx}"]`)?.classList.add('btn-focused');
      } else {
        if (heroActionIdx === 1 && hero?.channelHref) {
          heroShadow.querySelector('.hero-channel-btn')?.classList.add('btn-focused');
        } else {
          heroActionIdx = 0;
          heroShadow.querySelector('.hero-play')?.classList.add('btn-focused');
        }
      }
      return;
    }
    const target = heroShadow.querySelector(`.card[data-row="${homeRowIdx}"][data-col="${homeColIdx}"]`);
    if (target) {
      target.classList.add('focused');
      target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    }
  }

  function renderHeroBanner() {
    if (!heroShadow || !homeShowcaseModel) return;
    const { heroes, shelves } = homeShowcaseModel;
    const hero = heroes[heroSlideIdx] || heroes[0];
    const esc = (s) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    heroShadow.innerHTML = `
      <style>
        :host { all: initial; }
        .wrap {
          position: relative;
          font-family: 'Inter', 'Roboto', -apple-system, sans-serif;
          color: #f5f6f8;
          display: flex;
          flex-direction: column;
          gap: 44px;
        }
        .ambient-bg {
          position: fixed;
          top: 0;
          left: 0;
          width: 100vw;
          height: 76vh;
          object-fit: cover;
          filter: blur(90px) saturate(1.35);
          opacity: 0.2;
          pointer-events: none;
          z-index: -1;
          -webkit-mask-image: linear-gradient(180deg, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0) 100%);
          mask-image: linear-gradient(180deg, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0) 100%);
          transition: opacity 400ms ease;
        }
        .hero-card {
          position: relative;
          width: 100%;
          aspect-ratio: 16 / 9;
          max-height: 68vh;
          border-radius: 24px;
          overflow: hidden;
          background: #111318;
          border: 3px solid rgba(255, 255, 255, 0.08);
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          box-sizing: border-box;
          cursor: pointer;
          transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease;
        }
        .hero-card:hover {
          transform: translateY(-2px);
        }
        .hero-card.focused {
          border-color: #ff334f;
          box-shadow: 0 24px 56px rgba(0, 0, 0, 0.85);
          transform: scale(1.01);
        }
        .hero-bg {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .hero-scrim {
          position: absolute;
          inset: 0;
          background: linear-gradient(90deg, rgba(9, 10, 13, 0.92) 0%, rgba(9, 10, 13, 0.56) 48%, rgba(9, 10, 13, 0.14) 100%),
                      linear-gradient(0deg, rgba(9, 10, 13, 0.92) 0%, transparent 58%);
        }
        .hero-info {
          position: relative;
          z-index: 2;
          max-width: 60%;
          padding: 44px 52px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .hero-eyebrow {
          font-size: 13px;
          font-weight: 700;
          letter-spacing: 0.16em;
          text-transform: uppercase;
          color: #ff334f;
        }
        .hero-title {
          font-size: 42px;
          font-weight: 700;
          line-height: 1.16;
          color: #f5f6f8;
          margin: 0;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .hero-meta {
          font-size: 18px;
          color: #d4d4d8;
        }
        .hero-actions {
          margin-top: 10px;
          display: flex;
          align-items: center;
          gap: 14px;
        }
        .hero-play {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          height: 52px;
          padding: 0 30px;
          border-radius: 14px;
          border: 3px solid transparent;
          background: #ffffff;
          color: #090a0d;
          font-size: 17px;
          font-weight: 700;
          cursor: pointer;
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
          transition: transform 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
        }
        .hero-play.btn-focused {
          border-color: #ff334f;
          transform: scale(1.05);
          box-shadow: 0 12px 32px rgba(255, 51, 79, 0.35);
        }
        .hero-channel-btn {
          display: inline-flex;
          align-items: center;
          height: 52px;
          padding: 0 22px;
          border-radius: 14px;
          border: 2px solid rgba(255, 255, 255, 0.22);
          background: rgba(17, 19, 24, 0.65);
          backdrop-filter: blur(12px);
          color: #f5f6f8;
          font-size: 16px;
          font-weight: 600;
          cursor: pointer;
          transition: transform 140ms ease, border-color 140ms ease, background-color 140ms ease;
        }
        .hero-channel-btn.btn-focused {
          border-color: #ff334f;
          background: #191d24;
          transform: scale(1.05);
        }
        .hero-thumbs {
          position: relative;
          z-index: 2;
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 0 44px 44px 0;
        }
        .hero-thumb-pill {
          width: 78px;
          height: 44px;
          border-radius: 10px;
          overflow: hidden;
          border: 2px solid rgba(255, 255, 255, 0.2);
          opacity: 0.6;
          cursor: pointer;
          padding: 0;
          background: #111318;
          transition: opacity 160ms ease, transform 160ms ease, border-color 160ms ease;
        }
        .hero-thumb-pill.active {
          opacity: 1;
          border-color: #ffffff;
          transform: scale(1.08);
        }
        .hero-thumb-pill.btn-focused {
          opacity: 1;
          border-color: #ff334f;
          transform: scale(1.14);
        }
        .hero-thumb-pill img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .shelf {
          display: flex;
          flex-direction: column;
          gap: 18px;
        }
        .shelf-title {
          font-size: 32px;
          font-weight: 700;
          letter-spacing: -0.02em;
          color: #f5f6f8;
          margin: 0;
        }
        .row {
          display: flex;
          align-items: flex-start;
          gap: 28px;
          overflow-x: auto;
          padding: 18px 24px 24px 20px;
          margin-left: -20px;
          scrollbar-width: none;
        }
        .row::-webkit-scrollbar { display: none; }
        .card {
          flex: 0 0 480px;
          width: 480px;
          min-width: 480px;
          max-width: 480px;
          background: #111318;
          border: 3px solid rgba(255, 255, 255, 0.06);
          border-radius: 22px;
          padding: 16px;
          box-sizing: border-box;
          cursor: pointer;
          transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease, background-color 160ms ease;
        }
        .card:hover {
          background: #191d24;
          transform: translateY(-2px);
        }
        .card.focused {
          background: #191d24;
          border-color: #ff334f;
          box-shadow: 0 22px 48px rgba(0, 0, 0, 0.85);
          transform: scale(1.025);
        }
        .thumb-wrap {
          position: relative;
          width: 100%;
          height: 252px;
          border-radius: 16px;
          overflow: hidden;
          background: #191d24;
          margin-bottom: 14px;
        }
        .thumb-wrap img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .dur {
          position: absolute;
          right: 10px;
          bottom: 10px;
          padding: 4px 10px;
          border-radius: 8px;
          background: rgba(9, 10, 13, 0.88);
          color: #f5f6f8;
          font-size: 14px;
          font-weight: 600;
        }
        .card-title {
          font-size: 22px;
          font-weight: 600;
          line-height: 1.35;
          color: #f5f6f8;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .card-meta {
          margin-top: 6px;
          font-size: 16px;
          color: #a5aab4;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
      </style>
      <div class="wrap">
        ${hero ? `<img class="ambient-bg" src="${esc(hero.thumb)}" alt="" />` : ''}
        ${hero ? `
          <div class="hero-card ${heroFocused && homeRowIdx === -1 ? 'focused' : ''}" data-href="${esc(hero.href)}">
            <img class="hero-bg" src="${esc(getHeroHighResThumb(hero))}" data-fallback="${esc(hero.thumb)}" alt="" />
            <div class="hero-scrim"></div>
            <div class="hero-info">
              <div class="hero-eyebrow">Nổi bật</div>
              <h2 class="hero-title">${esc(hero.title)}</h2>
              <div class="hero-meta">${esc([hero.channel, hero.viewsMeta, hero.duration].filter(Boolean).join(' · '))}</div>
              <div class="hero-actions">
                <button type="button" class="hero-play">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                  Phát ngay
                </button>
                <button type="button" class="hero-channel-btn" style="display:${hero.channelHref ? 'inline-flex' : 'none'}" data-href="${esc(hero.channelHref)}">
                  Xem kênh
                </button>
              </div>
            </div>
            ${heroes.length > 1 ? `
              <div class="hero-thumbs">
                ${heroes.map((h, idx) => `
                  <button type="button" class="hero-thumb-pill ${idx === heroSlideIdx ? 'active' : ''}" data-slide="${idx}">
                    <img src="${esc(h.thumb)}" alt="" />
                  </button>
                `).join('')}
              </div>
            ` : ''}
          </div>
        ` : ''}
        ${shelves.map((shelf, rIdx) => `
          <section class="shelf" data-row="${rIdx}">
            <h2 class="shelf-title">${esc(shelf.title)}</h2>
            <div class="row">
              ${shelf.items.map((item, cIdx) => `
                <div
                  class="card ${heroFocused && homeRowIdx === rIdx && homeColIdx === cIdx ? 'focused' : ''}"
                  data-row="${rIdx}"
                  data-col="${cIdx}"
                  data-href="${esc(item.href)}"
                >
                  <div class="thumb-wrap">
                    <img src="${esc(item.thumb)}" alt="" loading="lazy" />
                    ${item.duration ? `<span class="dur">${esc(item.duration)}</span>` : ''}
                  </div>
                  <div class="card-title">${esc(item.title)}</div>
                  <div class="card-meta">${esc(item.channel)}</div>
                </div>
              `).join('')}
            </div>
          </section>
        `).join('')}
      </div>
    `;

    const bgImgEl = heroShadow.querySelector('.hero-bg');
    if (bgImgEl) {
      bgImgEl.addEventListener('error', () => {
        const fb = bgImgEl.dataset.fallback;
        if (fb && bgImgEl.src !== fb) {
          bgImgEl.src = fb;
        }
      });
      bgImgEl.addEventListener('load', () => {
        // YouTube returns a 120x90 gray placeholder when maxresdefault doesn't exist
        if (bgImgEl.naturalWidth <= 120 && bgImgEl.dataset.fallback && bgImgEl.src !== bgImgEl.dataset.fallback) {
          bgImgEl.src = bgImgEl.dataset.fallback;
        }
      });
    }
    const heroEl = heroShadow.querySelector('.hero-card');
    if (heroEl) {
      heroEl.addEventListener('click', () => {
        const href = heroEl.getAttribute('data-href');
        if (href) window.location.assign(href);
      });
    }
    const chBtn = heroShadow.querySelector('.hero-channel-btn');
    if (chBtn) {
      chBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const chHref = chBtn.getAttribute('data-href');
        if (chHref) window.location.assign(chHref);
      });
    }
    heroShadow.querySelectorAll('.hero-thumb-pill').forEach((pill) => {
      pill.addEventListener('click', (e) => {
        e.stopPropagation();
        heroSlideIdx = Number(pill.getAttribute('data-slide')) || 0;
        updateHeroSlideOnly();
      });
    });
    heroShadow.querySelectorAll('.card').forEach((cardEl) => {
      cardEl.addEventListener('click', () => {
        const href = cardEl.getAttribute('data-href');
        if (href) window.location.assign(href);
      });
    });

    if (heroFocused) {
      const target = heroShadow.querySelector(
        `.card[data-row="${homeRowIdx}"][data-col="${homeColIdx}"]`,
      );
      if (target) {
        target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
      }
    }
  }

  function isChannelPage() {
    return /^\/(@|channel\/|c\/|user\/)/.test(window.location.pathname) && !isWatchPage();
  }

  function removeChannelShowcase() {
    chFocused = false;
    chModel = null;
    chRowIdx = -1;
    chColIdx = 0;
    chSubBtnRef = null;
    document.documentElement.classList.remove('yuno-tv-channel-showcase');
    if (chHost) {
      chHost.remove();
      chHost = null;
      chShadow = null;
    }
  }

  function extractChannelShowcase() {
    if (!isChannelPage()) return null;
    const browse = document.querySelector('ytd-browse:not([hidden])') || document.querySelector('ytd-browse');
    if (!browse) return null;

    const name =
      browse
        .querySelector(
          'yt-dynamic-text-view-model h1, #channel-header-container #channel-name #text, ytd-c4-tabbed-header-renderer #channel-name #text, h1',
        )
        ?.textContent?.trim() || '';
    if (!name) return null;

    const metaParts = Array.from(
      browse.querySelectorAll(
        'yt-content-metadata-view-model span, #channel-header-container #subscriber-count, #videos-count',
      ),
    )
      .map((el) => el.textContent?.trim())
      .filter((t) => t && !/^[•·\s]+$/.test(t));
    const meta = Array.from(new Set(metaParts)).slice(0, 3).join(' · ');

    const avatar =
      browse
        .querySelector(
          'yt-avatar-shape img, #channel-header-container #avatar img, ytd-c4-tabbed-header-renderer #avatar img',
        )
        ?.getAttribute('src') || '';
    const banner =
      browse
        .querySelector(
          'yt-image-banner-view-model img, #channel-header-container img#img, ytd-c4-tabbed-header-renderer #banner img',
        )
        ?.getAttribute('src') || '';

    const subBtn = browse.querySelector(
      'yt-subscribe-button-view-model button, #subscribe-button button',
    );
    chSubBtnRef = subBtn || null;
    const subText = subBtn?.textContent?.trim() || 'Đăng ký';
    const subscribed =
      subBtn?.getAttribute('aria-pressed') === 'true' ||
      /đã đăng ký|subscribed/i.test(subText);

    const shelves = [];
    const seen = new Set();
    const parseItems = (container) => {
      const cards = Array.from(
        container.querySelectorAll(
          'ytd-rich-item-renderer, ytd-grid-video-renderer, ytd-video-renderer, ytd-compact-video-renderer, yt-lockup-view-model, ytd-channel-video-player-renderer',
        ),
      );
      const out = [];
      for (const card of cards) {
        const link = card.querySelector(
          'a#thumbnail, a#video-title-link, a.yt-lockup-metadata-view-model__title, a[href*="/watch"]',
        );
        const href = link?.getAttribute('href');
        if (!href || !href.includes('/watch') || seen.has(href)) continue;
        const titleEl = card.querySelector(
          '#video-title, .yt-lockup-metadata-view-model__title, .yt-lockup-metadata-view-model-wiz__title, h3 a, h3, a[href*="/watch"][title]',
        );
        const title = (titleEl?.textContent || titleEl?.getAttribute('title') || '').trim();
        if (!title) continue;
        const imgEl = card.querySelector('ytd-thumbnail img, yt-image img, img');
        const durEl = card.querySelector(
          'ytd-thumbnail-overlay-time-status-renderer, badge-shape .badge-shape-wiz__text, .yt-badge-shape__text',
        );
        const rawThumb = imgEl?.getAttribute('src') || imgEl?.src || '';
        let thumb = rawThumb.startsWith('data:') ? '' : rawThumb;
        if (!thumb) {
          try {
            const vid = new URL(href, window.location.origin).searchParams.get('v');
            if (vid) thumb = `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`;
          } catch {
            // ignore
          }
        }
        if (!thumb) continue;
        seen.add(href);
        out.push({ href, title, thumb, duration: durEl?.textContent?.trim() || '' });
      }
      return out;
    };

    const shelfEls = Array.from(
      browse.querySelectorAll('ytd-shelf-renderer, ytd-rich-section-renderer, ytd-item-section-renderer'),
    );
    for (const s of shelfEls) {
      const sTitle = s.querySelector('#title, h2')?.textContent?.trim() || 'Video';
      const items = parseItems(s);
      if (items.length > 0) shelves.push({ title: sTitle, items });
    }
    if (shelves.length === 0) {
      const all = parseItems(browse);
      if (all.length > 0) {
        shelves.push({ title: 'Video mới nhất', items: all.slice(0, 12) });
        if (all.length > 12) {
          shelves.push({ title: 'Xem thêm từ kênh', items: all.slice(12) });
        }
      }
    }
    if (shelves.length === 0 && !name) return null;
    return { name, meta, avatar, banner, subText, subscribed, shelves };
  }

  function updateChannelFocusOnly() {
    if (!chShadow) return;
    chShadow.querySelectorAll('.focused, .btn-focused').forEach((el) => el.classList.remove('focused', 'btn-focused'));
    if (!chFocused) return;
    if (chRowIdx === -1) {
      const btn = chShadow.querySelector(chColIdx === 0 ? '.ch-sub-btn' : '.ch-back-btn');
      if (btn) {
        btn.classList.add('btn-focused');
        btn.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      return;
    }
    const card = chShadow.querySelector(`.card[data-row="${chRowIdx}"][data-col="${chColIdx}"]`);
    if (card) {
      card.classList.add('focused');
      card.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    }
  }

  function renderChannelShowcase() {
    if (!chShadow || !chModel) return;
    const esc = (s) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    chShadow.innerHTML = `
      <style>
        :host { all: initial; }
        .wrap {
          font-family: 'Inter', 'Roboto', -apple-system, sans-serif;
          color: #f5f6f8;
          display: flex;
          flex-direction: column;
          gap: 40px;
          padding-bottom: 64px;
        }
        .ch-hero {
          position: relative;
          border-radius: 24px;
          overflow: hidden;
          background: #111318;
          border: 2px solid rgba(255, 255, 255, 0.08);
          padding: 40px 48px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 32px;
        }
        .ch-banner {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
          opacity: 0.34;
          filter: blur(2px);
        }
        .ch-scrim {
          position: absolute;
          inset: 0;
          background: linear-gradient(90deg, rgba(9, 10, 13, 0.94) 0%, rgba(9, 10, 13, 0.72) 60%, rgba(9, 10, 13, 0.85) 100%);
        }
        .ch-left {
          position: relative;
          z-index: 2;
          display: flex;
          align-items: center;
          gap: 28px;
          min-width: 0;
        }
        .ch-avatar {
          width: 96px;
          height: 96px;
          border-radius: 999px;
          object-fit: cover;
          border: 2px solid rgba(255, 255, 255, 0.16);
          background: #191d24;
          flex-shrink: 0;
        }
        .ch-name {
          font-size: 38px;
          font-weight: 700;
          margin: 0;
          line-height: 1.15;
        }
        .ch-meta {
          margin-top: 8px;
          font-size: 16px;
          color: #a5aab4;
        }
        .ch-actions {
          position: relative;
          z-index: 2;
          display: flex;
          align-items: center;
          gap: 14px;
          flex-shrink: 0;
        }
        .ch-sub-btn,
        .ch-back-btn {
          height: 50px;
          padding: 0 26px;
          border-radius: 14px;
          font-size: 16px;
          font-weight: 700;
          cursor: pointer;
          border: 3px solid transparent;
          transition: transform 140ms ease, border-color 140ms ease;
        }
        .ch-sub-btn {
          background: ${chModel.subscribed ? '#222731' : '#ffffff'};
          color: ${chModel.subscribed ? '#f5f6f8' : '#090a0d'};
        }
        .ch-back-btn {
          background: rgba(255, 255, 255, 0.08);
          color: #f5f6f8;
        }
        .btn-focused {
          border-color: #ff334f !important;
          transform: scale(1.06);
        }
        .shelf {
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .shelf-title {
          font-size: 30px;
          font-weight: 700;
          margin: 0;
        }
        .row {
          display: flex;
          align-items: flex-start;
          gap: 28px;
          overflow-x: auto;
          padding: 18px 24px 24px 20px;
          margin-left: -20px;
          scrollbar-width: none;
        }
        .row::-webkit-scrollbar { display: none; }
        .card {
          flex: 0 0 460px;
          width: 460px;
          min-width: 460px;
          background: #111318;
          border: 3px solid rgba(255, 255, 255, 0.06);
          border-radius: 22px;
          padding: 16px;
          box-sizing: border-box;
          cursor: pointer;
          transition: transform 160ms ease, border-color 160ms ease, background-color 160ms ease;
        }
        .card.focused {
          background: #191d24;
          border-color: #ff334f;
          box-shadow: 0 22px 48px rgba(0, 0, 0, 0.85);
          transform: scale(1.025);
        }
        .thumb-wrap {
          position: relative;
          width: 100%;
          height: 240px;
          border-radius: 16px;
          overflow: hidden;
          background: #191d24;
          margin-bottom: 12px;
        }
        .thumb-wrap img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .dur {
          position: absolute;
          right: 10px;
          bottom: 10px;
          padding: 4px 10px;
          border-radius: 8px;
          background: rgba(9, 10, 13, 0.88);
          color: #f5f6f8;
          font-size: 14px;
          font-weight: 600;
        }
        .card-title {
          font-size: 20px;
          font-weight: 600;
          color: #f5f6f8;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
      </style>
      <div class="wrap">
        <div class="ch-hero">
          ${chModel.banner ? `<img class="ch-banner" src="${esc(chModel.banner)}" alt="" />` : ''}
          <div class="ch-scrim"></div>
          <div class="ch-left">
            ${chModel.avatar ? `<img class="ch-avatar" src="${esc(chModel.avatar)}" alt="" />` : ''}
            <div>
              <h1 class="ch-name">${esc(chModel.name)}</h1>
              ${chModel.meta ? `<div class="ch-meta">${esc(chModel.meta)}</div>` : ''}
            </div>
          </div>
          <div class="ch-actions">
            <button type="button" class="ch-sub-btn">${esc(chModel.subText)}</button>
            <button type="button" class="ch-back-btn">Quay lại</button>
          </div>
        </div>
        ${chModel.shelves.map((shelf, rIdx) => `
          <section class="shelf" data-row="${rIdx}">
            <h2 class="shelf-title">${esc(shelf.title)}</h2>
            <div class="row">
              ${shelf.items.map((item, cIdx) => `
                <div class="card" data-row="${rIdx}" data-col="${cIdx}" data-href="${esc(item.href)}">
                  <div class="thumb-wrap">
                    <img src="${esc(item.thumb)}" alt="" loading="lazy" />
                    ${item.duration ? `<span class="dur">${esc(item.duration)}</span>` : ''}
                  </div>
                  <div class="card-title">${esc(item.title)}</div>
                </div>
              `).join('')}
            </div>
          </section>
        `).join('')}
      </div>
    `;
    chShadow.querySelector('.ch-sub-btn')?.addEventListener('click', () => {
      if (chSubBtnRef) {
        chSubBtnRef.click();
        setTimeout(() => ensureChannelShowcase(), 350);
      }
    });
    chShadow.querySelector('.ch-back-btn')?.addEventListener('click', () => window.history.back());
    chShadow.querySelectorAll('.card').forEach((cardEl) => {
      cardEl.addEventListener('click', () => {
        const href = cardEl.getAttribute('data-href');
        if (href) window.location.assign(href);
      });
    });
    updateChannelFocusOnly();
  }

  function ensureChannelShowcase() {
    if (!active || !isChannelPage()) {
      removeChannelShowcase();
      return;
    }
    const pageMgr = document.querySelector('ytd-page-manager#page-manager');
    if (!pageMgr) return;
    const model = extractChannelShowcase();
    if (!model) return;
    const prevCount = chModel ? chModel.shelves.reduce((a, s) => a + s.items.length, 0) : 0;
    const nextCount = model.shelves.reduce((a, s) => a + s.items.length, 0);
    const changed =
      !chModel ||
      chModel.name !== model.name ||
      chModel.subText !== model.subText ||
      prevCount !== nextCount;
    chModel = model;
    document.documentElement.classList.add('yuno-tv-channel-showcase');
    if (model.shelves.length === 0) {
      setTimeout(() => {
        if (active && isChannelPage()) ensureChannelShowcase();
      }, 900);
    }

    if (!chHost || !pageMgr.contains(chHost)) {
      if (chHost) chHost.remove();
      chHost = document.createElement('div');
      chHost.id = 'yuno-tv-channel-host';
      chHost.style.cssText = 'display:block;width:100%;padding:12px 56px 72px 48px;box-sizing:border-box;';
      chShadow = chHost.attachShadow({ mode: 'open' });
      pageMgr.prepend(chHost);
      renderChannelShowcase();
    } else if (changed) {
      renderChannelShowcase();
    }
  }

  function scheduleHeroSync(delay = 350) {
    if (heroSyncTimer) clearTimeout(heroSyncTimer);
    heroSyncTimer = setTimeout(() => {
      heroSyncTimer = null;
      ensureHeroBanner();
      ensureChannelShowcase();
    }, delay);
  }

  function handleBrowseDpad(key) {
    if (searchOverlayOpen) {
      if (key === 'back') closeTvSearchOverlay();
      return;
    }

    if (railFocused) {
      if (key === 'up') {
        railIndex = (railIndex - 1 + YT_NAV_ITEMS.length) % YT_NAV_ITEMS.length;
        renderNavRail();
      } else if (key === 'down') {
        railIndex = (railIndex + 1) % YT_NAV_ITEMS.length;
        renderNavRail();
      } else if (key === 'enter') {
        activateNavItem(YT_NAV_ITEMS[railIndex]);
      } else if (key === 'right' || key === 'back') {
        railFocused = false;
        renderNavRail();
        if (!document.querySelector('.yuno-tv-yt-focus') && heroHost && heroData) {
          heroFocused = true;
          renderHeroBanner();
        }
      }
      return;
    }

    if (chModel && isChannelPage()) {
      const shelves = chModel.shelves;
      if (!chFocused) {
        chFocused = true;
        chRowIdx = -1;
        chColIdx = 0;
        updateChannelFocusOnly();
        return;
      }
      if (key === 'back') {
        chFocused = false;
        updateChannelFocusOnly();
        window.history.back();
        return;
      }
      if (key === 'enter') {
        if (chRowIdx === -1) {
          if (chColIdx === 0 && chSubBtnRef) {
            chSubBtnRef.click();
            setTimeout(() => ensureChannelShowcase(), 350);
          } else {
            window.history.back();
          }
        } else {
          const item = shelves[chRowIdx]?.items?.[chColIdx];
          if (item?.href) window.location.assign(item.href);
        }
        return;
      }
      if (key === 'left') {
        if (chColIdx > 0) {
          chColIdx -= 1;
          updateChannelFocusOnly();
        }
        return;
      }
      if (key === 'right') {
        const maxCol = chRowIdx === -1 ? 1 : (shelves[chRowIdx]?.items.length || 1) - 1;
        if (chColIdx < maxCol) {
          chColIdx += 1;
          updateChannelFocusOnly();
        }
        return;
      }
      if (key === 'down') {
        if (chRowIdx + 1 < shelves.length) {
          const curEl =
            chRowIdx === -1
              ? null
              : chShadow?.querySelector(`.card[data-row="${chRowIdx}"][data-col="${chColIdx}"]`);
          const targetCx = curEl
            ? curEl.getBoundingClientRect().left + curEl.getBoundingClientRect().width / 2
            : 288;
          chRowIdx += 1;
          const nextCards = Array.from(chShadow?.querySelectorAll(`.card[data-row="${chRowIdx}"]`) || []);
          let bestCol = 0;
          let bestDist = Infinity;
          for (const c of nextCards) {
            const r = c.getBoundingClientRect();
            const d = Math.abs(r.left + r.width / 2 - targetCx);
            if (d < bestDist) {
              bestDist = d;
              bestCol = Number(c.getAttribute('data-col')) || 0;
            }
          }
          chColIdx = bestCol;
          updateChannelFocusOnly();
        }
        return;
      }
      if (key === 'up') {
        if (chRowIdx > 0) {
          const curEl = chShadow?.querySelector(`.card[data-row="${chRowIdx}"][data-col="${chColIdx}"]`);
          const targetCx = curEl
            ? curEl.getBoundingClientRect().left + curEl.getBoundingClientRect().width / 2
            : 288;
          chRowIdx -= 1;
          const prevCards = Array.from(chShadow?.querySelectorAll(`.card[data-row="${chRowIdx}"]`) || []);
          let bestCol = 0;
          let bestDist = Infinity;
          for (const c of prevCards) {
            const r = c.getBoundingClientRect();
            const d = Math.abs(r.left + r.width / 2 - targetCx);
            if (d < bestDist) {
              bestDist = d;
              bestCol = Number(c.getAttribute('data-col')) || 0;
            }
          }
          chColIdx = bestCol;
          updateChannelFocusOnly();
        } else if (chRowIdx === 0) {
          chRowIdx = -1;
          chColIdx = 0;
          updateChannelFocusOnly();
        }
        return;
      }
      return;
    }

    if (homeShowcaseModel && window.location.pathname === '/' && !isWatchPage()) {
      const shelves = homeShowcaseModel.shelves;
      const heroes = homeShowcaseModel.heroes;
      if (!heroFocused) {
        heroFocused = true;
        homeRowIdx = -1;
        homeColIdx = 0;
        heroTier = 'actions';
        heroActionIdx = 0;
        updateHomeFocusOnly();
        return;
      }
      if (key === 'back') {
        heroFocused = false;
        updateHomeFocusOnly();
        window.history.back();
        return;
      }
      if (key === 'enter') {
        if (homeRowIdx === -1) {
          const activeHero = heroes[heroSlideIdx];
          if (heroTier === 'actions' && heroActionIdx === 1 && activeHero?.channelHref) {
            window.location.assign(activeHero.channelHref);
          } else if (activeHero?.href) {
            window.location.assign(activeHero.href);
          }
        } else {
          const item = shelves[homeRowIdx]?.items?.[homeColIdx];
          if (item?.href) window.location.assign(item.href);
        }
        return;
      }
      if (key === 'left') {
        if (homeRowIdx === -1) {
          if (heroTier === 'actions') {
            if (heroActionIdx > 0) {
              heroActionIdx = 0;
              updateHomeFocusOnly();
            }
          } else if (heroes.length > 1 && heroSlideIdx > 0) {
            heroSlideIdx -= 1;
            updateHeroSlideOnly();
            updateHomeFocusOnly();
          }
        } else if (homeRowIdx >= 0 && homeColIdx > 0) {
          homeColIdx -= 1;
          updateHomeFocusOnly();
        }
        return;
      }
      if (key === 'right') {
        if (homeRowIdx === -1) {
          const activeHero = heroes[heroSlideIdx];
          if (heroTier === 'actions') {
            if (heroActionIdx === 0 && activeHero?.channelHref) {
              heroActionIdx = 1;
              updateHomeFocusOnly();
            }
          } else if (heroes.length > 1 && heroSlideIdx + 1 < heroes.length) {
            heroSlideIdx += 1;
            updateHeroSlideOnly();
            updateHomeFocusOnly();
          }
        } else if (homeRowIdx >= 0 && homeColIdx + 1 < shelves[homeRowIdx].items.length) {
          homeColIdx += 1;
          updateHomeFocusOnly();
        }
        return;
      }
      if (key === 'down') {
        if (homeRowIdx === -1 && heroTier === 'actions' && heroes.length > 1) {
          heroTier = 'thumbs';
          updateHomeFocusOnly();
          return;
        }
        if (homeRowIdx + 1 < shelves.length) {
          const curEl =
            homeRowIdx === -1
              ? null
              : heroShadow?.querySelector(`.card[data-row="${homeRowIdx}"][data-col="${homeColIdx}"]`);
          const targetCx = curEl
            ? curEl.getBoundingClientRect().left + curEl.getBoundingClientRect().width / 2
            : 288;
          homeRowIdx += 1;
          const nextCards = Array.from(
            heroShadow?.querySelectorAll(`.card[data-row="${homeRowIdx}"]`) || [],
          );
          if (nextCards.length > 0 && curEl) {
            let bestCol = 0;
            let bestDist = Infinity;
            for (const c of nextCards) {
              const r = c.getBoundingClientRect();
              const dist = Math.abs(r.left + r.width / 2 - targetCx);
              if (dist < bestDist) {
                bestDist = dist;
                bestCol = Number(c.getAttribute('data-col')) || 0;
              }
            }
            homeColIdx = bestCol;
          } else {
            homeColIdx = 0;
          }
          updateHomeFocusOnly();
        }
        return;
      }
      if (key === 'up') {
        if (homeRowIdx === -1 && heroTier === 'thumbs') {
          heroTier = 'actions';
          heroActionIdx = 0;
          updateHomeFocusOnly();
          return;
        }
        if (homeRowIdx > 0) {
          const curEl = heroShadow?.querySelector(
            `.card[data-row="${homeRowIdx}"][data-col="${homeColIdx}"]`,
          );
          const targetCx = curEl
            ? curEl.getBoundingClientRect().left + curEl.getBoundingClientRect().width / 2
            : 288;
          homeRowIdx -= 1;
          const prevCards = Array.from(
            heroShadow?.querySelectorAll(`.card[data-row="${homeRowIdx}"]`) || [],
          );
          if (prevCards.length > 0) {
            let bestCol = 0;
            let bestDist = Infinity;
            for (const c of prevCards) {
              const r = c.getBoundingClientRect();
              const dist = Math.abs(r.left + r.width / 2 - targetCx);
              if (dist < bestDist) {
                bestDist = dist;
                bestCol = Number(c.getAttribute('data-col')) || 0;
              }
            }
            homeColIdx = bestCol;
          } else {
            homeColIdx = 0;
          }
          updateHomeFocusOnly();
        } else if (homeRowIdx === 0) {
          homeRowIdx = -1;
          homeColIdx = 0;
          heroTier = heroes.length > 1 ? 'thumbs' : 'actions';
          heroActionIdx = 0;
          updateHomeFocusOnly();
        }
        return;
      }
      return;
    }

    const selector =
      'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-playlist-renderer, tp-yt-paper-tab, yt-tab-shape, yt-button-shape button, ytd-button-renderer button';
    const items = Array.from(document.querySelectorAll(selector))
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { el, r, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
      })
      .filter(
        (b) =>
          b.r.width > 40 &&
          b.r.height > 24 &&
          b.el.offsetParent !== null &&
          !b.el.closest('[hidden]'),
      );

    let cur = document.querySelector('.yuno-tv-yt-focus');
    if (key === 'back') {
      if (cur) cur.classList.remove('yuno-tv-yt-focus');
      window.history.back();
      return;
    }
    if (key === 'enter') {
      if (cur) {
        const link =
          cur.querySelector('a#thumbnail, a#video-title, a.yt-simple-endpoint, a, button') || cur;
        link.click();
      } else if (items[0]) {
        items[0].el.classList.add('yuno-tv-yt-focus');
        items[0].el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
      }
      return;
    }
    if (items.length === 0) {
      if (key === 'left') {
        railFocused = true;
        renderNavRail();
      } else if (key === 'up') {
        window.scrollBy({ top: -320, behavior: 'smooth' });
      } else if (key === 'down') {
        window.scrollBy({ top: 320, behavior: 'smooth' });
      }
      return;
    }

    items.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
    const rows = [];
    for (const item of items) {
      const lastRow = rows[rows.length - 1];
      if (
        lastRow &&
        Math.abs(item.cy - lastRow.avgCy) <= Math.max(30, Math.min(item.r.height, lastRow.avgH) * 0.55)
      ) {
        lastRow.items.push(item);
        lastRow.avgCy = lastRow.items.reduce((acc, it) => acc + it.cy, 0) / lastRow.items.length;
      } else {
        rows.push({ avgCy: item.cy, avgH: item.r.height, items: [item] });
      }
    }
    for (const row of rows) row.items.sort((a, b) => a.cx - b.cx);

    let curRowIdx = -1;
    let curColIdx = -1;
    if (cur) {
      for (let r = 0; r < rows.length; r += 1) {
        const c = rows[r].items.findIndex((it) => it.el === cur);
        if (c !== -1) {
          curRowIdx = r;
          curColIdx = c;
          break;
        }
      }
    }

    if (curRowIdx === -1) {
      if (cur) cur.classList.remove('yuno-tv-yt-focus');
      const first = rows[0].items[0].el;
      first.classList.add('yuno-tv-yt-focus');
      first.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
      return;
    }

    const curItem = rows[curRowIdx].items[curColIdx];
    let nextEl = null;

    if (key === 'right') {
      if (curColIdx + 1 < rows[curRowIdx].items.length) {
        nextEl = rows[curRowIdx].items[curColIdx + 1].el;
      } else if (curRowIdx + 1 < rows.length) {
        nextEl = rows[curRowIdx + 1].items[0].el;
      } else {
        window.scrollBy({ top: 420, behavior: 'smooth' });
      }
    } else if (key === 'left') {
      if (curColIdx - 1 >= 0) {
        nextEl = rows[curRowIdx].items[curColIdx - 1].el;
      } else {
        cur.classList.remove('yuno-tv-yt-focus');
        railFocused = true;
        renderNavRail();
        return;
      }
    } else if (key === 'down') {
      if (curRowIdx + 1 < rows.length) {
        const targetRow = rows[curRowIdx + 1].items;
        let closest = targetRow[0];
        let minDx = Math.abs(closest.cx - curItem.cx);
        for (const cand of targetRow) {
          const d = Math.abs(cand.cx - curItem.cx);
          if (d < minDx) {
            minDx = d;
            closest = cand;
          }
        }
        nextEl = closest.el;
      } else {
        window.scrollBy({ top: 420, behavior: 'smooth' });
      }
    } else if (key === 'up') {
      if (curRowIdx - 1 >= 0) {
        const targetRow = rows[curRowIdx - 1].items;
        let closest = targetRow[0];
        let minDx = Math.abs(closest.cx - curItem.cx);
        for (const cand of targetRow) {
          const d = Math.abs(cand.cx - curItem.cx);
          if (d < minDx) {
            minDx = d;
            closest = cand;
          }
        }
        nextEl = closest.el;
      } else if (heroHost && heroData) {
        cur.classList.remove('yuno-tv-yt-focus');
        heroFocused = true;
        renderHeroBanner();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }

    if (nextEl && nextEl !== cur) {
      cur.classList.remove('yuno-tv-yt-focus');
      nextEl.classList.add('yuno-tv-yt-focus');
      nextEl.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    }
  }

  function requestRotatePairing() {
    if (!active) return;
    lastPairingRefreshAt = Date.now();
    chrome.runtime.sendMessage(
      { type: 'yuno.refresh_pairing', rotate: true },
      (resp) => {
        if (chrome.runtime.lastError || !resp) return;
        if (resp.session) latestSession = resp.session;
        if (resp.qrSvg) latestQrSvg = resp.qrSvg;
        if (isWatchPage()) {
          renderHud();
        } else {
          removeIdleCanvas();
        }
      },
    );
  }

  function maybeRefreshExpiredPairing() {
    const expiresAtMs = latestSession?.pairing?.expiresAtMs;
    if (!active || !expiresAtMs || Date.now() < expiresAtMs) return;
    if (Date.now() - lastPairingRefreshAt < 10_000) return;
    lastPairingRefreshAt = Date.now();
    chrome.runtime.sendMessage({ type: 'yuno.refresh_pairing' }, (resp) => {
      if (chrome.runtime.lastError || !resp) return;
      if (resp.session) latestSession = resp.session;
      if (resp.qrSvg) latestQrSvg = resp.qrSvg;
      if (isWatchPage()) {
        renderHud();
      } else {
        removeIdleCanvas();
      }
    });
  }

  function activate(helloResp) {
    active = true;
    latestSession = helloResp.session || latestSession;
    latestQrSvg = helloResp.qrSvg || latestQrSvg;
    pendingLoad = helloResp.pendingLoad || pendingLoad;
    maybeRefreshExpiredPairing();

    if (!clockTimer) {
      clockTimer = setInterval(() => {
        if (!active) return;
        maybeRefreshExpiredPairing();
        if (!isWatchPage() && idleRefs?.idleClock) {
          idleRefs.idleClock.textContent = formatClock();
        }
      }, 15_000);
    }

    if (isWatchPage()) {
      removeIdleCanvas();
      removeNavRail();
      removeHeroBanner();
      removeChannelShowcase();
      document.documentElement.classList.remove('yuno-tv-browse', 'yuno-tv-idle');
      document.documentElement.classList.add('yuno-tv-active');
      currentVideoId = pendingLoad?.videoId || getVideoIdFromUrl();
      ensureHud();
      bindVideoElement();

      if (!domObserver) {
        domObserver = new MutationObserver(() => {
          if (!active) return;
          if (isWatchPage()) {
            bindVideoElement();
            scheduleRelatedFeedSync(900);
          } else {
            scheduleHomeFeedSync(1000);
            scheduleHeroSync(400);
          }
        });
        domObserver.observe(document.documentElement, {
          childList: true,
          subtree: true,
        });
      }

      if (!telemetryTimer) {
        telemetryTimer = setInterval(() => {
          if (!active || !isWatchPage() || !boundVideo || boundVideo.paused || isAdActive()) {
            return;
          }
          syncExternalAutoplayTrack(boundVideo);
          const reportedVid = getReportedVideoId();
          const pbStatus = latestSession?.playback?.status;
          const sessionVid = latestSession?.playback?.currentItem?.track?.videoId;
          if (
            (pbStatus === 'LOADING' || pbStatus === 'BUFFERING') &&
            reportedVid &&
            reportedVid === sessionVid
          ) {
            sendPlayerEvent('screen.player_state', {
              ytState: 1,
              videoId: reportedVid,
              positionSec: Math.max(0, boundVideo.currentTime || 0),
              durationSec: getReportedDuration(boundVideo),
            });
          }
          sendPlayerEvent('screen.telemetry', {
            videoId: reportedVid,
            positionSec: Math.max(0, boundVideo.currentTime || 0),
            durationSec: getReportedDuration(boundVideo),
            volume: Math.round((boundVideo.volume ?? 0.8) * 100),
            muted: Boolean(boundVideo.muted),
          });
          if (overlayVisible) renderHud();
        }, 1000);
      }

      showOverlay(3500, 'command');
      scheduleRelatedFeedSync(800);
      void fetchPersonalizedHomeFeedFromYouTube(false);
    } else {
      document.documentElement.classList.remove(
        'yuno-tv-active',
        'yuno-ad-playing',
        'yuno-cursor-hidden',
        'yuno-tv-idle',
      );
      removeHud();
      removeIdleCanvas();
      document.documentElement.classList.add('yuno-tv-browse');
      ensureNavRail();
      scheduleHeroSync(450);
      if (!domObserver) {
        domObserver = new MutationObserver(() => {
          if (!active) return;
          if (isWatchPage()) {
            bindVideoElement();
            scheduleRelatedFeedSync(900);
          } else {
            scheduleHomeFeedSync(1000);
            scheduleHeroSync(400);
          }
        });
        domObserver.observe(document.documentElement, {
          childList: true,
          subtree: true,
        });
      }
      scheduleHomeFeedSync(600);
    }
  }

  function deactivate() {
    active = false;
    pendingLoad = null;
    overlayVisible = false;
    unmuteRequired = false;
    pausedByNoController = false;
    document.documentElement.classList.remove(
      'yuno-tv-active',
      'yuno-tv-browse',
      'yuno-tv-idle',
      'yuno-ad-playing',
      'yuno-cursor-hidden',
      'yuno-aspect-cover',
      'yuno-tv-home-showcase',
      'yuno-tv-channel-showcase',
    );
    document.querySelectorAll('.yuno-tv-yt-focus').forEach((el) => el.classList.remove('yuno-tv-yt-focus'));
    if (domObserver) {
      domObserver.disconnect();
      domObserver = null;
    }
    if (telemetryTimer) {
      clearInterval(telemetryTimer);
      telemetryTimer = null;
    }
    if (autonavFallbackTimer) {
      clearTimeout(autonavFallbackTimer);
      autonavFallbackTimer = null;
    }
    if (adSkipTimer) {
      clearInterval(adSkipTimer);
      adSkipTimer = null;
    }
    if (autoplaySyncTimer) {
      clearTimeout(autoplaySyncTimer);
      autoplaySyncTimer = null;
    }
    if (homeFeedTimer) {
      clearTimeout(homeFeedTimer);
      homeFeedTimer = null;
    }
    if (relatedFeedTimer) {
      clearTimeout(relatedFeedTimer);
      relatedFeedTimer = null;
    }
    lastRelatedFeedSig = '';
    relatedFetchKey = null;
    if (clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
    if (heroSyncTimer) {
      clearTimeout(heroSyncTimer);
      heroSyncTimer = null;
    }
    removeHud();
    removeIdleCanvas();
    removeNavRail();
    removeHeroBanner();
    removeChannelShowcase();
  }

  function handleDirective(msg) {
    if (!active) return;
    switch (msg.type) {
      case 'screen.state_sync':
        latestSession = msg.payload.state;
        if (!isWatchPage()) renderNavRail();
        if (latestSession?.playback) {
          desiredPlaybackRate = latestSession.playback.playbackRate ?? 1;
          desiredCaptions = Boolean(latestSession.playback.captionsEnabled);
          desiredAutoplay = latestSession.playback.autoplayEnabled !== false;
          if (typeof latestSession.playback.sponsorBlockEnabled === 'boolean') {
            sponsorBlockEnabled = latestSession.playback.sponsorBlockEnabled;
          }
          document.documentElement.classList.toggle(
            'yuno-aspect-cover',
            latestSession.playback.aspectMode === 'cover',
          );
          if (boundVideo && Math.abs(boundVideo.playbackRate - desiredPlaybackRate) > 0.01) {
            boundVideo.playbackRate = desiredPlaybackRate;
          }
        }
        if (isWatchPage()) {
          syncYouTubeAutoplayPreference();
          renderHud();
        } else {
          removeIdleCanvas();
        }
        break;
      case 'screen.load':
        pendingLoad = msg.payload;
        if (boundVideo) applyPendingLoad(boundVideo);
        break;
      case 'screen.play':
        if (boundVideo) attemptPlayVideo(boundVideo, boundVideo.muted);
        showOverlay(3000, 'command');
        break;
      case 'screen.pause':
        boundVideo?.pause();
        showOverlay(0, 'command');
        break;
      case 'screen.seek':
        if (boundVideo) boundVideo.currentTime = Math.max(0, msg.payload.positionSec);
        showOverlay(3000, 'command');
        break;
      case 'screen.set_volume':
        if (boundVideo) {
          boundVideo.volume = Math.max(0, Math.min(1, msg.payload.volume / 100));
          boundVideo.muted = Boolean(msg.payload.muted);
          unmuteRequired = false;
        }
        showOverlay(2500, 'volume');
        break;
      case 'screen.set_playback_rate':
        desiredPlaybackRate = msg.payload.rate;
        if (boundVideo) {
          boundVideo.playbackRate = desiredPlaybackRate;
        }
        showOverlay(2500, 'command', `Speed ${desiredPlaybackRate}×`);
        break;
      case 'screen.set_captions':
        desiredCaptions = Boolean(msg.payload.enabled);
        applyCaptionsState(desiredCaptions);
        showOverlay(2500, 'command', desiredCaptions ? 'Subtitles On' : 'Subtitles Off');
        break;
      case 'screen.set_autoplay':
        desiredAutoplay = Boolean(msg.payload.enabled);
        syncYouTubeAutoplayPreference();
        showOverlay(2500, 'command', desiredAutoplay ? 'Autoplay On' : 'Autoplay Off');
        break;
      case 'screen.set_sponsor_block':
        sponsorBlockEnabled = Boolean(msg.payload.enabled);
        if (sponsorBlockEnabled && isWatchPage()) {
          ensureSponsorSegments(getVideoIdFromUrl() || currentVideoId);
        }
        showOverlay(
          2500,
          'command',
          sponsorBlockEnabled ? 'Skip Sponsors On' : 'Skip Sponsors Off',
        );
        break;
      case 'screen.dpad': {
        const key = msg.payload?.key;
        if (isWatchPage()) {
          if (key === 'up') {
            window.scrollBy({ top: -320, behavior: 'smooth' });
          } else if (key === 'down') {
            window.scrollBy({ top: 320, behavior: 'smooth' });
          } else if (key === 'left' && boundVideo) {
            boundVideo.currentTime = Math.max(0, (boundVideo.currentTime || 0) - 10);
            showOverlay(2000, 'command', '-10s');
          } else if (key === 'right' && boundVideo) {
            boundVideo.currentTime = (boundVideo.currentTime || 0) + 10;
            showOverlay(2000, 'command', '+10s');
          } else if (key === 'enter' && boundVideo) {
            if (boundVideo.paused) {
              attemptPlayVideo(boundVideo, boundVideo.muted);
            } else {
              boundVideo.pause();
            }
          } else if (key === 'back') {
            window.history.back();
          }
          break;
        }

        handleBrowseDpad(key);
        break;
      }
      case 'screen.set_aspect_mode':
        document.documentElement.classList.toggle(
          'yuno-aspect-cover',
          msg.payload.mode === 'cover',
        );
        showOverlay(
          2500,
          'command',
          msg.payload.mode === 'cover' ? 'Fill Screen' : 'Fit Screen',
        );
        break;
      case 'screen.seek_live': {
        const liveBtn = document.querySelector('#movie_player .ytp-live-badge');
        if (liveBtn && typeof liveBtn.click === 'function') {
          liveBtn.click();
        } else if (boundVideo && boundVideo.seekable && boundVideo.seekable.length > 0) {
          boundVideo.currentTime = boundVideo.seekable.end(
            boundVideo.seekable.length - 1,
          );
          attemptPlayVideo(boundVideo, boundVideo.muted);
        }
        showOverlay(2500, 'command', 'Jumped to Live');
        break;
      }
      case 'screen.next': {
        const nextBtn = document.querySelector('#movie_player .ytp-next-button');
        if (nextBtn && typeof nextBtn.click === 'function' && nextBtn.getAttribute('aria-disabled') !== 'true') {
          nextBtn.click();
        } else {
          const relatedLink = document.querySelector(
            '#related ytd-compact-video-renderer a#thumbnail, ytd-watch-next-secondary-results-renderer a[href*="/watch"]',
          );
          if (relatedLink) relatedLink.click();
        }
        showOverlay(2500, 'command', 'Next');
        break;
      }
      case 'screen.previous': {
        const prevBtn = document.querySelector('#movie_player .ytp-prev-button');
        if (
          prevBtn &&
          typeof prevBtn.click === 'function' &&
          prevBtn.getAttribute('aria-disabled') !== 'true' &&
          prevBtn.style.display !== 'none'
        ) {
          prevBtn.click();
        } else {
          window.history.back();
        }
        showOverlay(2500, 'command', 'Previous');
        break;
      }
      case 'screen.overlay':
        if (msg.payload.visible) {
          showOverlay(
            msg.payload.autoHideMs,
            msg.payload.reason,
            msg.payload.message || null,
          );
        } else {
          overlayVisible = false;
          overlayCustomMessage = null;
          renderHud();
        }
        break;
    }
  }

  function handshake() {
    chrome.runtime.sendMessage({ type: 'yuno.content_hello' }, (resp) => {
      if (chrome.runtime.lastError || !resp) return;
      if (resp.active) {
        activate(resp);
      } else {
        deactivate();
      }
    });
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (!message) return;
    if (message.type === 'yuno.directive' && message.msg) {
      handleDirective(message.msg);
    } else if (message.type === 'yuno.qr_updated' && message.qrSvg) {
      latestQrSvg = message.qrSvg;
      if (active) {
        if (isWatchPage()) {
          renderHud();
        } else {
          removeIdleCanvas();
        }
      }
    } else if (message.type === 'yuno.deactivate') {
      deactivate();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (!active) return;
    if (searchOverlayOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeTvSearchOverlay();
      }
      return;
    }
    if (e.key.toLowerCase() === 'f' && !['INPUT', 'TEXTAREA'].includes(e.target?.tagName)) {
      toggleFullscreen();
      return;
    }
    if (!isWatchPage() && !['INPUT', 'TEXTAREA'].includes(e.target?.tagName)) {
      const map = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowLeft: 'left',
        ArrowRight: 'right',
        Enter: 'enter',
        Escape: 'back',
      };
      const k = map[e.key];
      if (k) {
        e.preventDefault();
        handleBrowseDpad(k);
      }
    }
  });

  window.addEventListener('yt-navigate-finish', () => {
    boundVideo = null;
    lastSyncedAutoplayId = null;
    if (autonavFallbackTimer) {
      clearTimeout(autonavFallbackTimer);
      autonavFallbackTimer = null;
    }
    if (adSkipTimer) {
      clearInterval(adSkipTimer);
      adSkipTimer = null;
    }
    if (autoplaySyncTimer) {
      clearTimeout(autoplaySyncTimer);
      autoplaySyncTimer = null;
    }
    if (homeFeedTimer) {
      clearTimeout(homeFeedTimer);
      homeFeedTimer = null;
    }
    if (relatedFeedTimer) {
      clearTimeout(relatedFeedTimer);
      relatedFeedTimer = null;
    }
    lastRelatedFeedSig = '';
    relatedFetchKey = null;
    pausedByNoController = false;
    handshake();
  });

  handshake();
})();
