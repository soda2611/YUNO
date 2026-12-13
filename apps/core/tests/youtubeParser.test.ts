import { describe, expect, it } from 'vitest';
import {
  extractYouTubeVideoId,
  parseIsoDurationSec,
} from '../src/youtube/client.js';

describe('YouTube URL & duration parsing', () => {
  it('extracts 11-character IDs from all supported YouTube URL forms', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=30')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtube.com/shorts/aqz-KE-bpKQ')).toBe('aqz-KE-bpKQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/live/5qap5aO4i9A')).toBe('5qap5aO4i9A');
    expect(extractYouTubeVideoId('https://www.youtube.com/live/5qap5aO4i9A?si=xyz123')).toBe('5qap5aO4i9A');
    expect(extractYouTubeVideoId('https://music.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('Check this out https://youtu.be/dQw4w9WgXcQ?si=abc123')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });

  it('returns null for non-YouTube or malformed inputs', () => {
    expect(extractYouTubeVideoId('')).toBeNull();
    expect(extractYouTubeVideoId('https://vimeo.com/123456')).toBeNull();
    expect(extractYouTubeVideoId('lo-fi hip hop')).toBeNull();
  });

  it('parses ISO-8601 durations accurately', () => {
    expect(parseIsoDurationSec('PT45S')).toBe(45);
    expect(parseIsoDurationSec('PT4M13S')).toBe(253);
    expect(parseIsoDurationSec('PT1H2M5S')).toBe(3725);
    expect(parseIsoDurationSec('invalid')).toBeNull();
    expect(parseIsoDurationSec(undefined)).toBeNull();
  });
});
