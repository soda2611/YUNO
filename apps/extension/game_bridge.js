(() => {
  if (
    window.location.hostname === 'www.youtube.com' ||
    window.location.hostname === 'music.youtube.com' ||
    window.location.pathname.startsWith('/screen')
  ) {
    return;
  }

  let cursorX = Math.round(window.innerWidth / 2);
  let cursorY = Math.round(window.innerHeight / 2);
  let cursorEl = null;
  let cursorHideTimer = null;

  const KEY_CODE_MAP = {
    ArrowUp: 38,
    ArrowDown: 40,
    ArrowLeft: 37,
    ArrowRight: 39,
    Enter: 13,
    Escape: 27,
    Space: 32,
    ' ': 32,
    ShiftLeft: 16,
    Shift: 16,
    KeyZ: 90,
    z: 90,
    KeyX: 88,
    x: 88,
    KeyC: 67,
    c: 67,
    KeyW: 87,
    w: 87,
    KeyA: 65,
    a: 65,
    KeyS: 83,
    s: 83,
    KeyD: 68,
    d: 68,
    KeyP: 80,
    p: 80,
  };

  const CURATED_GAMES = [
    {
      match: 'play2048.co',
      title: '2048',
      css: `
        .heading .title { color: #fff !important; }
        .above-game, .game-explanation, footer, .sharing, .twitter-share-button, .fb-like,
        [class*="ad" i], [id*="ad" i], ins.adsbygoogle, iframe[src*="ads" i], iframe[src*="doubleclick" i] {
          display: none !important;
        }
        body { display: flex !important; align-items: center !important; justify-content: center !important; min-height: 100vh !important; }
        .container { margin: 0 auto !important; transform: scale(1.12); }
      `,
    },
    {
      match: 'chvin.github.io',
      title: 'Tetris',
      css: `
        .github-corner, footer, .guide { display: none !important; }
        body { display: flex !important; align-items: center !important; justify-content: center !important; min-height: 100vh !important; }
      `,
    },
    {
      match: 'chromedino.com',
      title: 'Dino Run',
      css: `
        header, nav, footer, .nav, .description, .content, .comments, .share,
        [class*="ad" i], [id*="ad" i], ins.adsbygoogle, iframe[src*="doubleclick" i] {
          display: none !important;
        }
        body { display: flex !important; align-items: center !important; justify-content: center !important; min-height: 100vh !important; }
        .runner-container, #main-frame-error, main { transform: scale(1.45); transform-origin: center center; }
      `,
    },
    {
      match: 'flappybird.io',
      title: 'Flappy Bird',
      css: `
        header, nav, footer, .ads, .social, .description,
        [class*="ad" i], [id*="ad" i], [class*="promo" i], [id*="promo" i],
        [class*="island" i], [class*="cross" i], ins.adsbygoogle {
          display: none !important;
        }
        body { display: flex !important; align-items: center !important; justify-content: center !important; min-height: 100vh !important; }
        canvas {
          max-height: 90vh !important;
          width: auto !important;
          border-radius: 20px !important;
          border: 1px solid rgba(255,255,255,0.14) !important;
          box-shadow: 0 32px 96px rgba(0,0,0,0.9) !important;
        }
      `,
    },
    {
      match: 'freepacman.org',
      title: 'Pac-Man',
      css: `
        header, nav, footer, .sidebar, .ads, .social, ins.adsbygoogle,
        .ad-container, .ad-banner, [id^="ad-"], [class^="ad-"] {
          display: none !important;
        }
        body { display: flex !important; align-items: center !important; justify-content: center !important; min-height: 100vh !important; }
        canvas { max-height: 90vh !important; width: auto !important; border-radius: 12px; }
      `,
    },
    {
      match: 'agar.io',
      title: 'Agar.io',
      css: `
        [class*="ad" i], [id*="ad" i], ins.adsbygoogle, iframe[src*="doubleclick" i],
        .agario-promo, .agario-side-container, .agario-party-panel, .tosBox,
        #leftPanel, #rightPanel, #mainui-ads, #mainui-promo, #mainui-offers,
        #adsBottom, #gplusLogin, #fbLogin, .btn-login, .social-login,
        [class*="privacy" i], [class*="cookie" i], footer, #footer {
          display: none !important;
        }
        #mainPanel, .agario-panel {
          background: rgba(20, 20, 24, 0.94) !important;
          color: #fff !important;
          border: 1px solid rgba(255,255,255,0.12) !important;
          border-radius: 20px !important;
          box-shadow: 0 24px 64px rgba(0,0,0,0.75) !important;
        }
        #mainPanel h2, #mainPanel label, #mainPanel span { color: #fff !important; }
        #nick {
          background: #0A0A0C !important;
          color: #fff !important;
          border: 1px solid rgba(255,255,255,0.18) !important;
          border-radius: 12px !important;
        }
        #play {
          background: #FF0033 !important;
          border-color: #FF0033 !important;
          border-radius: 12px !important;
          font-weight: 700 !important;
        }
      `,
    },
    {
      match: 'paper-io-2',
      title: 'Paper.io 2',
      css: `
        ins.adsbygoogle, iframe[src*="doubleclick" i],
        [id^="ad-" i], [class^="ad-" i], [class*="advertisement" i],
        [class*="social" i], [class*="promo" i], [class*="share" i],
        [class*="sidebar" i], [class*="navbar" i],
        [class*="comment" i], [class*="related" i],
        [class*="game-info" i], [class*="bottom-bar" i],
        [class*="gdpr" i], aside, footer, #footer {
          display: none !important;
        }
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          overflow: hidden !important;
          background: #090a0d !important;
        }
        #game-iframe,
        iframe[id*="game" i],
        iframe[src*="paper-io" i],
        iframe[allow*="fullscreen" i] {
          position: fixed !important;
          inset: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          max-width: 100vw !important;
          max-height: 100vh !important;
          border: none !important;
          z-index: 2147483000 !important;
          display: block !important;
        }
        canvas {
          margin: 0 !important;
          padding: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          display: block !important;
        }
      `,
    },
  ];

  const matchedGame = CURATED_GAMES.find((g) => window.location.href.includes(g.match));

  function injectCuratedTvSkin() {
    if (!matchedGame) return;
    if (!document.getElementById('yuno-game-tv-css')) {
      const style = document.createElement('style');
      style.id = 'yuno-game-tv-css';
      style.textContent = `
        html, body {
          background: radial-gradient(circle at 50% 45%, rgba(255, 0, 51, 0.1) 0%, #0A0A0C 68%) !important;
          overflow: hidden !important;
          margin: 0 !important;
        }
        [class*="cookie" i], [id*="cookie" i], [class*="consent" i], [id*="consent" i],
        [class*="banner" i][class*="ad" i], ins.adsbygoogle {
          display: none !important;
        }
        ${matchedGame.css}
      `;
      (document.head || document.documentElement).appendChild(style);
    }

    if (!document.getElementById('yuno-game-hud')) {
      const hud = document.createElement('div');
      hud.id = 'yuno-game-hud';
      hud.style.cssText =
        'position:fixed;bottom:18px;left:18px;z-index:2147483646;display:flex;align-items:center;gap:10px;' +
        'padding:8px 14px;border-radius:9999px;background:rgba(14,14,18,0.86);backdrop-filter:blur(12px);' +
        'border:1px solid rgba(255,255,255,0.12);color:#fff;font:600 12px/1.2 Inter,system-ui,sans-serif;' +
        'box-shadow:0 12px 32px rgba(0,0,0,0.6);transition:opacity 400ms ease;pointer-events:none;';
      hud.innerHTML =
        `<span style="width:7px;height:7px;border-radius:9999px;background:#FF0033;display:inline-block"></span>` +
        `<span>${matchedGame.title}</span>` +
        `<span style="font-weight:500;font-size:11px;color:#a1a1aa">Gamepad Active · Home to exit</span>`;
      (document.body || document.documentElement).appendChild(hud);
      setTimeout(() => {
        hud.style.opacity = '0.28';
      }, 4500);
    }
  }

  if (matchedGame) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', injectCuratedTvSkin, { once: true });
    } else {
      function autoSkipCrazyGamesOfflinePrompt() {
    if (!window.location.href.includes('paper-io-2')) return;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      const btns = Array.from(document.querySelectorAll('button, a, [role="button"]'));
      for (const btn of btns) {
        const txt = btn.textContent?.trim() || '';
        if (/play offline|chơi ngoại tuyến|offline|continue anyway/i.test(txt)) {
          const r = btn.getBoundingClientRect();
          if (r.width > 20 && r.height > 15) {
            btn.click();
            clearInterval(timer);
            return;
          }
        }
      }
      if (attempts >= 30) clearInterval(timer);
    }, 500);
  }

  injectCuratedTvSkin();
  autoSkipCrazyGamesOfflinePrompt();
    }
    setTimeout(() => {
      const acceptBtn = Array.from(
        document.querySelectorAll('button, [role="button"], a'),
      ).find((el) =>
        /^(accept|accept all|agree|got it|ok|i agree)$/i.test(
          (el.textContent || '').replace(/\s+/g, ' ').trim(),
        ),
      );
      if (acceptBtn) acceptBtn.click();
      const canvas = document.querySelector('canvas');
      if (canvas) {
        try {
          canvas.focus({ preventScroll: true });
        } catch {
          // ignore
        }
      }
    }, 900);
  }

  function ensureCursor() {
    if (cursorEl) return cursorEl;
    const el = document.createElement('div');
    el.id = 'yuno-game-cursor';
    el.style.cssText =
      'position:fixed;left:0;top:0;width:16px;height:16px;border-radius:9999px;' +
      'background:rgba(255,0,51,0.9);border:2px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,0.6);' +
      'pointer-events:none;z-index:2147483647;transform:translate(-50%,-50%);' +
      'transition:opacity 180ms ease;opacity:0;';
    document.documentElement.appendChild(el);
    cursorEl = el;
    return el;
  }

  function showCursorAt(x, y) {
    if (window.top !== window) return;
    const el = ensureCursor();
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.opacity = '1';
    if (cursorHideTimer) clearTimeout(cursorHideTimer);
    cursorHideTimer = setTimeout(() => {
      if (cursorEl) cursorEl.style.opacity = '0';
    }, 3000);
  }

  function getGameTarget() {
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement) {
      return active;
    }
    const canvas = document.querySelector('canvas');
    if (canvas) {
      if (!canvas.hasAttribute('tabindex')) {
        canvas.setAttribute('tabindex', '0');
      }
      try {
        canvas.focus({ preventScroll: true });
      } catch {
        // ignore
      }
      return canvas;
    }
    return document.body || document.documentElement;
  }

  function dispatchKey(type, rawKey, rawCode) {
    const key = rawKey === 'Space' ? ' ' : rawKey || 'Enter';
    const code = rawCode || (rawKey === ' ' ? 'Space' : rawKey || 'Enter');
    const keyCode = KEY_CODE_MAP[code] || KEY_CODE_MAP[key] || 0;
    const target = getGameTarget();

    const init = {
      key,
      code,
      keyCode,
      which: keyCode,
      bubbles: true,
      cancelable: true,
      composed: true,
    };
    const ev = new KeyboardEvent(type, init);
    try {
      Object.defineProperty(ev, 'keyCode', { get: () => keyCode });
      Object.defineProperty(ev, 'which', { get: () => keyCode });
    } catch {
      // ignore
    }
    target.dispatchEvent(ev);
  }

  function clickElementClean(el) {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.width > 0 ? rect.left + rect.width / 2 : cursorX;
    const cy = rect.height > 0 ? rect.top + rect.height / 2 : cursorY;
    if (typeof el.focus === 'function') {
      try {
        el.focus({ preventScroll: true });
      } catch {
        // ignore
      }
    }
    const opts = {
      clientX: cx,
      clientY: cy,
      button: 0,
      bubbles: true,
      cancelable: true,
    };
    try {
      el.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.dispatchEvent(new MouseEvent('click', opts));
    } catch {
      // ignore
    }
    if (typeof el.click === 'function') {
      try {
        el.click();
      } catch {
        // ignore
      }
    }
  }

  function performSmartAction() {
    const pacmanStart = document.getElementById('game-start');
    if (pacmanStart && pacmanStart.getBoundingClientRect().width > 0) {
      clickElementClean(pacmanStart);
      return;
    }
    const startPattern =
      /^(play|play now|start|start game|new game|try again|play again|restart|continue|ok|got it|accept|accept all|agree|chơi|bắt đầu|chơi lại|tiếp tục)$/i;
    const candidates = Array.from(
      document.querySelectorAll(
        'button, [role="button"], a, input[type="button"], input[type="submit"], .btn, .play-btn, .restart-button, .retry-button, [class*="play" i], [class*="start" i], [id*="play" i], [id*="start" i]',
      ),
    );
    for (const el of candidates) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 12 || rect.height < 12) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        continue;
      }
      const label = (
        el.innerText ||
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.getAttribute('value') ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (label && startPattern.test(label)) {
        clickElementClean(el);
        return;
      }
    }

    const canvas = document.querySelector('canvas');
    if (canvas) {
      clickElementClean(canvas);
      return;
    }

    const target = getGameTarget();
    clickElementClean(target);
  }

  function handleGameInput(payload) {
    if (!payload) return;
    if (payload.kind === 'smart_action') {
      performSmartAction();
      return;
    }

    if (payload.kind === 'key') {
      const action = payload.action || 'tap';
      if (action === 'down') {
        dispatchKey('keydown', payload.key, payload.code);
        if (
          window.location.hostname.includes('freepacman') &&
          (payload.code === 'Space' || payload.key === ' ' || payload.key === 'Enter')
        ) {
          const pacmanStart = document.getElementById('game-start');
          if (pacmanStart && pacmanStart.getBoundingClientRect().width > 0) {
            clickElementClean(pacmanStart);
            return;
          }
        }
        if (
          window.location.hostname.includes('flappybird') &&
          (payload.code === 'Space' || payload.key === ' ' || payload.key === 'Enter')
        ) {
          const canvas = document.querySelector('canvas');
          if (canvas) clickElementClean(canvas);
        }
        if (
          window.location.href.includes('paper-io-2') &&
          (payload.code === 'Space' || payload.key === ' ' || payload.key === 'Enter')
        ) {
          performSmartAction();
          return;
        }
      } else if (action === 'up') {
        dispatchKey('keyup', payload.key, payload.code);
      } else {
        dispatchKey('keydown', payload.key, payload.code);
        if (
          window.location.hostname.includes('freepacman') &&
          (payload.code === 'Space' || payload.key === ' ' || payload.key === 'Enter')
        ) {
          const pacmanStart = document.getElementById('game-start');
          if (pacmanStart && pacmanStart.getBoundingClientRect().width > 0) {
            clickElementClean(pacmanStart);
            return;
          }
        }
        if (
          window.location.hostname.includes('flappybird') &&
          (payload.code === 'Space' || payload.key === ' ' || payload.key === 'Enter')
        ) {
          const canvas = document.querySelector('canvas');
          if (canvas) clickElementClean(canvas);
        }
        if (
          window.location.href.includes('paper-io-2') &&
          (payload.code === 'Space' || payload.key === ' ' || payload.key === 'Enter')
        ) {
          performSmartAction();
          return;
        }
        setTimeout(() => dispatchKey('keyup', payload.key, payload.code), 60);
      }
      return;
    }

    if (payload.kind === 'pointer_move') {
      const dx = Number(payload.dx || 0);
      const dy = Number(payload.dy || 0);
      cursorX = Math.max(0, Math.min(window.innerWidth, cursorX + dx));
      cursorY = Math.max(0, Math.min(window.innerHeight, cursorY + dy));
      showCursorAt(cursorX, cursorY);
      const target = document.elementFromPoint(cursorX, cursorY) || getGameTarget();
      const moveOpts = {
        clientX: cursorX,
        clientY: cursorY,
        bubbles: true,
        cancelable: true,
      };
      try {
        target.dispatchEvent(
          new PointerEvent('pointermove', { ...moveOpts, pointerId: 1, pointerType: 'mouse' }),
        );
      } catch {
        // ignore
      }
      target.dispatchEvent(new MouseEvent('mousemove', moveOpts));
      if (target !== window) {
        window.dispatchEvent(new MouseEvent('mousemove', moveOpts));
      }
      return;
    }

    if (payload.kind === 'pointer_click') {
      showCursorAt(cursorX, cursorY);
      const target = document.elementFromPoint(cursorX, cursorY) || getGameTarget();
      if (typeof target.focus === 'function') {
        try {
          target.focus({ preventScroll: true });
        } catch {
          // ignore
        }
      }
      const btn = payload.button === 'right' ? 2 : 0;
      const opts = {
        clientX: cursorX,
        clientY: cursorY,
        button: btn,
        bubbles: true,
        cancelable: true,
      };
      try {
        target.dispatchEvent(
          new PointerEvent('pointerdown', { ...opts, pointerId: 1, pointerType: 'mouse' }),
        );
      } catch {
        // ignore
      }
      target.dispatchEvent(new MouseEvent('mousedown', opts));
      try {
        target.dispatchEvent(
          new PointerEvent('pointerup', { ...opts, pointerId: 1, pointerType: 'mouse' }),
        );
      } catch {
        // ignore
      }
      target.dispatchEvent(new MouseEvent('mouseup', opts));
      target.dispatchEvent(new MouseEvent('click', opts));
    }
  }

  function deactivateGameBridge() {
    document.getElementById('yuno-game-tv-css')?.remove();
    document.getElementById('yuno-game-hud')?.remove();
    document.getElementById('yuno-game-cursor')?.remove();
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (!message) return;
    if (message.type === 'yuno.deactivate') {
      deactivateGameBridge();
      return;
    }
    if (message.type !== 'yuno.directive' || !message.msg) return;
    const msg = message.msg;
    if (msg.type === 'screen.game_input') {
      handleGameInput(msg.payload);
    } else if (msg.type === 'screen.dpad' && msg.payload?.key) {
      if (msg.payload.key === 'enter' && matchedGame) {
        performSmartAction();
        return;
      }
      const map = {
        up: ['ArrowUp', 'ArrowUp'],
        down: ['ArrowDown', 'ArrowDown'],
        left: ['ArrowLeft', 'ArrowLeft'],
        right: ['ArrowRight', 'ArrowRight'],
        enter: ['Enter', 'Enter'],
        back: ['Escape', 'Escape'],
      };
      const pair = map[msg.payload.key];
      if (pair) {
        handleGameInput({ kind: 'key', action: 'tap', key: pair[0], code: pair[1] });
      }
    }
  });
})();
