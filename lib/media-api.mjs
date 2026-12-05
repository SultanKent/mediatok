import { PublicMediaUnavailable, resolvePublicMedia } from './public-media-resolver.mjs';

const MAX_CACHE_ENTRIES = 256;
const MAX_IN_FLIGHT = 12;
const ERROR_TTL_MS = 20_000;

function json(value, status = 200, extra = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

/** Only public post identifiers are accepted. This is not a URL proxy. */
export function createMediaApi({ resolve = resolvePublicMedia, now = Date.now } = {}) {
  const cache = new Map();
  let active = 0;

  function remember(key, value, status, ttlMs) {
    const time = now();
    for (const [id, entry] of cache) if (entry.until <= time) cache.delete(id);
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
    cache.set(key, { value, status, until: time + ttlMs });
  }

  return async function mediaApi(request) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/media/')) return null;
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
    // Prevent other websites from spending this site's upstream request budget.
    if (request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'same_origin_required' }, 403);
    const match = /^\/api\/media\/(tiktok|instagram)\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname);
    if (!match || url.search) return json({ error: 'invalid_request' }, 400);
    const [, provider, id] = match;
    if (!(provider === 'tiktok' ? /^\d{16,22}$/ : /^[A-Za-z0-9_-]{5,32}$/).test(id)) {
      return json({ error: 'invalid_id' }, 400);
    }
    const key = `${provider}:${id}`;
    const saved = cache.get(key);
    if (saved && saved.until > now()) return json(saved.value, saved.status);
    cache.delete(key);
    if (active >= MAX_IN_FLIGHT) return json({ error: 'temporarily_busy' }, 503, { 'Retry-After': '3' });
    active++;
    try {
      const media = await resolve(provider, id, { signal: request.signal, now });
      const ttlMs = Math.min(120_000, media.cacheTtlSeconds * 1000, Date.parse(media.expiresAt) - now() - 30_000);
      if (ttlMs > 0) remember(key, media, 200, ttlMs);
      return json(media);
    } catch (error) {
      const code = error instanceof PublicMediaUnavailable ? error.code : 'source_unavailable';
      if (code === 'untrusted_media_host') {
        console.warn('media_source_variant', { provider, id, host: error.mediaHost, pathPrefix: error.mediaPathPrefix });
      }
      const value = {
        error: code, fallback: 'official_embed',
        ...(code === 'untrusted_media_host' ? { sourceVariant: { host: error.mediaHost, pathPrefix: error.mediaPathPrefix } } : {}),
      };
      if (code !== 'request_aborted') remember(key, value, 502, ERROR_TTL_MS);
      return json(value, 502);
    } finally {
      active--;
    }
  };
}

export const handleMediaApi = createMediaApi();
