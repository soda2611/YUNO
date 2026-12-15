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
        margin-left: 80px !important;
        width: calc(100% - 80px) !important;
        padding-top: 0 !important;
        --ytmusic-nav-bar-height: 0px !important;
      }
      html.yuno-ytm-tv ytmusic-nav-bar,
      html.yuno-ytm-tv #nav-bar-background,
      html.yuno-ytm-tv ytmusic-app-layout > #header,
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
        font-size: 26px !important;
        font-weight: 700 !important;
        color: #f5f6f8 !important;
        letter-spacing: -0.02em !important;
      }
      html.yuno-ytm-tv ytmusic-two-row-item-renderer {
        background: #111318 !important;
        border: 1px solid rgba(255, 255, 255, 0.06) !important;
        border-radius: 18px !important;
        padding: 12px !important;
        box-sizing: border-box !important;
        overflow: hidden !important;
        transition: transform 160ms ease, box-shadow 160ms ease, background-color 160ms ease !important;
      }
      html.yuno-ytm-tv ytmusic-two-row-item-renderer ytmusic-thumbnail-renderer {
        border-radius: 14px !important;
        overflow: hidden !important;
      }
      html.yuno-ytm-tv ytmusic-two-row-item-renderer .title,
      html.yuno-ytm-tv ytmusic-responsive-list-item-renderer .title {
        font-size: 18px !important;
        font-weight: 600 !important;
        color: #f5f6f8 !important;
      }
      html.yuno-ytm-tv ytmusic-two-row-item-renderer .subtitle,
      html.yuno-ytm-tv ytmusic-responsive-list-item-renderer .secondary-flex-columns {
        font-size: 14px !important;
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
        outline: 3px solid #f5f6f8 !important;
        outline-offset: 3px !important;
        border-radius: 16px !important;
        background: #191d24 !important;
        box-shadow: 0 0 0 7px rgba(167, 139, 250, 0.45), 0 20px 44px rgba(0, 0, 0, 0.8) !important;
        transform: scale(1.03) !important;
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
    document.documentElement.classList.remove('yuno-ytm-tv');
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
    { id: 'explore', label: 'Explore', path: '/explore', icon: '<circle cx="12" cy="12" r="9"/><polygon points="10 14 15.5 8.5 14 10 8.5 15.5 10 14" fill="currentColor"/>' },
    { id: 'library', label: 'Library', path: '/library', icon: '<path d="M4 6h16M4 12h16M4 18h10"/>' },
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
      return;
    }
    ensureYtmNavRail();
    renderYtmNavRail();
  }

  function ensureYtmNavRail() {
    if (ytmNavHost && document.documentElement.contains(ytmNavHost)) return;
    ytmNavHost = document.createElement('div');
    ytmNavHost.id = 'yuno-ytm-nav-host';
    ytmNavHost.style.cssText = 'position:fixed;top:0;left:0;bottom:0;z-index:2147482900;pointer-events:auto;';
    ytmNavShadow = ytmNavHost.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(ytmNavHost);
  }

  function removeYtmNavRail() {
    ytmRailFocused = false;
    closeYtmSearchOverlay();
    if (ytmNavHost) {
      ytmNavHost.remove();
      ytmNavHost = null;
      ytmNavShadow = null;
    }
  }

  function renderYtmNavRail() {
    if (!ytmNavShadow) return;
    const activeId = getActiveYtmNavId();
    const connected = Boolean(latestSession?.controllerConnected);
    const expandedClass = ytmRailFocused ? 'expanded' : '';
    ytmNavShadow.innerHTML = `
      <style>
        :host { all: initial; }
        .rail {
          height: 100vh;
          width: 80px;
          background: linear-gradient(180deg, #111318 0%, #090a0d 100%);
          border-right: 1px solid rgba(255, 255, 255, 0.06);
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: 20px 12px;
          box-sizing: border-box;
          transition: width 200ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 200ms ease;
          overflow: hidden;
          font-family: 'Inter', 'Roboto', -apple-system, sans-serif;
          color: #f5f6f8;
        }
        .rail:hover,
        .rail.expanded {
          width: 232px;
          box-shadow: 18px 0 48px rgba(0, 0, 0, 0.72);
        }
        .brand {
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 8px 12px 18px 12px;
          white-space: nowrap;
        }
        .brand-logo-wrap {
          height: 24px;
          width: 26px;
          overflow: hidden;
          display: flex;
          align-items: center;
          transition: width 200ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .rail:hover .brand-logo-wrap,
        .rail.expanded .brand-logo-wrap {
          width: 140px;
        }
        .brand-logo-wrap img,
        .brand-logo-wrap svg {
          height: 24px !important;
          width: auto !important;
          display: block !important;
          flex-shrink: 0 !important;
        }
        .items {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .divider {
          height: 1px;
          background: rgba(255, 255, 255, 0.08);
          margin: 10px 10px;
        }
        .item {
          display: flex;
          align-items: center;
          gap: 16px;
          height: 48px;
          padding: 0 14px;
          border-radius: 14px;
          border: 2px solid transparent;
          background: transparent;
          color: #a5aab4;
          cursor: pointer;
          white-space: nowrap;
          font-size: 16px;
          font-weight: 500;
          text-align: left;
          transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, transform 140ms ease;
        }
        .item svg {
          width: 24px;
          height: 24px;
          flex-shrink: 0;
          fill: none;
          stroke: currentColor;
          stroke-width: 2;
          stroke-linecap: round;
          stroke-linejoin: round;
        }
        .item span { opacity: 0; transition: opacity 140ms ease; }
        .rail:hover .item span,
        .rail.expanded .item span { opacity: 1; }
        .item:hover { background: #191d24; color: #f5f6f8; }
        .item.active {
          background: rgba(167, 139, 250, 0.18);
          color: #f5f6f8;
          font-weight: 600;
        }
        .item.active svg { color: #a78bfa; }
        .item.focused {
          background: #222731;
          color: #f5f6f8;
          border-color: #f5f6f8;
          box-shadow: 0 0 0 4px rgba(167, 139, 250, 0.45);
          transform: scale(1.02);
        }
        .status {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 16px;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.04);
          font-size: 13px;
          color: #a5aab4;
          white-space: nowrap;
        }
        .dot {
          width: 10px;
          height: 10px;
          border-radius: 999px;
          flex-shrink: 0;
          background: ${connected ? '#6c9eff' : '#707783'};
          box-shadow: ${connected ? '0 0 10px rgba(108, 158, 255, 0.7)' : 'none'};
        }
        .status-text { opacity: 0; transition: opacity 140ms ease; }
        .rail:hover .status-text,
        .rail.expanded .status-text { opacity: 1; }
      </style>
      <nav class="rail ${expandedClass}" aria-label="YT Music TV Navigation">
        <div>
          <div class="brand">
            <div class="brand-logo-wrap" id="yuno-ytm-official-logo"></div>
          </div>
          <div class="items">
            ${YTM_NAV_ITEMS.map((item, idx) => `
              <button
                type="button"
                class="item ${item.id === activeId ? 'active' : ''} ${ytmRailFocused && idx === ytmRailIndex ? 'focused' : ''}"
                data-idx="${idx}"
              >
                <svg viewBox="0 0 24 24">${item.icon}</svg>
                <span>${item.label}</span>
              </button>
            `).join('')}
          </div>
        </div>
      </nav>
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
    ytmNavShadow.querySelectorAll('.item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-idx'));
        activateYtmNavItem(YTM_NAV_ITEMS[idx]);
      });
    });
  }

  function handleYtmBrowseDpad(key) {
    if (ytmSearchOpen) {
      if (key === 'back') closeYtmSearchOverlay();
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
