(() => {
  if (window.location.hostname !== 'music.youtube.com') return;

  let active = false;
  let latestSession = null;
  let latestQrSvg = '';
  let lastQrSvgRendered = '';
  let pendingLoad = null;
  let boundVideo = null;
  let telemetryTimer = null;
  let domObserver = null;
  let homeFeedTimer = null;
  let lastHomeFeedSig = '';
  let relatedFeedTimer = null;
  let lastRelatedFeedSig = '';
  let lastSyncedTrackId = null;
  let pausedByNoController = false;
  let volTimer = null;
  let showVolPill = false;
  let refs = null;
  let styleEl = null;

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

  function getVideoIdFromUrl() {
    try {
      return new URL(window.location.href).searchParams.get('v');
    } catch {
      return null;
    }
  }

  function getPlaylistIdFromUrl() {
    try {
      return new URL(window.location.href).searchParams.get('list') || undefined;
    } catch {
      return undefined;
    }
  }

  function injectTvCss() {
    if (styleEl) return;
    styleEl = document.createElement('style');
    styleEl.id = 'yuno-ytm-tv-css';
    styleEl.textContent = `
      html.yuno-ytm-tv,
      html.yuno-ytm-tv body,
      html.yuno-ytm-tv ytmusic-app {
        background: radial-gradient(circle at 14% 6%, rgba(167, 139, 250, 0.12) 0%, #090a0d 48%) fixed !important;
        color: #f5f6f8 !important;
        margin: 0 !important;
        padding: 0 !important;
        scrollbar-width: none !important;
        font-family: 'Inter', 'Roboto', -apple-system, sans-serif !important;
      }
      html.yuno-ytm-tv::-webkit-scrollbar,
      html.yuno-ytm-tv *::-webkit-scrollbar {
        display: none !important;
      }
      html.yuno-ytm-tv:not(.yuno-ytm-playing) ytmusic-app,
      html.yuno-ytm-tv:not(.yuno-ytm-playing) ytmusic-app-layout {
        margin-left: 0 !important;
        width: 100% !important;
        padding-top: 76px !important;
        --ytmusic-nav-bar-height: 0px !important;
        --ytmusic-guide-width: 0px !important;
      }
      html.yuno-ytm-tv ytmusic-nav-bar,
      html.yuno-ytm-tv #nav-bar-background,
      html.yuno-ytm-tv #background-gradient,
      html.yuno-ytm-tv ytmusic-app-layout > #header,
      html.yuno-ytm-tv ytmusic-browse-response > #header,
      html.yuno-ytm-tv ytmusic-fullbleed-thumbnail-renderer,
      html.yuno-ytm-tv ytmusic-guide-renderer,
      html.yuno-ytm-tv #mini-guide-background,
      html.yuno-ytm-tv ytmusic-chip-cloud-renderer,
      html.yuno-ytm-tv ytmusic-background-promo-renderer,
      html.yuno-ytm-tv ytmusic-menu-renderer,
      html.yuno-ytm-tv ytmusic-carousel-shelf-basic-header-renderer #more-content-button,
      html.yuno-ytm-tv ytmusic-carousel #left-arrow-button,
      html.yuno-ytm-tv ytmusic-carousel #right-arrow-button,
      html.yuno-ytm-tv .previous-items-button,
      html.yuno-ytm-tv .next-items-button,
      html.yuno-ytm-tv ytmusic-mealbar-promo-renderer {
        display: none !important;
      }
      html.yuno-ytm-tv.yuno-ytm-home-showcase:not(.yuno-ytm-playing) ytmusic-browse-response ytmusic-section-list-renderer > #contents > *:not(ytmusic-continuation-item-renderer) {
        display: none !important;
      }
      html.yuno-ytm-tv.yuno-ytm-home-showcase:not(.yuno-ytm-playing) ytmusic-browse-response {
        padding: 0 !important;
      }
      html.yuno-ytm-tv ytmusic-browse-response,
      html.yuno-ytm-tv ytmusic-search-page,
      html.yuno-ytm-tv ytmusic-immersive-carousel-shelf-renderer,
      html.yuno-ytm-tv ytmusic-carousel-shelf-renderer {
        background: transparent !important;
      }
      html.yuno-ytm-tv ytmusic-browse-response,
      html.yuno-ytm-tv ytmusic-search-page {
        padding: 28px 56px 72px 48px !important;
        box-sizing: border-box !important;
      }
      html.yuno-ytm-tv ytmusic-carousel-shelf-basic-header-renderer .title,
      html.yuno-ytm-tv ytmusic-shelf-renderer .title {
        font-size: 32px !important;
        font-weight: 700 !important;
        color: #f5f6f8 !important;
        letter-spacing: -0.02em !important;
      }
      html.yuno-ytm-tv ytmusic-two-row-item-renderer {
        background: #111318 !important;
        border: 1px solid rgba(255, 255, 255, 0.06) !important;
        border-radius: 20px !important;
        padding: 14px !important;
        min-width: 250px !important;
        box-sizing: border-box !important;
        overflow: hidden !important;
        transition: transform 160ms ease, box-shadow 160ms ease, background-color 160ms ease !important;
      }
      html.yuno-ytm-tv ytmusic-two-row-item-renderer ytmusic-thumbnail-renderer {
        border-radius: 16px !important;
        overflow: hidden !important;
      }
      html.yuno-ytm-tv ytmusic-two-row-item-renderer .title,
      html.yuno-ytm-tv ytmusic-two-row-item-renderer .title a,
      html.yuno-ytm-tv ytmusic-responsive-list-item-renderer .title {
        font-size: 20px !important;
        font-weight: 600 !important;
        color: #f5f6f8 !important;
        display: block !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
      }
      html.yuno-ytm-tv ytmusic-two-row-item-renderer .subtitle,
      html.yuno-ytm-tv ytmusic-responsive-list-item-renderer .secondary-flex-columns {
        font-size: 15px !important;
        color: #a5aab4 !important;
      }
      html.yuno-ytm-tv ytmusic-responsive-list-item-renderer {
        border-radius: 14px !important;
        padding: 8px 12px !important;
        transition: transform 160ms ease, box-shadow 160ms ease, background-color 160ms ease !important;
      }
      html.yuno-ytm-tv ytmusic-chip-cloud-chip-renderer {
        border-radius: 12px !important;
        background: #191d24 !important;
        color: #a5aab4 !important;
      }
      html.yuno-ytm-tv ytmusic-chip-cloud-chip-renderer[is-selected] {
        background: rgba(167, 139, 250, 0.22) !important;
        color: #f5f6f8 !important;
        box-shadow: inset 0 -2px 0 #a78bfa !important;
      }
      html.yuno-ytm-tv.yuno-ytm-playing ytmusic-app {
        opacity: 0 !important;
        pointer-events: none !important;
      }
      .yuno-tv-yt-focus {
        outline: 3px solid #a78bfa !important;
        outline-offset: 2px !important;
        border-radius: 18px !important;
        background: #191d24 !important;
        box-shadow: 0 20px 44px rgba(0, 0, 0, 0.8) !important;
        transform: scale(1.025) !important;
        transition: transform 150ms ease, box-shadow 150ms ease !important;
      }
      @media (prefers-reduced-motion: reduce) {
        html.yuno-ytm-tv *,
        .yuno-tv-yt-focus {
          transition: none !important;
        }
      }
    `;
    document.documentElement.appendChild(styleEl);
    document.documentElement.classList.add('yuno-ytm-tv');
  }

  function removeTvCss() {
    document.documentElement.classList.remove(
      'yuno-ytm-tv',
      'yuno-ytm-playing',
      'yuno-ytm-home-showcase',
    );
    document.querySelectorAll('.yuno-tv-yt-focus').forEach((el) => el.classList.remove('yuno-tv-yt-focus'));
    if (styleEl) {
      styleEl.remove();
      styleEl = null;
    }
  }

  function ensureOverlay() {
    if (refs) return refs;
    const host = document.createElement('div');
    host.id = 'yuno-ytm-tv-host';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:auto;';
    const shadow = host.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .wrap {
          position: fixed;
          inset: 0;
          background: #090a0d;
          color: #f5f6f8;
          font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: clamp(28px, 4.5vh, 56px) clamp(36px, 5.5vw, 96px);
          overflow: hidden;
        }
        .backdrop-img {
          position: absolute;
          inset: -10%;
          width: 120%;
          height: 120%;
          object-fit: cover;
          filter: blur(72px) saturate(1.45);
          opacity: 0.42;
          transition: opacity 700ms ease;
          pointer-events: none;
        }
        .scrim {
          position: absolute;
          inset: 0;
          background: radial-gradient(circle at 30% 45%, rgba(10,10,14,0.35), rgba(7,7,9,0.92) 75%);
          pointer-events: none;
        }
        .top {
          position: relative;
          z-index: 2;
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .brand {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 8px 16px;
          border-radius: 9999px;
          background: rgba(0, 0, 0, 0.42);
          border: 1px solid rgba(255, 255, 255, 0.12);
          backdrop-filter: blur(18px);
          font-size: clamp(13px, 1.1vw, 18px);
          font-weight: 600;
        }
        .clock {
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: clamp(16px, 1.6vw, 26px);
          color: #D4D4D8;
          padding: 8px 16px;
          border-radius: 9999px;
          background: rgba(0, 0, 0, 0.42);
          border: 1px solid rgba(255, 255, 255, 0.1);
          backdrop-filter: blur(18px);
        }
        .main {
          position: relative;
          z-index: 2;
          flex: 1;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: clamp(32px, 5vw, 80px);
        }
        .player-box {
          display: flex;
          align-items: center;
          gap: clamp(28px, 4vw, 60px);
          flex: 1;
          min-width: 0;
        }
        .art {
          width: clamp(220px, 24vw, 390px);
          height: clamp(220px, 24vw, 390px);
          border-radius: clamp(20px, 2vw, 34px);
          object-fit: cover;
          background: #141418;
          border: 1px solid rgba(255, 255, 255, 0.14);
          box-shadow: 0 28px 70px rgba(0, 0, 0, 0.65);
          flex-shrink: 0;
        }
        .meta {
          flex: 1;
          min-width: 0;
        }
        .status {
          font-size: clamp(12px, 1vw, 16px);
          font-weight: 700;
          letter-spacing: 0.2em;
          text-transform: uppercase;
          color: #a78bfa;
        }
        .title {
          margin: 10px 0 0;
          font-size: clamp(28px, 3.2vw, 54px);
          font-weight: 700;
          line-height: 1.15;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .artist {
          margin: 10px 0 0;
          font-size: clamp(16px, 1.5vw, 26px);
          color: #D4D4D8;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .progress-wrap {
          margin-top: clamp(22px, 3vh, 36px);
          display: flex;
          align-items: center;
          gap: 14px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: clamp(13px, 1.1vw, 18px);
          color: #E4E4E7;
        }
        .track {
          flex: 1;
          height: clamp(6px, 0.55vw, 9px);
          border-radius: 9999px;
          background: rgba(255, 255, 255, 0.2);
          overflow: hidden;
        }
        .fill {
          height: 100%;
          border-radius: 9999px;
          background: #a78bfa;
          transition: width 260ms linear;
        }
        .upnext {
          margin-top: clamp(18px, 2.5vh, 28px);
          display: inline-flex;
          align-items: center;
          gap: 10px;
          padding: 10px 16px;
          border-radius: 14px;
          background: rgba(20, 20, 24, 0.72);
          border: 1px solid rgba(255, 255, 255, 0.1);
          max-width: 100%;
          font-size: clamp(12px, 1.05vw, 17px);
          color: #D4D4D8;
        }
        .upnext strong { color: #fff; font-weight: 600; }
        .qr-card {
          flex-shrink: 0;
          width: clamp(260px, 21vw, 360px);
          border-radius: 28px;
          background: rgba(16, 16, 20, 0.78);
          border: 1px solid rgba(255, 255, 255, 0.14);
          backdrop-filter: blur(22px);
          padding: clamp(20px, 2vw, 30px);
          text-align: center;
        }
        .qr-box {
          width: clamp(180px, 15vw, 260px);
          height: clamp(180px, 15vw, 260px);
          margin: 0 auto;
          background: #fff;
          border-radius: 16px;
          padding: 10px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .qr-box svg { width: 100%; height: 100%; display: block; }
        .qr-code {
          margin-top: 14px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: clamp(28px, 2.4vw, 42px);
          font-weight: 700;
          letter-spacing: 0.2em;
        }
        .qr-sub {
          margin-top: 6px;
          font-size: 11px;
          letter-spacing: 0.18em;
          text-transform: uppercase;
          color: #A1A1AA;
        }
        .vol-pill {
          position: fixed;
          top: clamp(28px, 4.5vh, 56px);
          left: 50%;
          transform: translateX(-50%) translateY(-8px);
          z-index: 5;
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 18px;
          border-radius: 9999px;
          background: rgba(20, 20, 24, 0.92);
          border: 1px solid rgba(255, 255, 255, 0.14);
          opacity: 0;
          transition: opacity 200ms ease, transform 200ms ease;
          pointer-events: none;
        }
        .vol-pill.show { opacity: 1; transform: translateX(-50%) translateY(0); }
        .vol-track { width: 120px; height: 6px; border-radius: 9999px; background: rgba(255,255,255,0.16); overflow: hidden; }
        .vol-fill { height: 100%; background: #FF0033; }
      </style>

      <div class="wrap">
        <img class="backdrop-img" id="backdropImg" alt="" style="opacity:0" />
        <div class="scrim"></div>

        <div class="vol-pill" id="volPill">
          <span style="font-size:12px;font-weight:700;color:#FF2A4B">VOL</span>
          <div class="vol-track"><div class="vol-fill" id="volFill" style="width:80%"></div></div>
          <span id="volText" style="font-family:monospace;font-size:13px">80%</span>
        </div>

        <div class="top">
          <div class="brand">
            <svg viewBox="0 0 24 24" style="width:24px;height:24px;" aria-hidden="true">
              <circle cx="12" cy="12" r="11" fill="#FF0033" />
              <circle cx="12" cy="12" r="6.8" fill="none" stroke="#FFFFFF" stroke-width="1.2" />
              <polygon points="10,8.8 16,12 10,15.2" fill="#FFFFFF" />
            </svg>
            <span>YouTube Music</span>
          </div>
          <div class="clock" id="clockText">${formatClock()}</div>
        </div>

        <div class="main">
          <div class="player-box" id="playerBox">
            <img class="art" id="artImg" alt="" style="display:none" />
            <div class="meta">
              <div class="status" id="statusText">YouTube Music TV</div>
              <h1 class="title" id="titleText">Ready to play</h1>
              <p class="artist" id="artistText">Pick a song or playlist on your phone</p>
              <div class="progress-wrap" id="progressWrap" style="display:none">
                <span id="posText">0:00</span>
                <div class="track"><div class="fill" id="fillBar" style="width:0%"></div></div>
                <span id="durText">--:--</span>
              </div>
              <div class="upnext" id="upNextBox" style="display:none">
                <span style="color:#FF2A4B;font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">Up Next</span>
                <strong id="upNextTitle"></strong>
              </div>
            </div>
          </div>

          <div class="qr-card" id="qrCard" style="display:none">
            <div class="qr-box" id="qrBox"></div>
            <div class="qr-sub">Scan or enter code</div>
            <div class="qr-code" id="qrCodeText">--- ---</div>
          </div>
        </div>
      </div>
    `;

    document.documentElement.appendChild(host);
    refs = {
      host,
      backdropImg: shadow.getElementById('backdropImg'),
      clockText: shadow.getElementById('clockText'),
      artImg: shadow.getElementById('artImg'),
      statusText: shadow.getElementById('statusText'),
      titleText: shadow.getElementById('titleText'),
      artistText: shadow.getElementById('artistText'),
      progressWrap: shadow.getElementById('progressWrap'),
      posText: shadow.getElementById('posText'),
      durText: shadow.getElementById('durText'),
      fillBar: shadow.getElementById('fillBar'),
      upNextBox: shadow.getElementById('upNextBox'),
      upNextTitle: shadow.getElementById('upNextTitle'),
      qrCard: shadow.getElementById('qrCard'),
      qrBox: shadow.getElementById('qrBox'),
      qrCodeText: shadow.getElementById('qrCodeText'),
      volPill: shadow.getElementById('volPill'),
      volFill: shadow.getElementById('volFill'),
      volText: shadow.getElementById('volText'),
    };
    return refs;
  }

  function removeOverlay() {
    if (refs?.host) {
      refs.host.remove();
      refs = null;
    }
  }

  function upgradeThumbnailUrl(rawImg, vid) {
    if (rawImg && rawImg.startsWith('http') && !rawImg.startsWith('data:')) {
      return rawImg
        .replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj')
        .replace(/=s\d+[^&]*/i, '=s544-c-k-c0x00ffffff-no-rj')
        .replace(/\/(default|mqdefault)\.(jpg|webp)/i, '/hqdefault.$2');
    }
    return vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : '';
  }

  function readCurrentYtmTrack() {
    const bar = document.querySelector('ytmusic-player-bar');
    const titleEl = bar?.querySelector('.title.ytmusic-player-bar');
    const bylineEl = bar?.querySelector('.byline.ytmusic-player-bar');
    const imgEl = bar?.querySelector('img.image.ytmusic-player-bar');
    const title = titleEl?.textContent?.trim() || '';
    const artist =
      bylineEl?.textContent?.split('•')[0]?.trim() ||
      bylineEl?.textContent?.trim() ||
      'YouTube Music';
    const rawImg = imgEl?.getAttribute('src') || '';
    const vid = getVideoIdFromUrl() || latestSession?.playback?.currentItem?.track?.videoId || null;
    const thumbnailUrl = upgradeThumbnailUrl(rawImg, vid);
    return { vid, title, artist, thumbnailUrl };
  }

  function renderOverlay() {
    if (!active) return;
    const isWatchingYtm = Boolean(getVideoIdFromUrl());
    document.documentElement.classList.toggle('yuno-ytm-playing', isWatchingYtm);
    if (!isWatchingYtm) {
      if (refs?.host) refs.host.style.display = 'none';
      return;
    }
    if (refs?.host) refs.host.style.display = 'block';
    const r = ensureOverlay();
    r.clockText.textContent = formatClock();

    const domTrack = readCurrentYtmTrack();
    const pb = latestSession?.playback;
    const sessionTrack = pb?.currentItem?.track;
    const title = domTrack.title || sessionTrack?.title || '';
    const artist = domTrack.title ? domTrack.artist : sessionTrack?.channelTitle || '';
    const art = domTrack.thumbnailUrl || sessionTrack?.thumbnailUrl || '';

    const pairedCount = latestSession?.connectedDevices?.length ?? null;
    if (pairedCount === 0 && latestSession?.pairing?.code) {
      r.qrCard.style.display = 'block';
      const code = latestSession.pairing.code;
      r.qrCodeText.textContent = `${code.slice(0, 3)} ${code.slice(3)}`;
      if (latestQrSvg && latestQrSvg !== lastQrSvgRendered) {
        lastQrSvgRendered = latestQrSvg;
        r.qrBox.innerHTML = latestQrSvg;
      }
      if (boundVideo && !boundVideo.paused && !boundVideo.ended) {
        pausedByNoController = true;
        boundVideo.pause();
      }
    } else {
      r.qrCard.style.display = 'none';
      if (pairedCount && pairedCount > 0 && pausedByNoController) {
        pausedByNoController = false;
        if (boundVideo && boundVideo.paused && !boundVideo.ended) {
          void boundVideo.play().catch(() => {});
        }
      }
    }

    if (title) {
      r.statusText.textContent =
        boundVideo && boundVideo.paused ? 'Paused' : 'Now Playing';
      r.titleText.textContent = title;
      r.artistText.textContent = artist || 'YouTube Music';
      if (art) {
        r.artImg.src = art;
        r.artImg.style.display = 'block';
        r.backdropImg.src = art;
        r.backdropImg.style.opacity = '0.42';
      }
      const pos = boundVideo ? boundVideo.currentTime : pb?.positionSec || 0;
      const dur =
        boundVideo && Number.isFinite(boundVideo.duration) && boundVideo.duration > 0
          ? boundVideo.duration
          : pb?.durationSec ?? null;
      r.progressWrap.style.display = 'flex';
      r.posText.textContent = formatTime(pos);
      r.durText.textContent = formatTime(dur);
      const pct = dur && dur > 0 ? Math.min(100, Math.max(0, (pos / dur) * 100)) : 0;
      r.fillBar.style.width = `${pct}%`;
    } else {
      r.statusText.textContent = 'YouTube Music TV';
      r.titleText.textContent = 'Ready to play';
      r.artistText.textContent = 'Pick a song or playlist on your phone';
      r.artImg.style.display = 'none';
      r.backdropImg.style.opacity = '0';
      r.progressWrap.style.display = 'none';
    }

    const next = latestSession?.queue?.[0]?.track;
    if (next) {
      r.upNextBox.style.display = 'inline-flex';
      r.upNextTitle.textContent = next.title;
    } else {
      r.upNextBox.style.display = 'none';
    }

    const vol = pb?.muted ? 0 : pb?.volume ?? 80;
    r.volFill.style.width = `${vol}%`;
    r.volText.textContent = `${vol}%`;
    r.volPill.classList.toggle('show', showVolPill);
  }

  function extractTextRuns(node) {
    if (!node) return '';
    if (typeof node.simpleText === 'string') return node.simpleText.trim();
    if (Array.isArray(node.runs)) {
      return node.runs.map((r) => r?.text ?? '').join('').trim();
    }
    return '';
  }

  function extractYtmTracksFromScripts(seen, tracks, limit = 60) {
    const scripts = document.querySelectorAll('script');
    for (const sc of scripts) {
      if (tracks.length >= limit) break;
      const txt = sc.textContent || '';
      if (!txt.includes('initialData.push')) continue;
      const regex = /data:\s*'((?:\\.|[^'\\])*)'/g;
      let match;
      while ((match = regex.exec(txt)) !== null && tracks.length < limit) {
        try {
          const decoded = JSON.parse(`"${match[1].replace(/"/g, '\\"')}"`);
          const data = JSON.parse(decoded);
          const stack = [data];
          let visited = 0;
          while (stack.length > 0 && tracks.length < limit && visited < 12000) {
            const node = stack.pop();
            visited += 1;
            if (!node || typeof node !== 'object') continue;
            if (Array.isArray(node)) {
              for (let i = node.length - 1; i >= 0; i -= 1) stack.push(node[i]);
              continue;
            }
            const item =
              node.musicResponsiveListItemRenderer ||
              node.musicTwoRowItemRenderer;
            if (item) {
              const watchEp =
                item.navigationEndpoint?.watchEndpoint ||
                item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint ||
                item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.watchEndpoint;
              const videoId =
                item.playlistItemData?.videoId ||
                watchEp?.videoId;
              const playlistId = watchEp?.playlistId;
              if (
                typeof videoId === 'string' &&
                /^[A-Za-z0-9_-]{11}$/.test(videoId) &&
                !seen.has(videoId)
              ) {
                seen.add(videoId);
                const title =
                  extractTextRuns(item.title) ||
                  extractTextRuns(item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text) ||
                  'YouTube Music';
                const subtitle =
                  extractTextRuns(item.subtitle) ||
                  extractTextRuns(item.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text) ||
                  'YouTube Music';
                const artist = subtitle.split('•')[0]?.trim() || 'YouTube Music';
                const thumbs =
                  item.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
                  item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails;
                const rawThumb =
                  Array.isArray(thumbs) && thumbs.length > 0
                    ? thumbs[thumbs.length - 1]?.url || ''
                    : '';
                tracks.push({
                  videoId,
                  ...(typeof playlistId === 'string' && playlistId.length >= 2
                    ? { playlistId }
                    : {}),
                  source: 'youtube',
                  title,
                  channelTitle: artist,
                  thumbnailUrl: upgradeThumbnailUrl(rawThumb, videoId),
                  durationSec: null,
                  isLive: false,
                  embeddable: true,
                });
              }
            }
            const keys = Object.keys(node);
            for (let i = keys.length - 1; i >= 0; i -= 1) {
              const val = node[keys[i]];
              if (val && typeof val === 'object') stack.push(val);
            }
          }
        } catch {
          // ignore malformed script chunk
        }
      }
    }
  }

  function extractAndSyncYtmHomeFeed() {
    if (!active) return;
    const cards = document.querySelectorAll(
      'ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer',
    );

    const seen = new Set();
    const tracks = [];
    for (const card of cards) {
      if (tracks.length >= 60) break;
      const link = card.querySelector('a[href*="watch?v="], a[href*="watch?"]');
      if (!link) continue;
      let videoId = null;
      let playlistId;
      try {
        const u = new URL(link.href, window.location.origin);
        videoId = u.searchParams.get('v');
        const list = u.searchParams.get('list');
        if (list && list.length >= 2) playlistId = list;
      } catch {
        continue;
      }
      if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) {
        continue;
      }
      seen.add(videoId);

      const titleEl = card.querySelector('.title, yt-formatted-string.title');
      const subEl = card.querySelector('.secondary-flex-columns, .subtitle');
      const imgEl = card.querySelector('img');
      const title = titleEl?.textContent?.trim() || link.textContent?.trim() || 'YouTube Music';
      const channelTitle =
        subEl?.textContent?.split('•')[0]?.trim() || 'YouTube Music';
      const rawThumb = imgEl?.getAttribute('src') || '';
      const thumbnailUrl = upgradeThumbnailUrl(rawThumb, videoId);

      tracks.push({
        videoId,
        ...(playlistId ? { playlistId } : {}),
        source: 'youtube',
        title,
        channelTitle,
        thumbnailUrl,
        durationSec: null,
        isLive: false,
        embeddable: true,
      });
    }

    if (tracks.length < 20) {
      extractYtmTracksFromScripts(seen, tracks, 60);
    }

    if (tracks.length === 0) return;
    const sig = tracks.map((t) => t.videoId).join(',');
    if (sig === lastHomeFeedSig) return;
    lastHomeFeedSig = sig;
    chrome.runtime.sendMessage({ type: 'yuno.tv_home_feed', appId: 'ytmusic', tracks });
  }

  function extractAndSyncYtmQueue() {
    if (!active) return;
    const currentVid = getVideoIdFromUrl() || latestSession?.playback?.currentItem?.track?.videoId;
    if (!currentVid) return;

    const items = document.querySelectorAll('ytmusic-player-queue-item');
    if (!items.length) return;
    const seen = new Set([currentVid]);
    const tracks = [];
    for (const item of items) {
      if (tracks.length >= 30) break;
      const link = item.querySelector('a[href*="watch?v="]');
      let videoId = null;
      if (link) {
        try {
          videoId = new URL(link.href, window.location.origin).searchParams.get('v');
        } catch {
          videoId = null;
        }
      }
      if (!videoId || seen.has(videoId)) continue;
      seen.add(videoId);
      const title = item.querySelector('.song-title')?.textContent?.trim() || 'Song';
      const artist = item.querySelector('.byline')?.textContent?.trim() || 'YouTube Music';
      const rawThumb = item.querySelector('img')?.getAttribute('src') || '';
      tracks.push({
        videoId,
        source: 'youtube',
        title,
        channelTitle: artist,
        thumbnailUrl: upgradeThumbnailUrl(rawThumb, videoId),
        durationSec: null,
        isLive: false,
        embeddable: true,
      });
    }

    if (tracks.length === 0) return;
    const sig = `${currentVid}:${tracks.map((t) => t.videoId).join(',')}`;
    if (sig === lastRelatedFeedSig) return;
    lastRelatedFeedSig = sig;
    chrome.runtime.sendMessage({
      type: 'yuno.tv_related_feed',
      videoId: currentVid,
      tracks,
    });
  }

  function syncCurrentTrackToCore(video) {
    if (!active) return;
    const dom = readCurrentYtmTrack();
    if (!dom.vid || !dom.title) return;
    const sessionVid = latestSession?.playback?.currentItem?.track?.videoId || null;
    if (dom.vid === sessionVid || lastSyncedTrackId === dom.vid) return;

    lastSyncedTrackId = dom.vid;
    chrome.runtime.sendMessage(
      {
        type: 'yuno.tv_command',
        commandType: 'cmd.play_now',
        payload: {
          track: {
            videoId: dom.vid,
            ...(getPlaylistIdFromUrl() ? { playlistId: getPlaylistIdFromUrl() } : {}),
            title: dom.title,
            channelTitle: dom.artist,
            thumbnailUrl: dom.thumbnailUrl || `https://i.ytimg.com/vi/${dom.vid}/hqdefault.jpg`,
            durationSec:
              video && Number.isFinite(video.duration) && video.duration > 0
                ? video.duration
                : null,
            isLive: false,
            source: 'youtube',
          },
        },
      },
      (resp) => {
        if (resp?.state) latestSession = resp.state;
      },
    );
  }

  function sendPlayerEvent(eventType, payload) {
    chrome.runtime.sendMessage({ type: 'yuno.player_event', eventType, payload });
  }

  function bindMedia() {
    const video = document.querySelector('video');
    if (!video || video === boundVideo) return;
    boundVideo = video;

    video.addEventListener('playing', () => {
      if (!active) return;
      if ((latestSession?.connectedDevices?.length ?? null) === 0 && !video.ended) {
        pausedByNoController = true;
        video.pause();
        renderOverlay();
        return;
      }
      syncCurrentTrackToCore(video);
      sendPlayerEvent('screen.player_state', {
        ytState: 1,
        videoId: getVideoIdFromUrl() || latestSession?.playback?.currentItem?.track?.videoId,
        positionSec: Math.max(0, video.currentTime || 0),
        durationSec: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null,
      });
      renderOverlay();
    });

    video.addEventListener('pause', () => {
      if (!active || video.ended) return;
      sendPlayerEvent('screen.player_state', {
        ytState: 2,
        videoId: getVideoIdFromUrl() || latestSession?.playback?.currentItem?.track?.videoId,
        positionSec: Math.max(0, video.currentTime || 0),
        durationSec: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null,
      });
      renderOverlay();
    });

    video.addEventListener('ended', () => {
      if (!active) return;
      sendPlayerEvent('screen.player_state', {
        ytState: 0,
        videoId: getVideoIdFromUrl() || latestSession?.playback?.currentItem?.track?.videoId,
        positionSec: Math.max(0, video.currentTime || 0),
        durationSec: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null,
      });
    });

    if (pendingLoad) {
      const req = pendingLoad;
      pendingLoad = null;
      video.volume = Math.max(0, Math.min(1, req.volume / 100));
      video.muted = Boolean(req.muted);
      if (req.autoplay) {
        void video.play().catch(() => {});
      }
    }
  }

  // --- 10-Foot YT Music Navigation Rail & Search Modal ---
  let ytmNavHost = null;
  let ytmNavShadow = null;
  let ytmRailFocused = false;
  let ytmRailIndex = 0;
  let ytmSearchHost = null;
  let ytmSearchOpen = false;

  const YTM_NAV_ITEMS = [
    { id: 'home', label: 'Home', path: '/', icon: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z"/>' },
  ];

  function getActiveYtmNavId() {
    const p = window.location.pathname;
    if (p.startsWith('/explore') || p.startsWith('/charts') || p.startsWith('/moods_and_genres')) return 'explore';
    if (p.startsWith('/library')) return 'library';
    if (p.startsWith('/search')) return 'search';
    return 'home';
  }

  function openYtmSearchOverlay() {
    if (ytmSearchOpen) return;
    ytmSearchOpen = true;
    if (ytmSearchHost) ytmSearchHost.remove();
    ytmSearchHost = document.createElement('div');
    ytmSearchHost.id = 'yuno-ytm-search-host';
    ytmSearchHost.style.cssText = 'position:fixed;inset:0;z-index:2147483200;';
    const shadow = ytmSearchHost.attachShadow({ mode: 'open' });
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
          border: 1px solid rgba(167, 139, 250, 0.22);
          border-radius: 24px;
          padding: 32px;
          box-shadow: 0 32px 80px rgba(0,0,0,0.85);
        }
        .eyebrow {
          font-size: 13px; font-weight: 600; letter-spacing: 0.14em;
          text-transform: uppercase; color: #a78bfa; margin-bottom: 12px;
        }
        .row { display: flex; gap: 14px; }
        input {
          flex: 1; height: 58px; border-radius: 14px;
          border: 2px solid rgba(255,255,255,0.14);
          background: #191d24; color: #f5f6f8;
          font-size: 22px; padding: 0 20px; outline: none;
        }
        input:focus { border-color: #a78bfa; }
        button.go {
          height: 58px; padding: 0 28px; border-radius: 14px; border: none;
          background: #a78bfa; color: #090a0d; font-size: 18px; font-weight: 700; cursor: pointer;
        }
        .hint { margin-top: 16px; font-size: 14px; color: #a5aab4; }
      </style>
      <div class="backdrop">
        <div class="panel">
          <div class="eyebrow">YouTube Music TV Search</div>
          <form class="row">
            <input type="text" placeholder="Search songs, artists, albums, or playlists..." autofocus />
            <button type="submit" class="go">Search</button>
          </form>
          <div class="hint">Tip: Press Enter to search · Press Esc / Back to close · Or search from Mobile Remote</div>
        </div>
      </div>
    `;
    document.documentElement.appendChild(ytmSearchHost);
    const input = shadow.querySelector('input');
    const form = shadow.querySelector('form');
    const backdrop = shadow.querySelector('.backdrop');
    setTimeout(() => input && input.focus(), 30);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = (input.value || '').trim();
      closeYtmSearchOverlay();
      if (q) {
        window.location.assign('/search?q=' + encodeURIComponent(q));
      }
    });
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeYtmSearchOverlay();
    });
  }

  function closeYtmSearchOverlay() {
    ytmSearchOpen = false;
    if (ytmSearchHost) {
      ytmSearchHost.remove();
      ytmSearchHost = null;
    }
  }

  function activateYtmNavItem(item) {
    if (!item) return;
    ytmRailFocused = false;
    renderYtmNavRail();
    if (item.id === 'search') {
      openYtmSearchOverlay();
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

  function syncYtmNavRailVisibility() {
    if (!active || getVideoIdFromUrl()) {
      removeYtmNavRail();
      removeYtmHomeShowcase();
      return;
    }
    ensureYtmNavRail();
    renderYtmNavRail();
  }

  let ytmSloganTimer = null;
  let ytmSloganIndex = 0;
  const YTM_SLOGANS = [
    'Feel every beat.',
    'Pure sound, zero noise.',
    'Your living room concert.',
    'Turn it up, lean back.',
    'Music in full atmosphere.',
  ];

  function ensureYtmNavRail() {
    if (ytmNavHost && document.documentElement.contains(ytmNavHost)) return;
    ytmNavHost = document.createElement('div');
    ytmNavHost.id = 'yuno-ytm-nav-host';
    ytmNavHost.style.cssText = 'position:fixed;top:0;left:0;right:0;height:68px;z-index:2147482900;pointer-events:none;';
    ytmNavShadow = ytmNavHost.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(ytmNavHost);
    if (!ytmSloganTimer) {
      ytmSloganTimer = setInterval(() => {
        if (!ytmNavShadow) return;
        const el = ytmNavShadow.getElementById('yuno-ytm-slogan');
        if (!el) return;
        el.style.opacity = '0';
        setTimeout(() => {
          ytmSloganIndex = (ytmSloganIndex + 1 + Math.floor(Math.random() * (YTM_SLOGANS.length - 1))) % YTM_SLOGANS.length;
          el.textContent = YTM_SLOGANS[ytmSloganIndex];
          el.style.opacity = '1';
        }, 220);
      }, 7000);
    }
  }

  function removeYtmNavRail() {
    ytmRailFocused = false;
    closeYtmSearchOverlay();
    if (ytmSloganTimer) {
      clearInterval(ytmSloganTimer);
      ytmSloganTimer = null;
    }
    if (ytmNavHost) {
      ytmNavHost.remove();
      ytmNavHost = null;
      ytmNavShadow = null;
    }
  }

  function syncYtmTopbarScrollState(scrolledOverride) {
    if (!ytmNavShadow) return;
    const bar = ytmNavShadow.querySelector('.topbar');
    if (bar) {
      const scrolled =
        typeof scrolledOverride === 'boolean'
          ? scrolledOverride
          : window.scrollY > 16 || (ytmHomeHost ? ytmHomeHost.scrollTop > 16 : false);
      bar.classList.toggle('scrolled', scrolled);
    }
  }

  window.addEventListener('scroll', syncYtmTopbarScrollState, { passive: true });

  function renderYtmNavRail() {
    if (!ytmNavShadow) return;
    const isScrolled = window.scrollY > 16;
    ytmNavShadow.innerHTML = `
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
        .logo-btn img,
        .logo-btn svg {
          height: 30px !important;
          width: auto !important;
          display: block !important;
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
        <button type="button" class="logo-btn" id="yuno-ytm-official-logo" title="YouTube Music Home"></button>
        <div class="slogan" id="yuno-ytm-slogan">${YTM_SLOGANS[ytmSloganIndex]}</div>
      </div>
    `;
    const logoSlot = ytmNavShadow.getElementById('yuno-ytm-official-logo');
    const sourceLogo = document.querySelector(
      'ytmusic-nav-bar img.ytmusic-logo, ytmusic-nav-bar a.ytmusic-logo img, ytmusic-nav-bar #left-content img, ytmusic-nav-bar a.ytmusic-logo svg',
    );
    if (logoSlot && sourceLogo) {
      const cloned = sourceLogo.cloneNode(true);
      cloned.removeAttribute('id');
      logoSlot.replaceChildren(cloned);
    }
    if (logoSlot) {
      logoSlot.addEventListener('click', () => {
        if (window.location.pathname !== '/') window.location.assign('/');
      });
    }
  }

  let ytmHomeHost = null;
  let ytmHomeShadow = null;
  let ytmHomeModel = null; // { heroes: [], shelves: [{ title, items }] }
  let ytmHomeFocused = false;
  let ytmHomeRowIdx = -1; // -1 = hero, >= 0 = shelf
  let ytmHomeColIdx = 0;
  let ytmHeroSlideIdx = 0;
  let ytmHeroTier = 'actions'; // 'actions' | 'thumbs'
  let ytmHeroTimer = null;
  let ytmHomeSyncTimer = null;
  let ytmLinkMap = new Map();

  function upgradeYtmThumb(url, href) {
    if (!url) return '';
    if (url.includes('lh3.googleusercontent.com') || url.includes('yt3.ggpht.com')) {
      return url.replace(/=w\d+-h\d+[^&]*/i, '=w720-h720-l90-rj');
    }
    try {
      const u = new URL(href || '', window.location.origin);
      const vid = u.searchParams.get('v');
      if (vid) return `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/maxresdefault.jpg`;
    } catch {
      // ignore
    }
    return url;
  }

  function extractYtmHomeShowcase() {
    if (!active || getVideoIdFromUrl() || window.location.pathname !== '/') return null;
    const browse =
      document.querySelector('ytmusic-browse-response:not([hidden])') ||
      document.querySelector('ytmusic-browse-response');
    if (!browse) return null;

    const shelfNodes = Array.from(
      browse.querySelectorAll(
        'ytmusic-carousel-shelf-renderer, ytmusic-immersive-carousel-shelf-renderer, ytmusic-shelf-renderer',
      ),
    );
    const shelves = [];
    const linkMap = new Map();
    let itemCounter = 0;

    for (const shelfEl of shelfNodes) {
      const titleEl = shelfEl.querySelector(
        'ytmusic-carousel-shelf-basic-header-renderer .title, #header .title, h2.title, yt-formatted-string.title',
      );
      const shelfTitle = titleEl?.textContent?.trim();
      if (!shelfTitle) continue;

      const cardNodes = Array.from(
        shelfEl.querySelectorAll('ytmusic-two-row-item-renderer, ytmusic-responsive-list-item-renderer'),
      );
      const items = [];
      for (const card of cardNodes) {
        const link =
          card.querySelector('a.yt-simple-endpoint[href], .title a[href], a[href]') || card;
        const href = link?.getAttribute?.('href') || '';
        const cardTitleEl = card.querySelector('.title a, .title yt-formatted-string, .title');
        const cardTitle = cardTitleEl?.textContent?.trim();
        if (!cardTitle) continue;
        const subEl = card.querySelector('.subtitle, .secondary-flex-columns');
        const subtitle = subEl?.textContent?.replace(/\s+/g, ' ').trim() || 'YouTube Music';
        const imgEl = card.querySelector('img');
        const rawThumb = imgEl?.getAttribute('src') || imgEl?.src || '';
        let thumb = rawThumb.startsWith('data:') ? '' : rawThumb;
        if (!thumb && href) {
          try {
            const u = new URL(href, window.location.origin);
            const vid = u.searchParams.get('v');
            if (vid) thumb = `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`;
          } catch {
            // ignore
          }
        }
        if (!thumb) continue;
        const isVideo =
          href.includes('/watch?') ||
          (imgEl?.naturalWidth > 0 && imgEl?.naturalHeight > 0 && imgEl.naturalWidth > imgEl.naturalHeight * 1.2);
        const key = `ytm-${itemCounter++}`;
        linkMap.set(key, link);
        items.push({
          key,
          href,
          title: cardTitle,
          subtitle,
          thumb,
          isVideo,
        });
      }
      if (items.length > 0) {
        shelves.push({ title: shelfTitle, items });
      }
    }

    if (shelves.length === 0) return null;
    const allItems = shelves.flatMap((s) => s.items);
    const videoCandidates = allItems.filter((i) => i.isVideo);
    const heroPool = (videoCandidates.length >= 2 ? videoCandidates : allItems).slice(0, 4);
    ytmLinkMap = linkMap;
    return { heroes: heroPool, shelves };
  }

  function removeYtmHomeShowcase() {
    ytmHomeFocused = false;
    ytmHomeModel = null;
    ytmHomeRowIdx = -1;
    ytmHomeColIdx = 0;
    ytmHeroSlideIdx = 0;
    if (ytmHeroTimer) {
      clearInterval(ytmHeroTimer);
      ytmHeroTimer = null;
    }
    document.documentElement.classList.remove('yuno-ytm-home-showcase');
    if (ytmHomeHost) {
      ytmHomeHost.remove();
      ytmHomeHost = null;
      ytmHomeShadow = null;
    }
  }

  function updateYtmHeroSlideOnly() {
    if (!ytmHomeShadow || !ytmHomeModel) return;
    const hero = ytmHomeModel.heroes[ytmHeroSlideIdx];
    if (!hero) return;
    const bgEl = ytmHomeShadow.querySelector('.hero-bg');
    const ambEl = ytmHomeShadow.querySelector('.ambient-bg');
    const titleEl = ytmHomeShadow.querySelector('.hero-title');
    const metaEl = ytmHomeShadow.querySelector('.hero-meta');
    const cardEl = ytmHomeShadow.querySelector('.hero-card');
    if (bgEl) {
      bgEl.dataset.fallback = hero.thumb;
      bgEl.src = upgradeYtmThumb(hero.thumb, hero.href);
    }
    if (ambEl) ambEl.src = hero.thumb;
    if (titleEl) titleEl.textContent = hero.title;
    if (metaEl) metaEl.textContent = hero.subtitle;
    if (cardEl) cardEl.setAttribute('data-key', hero.key);
    ytmHomeShadow.querySelectorAll('.hero-thumb-pill').forEach((pill, idx) => {
      pill.classList.toggle('active', idx === ytmHeroSlideIdx);
    });
  }

  function updateYtmFocusOnly() {
    if (!ytmHomeShadow) return;
    ytmHomeShadow
      .querySelectorAll('.card.focused, .hero-card.focused, .btn-focused')
      .forEach((el) => el.classList.remove('focused', 'btn-focused'));
    if (!ytmHomeFocused) return;
    if (ytmHomeRowIdx === -1) {
      const heroCard = ytmHomeShadow.querySelector('.hero-card');
      if (heroCard) {
        heroCard.classList.add('focused');
        heroCard.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
      }
      if (ytmHeroTier === 'thumbs' && (ytmHomeModel?.heroes?.length || 0) > 1) {
        ytmHomeShadow.querySelector(`.hero-thumb-pill[data-slide="${ytmHeroSlideIdx}"]`)?.classList.add('btn-focused');
      } else {
        ytmHomeShadow.querySelector('.hero-play')?.classList.add('btn-focused');
      }
      return;
    }
    const target = ytmHomeShadow.querySelector(`.card[data-row="${ytmHomeRowIdx}"][data-col="${ytmHomeColIdx}"]`);
    if (target) {
      target.classList.add('focused');
      target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    }
  }

  function renderYtmHomeShowcase() {
    if (!ytmHomeShadow || !ytmHomeModel) return;
    const { heroes, shelves } = ytmHomeModel;
    const hero = heroes[ytmHeroSlideIdx] || heroes[0];
    const esc = (s) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    ytmHomeShadow.innerHTML = `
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
          filter: blur(90px) saturate(1.4);
          opacity: 0.24;
          pointer-events: none;
          z-index: -1;
          -webkit-mask-image: linear-gradient(180deg, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0) 100%);
          mask-image: linear-gradient(180deg, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0) 100%);
        }
        .hero-card {
          position: relative;
          width: 100%;
          aspect-ratio: 16 / 9;
          max-height: 66vh;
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
        .hero-card:hover { transform: translateY(-2px); }
        .hero-card.focused {
          border-color: #a78bfa;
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
          color: #a78bfa;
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
        .hero-play {
          margin-top: 10px;
          display: inline-flex;
          align-items: center;
          gap: 10px;
          align-self: flex-start;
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
          transition: transform 140ms ease, border-color 140ms ease;
        }
        .hero-play.btn-focused {
          border-color: #a78bfa;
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
          border-color: #a78bfa;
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
          flex: 0 0 280px;
          width: 280px;
          min-width: 280px;
          max-width: 280px;
          background: #111318;
          border: 3px solid rgba(255, 255, 255, 0.06);
          border-radius: 22px;
          padding: 16px;
          box-sizing: border-box;
          cursor: pointer;
          transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease, background-color 160ms ease;
        }
        .card.wide {
          flex: 0 0 460px;
          width: 460px;
          min-width: 460px;
          max-width: 460px;
        }
        .card:hover {
          background: #191d24;
          transform: translateY(-2px);
        }
        .card.focused {
          background: #191d24;
          border-color: #a78bfa;
          box-shadow: 0 22px 48px rgba(0, 0, 0, 0.85);
          transform: scale(1.025);
        }
        .thumb-wrap {
          position: relative;
          width: 100%;
          height: 242px;
          border-radius: 16px;
          overflow: hidden;
          background: #191d24;
          margin-bottom: 14px;
        }
        .card.wide .thumb-wrap {
          height: 240px;
        }
        .thumb-wrap img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .card-title {
          font-size: 20px;
          font-weight: 600;
          line-height: 1.35;
          color: #f5f6f8;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .card-meta {
          margin-top: 6px;
          font-size: 15px;
          color: #a5aab4;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
      </style>
      <div class="wrap">
        ${hero ? `<img class="ambient-bg" src="${esc(hero.thumb)}" alt="" />` : ''}
        ${hero ? `
          <div class="hero-card ${ytmHomeFocused && ytmHomeRowIdx === -1 ? 'focused' : ''}" data-key="${esc(hero.key)}">
            <img class="hero-bg" src="${esc(upgradeYtmThumb(hero.thumb, hero.href))}" data-fallback="${esc(hero.thumb)}" alt="" />
            <div class="hero-scrim"></div>
            <div class="hero-info">
              <div class="hero-eyebrow">Nổi bật</div>
              <h2 class="hero-title">${esc(hero.title)}</h2>
              <div class="hero-meta">${esc(hero.subtitle)}</div>
              <button type="button" class="hero-play">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                Phát ngay
              </button>
            </div>
            ${heroes.length > 1 ? `
              <div class="hero-thumbs">
                ${heroes.map((h, idx) => `
                  <button type="button" class="hero-thumb-pill ${idx === ytmHeroSlideIdx ? 'active' : ''}" data-slide="${idx}">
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
                  class="card ${item.isVideo ? 'wide' : ''} ${ytmHomeFocused && ytmHomeRowIdx === rIdx && ytmHomeColIdx === cIdx ? 'focused' : ''}"
                  data-row="${rIdx}"
                  data-col="${cIdx}"
                  data-key="${esc(item.key)}"
                >
                  <div class="thumb-wrap">
                    <img src="${esc(item.thumb)}" alt="" loading="lazy" />
                  </div>
                  <div class="card-title">${esc(item.title)}</div>
                  <div class="card-meta">${esc(item.subtitle)}</div>
                </div>
              `).join('')}
            </div>
          </section>
        `).join('')}
      </div>
    `;

    const bgImgEl = ytmHomeShadow.querySelector('.hero-bg');
    if (bgImgEl) {
      bgImgEl.addEventListener('error', () => {
        const fb = bgImgEl.dataset.fallback;
        if (fb && bgImgEl.src !== fb) bgImgEl.src = fb;
      });
      bgImgEl.addEventListener('load', () => {
        if (bgImgEl.naturalWidth <= 120 && bgImgEl.dataset.fallback && bgImgEl.src !== bgImgEl.dataset.fallback) {
          bgImgEl.src = bgImgEl.dataset.fallback;
        }
      });
    }
    const triggerKey = (key) => {
      const el = ytmLinkMap.get(key);
      if (el) el.click();
    };
    const heroEl = ytmHomeShadow.querySelector('.hero-card');
    if (heroEl) {
      heroEl.addEventListener('click', () => triggerKey(heroEl.getAttribute('data-key')));
    }
    ytmHomeShadow.querySelectorAll('.hero-thumb-pill').forEach((pill) => {
      pill.addEventListener('click', (e) => {
        e.stopPropagation();
        ytmHeroSlideIdx = Number(pill.getAttribute('data-slide')) || 0;
        updateYtmHeroSlideOnly();
      });
    });
    ytmHomeShadow.querySelectorAll('.card').forEach((cardEl) => {
      cardEl.addEventListener('click', () => triggerKey(cardEl.getAttribute('data-key')));
    });
  }

  function ensureYtmHomeShowcase() {
    if (!active || getVideoIdFromUrl() || window.location.pathname !== '/') {
      removeYtmHomeShowcase();
      return;
    }
    const browse = document.querySelector('ytmusic-browse-response:not([hidden])');
    const secList = browse?.querySelector('ytmusic-section-list-renderer');
    if (!browse || !secList) return;

    const model = extractYtmHomeShowcase();
    if (!model) return;

    const prevCount = ytmHomeModel
      ? ytmHomeModel.shelves.reduce((a, s) => a + s.items.length, 0)
      : 0;
    const nextCount = model.shelves.reduce((a, s) => a + s.items.length, 0);
    const changed =
      !ytmHomeModel ||
      ytmHomeModel.heroes[0]?.href !== model.heroes[0]?.href ||
      prevCount !== nextCount;

    ytmHomeModel = model;
    if (ytmHeroSlideIdx >= model.heroes.length) ytmHeroSlideIdx = 0;
    document.documentElement.classList.add('yuno-ytm-home-showcase');

    if (!ytmHeroTimer && model.heroes.length > 1) {
      ytmHeroTimer = setInterval(() => {
        if (!active || getVideoIdFromUrl() || window.location.pathname !== '/') return;
        if (!ytmHomeModel || ytmHomeModel.heroes.length <= 1) return;
        if (ytmHomeFocused && ytmHomeRowIdx === -1) return;
        ytmHeroSlideIdx = (ytmHeroSlideIdx + 1) % ytmHomeModel.heroes.length;
        updateYtmHeroSlideOnly();
      }, 7000);
    }

    if (!ytmHomeHost || !document.documentElement.contains(ytmHomeHost)) {
      if (ytmHomeHost) ytmHomeHost.remove();
      ytmHomeHost = document.createElement('div');
      ytmHomeHost.id = 'yuno-ytm-home-host';
      ytmHomeHost.style.cssText =
        'position:fixed;inset:0;overflow-y:auto;overflow-x:hidden;background:#090a0d;z-index:2147482000;padding:76px 56px 72px 48px;box-sizing:border-box;scrollbar-width:none;';
      ytmHomeHost.addEventListener('scroll', () => syncYtmTopbarScrollState(ytmHomeHost.scrollTop > 16), {
        passive: true,
      });
      ytmHomeShadow = ytmHomeHost.attachShadow({ mode: 'open' });
      document.documentElement.appendChild(ytmHomeHost);
      renderYtmHomeShowcase();
    } else if (changed) {
      renderYtmHomeShowcase();
    }
  }

  function scheduleYtmHomeShowcaseSync(delay = 350) {
    if (ytmHomeSyncTimer) clearTimeout(ytmHomeSyncTimer);
    ytmHomeSyncTimer = setTimeout(() => {
      ytmHomeSyncTimer = null;
      ensureYtmHomeShowcase();
    }, delay);
  }

  function handleYtmBrowseDpad(key) {
    if (ytmSearchOpen) {
      if (key === 'back') closeYtmSearchOverlay();
      return;
    }
    if (ytmHomeModel && window.location.pathname === '/' && !getVideoIdFromUrl()) {
      const shelves = ytmHomeModel.shelves;
      const heroes = ytmHomeModel.heroes;
      if (!ytmHomeFocused) {
        ytmHomeFocused = true;
        ytmHomeRowIdx = -1;
        ytmHomeColIdx = 0;
        ytmHeroTier = 'actions';
        updateYtmFocusOnly();
        return;
      }
      if (key === 'back') {
        ytmHomeFocused = false;
        updateYtmFocusOnly();
        window.history.back();
        return;
      }
      if (key === 'enter') {
        const targetItem =
          ytmHomeRowIdx === -1
            ? heroes[ytmHeroSlideIdx]
            : shelves[ytmHomeRowIdx]?.items?.[ytmHomeColIdx];
        const link = targetItem ? ytmLinkMap.get(targetItem.key) : null;
        if (link) link.click();
        return;
      }
      if (key === 'left') {
        if (ytmHomeRowIdx === -1) {
          if (ytmHeroTier === 'thumbs' && heroes.length > 1 && ytmHeroSlideIdx > 0) {
            ytmHeroSlideIdx -= 1;
            updateYtmHeroSlideOnly();
            updateYtmFocusOnly();
          }
        } else if (ytmHomeRowIdx >= 0 && ytmHomeColIdx > 0) {
          ytmHomeColIdx -= 1;
          updateYtmFocusOnly();
        }
        return;
      }
      if (key === 'right') {
        if (ytmHomeRowIdx === -1) {
          if (ytmHeroTier === 'thumbs' && heroes.length > 1 && ytmHeroSlideIdx + 1 < heroes.length) {
            ytmHeroSlideIdx += 1;
            updateYtmHeroSlideOnly();
            updateYtmFocusOnly();
          }
        } else if (ytmHomeRowIdx >= 0 && ytmHomeColIdx + 1 < shelves[ytmHomeRowIdx].items.length) {
          ytmHomeColIdx += 1;
          updateYtmFocusOnly();
        }
        return;
      }
      if (key === 'down') {
        if (ytmHomeRowIdx === -1 && ytmHeroTier === 'actions' && heroes.length > 1) {
          ytmHeroTier = 'thumbs';
          updateYtmFocusOnly();
          return;
        }
        if (ytmHomeRowIdx + 1 < shelves.length) {
          const curEl =
            ytmHomeRowIdx === -1
              ? null
              : ytmHomeShadow?.querySelector(`.card[data-row="${ytmHomeRowIdx}"][data-col="${ytmHomeColIdx}"]`);
          const targetCx = curEl
            ? curEl.getBoundingClientRect().left + curEl.getBoundingClientRect().width / 2
            : 220;
          ytmHomeRowIdx += 1;
          const nextCards = Array.from(
            ytmHomeShadow?.querySelectorAll(`.card[data-row="${ytmHomeRowIdx}"]`) || [],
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
            ytmHomeColIdx = bestCol;
          } else {
            ytmHomeColIdx = 0;
          }
          updateYtmFocusOnly();
        }
        return;
      }
      if (key === 'up') {
        if (ytmHomeRowIdx === -1 && ytmHeroTier === 'thumbs') {
          ytmHeroTier = 'actions';
          updateYtmFocusOnly();
          return;
        }
        if (ytmHomeRowIdx > 0) {
          const curEl = ytmHomeShadow?.querySelector(
            `.card[data-row="${ytmHomeRowIdx}"][data-col="${ytmHomeColIdx}"]`,
          );
          const targetCx = curEl
            ? curEl.getBoundingClientRect().left + curEl.getBoundingClientRect().width / 2
            : 220;
          ytmHomeRowIdx -= 1;
          const prevCards = Array.from(
            ytmHomeShadow?.querySelectorAll(`.card[data-row="${ytmHomeRowIdx}"]`) || [],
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
            ytmHomeColIdx = bestCol;
          } else {
            ytmHomeColIdx = 0;
          }
          updateYtmFocusOnly();
        } else if (ytmHomeRowIdx === 0) {
          ytmHomeRowIdx = -1;
          ytmHomeColIdx = 0;
          ytmHeroTier = heroes.length > 1 ? 'thumbs' : 'actions';
          updateYtmFocusOnly();
        }
        return;
      }
      return;
    }
    if (ytmRailFocused) {
      if (key === 'up') {
        ytmRailIndex = (ytmRailIndex - 1 + YTM_NAV_ITEMS.length) % YTM_NAV_ITEMS.length;
        renderYtmNavRail();
      } else if (key === 'down') {
        ytmRailIndex = (ytmRailIndex + 1) % YTM_NAV_ITEMS.length;
        renderYtmNavRail();
      } else if (key === 'enter') {
        activateYtmNavItem(YTM_NAV_ITEMS[ytmRailIndex]);
      } else if (key === 'right' || key === 'back') {
        ytmRailFocused = false;
        renderYtmNavRail();
      }
      return;
    }
    const selector =
      'ytmusic-two-row-item-renderer, ytmusic-responsive-list-item-renderer';
    const candidates = Array.from(document.querySelectorAll(selector)).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 40 && r.height > 24;
    });
    let cur = document.querySelector('.yuno-tv-yt-focus');
    if (key === 'back') {
      if (cur) cur.classList.remove('yuno-tv-yt-focus');
      window.history.back();
      return;
    }
    if (key === 'enter') {
      if (cur) {
        const link = cur.querySelector('a, button, [role="button"]') || cur;
        link.click();
      } else if (candidates[0]) {
        candidates[0].classList.add('yuno-tv-yt-focus');
        candidates[0].scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
      }
      return;
    }
    if (!cur || !candidates.includes(cur)) {
      if (key === 'left') {
        ytmRailFocused = true;
        renderYtmNavRail();
      } else if (candidates[0]) {
        candidates[0].classList.add('yuno-tv-yt-focus');
        candidates[0].scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
      }
      return;
    }
    const curRect = cur.getBoundingClientRect();
    const curCx = curRect.left + curRect.width / 2;
    const curCy = curRect.top + curRect.height / 2;
    let best = null;
    let bestScore = Infinity;
    for (const el of candidates) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const dx = r.left + r.width / 2 - curCx;
      const dy = r.top + r.height / 2 - curCy;
      if (key === 'up' && dy >= -10) continue;
      if (key === 'down' && dy <= 10) continue;
      if (key === 'left' && (dx >= -10 || Math.abs(dy) > curRect.height * 0.75)) continue;
      if (key === 'right' && (dx <= 10 || Math.abs(dy) > curRect.height * 0.75)) continue;
      const score =
        key === 'up' || key === 'down'
          ? Math.abs(dy) * 2 + Math.abs(dx)
          : Math.abs(dx) * 2 + Math.abs(dy);
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (best) {
      cur.classList.remove('yuno-tv-yt-focus');
      best.classList.add('yuno-tv-yt-focus');
      best.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    } else if (key === 'left') {
      cur.classList.remove('yuno-tv-yt-focus');
      ytmRailFocused = true;
      renderYtmNavRail();
    } else if (key === 'down') {
      window.scrollBy({ top: 320, behavior: 'smooth' });
    } else if (key === 'up') {
      window.scrollBy({ top: -320, behavior: 'smooth' });
    }
  }

  function activate(helloResp) {
    active = true;
    latestSession = helloResp.session || latestSession;
    latestQrSvg = helloResp.qrSvg || latestQrSvg;
    pendingLoad = helloResp.pendingLoad || pendingLoad;
    injectTvCss();
    ensureOverlay();
    syncYtmNavRailVisibility();
    scheduleYtmHomeShowcaseSync(450);
    bindMedia();
    renderOverlay();

    if (!domObserver) {
      domObserver = new MutationObserver(() => {
        if (!active) return;
        bindMedia();
        if (homeFeedTimer) clearTimeout(homeFeedTimer);
        homeFeedTimer = setTimeout(extractAndSyncYtmHomeFeed, 800);
        if (relatedFeedTimer) clearTimeout(relatedFeedTimer);
        relatedFeedTimer = setTimeout(extractAndSyncYtmQueue, 800);
        scheduleYtmHomeShowcaseSync(400);
      });
      domObserver.observe(document.documentElement, { childList: true, subtree: true });
    }

    if (!telemetryTimer) {
      telemetryTimer = setInterval(() => {
        if (!active) return;
        const skipBtn = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button-modern');
        if (skipBtn && skipBtn.offsetParent !== null) skipBtn.click();

        if (boundVideo && !boundVideo.paused) {
          syncCurrentTrackToCore(boundVideo);
          sendPlayerEvent('screen.telemetry', {
            videoId: getVideoIdFromUrl() || latestSession?.playback?.currentItem?.track?.videoId,
            positionSec: Math.max(0, boundVideo.currentTime || 0),
            durationSec:
              Number.isFinite(boundVideo.duration) && boundVideo.duration > 0
                ? boundVideo.duration
                : null,
            volume: Math.round((boundVideo.volume ?? 0.8) * 100),
            muted: Boolean(boundVideo.muted),
          });
        }
        renderOverlay();
      }, 1000);
    }

    setTimeout(extractAndSyncYtmHomeFeed, 700);
    setTimeout(extractAndSyncYtmHomeFeed, 1800);
    setTimeout(extractAndSyncYtmHomeFeed, 3500);
    setTimeout(extractAndSyncYtmQueue, 1000);
  }

  window.addEventListener('yt-navigate-finish', () => {
    if (!active) return;
    syncYtmNavRailVisibility();
    scheduleYtmHomeShowcaseSync(450);
    setTimeout(extractAndSyncYtmHomeFeed, 700);
    setTimeout(extractAndSyncYtmQueue, 900);
  });

  window.addEventListener('keydown', (e) => {
    if (!active) return;
    if (ytmSearchOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeYtmSearchOverlay();
      }
      return;
    }
    if (!getVideoIdFromUrl() && !['INPUT', 'TEXTAREA'].includes(e.target?.tagName)) {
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
        handleYtmBrowseDpad(k);
      }
    }
  });

  function deactivate() {
    active = false;
    removeTvCss();
    removeOverlay();
    removeYtmNavRail();
    removeYtmHomeShowcase();
    if (ytmHomeSyncTimer) {
      clearTimeout(ytmHomeSyncTimer);
      ytmHomeSyncTimer = null;
    }
    if (telemetryTimer) {
      clearInterval(telemetryTimer);
      telemetryTimer = null;
    }
    if (domObserver) {
      domObserver.disconnect();
      domObserver = null;
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (!message) return;
    if (message.type === 'yuno.qr_updated' && message.qrSvg) {
      latestQrSvg = message.qrSvg;
      renderOverlay();
      return;
    }
    if (message.type === 'yuno.deactivate') {
      deactivate();
      return;
    }
    if (message.type !== 'yuno.directive' || !message.msg) return;
    const msg = message.msg;
    const video = boundVideo || document.querySelector('video');
    switch (msg.type) {
      case 'screen.state_sync':
        latestSession = msg.payload.state;
        renderOverlay();
        syncYtmNavRailVisibility();
        break;
      case 'screen.load':
        pendingLoad = msg.payload;
        if (video) {
          video.volume = Math.max(0, Math.min(1, msg.payload.volume / 100));
          video.muted = Boolean(msg.payload.muted);
          if (msg.payload.autoplay) void video.play().catch(() => {});
        }
        break;
      case 'screen.play':
        if (video) void video.play().catch(() => {});
        renderOverlay();
        break;
      case 'screen.pause':
        video?.pause();
        renderOverlay();
        break;
      case 'screen.seek':
        if (video) video.currentTime = Math.max(0, msg.payload.positionSec);
        renderOverlay();
        break;
      case 'screen.next': {
        const nextBtn = document.querySelector(
          'ytmusic-player-bar .next-button, tp-yt-paper-icon-button.next-button, button[aria-label*="Next" i], button[aria-label*="Tiếp theo" i]',
        );
        if (nextBtn && typeof nextBtn.click === 'function') {
          nextBtn.click();
        }
        break;
      }
      case 'screen.previous': {
        const prevBtn = document.querySelector(
          'ytmusic-player-bar .previous-button, tp-yt-paper-icon-button.previous-button, button[aria-label*="Previous" i], button[aria-label*="Trước" i]',
        );
        if (prevBtn && typeof prevBtn.click === 'function') {
          prevBtn.click();
        } else {
          window.history.back();
        }
        break;
      }
      case 'screen.dpad': {
        const key = msg.payload?.key;
        const isWatchingYtm = Boolean(getVideoIdFromUrl());
        if (!isWatchingYtm) {
          handleYtmBrowseDpad(key);
          break;
        }
        if (key === 'back') {
          window.history.back();
        } else if (key === 'enter' && video) {
          if (video.paused) void video.play().catch(() => {});
          else video.pause();
          renderOverlay();
        } else if (key === 'left' && video) {
          video.currentTime = Math.max(0, (video.currentTime || 0) - 10);
          renderOverlay();
        } else if (key === 'right' && video) {
          video.currentTime = (video.currentTime || 0) + 10;
          renderOverlay();
        } else if (key === 'up') {
          window.scrollBy({ top: -300, behavior: 'smooth' });
        } else if (key === 'down') {
          window.scrollBy({ top: 300, behavior: 'smooth' });
        }
        break;
      }
      case 'screen.set_volume':
        if (video) {
          video.volume = Math.max(0, Math.min(1, msg.payload.volume / 100));
          video.muted = Boolean(msg.payload.muted);
        }
        showVolPill = true;
        if (volTimer) clearTimeout(volTimer);
        volTimer = setTimeout(() => {
          showVolPill = false;
          renderOverlay();
        }, 2500);
        renderOverlay();
        break;
    }
  });

  chrome.runtime.sendMessage({ type: 'yuno.content_hello' }, (resp) => {
    if (!chrome.runtime.lastError && resp?.active) {
      activate(resp);
    }
  });
})();
