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
  };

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
    if (target !== document && target !== window) {
      document.dispatchEvent(new KeyboardEvent(type, init));
    }
  }

  function handleGameInput(payload) {
    if (!payload) return;
    if (payload.kind === 'key') {
      const action = payload.action || 'tap';
      if (action === 'down') {
        dispatchKey('keydown', payload.key, payload.code);
      } else if (action === 'up') {
        dispatchKey('keyup', payload.key, payload.code);
      } else {
        dispatchKey('keydown', payload.key, payload.code);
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
      target.dispatchEvent(
        new MouseEvent('mousemove', {
          clientX: cursorX,
          clientY: cursorY,
          bubbles: true,
          cancelable: true,
        }),
      );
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
      target.dispatchEvent(new MouseEvent('mousedown', opts));
      target.dispatchEvent(new MouseEvent('mouseup', opts));
      target.dispatchEvent(new MouseEvent('click', opts));
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== 'yuno.directive' || !message.msg) return;
    const msg = message.msg;
    if (msg.type === 'screen.game_input') {
      handleGameInput(msg.payload);
    } else if (msg.type === 'screen.dpad' && msg.payload?.key) {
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
