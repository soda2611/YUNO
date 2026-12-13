import http from 'node:http';
import { detectLanIp, loadConfig } from './config.js';
import { createHttpApp } from './http/server.js';
import { LocalMediaLibrary } from './media/localMedia.js';
import { PairingService } from './pairing/pairingService.js';
import { LibraryStore } from './state/libraryStore.js';
import { PlaybackEngine } from './state/playbackMachine.js';
import { SessionStore } from './state/sessionStore.js';
import { SleepInhibitor } from './system/inhibitor.js';
import { MdnsAdvertiser } from './system/mdns.js';
import { WsHub } from './ws/hub.js';
import { YouTubeClient } from './youtube/client.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new SessionStore(config.dataDir);
  const library = new LibraryStore(config.dataDir);
  const localMedia = new LocalMediaLibrary(config.mediaDir);
  const [persisted] = await Promise.all([store.load(), library.load()]);

  const mdns = new MdnsAdvertiser();
  const mdnsUrl = mdns.start(config.port, config.deviceName);
  const lanIp = detectLanIp();
  const lanUrl = `http://${lanIp}:${config.port}`;

  const pairing = new PairingService({
    lanUrl,
    mdnsUrl,
    initialDevices: persisted?.pairedDevices,
  });

  const engine = new PlaybackEngine({
    sessionId: persisted?.sessionId,
    deviceName: config.deviceName,
    pairing: pairing.getPairingInfo(),
    seed: persisted?.session,
    connectedDevices: pairing.getConnectedDevicesList(),
  });

  const youtube = new YouTubeClient(config.youtubeApiKey);
  const inhibitor = new SleepInhibitor();
  const hub = new WsHub({ engine, pairing, store, inhibitor, library });

  const app = createHttpApp({
    config,
    engine,
    pairing,
    youtube,
    library,
    localMedia,
    onPaired: () => {
      hub.broadcastState();
      void hub.persistNow();
    },
    onEffects: (effects) => {
      hub.applyExternalEffects(effects);
    },
  });

  const server = http.createServer(app);
  hub.attach(server);

  // Periodically check if LAN IP changed (e.g., DHCP lease renewal)
  const ipRefreshTimer = setInterval(() => {
    const nextIp = detectLanIp();
    const nextUrl = `http://${nextIp}:${config.port}`;
    if (nextUrl !== pairing.getPairingInfo().lanUrl) {
      pairing.updateLanUrl(nextUrl);
      engine.updatePairing(pairing.getPairingInfo());
      hub.broadcastState();
    }
  }, 30_000);

  await new Promise<void>((resolve) => {
    server.listen(config.port, '0.0.0.0', () => resolve());
  });

  const pairInfo = pairing.getPairingInfo();
  console.log('');
  console.log('  YUNO Core — Entertainment, in sync.');
  console.log(`  TV Screen : http://127.0.0.1:${config.port}/screen/`);
  console.log(`  Mobile LAN: ${pairInfo.lanUrl}`);
  if (pairInfo.mdnsUrl) {
    console.log(`  mDNS URL  : ${pairInfo.mdnsUrl}`);
  }
  console.log(`  Pair Code : ${pairInfo.code}`);
  console.log(
    `  Search API: ${youtube.isSearchEnabled() ? `Enabled (search-only · YouTube Data API v3 · ${config.regionCode})` : 'Guest Mode (set YOUTUBE_API_KEY in .env for keyword search; Guest Home, Live & Channels active)'}`,
  );
  console.log(`  Local Media: ${localMedia.getMediaDir()}`);
  console.log('');

  const shutdown = async () => {
    clearInterval(ipRefreshTimer);
    mdns.stop();
    inhibitor.release();
    await hub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('[YUNO Core] Fatal startup error:', err);
  process.exit(1);
});
