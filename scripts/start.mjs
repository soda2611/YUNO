import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const REQUIRED_ARTIFACTS = [
  'packages/protocol/dist/index.js',
  'apps/core/dist/index.js',
  'apps/screen/dist/index.html',
  'apps/mobile/dist/index.html',
];

function hasDependencies() {
  return (
    fs.existsSync(path.join(rootDir, 'node_modules', 'express')) &&
    fs.existsSync(path.join(rootDir, 'node_modules', 'ws'))
  );
}

function isBuilt() {
  return REQUIRED_ARTIFACTS.every((rel) =>
    fs.existsSync(path.join(rootDir, rel)),
  );
}

function runNpm(args) {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(npmCmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function findBrowserExecutable() {
  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          ]
        : [
            'google-chrome',
            'chromium',
            'chromium-browser',
            'microsoft-edge',
          ];

  for (const bin of candidates) {
    if (path.isAbsolute(bin)) {
      if (fs.existsSync(bin)) return bin;
    } else {
      const probe = spawnSync('which', [bin], { stdio: 'ignore' });
      if (probe.status === 0) return bin;
    }
  }
  return null;
}

function launchTvBrowser() {
  const browser = findBrowserExecutable();
  if (!browser) {
    console.warn(
      '[YUNO] Could not auto-detect Chrome/Edge. Open https://www.youtube.com/ manually with apps/extension loaded.',
    );
    return;
  }

  const extDir = path.join(rootDir, 'apps', 'extension');
  const profileDir = path.join(rootDir, 'data', 'tv-browser-profile');
  fs.mkdirSync(profileDir, { recursive: true });

  const args = [
    `--user-data-dir=${profileDir}`,
    `--load-extension=${extDir}`,
    '--start-fullscreen',
    '--autoplay-policy=no-user-gesture-required',
    '--no-first-run',
    '--no-default-browser-check',
    'https://www.youtube.com/',
  ];

  const child = spawn(browser, args, {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  console.log(`[YUNO] Launched TV browser with extension: ${path.basename(browser)}`);
}

if (!hasDependencies()) {
  console.log('[YUNO] Dependencies missing — running npm install automatically...');
  runNpm(['install']);
}

if (!isBuilt()) {
  console.log('[YUNO] First run detected — building workspaces automatically...');
  runNpm(['run', 'build']);
}

if (!fs.existsSync(path.join(rootDir, 'data', 'com.hanova.yuno.json'))) {
  spawnSync(process.execPath, [path.join(__dirname, 'install-native-host.mjs')], {
    cwd: rootDir,
    stdio: 'ignore',
  });
}

const wantsTv = process.argv.includes('--tv');
const coreEntry = path.join(rootDir, 'apps', 'core', 'dist', 'index.js');
const core = spawn(process.execPath, [coreEntry], {
  cwd: rootDir,
  stdio: 'inherit',
});

if (wantsTv) {
  setTimeout(launchTvBrowser, 1200);
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    core.kill(sig);
  });
}

core.on('exit', (code) => {
  process.exit(code ?? 0);
});
