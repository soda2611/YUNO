(() => {
  const syncRoomToExtension = () => {
    try {
      const host = window.location.hostname;
      const isLocal = host === '127.0.0.1' || host === 'localhost' || host === '::1';
      const roomId = isLocal
        ? 'default'
        : window.localStorage.getItem('yuno_screen_room_id');
      if (roomId && roomId.trim()) {
        chrome.runtime.sendMessage({
          type: 'yuno.sync_screen_room',
          roomId: roomId.trim(),
        });
      }
    } catch {
      // ignore
    }
  };

  syncRoomToExtension();
  window.setTimeout(syncRoomToExtension, 1000);
  window.addEventListener('storage', (e) => {
    if (e.key === 'yuno_screen_room_id') {
      syncRoomToExtension();
    }
  });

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
    } else if (ev.data?.channel === 'yuno-screen-to-ext-cmd' && ev.data?.commandType) {
      chrome.runtime.sendMessage({
        type: 'yuno.tv_command',
        commandType: ev.data.commandType,
        payload: ev.data.payload || {},
      });
    }
  });
})();
