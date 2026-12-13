import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');

const HOST_NAME = 'com.hanova.yuno';
const EXTENSION_ID = 'ofimibkcohpekkdaalnjamoeefplcmli';

function install() {
  fs.mkdirSync(dataDir, { recursive: true });

  const nativeHostScript = path.join(__dirname, 'native-host.mjs');
  const nodeBin = process.execPath;

  let wrapperPath;
  if (process.platform === 'win32') {
    wrapperPath = path.join(dataDir, 'yuno-native-host.bat');
    fs.writeFileSync(
      wrapperPath,
      `@echo off\r\n"${nodeBin}" "${nativeHostScript}"\r\n`,
      'utf8',
    );
  } else {
    wrapperPath = path.join(dataDir, 'yuno-native-host.sh');
    fs.writeFileSync(
      wrapperPath,
      `#!/usr/bin/env sh\nexec "${nodeBin}" "${nativeHostScript}"\n`,
      'utf8',
    );
    fs.chmodSync(wrapperPath, 0o755);
  }

  const manifest = {
    name: HOST_NAME,
    description: 'YUNO Core Native Launcher (One-Click Start from Browser Extension)',
    path: wrapperPath,
    type: 'stdio',
    allowed_origins: [`chrome-extension://${EXTENSION_ID}/`],
  };

  const manifestPath = path.join(dataDir, `${HOST_NAME}.json`);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  if (process.platform === 'win32') {
    const regKeys = [
      `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${HOST_NAME}`,
      `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST_NAME}`,
    ];
    for (const key of regKeys) {
      spawnSync('reg', ['add', key, '/ve', '/t', 'REG_SZ', '/d', manifestPath, '/f'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    }
  } else {
    const home = os.homedir();
    const targetDirs =
      process.platform === 'darwin'
        ? [
            path.join(home, 'Library/Application Support/Google/Chrome/NativeMessagingHosts'),
            path.join(home, 'Library/Application Support/Microsoft Edge/NativeMessagingHosts'),
          ]
        : [
            path.join(home, '.config/google-chrome/NativeMessagingHosts'),
            path.join(home, '.config/chromium/NativeMessagingHosts'),
            path.join(home, '.config/microsoft-edge/NativeMessagingHosts'),
          ];

    for (const dir of targetDirs) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, `${HOST_NAME}.json`),
          JSON.stringify(manifest, null, 2),
          'utf8',
        );
      } catch {
        // ignore unwritable browser config dirs
      }
    }
  }

  console.log(`[YUNO] Native Messaging host registered (${HOST_NAME}).`);
}

try {
  install();
} catch (err) {
  console.warn('[YUNO] Native Messaging host registration skipped:', err?.message || err);
}
