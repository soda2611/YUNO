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

    coreStatusEl.textContent = resp.health ? 'Online' : 'Offline';
    coreStatusEl.style.color = resp.health ? '#34d399' : '#fb7185';

    tvStatusEl.textContent = currentEnabled ? 'Active' : 'Off';
    tvStatusEl.style.color = currentEnabled ? '#ff2a4b' : '#a1a1aa';

    pairCodeEl.textContent = resp.session?.pairing?.code || '------';
    lanUrlEl.textContent =
      resp.session?.pairing?.lanUrl?.replace('http://', '') ||
      resp.health?.lanUrl?.replace('http://', '') ||
      '-';

    toggleBtn.textContent = currentEnabled
      ? 'Exit YUNO TV Mode'
      : 'Launch YUNO TV Mode';
    toggleBtn.className = currentEnabled ? 'btn-secondary' : 'btn-primary';
    toggleBtn.disabled = !resp.health && !currentEnabled;
  });
}

autoAttachToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage(
    { type: 'yuno.set_auto_attach', enabled: autoAttachToggle.checked },
    () => refreshStatus(),
  );
});

toggleBtn.addEventListener('click', () => {
  const type = currentEnabled ? 'yuno.stop_tv' : 'yuno.start_tv';
  chrome.runtime.sendMessage({ type }, () => {
    refreshStatus();
    if (!currentEnabled) {
      window.close();
    }
  });
});

refreshStatus();
