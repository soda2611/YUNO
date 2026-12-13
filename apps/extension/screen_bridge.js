(() => {
  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== 'yuno.directive' || !message.msg) return;
    window.postMessage(
      { channel: 'yuno-ext-to-screen', msg: message.msg },
      window.location.origin,
    );
  });

  window.addEventListener('message', (ev) => {
    if (ev.origin !== window.location.origin) return;
    if (ev.data?.channel === 'yuno-screen-to-ext' && ev.data?.type) {
      chrome.runtime.sendMessage({
        type: 'yuno.player_event',
        eventType: ev.data.type,
        payload: ev.data.payload,
      });
    }
  });
})();
