import type { GamepadProfile } from './types.js';

export interface WebGameItem {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  iconUrl?: string;
  nativeGameId?: 'snake' | '2048' | 'tetris' | 'flappy' | 'dino';
  profile: GamepadProfile;
  accent: string;
}

export const WEB_GAMES: WebGameItem[] = [
  {
    id: '2048',
    title: '2048',
    subtitle: 'Slide & merge number tiles',
    url: 'https://play2048.co/',
    nativeGameId: '2048',
    profile: 'dpad',
    accent: 'from-amber-500/25 to-amber-500/5 border-amber-500/35',
  },
  {
    id: 'tetris',
    title: 'Tetris',
    subtitle: 'Classic falling block puzzle',
    url: 'https://chvin.github.io/react-tetris/',
    nativeGameId: 'tetris',
    profile: 'arcade',
    accent: 'from-sky-500/25 to-sky-500/5 border-sky-500/35',
  },
  {
    id: 'flappy',
    title: 'Flappy Neon',
    subtitle: 'Tap to fly through pipes',
    url: 'https://flappybird.io/',
    nativeGameId: 'flappy',
    profile: 'arcade',
    accent: 'from-violet-500/25 to-violet-500/5 border-violet-500/35',
  },
  {
    id: 'dino',
    title: 'Cyber Dino',
    subtitle: 'Jump & duck endless runner',
    url: 'https://chromedino.com/',
    nativeGameId: 'dino',
    profile: 'arcade',
    accent: 'from-emerald-500/25 to-emerald-500/5 border-emerald-500/35',
  },
  {
    id: 'pacman',
    title: 'Pac-Man',
    subtitle: 'Retro maze chomper classic',
    url: 'https://freepacman.org/',
    iconUrl: 'https://freepacman.org/images/pacman-game-icon-180.png',
    profile: 'dpad',
    accent: 'from-yellow-500/25 to-yellow-500/5 border-yellow-500/35',
  },
  {
    id: 'agar',
    title: 'Agar.io',
    subtitle: 'Multiplayer arena cells',
    url: 'https://agar.io/',
    iconUrl: 'https://agar.io/favicon-32x32.png',
    profile: 'trackpad',
    accent: 'from-rose-500/25 to-rose-500/5 border-rose-500/35',
  },
  {
    id: 'paper-io-2',
    title: 'Paper.io 2',
    subtitle: 'Capture territory arena',
    url: 'https://games.crazygames.com/en_US/paper-io-2/index.html',
    profile: 'dpad',
    accent: 'from-cyan-500/25 to-cyan-500/5 border-cyan-500/35',
  },
];

const TRACKPAD_KEYWORDS = [
  'slither',
  'agar',
  'diep',
  'paper-io',
  'paper.io',
  'hole.io',
  'osu',
  'clicker',
  'solitaire',
  'chess',
  'mahjong',
  'minesweeper',
  'skribbl',
  'geoguessr',
  'bloons',
  'aim',
];

const ARCADE_KEYWORDS = [
  'tetris',
  'jstris',
  'dino',
  'flappy',
  'mario',
  'sonic',
  'contra',
  'celeste',
  'doom',
  'krunker',
  'smash',
  'fight',
  'kombat',
  'shooter',
  'galaga',
  'asteroids',
  'geometry',
  'dash',
  'subway',
  'temple',
];

export function inferWebGameFromUrl(rawUrl: string): WebGameItem | null {
  const lower = rawUrl.trim().toLowerCase();
  return (
    WEB_GAMES.find((g) => {
      try {
        const targetHost = new URL(g.url).hostname.replace(/^www\./, '');
        const inputHost = new URL(rawUrl).hostname.replace(/^www\./, '');
        return inputHost === targetHost || lower.includes(g.id);
      } catch {
        return lower.includes(g.id);
      }
    }) ?? null
  );
}

export function inferGamepadProfileForUrl(rawUrl: string): GamepadProfile {
  const lower = rawUrl.trim().toLowerCase();
  const matched = inferWebGameFromUrl(rawUrl);
  if (matched) return matched.profile;
  if (TRACKPAD_KEYWORDS.some((kw) => lower.includes(kw))) return 'trackpad';
  if (ARCADE_KEYWORDS.some((kw) => lower.includes(kw))) return 'arcade';
  return 'dpad';
}
