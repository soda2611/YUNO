import type { VideoTrack } from '@yuno/protocol';
import { TtlCache } from './cache.js';

const YT_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export class YouTubeServiceError extends Error {
  public readonly code:
    | 'INVALID_URL'
    | 'API_KEY_MISSING'
    | 'QUOTA_EXCEEDED'
    | 'NOT_FOUND'
    | 'NOT_EMBEDDABLE'
    | 'UPSTREAM_ERROR';
  public readonly statusCode: number;

  constructor(
    code: YouTubeServiceError['code'],
    message: string,
    statusCode = 400,
  ) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (YT_ID_REGEX.test(trimmed)) return trimmed;

  const embeddedUrlMatch = /https?:\/\/\S+/i.exec(trimmed);
  const candidate = embeddedUrlMatch ? embeddedUrlMatch[0] : trimmed;

  let url: URL;
  try {
    url = new URL(candidate.startsWith('http') ? candidate : `https://${candidate}`);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '');
  if (host === 'youtu.be') {
    const seg = url.pathname.split('/').filter(Boolean)[0];
    return seg && YT_ID_REGEX.test(seg) ? seg : null;
  }

  if (
    host === 'youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'music.youtube.com'
  ) {
    const vParam = url.searchParams.get('v');
    if (vParam && YT_ID_REGEX.test(vParam)) return vParam;

    const parts = url.pathname.split('/').filter(Boolean);
    if (
      parts.length >= 2 &&
      ['shorts', 'live', 'embed', 'v'].includes(parts[0]) &&
      YT_ID_REGEX.test(parts[1])
    ) {
      return parts[1];
    }
  }

  return null;
}

export function parseIsoDurationSec(iso: string | undefined): number | null {
  if (!iso) return null;
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso);
  if (!match) return null;
  const hours = Number(match[1] ?? 0);
  const mins = Number(match[2] ?? 0);
  const secs = Number(match[3] ?? 0);
  const total = hours * 3600 + mins * 60 + secs;
  return Number.isFinite(total) ? total : null;
}

interface YouTubeApiVideoItem {
  id: string;
  snippet?: {
    title?: string;
    channelTitle?: string;
    channelId?: string;
    liveBroadcastContent?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
  contentDetails?: {
    duration?: string;
  };
  status?: {
    embeddable?: boolean;
  };
}

const GUEST_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function parseHumanDurationSec(text?: string): number | null {
  if (!text) return null;
  const parts = text
    .trim()
    .split(':')
    .map((n) => Number(n));
  if (parts.length === 0 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return null;
  }
  return parts.reduce((acc, val) => acc * 60 + val, 0);
}

function parseRssFeedXml(
  xml: string,
  fallbackChannelId?: string,
): { feedTitle: string; videos: VideoTrack[] } {
  const feedTitleMatch = /<feed[\s\S]*?<title>([\s\S]*?)<\/title>/i.exec(xml);
  const feedTitle = feedTitleMatch
    ? decodeXmlEntities(feedTitleMatch[1].trim())
    : 'YouTube';

  const videos: VideoTrack[] = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;
  while ((match = entryRe.exec(xml)) !== null) {
    const block = match[1];
    const videoId = /<yt:videoId>([^<]+)<\/yt:videoId>/i.exec(block)?.[1]?.trim();
    if (!videoId) continue;

    const rawTitle = /<title>([\s\S]*?)<\/title>/i.exec(block)?.[1]?.trim() ?? 'Untitled Video';
    const rawAuthor =
      /<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/i
        .exec(block)?.[1]
        ?.trim() ?? feedTitle;
    const channelId =
      /<yt:channelId>([^<]+)<\/yt:channelId>/i.exec(block)?.[1]?.trim() ??
      fallbackChannelId;
    const thumbUrl =
      /<media:thumbnail[^>]*url="([^"]+)"/i.exec(block)?.[1]?.trim() ??
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    videos.push({
      videoId,
      source: 'youtube',
      title: decodeXmlEntities(rawTitle),
      channelTitle: decodeXmlEntities(rawAuthor),
      channelId,
      thumbnailUrl: decodeXmlEntities(thumbUrl),
      durationSec: null,
      isLive: false,
      embeddable: true,
    });
  }

  return { feedTitle, videos };
}

