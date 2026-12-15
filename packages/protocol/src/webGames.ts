import type { GamepadProfile } from './types.js';

export interface WebGameItem {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  profile: GamepadProfile;
  accent: string;
}

export const WEB_GAMES: WebGameItem[] = [
  {
    id: '2048',
    title: '2048',
    subtitle: 'Slide & merge number tiles',
    url: 'https://play2048.co/',
    profile: 'dpad',
    accent: 'from-amber-500/25 to-amber-500/5 border-amber-500/35',
  },
  {
    id: 'tetris',
    title: 'Tetris',
    subtitle: 'Classic falling block puzzle',
    url: 'https://chvin.github.io/react-tetris/',
    profile: 'arcade',
    accent: 'from-sky-500/25 to-sky-500/5 border-sky-500/35',
  },
  {
    id: 'hextris',
    title: 'Hextris',
    subtitle: 'Fast-paced hexagon arcade',
    url: 'https://hextris.io/',
    profile: 'dpad',
    accent: 'from-violet-500/25 to-violet-500/5 border-violet-500/35',
  },
  {
    id: 'dino',
    title: 'Dino Run',
    subtitle: 'Jump & duck endless runner',
    url: 'https://chromedino.com/',
    profile: 'arcade',
    accent: 'from-emerald-500/25 to-emerald-500/5 border-emerald-500/35',
  },
  {
    id: 'pacman',
    title: 'Pac-Man',
    subtitle: 'Retro maze chomper classic',
    url: 'https://freepacman.org/',
    profile: 'dpad',
    accent: 'from-yellow-500/25 to-yellow-500/5 border-yellow-500/35',
  },
  {
    id: 'slither',
    title: 'Slither.io',
    subtitle: 'Multiplayer arena snake',
    url: 'https://slither.io/',
    profile: 'trackpad',
    accent: 'from-rose-500/25 to-rose-500/5 border-rose-500/35',
  },
];
