(() => {
  const syncRoomToExtension = () => {
    try {
      const params = new URLSearchParams(window.location.search);
      const paramRoom = params.get('roomId')?.trim();
      const tabRoom = window.sessionStorage.getItem('yuno_screen_tab_room_id')?.trim();
      const roomId = paramRoom || tabRoom;
      if (roomId) {
        chrome.runtime.sendMessage({
          type: 'yuno.sync_screen_room',
          roomId,
        });
      }
    } catch {
      // ignore
    }
  };

  const pullExtensionState = () => {
    try {
      chrome.runtime.sendMessage({ type: 'yuno.content_hello' }, (resp) => {
        if (chrome.runtime.lastError || !resp) return;
        if (resp.active && resp.session) {
          window.postMessage(
            {
              channel: 'yuno-ext-to-screen',
              msg: {
                type: 'screen.state_sync',
                payload: { state: resp.session },
              },
            },
            window.location.origin,
          );
        }
      });
    } catch {
      // ignore
    }
  };

  syncRoomToExtension();
  pullExtensionState();
  window.setTimeout(pullExtensionState, 800);

  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== 'yuno.directive' || !message.msg) return;
    window.postMessage(
      { channel: 'yuno-ext-to-screen', msg: message.msg },
      window.location.origin,
    );
  });

  window.addEventListener('message', (ev) => {
    if (ev.origin !== window.location.origin) return;
    if (ev.data?.channel === 'yuno-screen-to-ext-hello') {
      pullExtensionState();
    } else if (ev.data?.channel === 'yuno-screen-to-ext-rotate') {
      chrome.runtime.sendMessage(
        { type: 'yuno.refresh_pairing', rotate: Boolean(ev.data.rotate) },
        (resp) => {
          if (chrome.runtime.lastError || !resp?.state) return;
          window.postMessage(
            {
              channel: 'yuno-ext-to-screen',
              msg: {
                type: 'screen.state_sync',
                payload: { state: resp.state },
              },
            },
            window.location.origin,
          );
        },
      );
    } else if (ev.data?.channel === 'yuno-screen-to-ext' && ev.data?.type) {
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