function extractLockupChannelTitle(
  lmv:
    | {
        metadata?: {
          contentMetadataViewModel?: {
            metadataRows?: Array<{
              metadataParts?: Array<{ text?: { content?: string } }>;
            }>;
          };
        };
      }
    | undefined,
): string {
  const rows = lmv?.metadata?.contentMetadataViewModel?.metadataRows ?? [];
  for (const row of rows) {
    for (const part of row?.metadataParts ?? []) {
      const text = part?.text?.content?.trim();
      if (text && !/^\d[\d.,\s]*[KMBNTkmbnt]?\s*(views|lượt xem|watching)/i.test(text)) {
        return text;
      }
    }
  }
  return 'YouTube';
}

function extractLockupChannelAvatar(lmv: unknown): string | undefined {
  const avatarSources = (
    lmv as {
      image?: {
        decoratedAvatarViewModel?: {
          avatar?: {
            avatarViewModel?: {
              image?: { sources?: Array<{ url?: string }> };
            };
          };
        };
      };
    } | null
  )?.image?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources;
  if (!Array.isArray(avatarSources) || avatarSources.length === 0) return undefined;
  const url = avatarSources[avatarSources.length - 1]?.url ?? avatarSources[0]?.url;
  return typeof url === 'string' && url.startsWith('http') ? url : undefined;
}

function extractRendererChannelAvatar(vr: Record<string, unknown>): string | undefined {
  const thumbs = (
    vr.channelThumbnailSupportedRenderers as {
      channelThumbnailWithLinkRenderer?: {
        thumbnail?: { thumbnails?: Array<{ url?: string }> };
      };
    } | undefined
  )?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails;
  if (!Array.isArray(thumbs) || thumbs.length === 0) return undefined;
  const url = thumbs[thumbs.length - 1]?.url ?? thumbs[0]?.url;
  return typeof url === 'string' && url.startsWith('http') ? url : undefined;
}

