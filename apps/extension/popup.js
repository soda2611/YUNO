const coreStatusEl = document.getElementById('coreStatus');
const tvStatusEl = document.getElementById('tvStatus');
const pairCodeEl = document.getElementById('pairCode');
const lanUrlEl = document.getElementById('lanUrl');
const toggleBtn = document.getElementById('toggleBtn');
const serverBtn = document.getElementById('serverBtn');
const errorMsgEl = document.getElementById('errorMsg');
const autoAttachToggle = document.getElementById('autoAttachToggle');

let currentEnabled = false;
let currentCoreOnline = false;
let busy = false;

function showError(msg) {
  if (!msg) {
    errorMsgEl.style.display = 'none';
    errorMsgEl.textContent = '';
    return;
  }
  errorMsgEl.style.display = 'block';
  errorMsgEl.textContent = msg;
}

function getOsInstallHint() {
  const ua = navigator.userAgent || '';
  if (/Windows/i.test(ua)) {
    return 'First-time setup needed: double-click windows\\install.bat once.';
  }
  if (/Macintosh|Mac OS/i.test(ua)) {
    return 'First-time setup needed: run "bash macos/install.command" once.';
  }
  return 'First-time setup needed: run "bash linux/install.sh" once.';
}

function refreshStatus() {
  chrome.runtime.sendMessage({ type: 'yuno.popup_status' }, (resp) => {
    if (chrome.runtime.lastError || !resp) return;
    currentEnabled = Boolean(resp.tvModeEnabled);
    currentCoreOnline = Boolean(resp.health);
    autoAttachToggle.checked = resp.autoAttach !== false;

    coreStatusEl.textContent = currentCoreOnline ? 'Online' : 'Offline';
    coreStatusEl.style.color = currentCoreOnline ? '#34d399' : '#fb7185';

    tvStatusEl.textContent = currentEnabled ? 'Active' : 'Off';
    tvStatusEl.style.color = currentEnabled ? '#ff2a4b' : '#a1a1aa';

    pairCodeEl.textContent = resp.session?.pairing?.code || '------';
    lanUrlEl.textContent =
      resp.session?.pairing?.lanUrl?.replace('http://', '') ||
      resp.health?.lanUrl?.replace('http://', '') ||
      '-';

    if (!busy) {
      toggleBtn.disabled = false;
      serverBtn.disabled = false;
      toggleBtn.textContent = currentEnabled
        ? 'Exit YUNO TV Mode'
        : currentCoreOnline
          ? 'Launch YUNO TV Mode'
          : 'Start Server & Launch TV';
      toggleBtn.className = currentEnabled ? 'btn-secondary' : 'btn-primary';

      serverBtn.textContent = currentCoreOnline
        ? 'Stop YUNO Server'
        : 'Start Server Only';
    }
  });
}

autoAttachToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage(
    { type: 'yuno.set_auto_attach', enabled: autoAttachToggle.checked },
    () => refreshStatus(),
  );
});

toggleBtn.addEventListener('click', () => {
  if (busy) return;
  showError('');
  const wasEnabled = currentEnabled;
  if (!wasEnabled && !currentCoreOnline) {
    busy = true;
    toggleBtn.disabled = true;
    serverBtn.disabled = true;
    toggleBtn.textContent = 'Preparing & Starting Server…';
  }
  const type = wasEnabled ? 'yuno.stop_tv' : 'yuno.start_tv';
  chrome.runtime.sendMessage({ type }, (resp) => {
    busy = false;
    if (resp && resp.ok === false) {
      const msg = resp.error || '';
      showError(
        /native messaging host not found|native host unavailable/i.test(msg)
          ? getOsInstallHint()
          : msg || 'Could not start YUNO Server.',
      );
      refreshStatus();
      return;
    }
    refreshStatus();
    if (!wasEnabled) {
      window.close();
    }
  });
});

serverBtn.addEventListener('click', () => {
  if (busy) return;
  showError('');
  busy = true;
  toggleBtn.disabled = true;
  serverBtn.disabled = true;
  const starting = !currentCoreOnline;
  serverBtn.textContent = starting ? 'Preparing & Starting…' : 'Stopping Server…';
  const type = starting ? 'yuno.start_core' : 'yuno.stop_core';
  chrome.runtime.sendMessage({ type }, (resp) => {
    busy = false;
    if (resp && resp.ok === false) {
      const msg = resp.error || '';
      showError(
        /native messaging host not found|native host unavailable/i.test(msg)
          ? getOsInstallHint()
          : msg || 'Native host unavailable.',
      );
    }
    refreshStatus();
  });
});

refreshStatus();
