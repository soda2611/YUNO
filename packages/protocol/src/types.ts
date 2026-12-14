import { z } from 'zod';

export const PlaybackStatusSchema = z.enum([
  'IDLE',
  'LOADING',
  'PLAYING',
  'PAUSED',
  'BUFFERING',
  'AD_BREAK',
  'ERROR',
  'SCREEN_DISCONNECTED',
]);
export type PlaybackStatus = z.infer<typeof PlaybackStatusSchema>;

export const TvDisplayModeSchema = z.enum(['IDLE', 'PLAYING', 'OVERLAY']);
export type TvDisplayMode = z.infer<typeof TvDisplayModeSchema>;

export const MediaSourceSchema = z.enum(['youtube', 'local']);
export type MediaSource = z.infer<typeof MediaSourceSchema>;

export const VideoTrackSchema = z.object({
  videoId: z.string().min(6).max(64),
  playlistId: z.string().min(2).max(128).optional(),
  source: MediaSourceSchema.optional(),
  mediaUrl: z.string().optional(),
  title: z.string().min(1),
  channelTitle: z.string().default('YouTube'),
  channelId: z.string().optional(),
  channelThumbnailUrl: z.string().optional(),
  thumbnailUrl: z.string(),
  durationSec: z.number().nonnegative().nullable(),
  isLive: z.boolean().optional(),
  embeddable: z.boolean().default(true),
});
export type VideoTrack = z.infer<typeof VideoTrackSchema>;

export const QueueItemSchema = z.object({
  queueItemId: z.string().min(1),
  track: VideoTrackSchema,
  addedByDeviceId: z.string().min(1),
  addedAtMs: z.number().int().nonnegative(),
});
export type QueueItem = z.infer<typeof QueueItemSchema>;

export const PlaybackErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  videoId: z.string().optional(),
});
export type PlaybackError = z.infer<typeof PlaybackErrorSchema>;

export const PlaybackStateSchema = z.object({
  status: PlaybackStatusSchema,
  currentItem: QueueItemSchema.nullable(),
  positionSec: z.number().nonnegative(),
  durationSec: z.number().nonnegative().nullable(),
  positionUpdatedAtMs: z.number().int().nonnegative(),
  volume: z.number().min(0).max(100),
  muted: z.boolean(),
  playbackRate: z.number().min(0.25).max(2).default(1),
  captionsEnabled: z.boolean().default(false),
  repeatMode: z.enum(['off', 'one']).default('off'),
  autoplayEnabled: z.boolean().default(true),
  aspectMode: z.enum(['contain', 'cover']).default('contain'),
  sleepTimerMode: z.enum(['off', 'duration', 'end_of_video']).default('off'),
  sleepTimerEndsAtMs: z.number().int().nonnegative().nullable().default(null),
  sponsorBlockEnabled: z.boolean().default(true),
  lastError: PlaybackErrorSchema.nullable(),
});
export type PlaybackState = z.infer<typeof PlaybackStateSchema>;

export const ConnectedDeviceSchema = z.object({
  deviceId: z.string(),
  name: z.string(),
  role: z.enum(['controller', 'guest']),
  connected: z.boolean(),
  lastSeenMs: z.number().int().nonnegative(),
});
export type ConnectedDevice = z.infer<typeof ConnectedDeviceSchema>;

export const PairingInfoSchema = z.object({
  code: z.string(),
  expiresAtMs: z.number().int().nonnegative(),
  lanUrl: z.string(),
  mdnsUrl: z.string().nullable(),
});
export type PairingInfo = z.infer<typeof PairingInfoSchema>;

export const GamepadProfileSchema = z.enum([
  'dpad',
  'platformer',
  'arcade',
  'racing',
  'trackpad',
]);
export type GamepadProfile = z.infer<typeof GamepadProfileSchema>;

export const SessionStateSchema = z.object({
  sessionId: z.string(),
  deviceName: z.string(),
  stateVersion: z.number().int().nonnegative(),
  serverTimeMs: z.number().int().nonnegative(),
  activeApp: z.string().default('home'),
  gamepadProfile: GamepadProfileSchema.default('dpad'),
  tvDisplayMode: TvDisplayModeSchema,
  screenConnected: z.boolean(),
  playback: PlaybackStateSchema,
  queue: z.array(QueueItemSchema),
  pairing: PairingInfoSchema,
  connectedDevices: z.array(ConnectedDeviceSchema),
});
export type SessionState = z.infer<typeof SessionStateSchema>;

export const OverlayReasonSchema = z.enum([
  'command',
  'volume',
  'connection',
  'error',
  'state',
]);
export type OverlayReason = z.infer<typeof OverlayReasonSchema>;

export const OverlayPayloadSchema = z.object({
  visible: z.boolean(),
  reason: OverlayReasonSchema,
  message: z.string().optional(),
  autoHideMs: z.number().int().nonnegative(),
});
export type OverlayPayload = z.infer<typeof OverlayPayloadSchema>;

export const ToastPayloadSchema = z.object({
  level: z.enum(['info', 'warn', 'error']),
  message: z.string(),
});
export type ToastPayload = z.infer<typeof ToastPayloadSchema>;

export const SubscribedChannelSchema = z.object({
  channelId: z.string().min(1),
  title: z.string().min(1),
  thumbnailUrl: z.string().optional(),
  followedAtMs: z.number().int().nonnegative(),
});
export type SubscribedChannel = z.infer<typeof SubscribedChannelSchema>;

export const LibrarySnapshotSchema = z.object({
  history: z.array(VideoTrackSchema),
  favorites: z.array(VideoTrackSchema),
  channels: z.array(SubscribedChannelSchema),
});
export type LibrarySnapshot = z.infer<typeof LibrarySnapshotSchema>;

export const PersistedSessionSeedSchema = z.object({
  currentItem: QueueItemSchema.nullable(),
  positionSec: z.number().nonnegative(),
  wasPlaying: z.boolean(),
  volume: z.number().min(0).max(100),
  muted: z.boolean(),
  playbackRate: z.number().min(0.25).max(2).optional(),
  captionsEnabled: z.boolean().optional(),
  repeatMode: z.enum(['off', 'one']).optional(),
  autoplayEnabled: z.boolean().optional(),
  aspectMode: z.enum(['contain', 'cover']).optional(),
  sponsorBlockEnabled: z.boolean().optional(),
  queue: z.array(QueueItemSchema),
  savedAtMs: z.number().int().nonnegative(),
});
export type PersistedSessionSeed = z.infer<typeof PersistedSessionSeedSchema>;

export const StoredPairedDeviceSchema = z.object({
  deviceId: z.string().min(1),
  deviceToken: z.string().min(1),
  name: z.string().min(1).max(60),
  role: z.enum(['controller', 'guest']).default('controller'),
  createdAtMs: z.number().int().nonnegative(),
  lastSeenMs: z.number().int().nonnegative(),
});
export type StoredPairedDevice = z.infer<typeof StoredPairedDeviceSchema>;
