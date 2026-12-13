import { randomUUID } from 'node:crypto';
import type { QueueItem, VideoTrack } from '@yuno/protocol';

export function createQueueItem(
  track: VideoTrack,
  addedByDeviceId: string,
  nowMs: number,
): QueueItem {
  return {
    queueItemId: randomUUID(),
    track,
    addedByDeviceId,
    addedAtMs: nowMs,
  };
}

export function addToQueue(
  queue: QueueItem[],
  item: QueueItem,
  position: 'next' | 'end',
): QueueItem[] {
  if (position === 'next') {
    return [item, ...queue];
  }
  return [...queue, item];
}

export function removeFromQueue(
  queue: QueueItem[],
  queueItemId: string,
): { queue: QueueItem[]; removed: QueueItem | null } {
  const idx = queue.findIndex((q) => q.queueItemId === queueItemId);
  if (idx === -1) return { queue, removed: null };
  const removed = queue[idx];
  const next = [...queue.slice(0, idx), ...queue.slice(idx + 1)];
  return { queue: next, removed };
}

export function reorderQueue(
  queue: QueueItem[],
  queueItemId: string,
  toIndex: number,
): QueueItem[] {
  const fromIndex = queue.findIndex((q) => q.queueItemId === queueItemId);
  if (fromIndex === -1) return queue;
  const clampedTarget = Math.max(0, Math.min(toIndex, queue.length - 1));
  if (fromIndex === clampedTarget) return queue;
  const copy = [...queue];
  const [item] = copy.splice(fromIndex, 1);
  copy.splice(clampedTarget, 0, item);
  return copy;
}

export function takeNextFromQueue(queue: QueueItem[]): {
  item: QueueItem | null;
  queue: QueueItem[];
} {
  if (queue.length === 0) return { item: null, queue };
  return { item: queue[0], queue: queue.slice(1) };
}
