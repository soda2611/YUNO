const coreStatusEl = document.getElementById('coreStatus');
const tvStatusEl = document.getElementById('tvStatus');
const pairCodeEl = document.getElementById('pairCode');
const lanUrlEl = document.getElementById('lanUrl');
const toggleBtn = document.getElementById('toggleBtn');
const autoAttachToggle = document.getElementById('autoAttachToggle');

let currentEnabled = false;

function refreshStatus() {
  chrome.runtime.sendMessage({ type: 'yuno.popup_status' }, (resp) => {
    if (chrome.runtime.lastError || !resp) return;
    currentEnabled = Boolean(resp.tvModeEnabled);
    autoAttachToggle.checked = resp.autoAttach !== false;

    const online = Boolean(resp.health);
    coreStatusEl.textContent = online ? 'Online' : 'Offline';
    coreStatusEl.style.color = online ? '#34d399' : '#fb7185';

    tvStatusEl.textContent = currentEnabled ? 'Active' : 'Off';
    tvStatusEl.style.color = currentEnabled ? '#ff2a4b' : '#a1a1aa';

    pairCodeEl.textContent = resp.session?.pairing?.code || '------';
    lanUrlEl.textContent =
      resp.session?.pairing?.lanUrl?.replace(/^https?:\/\//, '') ||
      resp.health?.lanUrl?.replace(/^https?:\/\//, '') ||
      '-';

    toggleBtn.disabled = !online && !currentEnabled;
    toggleBtn.textContent = currentEnabled ? 'Exit TV Mode' : 'Launch TV Mode';
    toggleBtn.className = currentEnabled ? 'btn-secondary' : 'btn-primary';
  });
}

autoAttachToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage(
    { type: 'yuno.set_auto_attach', enabled: autoAttachToggle.checked },
    () => refreshStatus(),
  );
});

toggleBtn.addEventListener('click', () => {
  const wasEnabled = currentEnabled;
  const type = wasEnabled ? 'yuno.stop_tv' : 'yuno.start_tv';
  chrome.runtime.sendMessage({ type }, () => {
    refreshStatus();
    if (!wasEnabled) {
      window.close();
    }
  });
});

refreshStatus();
