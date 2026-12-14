(() => {
  let tvStyleEl = null;

  function applyTvCustomCss() {
    if (tvStyleEl) return;
    tvStyleEl = document.createElement('style');
    tvStyleEl.id = 'yuno-web-adapter-css';
    tvStyleEl.textContent = `
      html.yuno-web-tv::-webkit-scrollbar { display: none !important; }
      html.yuno-web-tv { scrollbar-width: none !important; }
      html.yuno-web-tv ytmusic-nav-bar { background: rgba(10, 10, 12, 0.92) !important; }
    `;
    document.documentElement.appendChild(tvStyleEl);
    document.documentElement.classList.add('yuno-web-tv');
  }

  function findMediaElement() {
    return document.querySelector('video, audio');
  }

  function dispatchKey(keyName, codeName, keyCode) {
    const target = document.activeElement || document.body;
    const init = {
      key: keyName,
      code: codeName,
      keyCode,
      which: keyCode,
      bubbles: true,
      cancelable: true,
    };
    target.dispatchEvent(new KeyboardEvent('keydown', init));
    target.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  function handleDpad(key) {
    switch (key) {
      case 'up':
        window.scrollBy({ top: -220, behavior: 'smooth' });
        dispatchKey('ArrowUp', 'ArrowUp', 38);
        break;
      case 'down':
        window.scrollBy({ top: 220, behavior: 'smooth' });
        dispatchKey('ArrowDown', 'ArrowDown', 40);
        break;
      case 'left':
        dispatchKey('ArrowLeft', 'ArrowLeft', 37);
        break;
      case 'right':
        dispatchKey('ArrowRight', 'ArrowRight', 39);
        break;
      case 'enter': {
        const el = document.activeElement;
        if (el && el !== document.body && typeof el.click === 'function') {
          el.click();
        } else {
          dispatchKey('Enter', 'Enter', 13);
        }
        break;
      }
      case 'back':
        window.history.back();
        break;
    }
  }

  applyTvCustomCss();

  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== 'yuno.directive' || !message.msg) return;
    const msg = message.msg;
    const media = findMediaElement();
    switch (msg.type) {
      case 'screen.dpad':
        handleDpad(msg.payload?.key);
        break;
      case 'screen.play':
        if (media) void media.play().catch(() => {});
        break;
      case 'screen.pause':
        media?.pause();
        break;
      case 'screen.set_volume':
        if (media && msg.payload) {
          media.volume = Math.max(0, Math.min(1, msg.payload.volume / 100));
          media.muted = Boolean(msg.payload.muted);
        }
        break;
    }
  });
})();