function extractTracksFromYtData(
  root: unknown,
  options: {
    excludeIds?: string[];
    maxItems?: number;
    forceLive?: boolean;
  } = {},
): VideoTrack[] {
  const { excludeIds = [], maxItems = 24, forceLive = false } = options;
  const seen = new Set<string>(excludeIds);
  const tracks: VideoTrack[] = [];

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object' || tracks.length >= maxItems) return;
    const obj = node as Record<string, unknown>;

    const lv = obj.lockupViewModel as Record<string, unknown> | undefined;
    if (
      lv &&
      lv.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' &&
      typeof lv.contentId === 'string' &&
      /^[A-Za-z0-9_-]{11}$/.test(lv.contentId) &&
      !seen.has(lv.contentId)
    ) {
      const vid = lv.contentId;
      seen.add(vid);

      const meta = lv.metadata as
        | {
            lockupMetadataViewModel?: {
              title?: { content?: string };
              image?: {
                decoratedAvatarViewModel?: {
                  rendererContext?: {
                    commandContext?: {
                      onTap?: {
                        innertubeCommand?: {
                          browseEndpoint?: { browseId?: string };
                        };
                      };
                    };
                  };
                };
              };
              metadata?: {
                contentMetadataViewModel?: {
                  metadataRows?: Array<{
                    metadataParts?: Array<{ text?: { content?: string } }>;
                  }>;
                };
              };
            };
          }
        | undefined;
      const lmv = meta?.lockupMetadataViewModel;
      const title = lmv?.title?.content?.trim() || 'Untitled Video';
      const channelTitle = extractLockupChannelTitle(lmv);
      const channelThumbnailUrl = extractLockupChannelAvatar(lmv);
      const channelId =
        lmv?.image?.decoratedAvatarViewModel?.rendererContext?.commandContext
          ?.onTap?.innertubeCommand?.browseEndpoint?.browseId;

      const thumbVm = (
        lv.contentImage as
          | {
              thumbnailViewModel?: {
                image?: { sources?: Array<{ url?: string }> };
                overlays?: Array<{
                  thumbnailBottomOverlayViewModel?: {
                    badges?: Array<{
                      thumbnailBadgeViewModel?: {
                        text?: string;
                        badgeStyle?: string;
                      };
                    }>;
                  };
                }>;
              };
            }
          | undefined
      )?.thumbnailViewModel;

      const sources = thumbVm?.image?.sources;
      const thumbUrl =
        sources?.[sources.length - 1]?.url ||
        `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
      const badge = thumbVm?.overlays?.[0]?.thumbnailBottomOverlayViewModel?.badges?.[0]
        ?.thumbnailBadgeViewModel;
      const badgeText = badge?.text?.trim();
      const isLive =
        forceLive ||
        badge?.badgeStyle === 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE' ||
        badgeText?.toUpperCase() === 'LIVE';
      const durationSec = isLive ? null : parseHumanDurationSec(badgeText);

      tracks.push({
        videoId: vid,
        source: 'youtube',
        title,
        channelTitle,
        channelId,
        ...(channelThumbnailUrl ? { channelThumbnailUrl } : {}),
        thumbnailUrl: thumbUrl,
        durationSec,
        isLive,
        embeddable: true,
      });
      return;
    }

    const vr = (obj.videoRenderer ?? obj.compactVideoRenderer) as
      | Record<string, unknown>
      | undefined;
    if (vr && typeof vr.videoId === 'string' && !seen.has(vr.videoId)) {
      const videoId = vr.videoId;
      seen.add(videoId);

      const titleObj = vr.title as
        | { runs?: Array<{ text?: string }>; simpleText?: string }
        | undefined;
      const title =
        titleObj?.runs?.map((r) => r.text ?? '').join('') ||
        titleObj?.simpleText ||
        'Untitled Video';

      const bylineObj = (vr.longBylineText ?? vr.shortBylineText ?? vr.ownerText) as
        | {
            runs?: Array<{
              text?: string;
              navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
            }>;
          }
        | undefined;
      const bylineRun = bylineObj?.runs?.[0];
      const channelTitle = bylineRun?.text?.trim() || 'YouTube';
      const channelId = bylineRun?.navigationEndpoint?.browseEndpoint?.browseId;
      const channelThumbnailUrl = extractRendererChannelAvatar(vr);

      const lengthObj = vr.lengthText as { simpleText?: string } | undefined;
      const durationSec = forceLive ? null : parseHumanDurationSec(lengthObj?.simpleText);
      const badges = Array.isArray(vr.badges) ? vr.badges : [];
      const hasLiveBadge = badges.some(
        (b) =>
          (b as { metadataBadgeRenderer?: { style?: string } })?.metadataBadgeRenderer
            ?.style === 'BADGE_STYLE_TYPE_LIVE_NOW',
      );
      const isLive = forceLive || hasLiveBadge || durationSec === null;

      const thumbs = (
        vr.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined
      )?.thumbnails;
      const thumbUrl =
        thumbs?.[thumbs.length - 1]?.url ||
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      tracks.push({
        videoId,
        source: 'youtube',
        title,
        channelTitle,
        channelId,
        ...(channelThumbnailUrl ? { channelThumbnailUrl } : {}),
        thumbnailUrl: thumbUrl,
        durationSec: isLive ? null : durationSec,
        isLive,
        embeddable: true,
      });
      return;
    }

    if (Array.isArray(node)) {
      for (const item of node) walk(item);
    } else {
      for (const val of Object.values(obj)) walk(val);
    }
  };

  walk(root);
  return tracks;
}

export class YouTubeClient {
  private apiKey: string | null;
  private searchCache = new TtlCache<VideoTrack[]>({ maxEntries: 150, ttlMs: 20 * 60 * 1000 });
  private feedCache = new TtlCache<VideoTrack[]>({ maxEntries: 40, ttlMs: 20 * 60 * 1000 });
  private liveCache = new TtlCache<VideoTrack[]>({ maxEntries: 10, ttlMs: 10 * 60 * 1000 });
  private channelCache = new TtlCache<{ channelTitle: string; videos: VideoTrack[] }>({
    maxEntries: 80,
    ttlMs: 15 * 60 * 1000,
  });
  private relatedCache = new TtlCache<VideoTrack[]>({ maxEntries: 100, ttlMs: 20 * 60 * 1000 });
  private videoCache = new TtlCache<VideoTrack>({ maxEntries: 300, ttlMs: 60 * 60 * 1000 });

  constructor(apiKey: string | null) {
    this.apiKey = apiKey;
  }

  public isSearchEnabled(): boolean {
    return true;
  }

  public hasApiKey(): boolean {
    return Boolean(this.apiKey);
  }

  public async resolveVideo(input: string): Promise<VideoTrack> {
    const videoId = extractYouTubeVideoId(input);
    if (!videoId) {
      throw new YouTubeServiceError(
        'INVALID_URL',
        'Paste a valid YouTube link or 11-character video ID.',
        400,
      );
    }

    const cached = this.videoCache.get(videoId);
    if (cached) return cached;

    if (this.apiKey) {
      const tracks = await this.fetchVideoDetailsBatch([videoId]);
      const track = tracks[0];
      if (!track) {
        throw new YouTubeServiceError('NOT_FOUND', 'YouTube video not found.', 404);
      }
      if (!track.embeddable) {
        throw new YouTubeServiceError(
          'NOT_EMBEDDABLE',
          'This video cannot be played on external screens (owner disabled embedding).',
          422,
        );
      }
      this.videoCache.set(videoId, track);
      return track;
    }

    // Zero-key oEmbed fallback
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`,
    )}&format=json`;
    const res = await fetch(oembedUrl);
    if (res.status === 404 || res.status === 401 || res.status === 403) {
      throw new YouTubeServiceError(
        'NOT_EMBEDDABLE',
        'Video is private, unavailable, or embedding is disabled.',
        422,
      );
    }
    if (!res.ok) {
      throw new YouTubeServiceError(
        'UPSTREAM_ERROR',
        `YouTube oEmbed returned HTTP ${res.status}.`,
        502,
      );
    }

    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };

    const track: VideoTrack = {
      videoId,
      source: 'youtube',
      title: data.title?.trim() || `YouTube Video (${videoId})`,
      channelTitle: data.author_name?.trim() || 'YouTube',
      thumbnailUrl:
        data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      durationSec: null,
      embeddable: true,
    };

    this.videoCache.set(videoId, track);
    return track;
  }

  public async searchVideos(rawQuery: string, page = 0): Promise<VideoTrack[]> {
    const query = rawQuery.trim();
    if (!query) return [];

    const safePage = Math.max(0, Math.floor(page));
    const cacheKey = `${query.toLowerCase()}:${safePage}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached) return cached;

    if (safePage === 0 && this.apiKey) {
      try {
        const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
        searchUrl.searchParams.set('part', 'snippet');
        searchUrl.searchParams.set('type', 'video');
        searchUrl.searchParams.set('videoEmbeddable', 'true');
        searchUrl.searchParams.set('maxResults', '20');
        searchUrl.searchParams.set('q', query);
        searchUrl.searchParams.set('key', this.apiKey);

        const searchRes = await fetch(searchUrl);
        if (!searchRes.ok) {
          await this.throwApiError(searchRes);
        }

        const searchData = (await searchRes.json()) as {
          items?: Array<{ id?: { videoId?: string } }>;
        };
        const ids = (searchData.items ?? [])
          .map((i) => i.id?.videoId)
          .filter((id): id is string => Boolean(id));

        if (ids.length === 0) {
          this.searchCache.set(cacheKey, []);
          return [];
        }

        const detailed = await this.fetchVideoDetailsBatch(ids);
        const embeddableOnly = detailed.filter((t) => t.embeddable);
        for (const track of embeddableOnly) {
          this.videoCache.set(track.videoId, track);
        }
        this.searchCache.set(cacheKey, embeddableOnly);
        return embeddableOnly;
      } catch {
        // Fall back seamlessly to YouTube Guest Search on API error / quota limit
      }
    }

    const suffixes = ['mới nhất', 'hay nhất', 'full', 'official', 'remix', 'cover', 'highlight', 'top'];
    const effectiveQuery =
      safePage === 0 ? query : `${query} ${suffixes[(safePage - 1) % suffixes.length]}`;
    const guestResults = await this.searchVideosGuest(effectiveQuery);
    for (const track of guestResults) {
      this.videoCache.set(track.videoId, track);
    }
    this.searchCache.set(cacheKey, guestResults);
    return guestResults;
  }

  private async searchVideosGuest(
    query: string,
    regionCode = 'VN',
  ): Promise<VideoTrack[]> {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(
      query,
    )}&hl=vi&gl=${encodeURIComponent(regionCode)}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': GUEST_UA,
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
      },
    });
    if (!res.ok) {
      throw new YouTubeServiceError(
        'UPSTREAM_ERROR',
        `YouTube guest search returned HTTP ${res.status}.`,
        502,
      );
    }
    const html = await res.text();
    const match = /var ytInitialData = (\{.*?\});<\/script>/.exec(html);
    if (!match) return [];

    let data: Record<string, unknown>;
    try {
      data = JSON.parse(match[1]) as Record<string, unknown>;
    } catch {
      return [];
    }

    const root =
      (data.contents as Record<string, unknown> | undefined)
        ?.twoColumnSearchResultsRenderer ?? data;
    return extractTracksFromYtData(root, { maxItems: 20 });
  }

  public async getPopularVideos(
    categoryId?: string,
    regionCode = 'VN',
    page = 0,
  ): Promise<VideoTrack[]> {
    const cat = categoryId?.trim() || '';
    const safePage = Math.max(0, Math.floor(page));
    if (cat === 'live') {
      return this.getLiveVideos(regionCode, safePage);
    }

    const cacheKey = `guest:${regionCode}:${cat || 'all'}:${safePage}`;
    const cached = this.feedCache.get(cacheKey);
    if (cached) return cached;

    const categoryQueries: Record<string, string[]> = {
      '10': [
        'nhạc trẻ việt nam mới nhất vpop',
        'nhạc chill lofi việt nam hay nhất',
        'top hit vpop ballad việt nam',
        'nhạc remix việt nam sôi động',
        'acoustic việt nam indie hay nhất',
      ],
      '17': [
        'bóng đá việt nam highlights thể thao',
        'v-league đội tuyển việt nam mới nhất',
        'highlights cúp c1 ngoại hạng anh bình luận tiếng việt',
        'cầu lông tennis thể thao việt nam',
      ],
      '25': [
        'thời sự vtv24 tin tức việt nam hôm nay',
        'tin tức 24h mới nhất việt nam',
        'chuyển động 24h thời sự trong nước',
        'kinh tế tài chính việt nam mới nhất',
      ],
      '28': [
        'review công nghệ việt nam mới nhất',
        'đánh giá điện thoại laptop việt nam',
        'ai lập trình công nghệ việt nam',
        'setup góc làm việc công nghệ',
      ],
    };

    let tracks: VideoTrack[] = [];

    if (categoryQueries[cat]) {
      const list = categoryQueries[cat];
      tracks = await this.searchVideosGuest(list[safePage % list.length], regionCode);
    } else {
      const homeBatches = [
        [
          'nhạc việt mới nhất thịnh hành',
          'giải trí hài vlog việt nam mới nhất',
          'review công nghệ việt nam',
          'tin tức vtv24 hôm nay',
        ],
        [
          'nhạc chill lofi việt nam',
          'podcast việt nam hay nhất',
          'ẩm thực du lịch việt nam',
          'highlights bóng đá bình luận tiếng việt',
        ],
        [
          'vpop hit mới nhất',
          'hài kịch gameshow việt nam',
          'khoa học khám phá tiếng việt',
          'xe cộ ô tô việt nam',
        ],
        [
          'acoustic việt nam',
          'phim ngắn việt nam hay nhất',
          'esports liên quân lol việt nam',
          'nhà đẹp kiến trúc việt nam',
        ],
      ];
      const batch = homeBatches[safePage % homeBatches.length];
      const settled = await Promise.allSettled(
        batch.map((q) => this.searchVideosGuest(q, regionCode)),
      );

      const buckets = settled
        .filter((s): s is PromiseFulfilledResult<VideoTrack[]> => s.status === 'fulfilled')
        .map((s) => s.value);

      const seen = new Set<string>();
      const mixed: VideoTrack[] = [];
      for (let round = 0; round < 8 && mixed.length < 24; round += 1) {
        for (const bucket of buckets) {
          const item = bucket[round];
          if (item && !seen.has(item.videoId)) {
            seen.add(item.videoId);
            mixed.push(item);
          }
          if (mixed.length >= 24) break;
        }
      }
      tracks = mixed;
    }

    for (const track of tracks) {
      this.videoCache.set(track.videoId, track);
    }
    this.feedCache.set(cacheKey, tracks);
    return tracks;
  }

  public async getLiveVideos(regionCode = 'VN', page = 0): Promise<VideoTrack[]> {
    const safePage = Math.max(0, Math.floor(page));
    const cacheKey = `guest:live:${regionCode}:${safePage}`;
    const cached = this.liveCache.get(cacheKey);
    if (cached) return cached;

    const liveQueries = [
      'trực tiếp vtv24 bóng đá game việt nam',
      'lofi chill radio 24/7 trực tiếp',
      'trực tiếp liên quân esports việt nam',
      'trực tiếp tin tức thời sự việt nam',
    ];
    const results = await this.searchVideosGuest(
      liveQueries[safePage % liveQueries.length],
      regionCode,
    );
    const liveItems = results.filter((t) => t.isLive);
    const liveOnly = liveItems.length >= 4 ? liveItems : results;
    for (const track of liveOnly) {
      this.videoCache.set(track.videoId, track);
    }
    this.liveCache.set(cacheKey, liveOnly);
    return liveOnly;
  }

  public async getChannelVideos(channelId: string): Promise<{
    channelTitle: string;
    videos: VideoTrack[];
  }> {
    const cleanId = channelId.trim();
    const cached = this.channelCache.get(cleanId);
    if (cached) return cached;

    const rss = await this.fetchRssFeed(
      `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(cleanId)}`,
      cleanId,
    );
    for (const track of rss.videos) {
      this.videoCache.set(track.videoId, track);
    }

    const result = {
      channelTitle: rss.feedTitle || 'YouTube Channel',
      videos: rss.videos,
    };
    this.channelCache.set(cleanId, result);
    return result;
  }

  public async getRelatedVideos(
    videoId: string,
    regionCode = 'VN',
  ): Promise<VideoTrack[]> {
    const cleanId = videoId.trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(cleanId)) return [];

    const cacheKey = `${regionCode}:${cleanId}`;
    const cached = this.relatedCache.get(cacheKey);
    if (cached) return cached;

    const url = `https://www.youtube.com/watch?v=${encodeURIComponent(cleanId)}&hl=vi&gl=${encodeURIComponent(regionCode)}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': GUEST_UA,
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
      },
    });
    if (!res.ok) {
      throw new YouTubeServiceError(
        'UPSTREAM_ERROR',
        `YouTube watch page returned HTTP ${res.status}.`,
        502,
      );
    }

    const html = await res.text();
    const match = /var ytInitialData = (\{.*?\});<\/script>/.exec(html);
    if (!match) return [];

    let data: Record<string, unknown>;
    try {
      data = JSON.parse(match[1]) as Record<string, unknown>;
    } catch {
      return [];
    }

    const secondary = (
      (data.contents as Record<string, unknown> | undefined)
        ?.twoColumnWatchNextResults as Record<string, unknown> | undefined
    )?.secondaryResults;
    if (!secondary) return [];

    const seen = new Set<string>([cleanId]);
    const tracks: VideoTrack[] = [];

    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object' || tracks.length >= 16) return;
      const obj = node as Record<string, unknown>;

      // Modern YouTube watch sidebar uses lockupViewModel
      const lv = obj.lockupViewModel as Record<string, unknown> | undefined;
      if (
        lv &&
        lv.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' &&
        typeof lv.contentId === 'string' &&
        /^[A-Za-z0-9_-]{11}$/.test(lv.contentId) &&
        !seen.has(lv.contentId)
      ) {
        const vid = lv.contentId;
        seen.add(vid);

        const meta = lv.metadata as
          | {
              lockupMetadataViewModel?: {
                title?: { content?: string };
                image?: {
                  decoratedAvatarViewModel?: {
                    rendererContext?: {
                      commandContext?: {
                        onTap?: {
                          innertubeCommand?: {
                            browseEndpoint?: { browseId?: string };
                          };
                        };
                      };
                    };
                  };
                };
                metadata?: {
                  contentMetadataViewModel?: {
                    metadataRows?: Array<{
                      metadataParts?: Array<{ text?: { content?: string } }>;
                    }>;
                  };
                };
              };
            }
          | undefined;
        const lmv = meta?.lockupMetadataViewModel;
        const title = lmv?.title?.content?.trim() || 'Untitled Video';
        const channelTitle = extractLockupChannelTitle(lmv);
        const channelThumbnailUrl = extractLockupChannelAvatar(lmv);
        const channelId =
          lmv?.image?.decoratedAvatarViewModel?.rendererContext?.commandContext
            ?.onTap?.innertubeCommand?.browseEndpoint?.browseId;

        const thumbVm = (
          lv.contentImage as
            | {
                thumbnailViewModel?: {
                  image?: { sources?: Array<{ url?: string }> };
                  overlays?: Array<{
                    thumbnailBottomOverlayViewModel?: {
                      badges?: Array<{
                        thumbnailBadgeViewModel?: {
                          text?: string;
                          badgeStyle?: string;
                        };
                      }>;
                    };
                  }>;
                };
              }
            | undefined
        )?.thumbnailViewModel;

        const sources = thumbVm?.image?.sources;
        const thumbUrl =
          sources?.[sources.length - 1]?.url ||
          `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        const badge = thumbVm?.overlays?.[0]?.thumbnailBottomOverlayViewModel?.badges?.[0]
          ?.thumbnailBadgeViewModel;
        const badgeText = badge?.text?.trim();
        const isLive =
          badge?.badgeStyle === 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE' ||
          badgeText?.toUpperCase() === 'LIVE';
        const durationSec = isLive ? null : parseHumanDurationSec(badgeText);

        tracks.push({
          videoId: vid,
          source: 'youtube',
          title,
          channelTitle,
          channelId,
          ...(channelThumbnailUrl ? { channelThumbnailUrl } : {}),
          thumbnailUrl: thumbUrl,
          durationSec,
          isLive,
          embeddable: true,
        });
        return;
      }

      // Fallback: compactVideoRenderer
      const cv = obj.compactVideoRenderer as Record<string, unknown> | undefined;
      if (cv && typeof cv.videoId === 'string' && !seen.has(cv.videoId)) {
        const vid = cv.videoId;
        seen.add(vid);
        const titleObj = cv.title as { simpleText?: string; runs?: Array<{ text?: string }> } | undefined;
        const title =
          titleObj?.simpleText ||
          titleObj?.runs?.map((r) => r.text ?? '').join('') ||
          'Untitled Video';
        const bylineObj = (cv.shortBylineText ?? cv.longBylineText) as
          | {
              runs?: Array<{
                text?: string;
                navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
              }>;
            }
          | undefined;
        const bylineRun = bylineObj?.runs?.[0];
        const channelTitle = bylineRun?.text?.trim() || 'YouTube';
        const channelId = bylineRun?.navigationEndpoint?.browseEndpoint?.browseId;
        const channelThumbnailUrl = extractRendererChannelAvatar(cv);
        const lengthObj = cv.lengthText as { simpleText?: string } | undefined;
        const durationSec = parseHumanDurationSec(lengthObj?.simpleText);
        const thumbs = (cv.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined)
          ?.thumbnails;
        const thumbUrl =
          thumbs?.[thumbs.length - 1]?.url ||
          `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

        tracks.push({
          videoId: vid,
          source: 'youtube',
          title,
          channelTitle,
          channelId,
          ...(channelThumbnailUrl ? { channelThumbnailUrl } : {}),
          thumbnailUrl: thumbUrl,
          durationSec,
          isLive: durationSec === null,
          embeddable: true,
        });
        return;
      }

      if (Array.isArray(node)) {
        for (const item of node) walk(item);
      } else {
        for (const val of Object.values(obj)) walk(val);
      }
    };

    walk(secondary);

    for (const t of tracks) {
      this.videoCache.set(t.videoId, t);
    }
    this.relatedCache.set(cacheKey, tracks);
    return tracks;
  }

  private async fetchRssFeed(
    url: string,
    fallbackChannelId?: string,
  ): Promise<{ feedTitle: string; videos: VideoTrack[] }> {
    const res = await fetch(url, {
      headers: {
        'User-Agent': GUEST_UA,
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
      },
    });
    if (!res.ok) {
      throw new YouTubeServiceError(
        'UPSTREAM_ERROR',
        `YouTube guest feed returned HTTP ${res.status}.`,
        502,
      );
    }
    const xml = await res.text();
    return parseRssFeedXml(xml, fallbackChannelId);
  }

  private async fetchGuestTopicChannel(
    channelId: string,
    regionCode = 'VN',
    forceLive = false,
  ): Promise<VideoTrack[]> {
    const url = `https://www.youtube.com/channel/${encodeURIComponent(channelId)}?gl=${encodeURIComponent(regionCode)}&hl=vi`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': GUEST_UA,
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
      },
    });
    if (!res.ok) {
      throw new YouTubeServiceError(
        'UPSTREAM_ERROR',
        `YouTube guest channel returned HTTP ${res.status}.`,
        502,
      );
    }

    const html = await res.text();
    const match = /var ytInitialData = (\{.*?\});<\/script>/.exec(html);
    if (!match) return [];

    let data: unknown;
    try {
      data = JSON.parse(match[1]);
    } catch {
      return [];
    }

    const seen = new Set<string>();
    const tracks: VideoTrack[] = [];

    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object' || tracks.length >= 24) return;
      const obj = node as Record<string, unknown>;
      const vr = obj.videoRenderer as Record<string, unknown> | undefined;
      if (vr && typeof vr.videoId === 'string' && !seen.has(vr.videoId)) {
        const videoId = vr.videoId;
        seen.add(videoId);

        const titleObj = vr.title as { runs?: Array<{ text?: string }>; simpleText?: string } | undefined;
        const title =
          titleObj?.runs?.map((r) => r.text ?? '').join('') ||
          titleObj?.simpleText ||
          'Untitled Video';

        const bylineObj = (vr.longBylineText ?? vr.shortBylineText ?? vr.ownerText) as
          | {
              runs?: Array<{
                text?: string;
                navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
              }>;
            }
          | undefined;
        const bylineRun = bylineObj?.runs?.[0];
        const channelTitle = bylineRun?.text?.trim() || 'YouTube';
        const resolvedChannelId = bylineRun?.navigationEndpoint?.browseEndpoint?.browseId;
        const channelThumbnailUrl = extractRendererChannelAvatar(vr);

        const lengthObj = vr.lengthText as { simpleText?: string } | undefined;
        const durationSec = forceLive ? null : parseHumanDurationSec(lengthObj?.simpleText);
        const badges = Array.isArray(vr.badges) ? vr.badges : [];
        const hasLiveBadge = badges.some(
          (b) =>
            (b as { metadataBadgeRenderer?: { style?: string } })?.metadataBadgeRenderer?.style ===
            'BADGE_STYLE_TYPE_LIVE_NOW',
        );
        const isLive = forceLive || hasLiveBadge || durationSec === null;

        const thumbs = (vr.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined)?.thumbnails;
        const thumbUrl =
          thumbs?.[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        tracks.push({
          videoId,
          source: 'youtube',
          title,
          channelTitle,
          channelId: resolvedChannelId,
          ...(channelThumbnailUrl ? { channelThumbnailUrl } : {}),
          thumbnailUrl: thumbUrl,
          durationSec: isLive ? null : durationSec,
          isLive,
          embeddable: true,
        });
        return;
      }

      if (Array.isArray(node)) {
        for (const item of node) walk(item);
      } else {
        for (const val of Object.values(obj)) walk(val);
      }
    };

    walk(data);
    return tracks;
  }

  private mapApiVideoItem(item: YouTubeApiVideoItem): VideoTrack {
    const thumbs = item.snippet?.thumbnails;
    const thumbUrl =
      thumbs?.high?.url ||
      thumbs?.medium?.url ||
      thumbs?.default?.url ||
      `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`;

    const isLive = item.snippet?.liveBroadcastContent === 'live';
    const parsedDuration = parseIsoDurationSec(item.contentDetails?.duration);

    return {
      videoId: item.id,
      source: 'youtube',
      title: item.snippet?.title || 'Untitled Video',
      channelTitle: item.snippet?.channelTitle || 'YouTube',
      channelId: item.snippet?.channelId,
      thumbnailUrl: thumbUrl,
      durationSec: isLive || parsedDuration === 0 ? null : parsedDuration,
      isLive,
      embeddable: item.status?.embeddable !== false,
    };
  }

  private async fetchVideoDetailsBatch(ids: string[]): Promise<VideoTrack[]> {
    if (!this.apiKey || ids.length === 0) return [];
    const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    videosUrl.searchParams.set('part', 'snippet,contentDetails,status');
    videosUrl.searchParams.set('id', ids.join(','));
    videosUrl.searchParams.set('key', this.apiKey);

    const res = await fetch(videosUrl);
    if (!res.ok) {
      await this.throwApiError(res);
    }

    const data = (await res.json()) as { items?: YouTubeApiVideoItem[] };
    const map = new Map<string, VideoTrack>();
    for (const item of data.items ?? []) {
      map.set(item.id, this.mapApiVideoItem(item));
    }

    return ids
      .map((id) => map.get(id))
      .filter((t): t is VideoTrack => Boolean(t));
  }

  private async throwApiError(res: Response): Promise<never> {
    let message = `YouTube API returned HTTP ${res.status}.`;
    let reason = '';
    try {
      const body = (await res.json()) as {
        error?: { message?: string; errors?: Array<{ reason?: string }> };
      };
      message = body.error?.message || message;
      reason = body.error?.errors?.[0]?.reason || '';
    } catch {
      // ignore json parse failure
    }

    if (
      res.status === 403 &&
      (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded')
    ) {
      throw new YouTubeServiceError(
        'QUOTA_EXCEEDED',
        'Daily YouTube search quota reached. Paste any YouTube link directly to keep playing.',
        429,
      );
    }

    throw new YouTubeServiceError('UPSTREAM_ERROR', message, 502);
  }
}
