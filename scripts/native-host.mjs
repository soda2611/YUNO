import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');
const pidFile = path.join(dataDir, 'yuno-core.pid');
const logFile = path.join(dataDir, 'yuno-core.log');

function readNativeMessage() {
  return new Promise((resolve) => {
    const chunks = [];
    let expectedLen = null;

    const tryParse = () => {
      const buf = Buffer.concat(chunks);
      if (expectedLen === null && buf.length >= 4) {
        expectedLen = buf.readUInt32LE(0);
      }
      if (expectedLen !== null && buf.length >= 4 + expectedLen) {
        const jsonBuf = buf.subarray(4, 4 + expectedLen);
        try {
          resolve(JSON.parse(jsonBuf.toString('utf8')));
        } catch {
          resolve({});
        }
        return true;
      }
      return false;
    };

    process.stdin.on('data', (chunk) => {
      chunks.push(chunk);
      if (tryParse()) {
        process.stdin.pause();
      }
    });
    process.stdin.on('end', () => {
      if (!tryParse()) resolve({});
    });
  });
}

function sendNativeMessage(obj) {
  const json = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  process.stdout.write(Buffer.concat([header, json]));
}

async function isCoreHealthy() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 900);
  try {
    const res = await fetch('http://127.0.0.1:7420/api/health', {
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function startCore() {
  if (await isCoreHealthy()) {
    return { ok: true, status: 'already_running' };
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const outFd = fs.openSync(logFile, 'a');
  const startScript = path.join(__dirname, 'start.mjs');

  const child = spawn(process.execPath, [startScript], {
    cwd: rootDir,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', outFd, outFd],
  });
  child.unref();

  if (child.pid) {
    fs.writeFileSync(pidFile, String(child.pid), 'utf8');
  }

  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await isCoreHealthy()) {
      return { ok: true, status: 'started', pid: child.pid ?? null };
    }
    await new Promise((r) => setTimeout(r, 350));
  }

  return {
    ok: false,
    error: 'YUNO Core did not become healthy in time. Check data/yuno-core.log.',
  };
}

async function stopCore() {
  if (fs.existsSync(pidFile)) {
    const raw = fs.readFileSync(pidFile, 'utf8').trim();
    const pid = Number(raw);
    if (Number.isInteger(pid) && pid > 0) {
      try {
        if (process.platform === 'win32') {
          spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore',
          });
        } else {
          process.kill(pid, 'SIGTERM');
        }
      } catch {
        // already stopped
      }
    }
    try {
      fs.unlinkSync(pidFile);
    } catch {
      // ignore
    }
  }
  return { ok: true, status: 'stopped' };
}

const msg = await readNativeMessage();
const action = msg?.action || 'start';

if (action === 'start') {
  sendNativeMessage(await startCore());
} else if (action === 'stop') {
  sendNativeMessage(await stopCore());
} else if (action === 'status') {
  sendNativeMessage({ ok: true, running: await isCoreHealthy() });
} else {
  sendNativeMessage({ ok: false, error: `Unknown action: ${action}` });
}
