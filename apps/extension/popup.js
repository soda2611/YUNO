const tvStatusEl = document.getElementById('tvStatus');
const pairCodeRowEl = document.getElementById('pairCodeRow');
const pairCodeEl = document.getElementById('pairCode');
const toggleBtn = document.getElementById('toggleBtn');
const autoAttachToggle = document.getElementById('autoAttachToggle');

let currentEnabled = false;

function refreshStatus() {
  chrome.runtime.sendMessage({ type: 'yuno.popup_status' }, (resp) => {
    if (chrome.runtime.lastError || !resp) return;
    currentEnabled = Boolean(resp.tvModeEnabled);
    autoAttachToggle.checked = resp.autoAttach !== false;

    const online = Boolean(resp.health);
    if (!online && !currentEnabled) {
      tvStatusEl.textContent = 'Offline';
      tvStatusEl.style.color = '#fb7185';
    } else if (currentEnabled) {
      tvStatusEl.textContent = 'Active';
      tvStatusEl.style.color = '#34d399';
    } else {
      tvStatusEl.textContent = 'Off';
      tvStatusEl.style.color = '#a1a1aa';
    }

    const code = resp.session?.pairing?.code;
    if (code) {
      pairCodeRowEl.style.display = 'flex';
      pairCodeEl.textContent = `${code.slice(0, 3)} ${code.slice(3)}`;
    } else {
      pairCodeRowEl.style.display = 'none';
    }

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
