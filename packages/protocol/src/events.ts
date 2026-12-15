import { z } from 'zod';
import {
  LibrarySnapshotSchema,
  OverlayPayloadSchema,
  SessionStateSchema,
  ToastPayloadSchema,
} from './types.js';

export const EventEnvelopeBase = z.object({
  v: z.literal(1),
  messageId: z.string().min(1),
  sessionId: z.string(),
  timestampMs: z.number().int().nonnegative(),
});

export const CoreToMobileMessageSchema = z.discriminatedUnion('type', [
  EventEnvelopeBase.extend({
    type: z.literal('cmd.ack'),
    payload: z.object({
      commandId: z.string(),
      ok: z.boolean(),
      stateVersion: z.number().int().nonnegative(),
      error: z
        .object({
          code: z.string(),
          message: z.string(),
        })
        .optional(),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('session.snapshot'),
    payload: z.object({
      state: SessionStateSchema,
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('session.toast'),
    payload: ToastPayloadSchema,
  }),
  EventEnvelopeBase.extend({
    type: z.literal('library.updated'),
    payload: z.object({
      library: LibrarySnapshotSchema,
    }),
  }),
]);
export type CoreToMobileMessage = z.infer<typeof CoreToMobileMessageSchema>;

export const CoreToScreenMessageSchema = z.discriminatedUnion('type', [
  EventEnvelopeBase.extend({
    type: z.literal('screen.load'),
    payload: z.object({
      queueItemId: z.string(),
      videoId: z.string(),
      playlistId: z.string().optional(),
      source: z.enum(['youtube', 'local']).optional(),
      mediaUrl: z.string().optional(),
      startSec: z.number().nonnegative(),
      autoplay: z.boolean(),
      volume: z.number().min(0).max(100),
      muted: z.boolean(),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.play'),
    payload: z.object({}),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.pause'),
    payload: z.object({}),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.seek'),
    payload: z.object({
      positionSec: z.number().nonnegative(),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.set_volume'),
    payload: z.object({
      volume: z.number().min(0).max(100),
      muted: z.boolean(),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.stop'),
    payload: z.object({}),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.overlay'),
    payload: OverlayPayloadSchema,
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.state_sync'),
    payload: z.object({
      state: SessionStateSchema,
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.set_playback_rate'),
    payload: z.object({
      rate: z.number().min(0.25).max(2),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.set_captions'),
    payload: z.object({
      enabled: z.boolean(),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.set_aspect_mode'),
    payload: z.object({
      mode: z.enum(['contain', 'cover']),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.seek_live'),
    payload: z.object({}),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.next'),
    payload: z.object({}),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.previous'),
    payload: z.object({}),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.set_autoplay'),
    payload: z.object({
      enabled: z.boolean(),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.set_sponsor_block'),
    payload: z.object({
      enabled: z.boolean(),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.open_app'),
    payload: z.object({
      appId: z.enum(['home', 'youtube', 'ytmusic', 'games', 'web']),
      url: z.string().optional(),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.dpad'),
    payload: z.object({
      key: z.enum(['up', 'down', 'left', 'right', 'enter', 'back']),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.game_input'),
    payload: z.object({
      kind: z.enum(['key', 'pointer_move', 'pointer_click']),
      action: z.enum(['down', 'up', 'tap']).optional(),
      key: z.string().max(32).optional(),
      code: z.string().max(32).optional(),
      dx: z.number().optional(),
      dy: z.number().optional(),
      button: z.enum(['left', 'right']).optional(),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('library.updated'),
    payload: z.object({
      library: LibrarySnapshotSchema,
    }),
  }),
]);
export type CoreToScreenMessage = z.infer<typeof CoreToScreenMessageSchema>;

export const ScreenToCoreMessageSchema = z.discriminatedUnion('type', [
  EventEnvelopeBase.extend({
    type: z.literal('screen.ready'),
    payload: z.object({
      playerApiLoaded: z.boolean(),
      viewport: z.object({
        width: z.number().nonnegative(),
        height: z.number().nonnegative(),
      }),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.player_state'),
    payload: z.object({
      ytState: z.union([
        z.literal(-1),
        z.literal(0),
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(5),
      ]),
      videoId: z.string().nullable(),
      positionSec: z.number().nonnegative(),
      durationSec: z.number().nonnegative().nullable(),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.telemetry'),
    payload: z.object({
      videoId: z.string().nullable(),
      positionSec: z.number().nonnegative(),
      durationSec: z.number().nonnegative().nullable(),
      volume: z.number().min(0).max(100),
      muted: z.boolean(),
    }),
  }),
  EventEnvelopeBase.extend({
    type: z.literal('screen.player_error'),
    payload: z.object({
      videoId: z.string().nullable(),
      ytErrorCode: z.number().int(),
    }),
  }),
]);
export type ScreenToCoreMessage = z.infer<typeof ScreenToCoreMessageSchema>;
