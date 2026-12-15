import { z } from 'zod';
import { GamepadProfileSchema, VideoTrackSchema } from './types.js';

export const CommandEnvelopeBase = z.object({
  v: z.literal(1),
  messageId: z.string().min(1),
  commandId: z.string().min(1),
  sessionId: z.string().optional(),
  timestampMs: z.number().int().nonnegative(),
  baseVersion: z.number().int().nonnegative().optional(),
});

export const MobileCommandSchema = z.discriminatedUnion('type', [
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.play_now'),
    payload: z.object({
      track: VideoTrackSchema,
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.queue_add'),
    payload: z.object({
      track: VideoTrackSchema,
      position: z.enum(['next', 'end']).default('end'),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.queue_play_item'),
    payload: z.object({
      queueItemId: z.string().min(1),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.queue_remove'),
    payload: z.object({
      queueItemId: z.string().min(1),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.queue_reorder'),
    payload: z.object({
      queueItemId: z.string().min(1),
      toIndex: z.number().int().nonnegative(),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.queue_clear'),
    payload: z.object({}),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.play'),
    payload: z.object({}),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.pause'),
    payload: z.object({}),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.seek'),
    payload: z.object({
      positionSec: z.number().nonnegative(),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.next'),
    payload: z.object({}),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.previous'),
    payload: z.object({}),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.set_volume'),
    payload: z.object({
      volume: z.number().min(0).max(100),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.set_mute'),
    payload: z.object({
      muted: z.boolean(),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.stop'),
    payload: z.object({}),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.ping_overlay'),
    payload: z.object({}),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.set_playback_rate'),
    payload: z.object({
      rate: z.number().min(0.25).max(2),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.set_captions'),
    payload: z.object({
      enabled: z.boolean(),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.set_repeat'),
    payload: z.object({
      mode: z.enum(['off', 'one']),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.set_autoplay'),
    payload: z.object({
      enabled: z.boolean(),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.set_aspect_mode'),
    payload: z.object({
      mode: z.enum(['contain', 'cover']),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.seek_live'),
    payload: z.object({}),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.set_sleep_timer'),
    payload: z.object({
      mode: z.enum(['off', 'duration', 'end_of_video']),
      minutes: z.number().min(1).max(240).optional(),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.set_sponsor_block'),
    payload: z.object({
      enabled: z.boolean(),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.open_app'),
    payload: z.object({
      appId: z.enum(['home', 'youtube', 'ytmusic', 'games', 'web']),
      url: z.string().url().optional(),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.dpad'),
    payload: z.object({
      key: z.enum(['up', 'down', 'left', 'right', 'enter', 'back']),
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.set_gamepad_profile'),
    payload: z.object({
      profile: GamepadProfileSchema,
    }),
  }),
  CommandEnvelopeBase.extend({
    type: z.literal('cmd.game_input'),
    payload: z.object({
      kind: z.enum(['key', 'pointer_move', 'pointer_click', 'smart_action']),
      action: z.enum(['down', 'up', 'tap']).optional(),
      key: z.string().max(32).optional(),
      code: z.string().max(32).optional(),
      dx: z.number().optional(),
      dy: z.number().optional(),
      button: z.enum(['left', 'right']).optional(),
    }),
  }),
]);

export type MobileCommand = z.infer<typeof MobileCommandSchema>;
export type MobileCommandType = MobileCommand['type'];
