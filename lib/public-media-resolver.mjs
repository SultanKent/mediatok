/**
 * Public, logged-out HTML only. No private APIs, cookies, authentication,
 * browser-state extraction, arbitrary proxy destinations, or executable HTML.
 * A returned signed URL is a candidate, not proof of cross-context playback.
 */

export const MAX_HTML_BYTES = 5 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_CACHE_SECONDS = 120;
const EXPIRY_MARGIN_SECONDS = 30;
const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);
const TIKTOK_MEDIA_HOSTS = new Set(['v16-webapp-prime.tiktok.com']);
const INSTAGRAM_MEDIA_HOST = /^scontent(?:-[a-z0-9-]+)?\.cdninstagram\.com$/;

export class PublicMediaUnavailable extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'PublicMediaUnavailable';
    this.code = code;
  }
}

function fail(code, message) { throw new PublicMediaUnavailable(code, message); }
function untrustedMedia(url) {
  const error = new PublicMediaUnavailable('untrusted_media_host');
  // Diagnostic origin/path shape only: never log signed query strings or HTML.
  error.mediaHost = url.hostname;
  error.mediaPathPrefix = url.pathname.split('/').slice(0, 5).join('/');
  throw error;
}
function providerName(provider) {
  if (provider === 'tiktok') return provider;
  if (provider === 'instagram' || provider === 'reels') return 'instagram';
  fail('unsupported_provider');
}
function checkedId(provider, id) {
  const pattern = provider === 'tiktok' ? /^\d{16,22}$/ : /^[A-Za-z0-9_-]{5,32}$/;
  if (typeof id !== 'string' || !pattern.test(id)) fail('invalid_id');
  return id;
}
function nowMilliseconds(now) {
  const value = typeof now === 'function' ? now() : (now ?? Date.now());
  if (!Number.isFinite(value) || value < 0) fail('invalid_clock');
  return value;
}
function text(value, limit = 200) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}
function positiveNumber(value, max) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max ? value : null;
}
function publicHandle(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_.]{1,64}$/.test(value)) fail('invalid_author');
  return value;
}
function htmlWithinLimit(html, maxBytes = MAX_HTML_BYTES) {
  if (typeof html !== 'string' || !html) fail('no_public_media');
  if (html.length > maxBytes || new TextEncoder().encode(html).byteLength > maxBytes) fail('html_too_large');
}
function parsedUrl(value, code = 'invalid_media_url') {
  if (typeof value !== 'string' || value.length > 16_384) fail(code);
  let url;
  try { url = new URL(value); } catch { fail(code); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) fail(code);
  return url;
}

export function publicPageUrl(provider, id) {
  provider = providerName(provider);
  checkedId(provider, id);
  return provider === 'tiktok'
    ? `https://www.tiktok.com/@_/video/${id}`
    : `https://www.instagram.com/reel/${id}/embed/`;
}

/** Validate caller URLs without ever fetching their untrusted host or path. */
export function identifyPublicSource(value) {
  const url = parsedUrl(value, 'invalid_source_url');
  let match;
  if (['www.tiktok.com', 'tiktok.com'].includes(url.hostname)) {
    match = /^\/@([A-Za-z0-9_.]{1,64})\/video\/(\d{16,22})\/?$/.exec(url.pathname);
    if (match) return { provider: 'tiktok', id: match[2], sourceUrl: publicPageUrl('tiktok', match[2]) };
  }
  if (['www.instagram.com', 'instagram.com'].includes(url.hostname)) {
    match = /^\/(?:[A-Za-z0-9_.]{1,64}\/)?reel\/([A-Za-z0-9_-]{5,32})\/(?:embed\/?)?$/.exec(url.pathname);
    if (match) return { provider: 'instagram', id: match[1], sourceUrl: publicPageUrl('instagram', match[1]) };
  }
  fail('invalid_source_url');
}

function expiryResult(seconds, now) {
  const time = nowMilliseconds(now);
  if (!Number.isSafeInteger(seconds) || seconds <= 0) fail('unknown_expiry');
  const remaining = Math.floor(seconds - time / 1000) - EXPIRY_MARGIN_SECONDS;
  if (remaining <= 0) fail('expired_media');
  // The public samples expire within hours. Do not silently cache a bogus date.
  if (seconds * 1000 - time > 7 * 24 * 60 * 60 * 1000) fail('invalid_expiry');
  return {
    expiresAt: new Date(seconds * 1000).toISOString(),
    cacheTtlSeconds: Math.min(MAX_CACHE_SECONDS, remaining),
  };
}

export function validateMediaUrl(provider, value, { now } = {}) {
  provider = providerName(provider);
  const url = parsedUrl(value);
  // Public sources may be submitted as http; video playback must use TLS.
  if (url.protocol !== 'https:' || url.hash) fail('invalid_media_url');
  let expiry;
  if (provider === 'tiktok') {
    if (!TIKTOK_MEDIA_HOSTS.has(url.hostname) || !url.pathname.startsWith('/video/tos/')) untrustedMedia(url);
    if (url.searchParams.get('mime_type') !== 'video_mp4') fail('unsupported_media_format');
    const values = url.searchParams.getAll('expire');
    if (values.length !== 1 || !/^\d{10}$/.test(values[0])) fail('unknown_expiry');
    expiry = Number(values[0]);
  } else {
    if (!INSTAGRAM_MEDIA_HOST.test(url.hostname) || !/^\/(?:o1\/)?v\//.test(url.pathname)) untrustedMedia(url);
    if (!url.pathname.endsWith('.mp4')) fail('unsupported_media_format');
    const values = url.searchParams.getAll('oe');
    if (values.length !== 1 || !/^[a-fA-F0-9]{8}$/.test(values[0])) fail('unknown_expiry');
    expiry = Number.parseInt(values[0], 16);
  }
  return { mediaUrl: url.href, ...expiryResult(expiry, now) };
}

function attribute(tag, name) {
  const pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^\"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = pattern.exec(tag);
  return match ? match[1] ?? match[2] ?? match[3] : null;
}
function scriptTexts(html) {
  return html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi);
}
function jsonParse(value) {
  try { return JSON.parse(value); } catch { fail('invalid_public_payload'); }
}

export function extractTikTokPublicMedia(html, id, { now } = {}) {
  checkedId('tiktok', id);
  htmlWithinLimit(html);
  let payload;
  for (const script of scriptTexts(html)) {
    if (attribute(script[1], 'id') !== '__UNIVERSAL_DATA_FOR_REHYDRATION__') continue;
    if (payload) fail('ambiguous_public_payload');
    if (attribute(script[1], 'type') !== 'application/json') fail('invalid_public_payload');
    payload = jsonParse(script[2]);
  }
  if (!payload) fail('no_public_media');
  const detail = payload?.__DEFAULT_SCOPE__?.['webapp.video-detail'];
  if (!detail || detail.statusCode !== 0) fail('source_unavailable');
  const item = detail.itemInfo?.itemStruct;
  if (!item || item.id !== id) fail('source_id_mismatch');
  if (item.privateItem || item.secret || item.forFriend || item.isProhibited || item.takeDown || item.isReviewing) fail('source_unavailable');
  const video = item.video;
  if (!video || typeof video.playAddr !== 'string') fail('no_public_media');
  if (video.format && video.format !== 'mp4') fail('unsupported_media_format');
  const handle = publicHandle(item.author?.uniqueId);
  return {
    provider: 'tiktok',
    id,
    ...validateMediaUrl('tiktok', video.playAddr, { now }),
    sourceUrl: `https://www.tiktok.com/@${handle}/video/${id}`,
    author: { name: text(item.author?.nickname, 100) || handle, handle, url: `https://www.tiktok.com/@${handle}` },
    title: text(item.desc, 500),
    durationSeconds: positiveNumber(video.duration, 86_400),
    width: positiveNumber(video.width, 16_384),
    height: positiveNumber(video.height, 16_384),
  };
}

/**
 * Instagram's public /reel/{shortcode}/embed/ currently supplies contextJSON.
 * Only that JSON literal is decoded. No eval, ServerJS, GraphQL or private API.
 * Regular logged-out Reel pages often have only a poster and correctly fail.
 */
export function extractInstagramPublicMedia(html, id, { now } = {}) {
  checkedId('instagram', id);
  htmlWithinLimit(html);
  const candidates = [];
  for (const script of scriptTexts(html)) {
    if (!script[2].includes('"contextJSON"')) continue;
    const matches = script[2].matchAll(/"contextJSON"\s*:\s*("(?:\\.|[^"\\])*")/g);
    for (const match of matches) {
      const decoded = jsonParse(match[1]);
      if (typeof decoded !== 'string') fail('invalid_public_payload');
      const payload = jsonParse(decoded);
      const item = payload?.gql_data?.shortcode_media;
      if (!item) continue;
      if (item.shortcode !== id || payload?.context?.shortcode !== id) fail('source_id_mismatch');
      if (payload.context.copyright_blocked || item.owner?.is_private || item.is_video !== true || item.__typename !== 'GraphVideo') fail('source_unavailable');
      candidates.push(item);
    }
  }
  if (!candidates.length) fail('no_public_media');
  if (candidates.length !== 1) fail('ambiguous_public_payload');
  const item = candidates[0];
  const versions = Array.isArray(item.video_versions) ? item.video_versions : [];
  const urls = [item.video_url, ...versions.map(version => version?.url)];
  let stream, firstError;
  for (const url of urls) {
    if (typeof url !== 'string') continue;
    try {
      stream = validateMediaUrl('instagram', url, { now });
      break;
    } catch (error) { firstError ??= error; }
  }
  if (!stream) {
    if (firstError) throw firstError;
    fail('no_public_media');
  }
  const handle = publicHandle(item.owner?.username);
  const caption = item.edge_media_to_caption?.edges?.[0]?.node?.text;
  return {
    provider: 'instagram',
    id,
    ...stream,
    sourceUrl: `https://www.instagram.com/${handle}/reel/${id}/`,
    author: { name: text(item.owner?.full_name, 100) || handle, handle, url: `https://www.instagram.com/${handle}/` },
    title: text(caption, 500),
    durationSeconds: positiveNumber(item.video_duration, 86_400),
    width: positiveNumber(item.dimensions?.width, 16_384),
    height: positiveNumber(item.dimensions?.height, 16_384),
  };
}

function validateRedirect(value, provider, id) {
  const url = parsedUrl(value, 'unsafe_redirect');
  if (url.protocol !== 'https:' || url.search || url.hash) fail('unsafe_redirect');
  if (provider === 'tiktok') {
    if (url.hostname !== 'www.tiktok.com' || !new RegExp(`^/@[A-Za-z0-9_.]{1,64}/video/${id}/?$`).test(url.pathname)) fail('unsafe_redirect');
  } else {
    if (url.hostname !== 'www.instagram.com' || !new RegExp(`^/(?:[A-Za-z0-9_.]{1,64}/)?reel/${id}/(?:embed/?)?$`).test(url.pathname)) fail('unsafe_redirect');
  }
  return url.href;
}

async function boundedHtml(response, maxBytes, signal) {
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!HTML_TYPES.has(type)) fail('unexpected_content_type');
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > maxBytes) fail('html_too_large');
  if (!response.body?.getReader) fail('empty_response');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0, html = '';
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    while (true) {
      if (signal.aborted) fail('request_aborted');
      const { done, value } = await reader.read();
      if (signal.aborted) fail('request_aborted');
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) fail('html_too_large');
      html += decoder.decode(value, { stream: true });
    }
    return html + decoder.decode();
  } finally {
    signal.removeEventListener('abort', abort);
    try { await reader.cancel(); } catch { /* The fetch may already be aborted. */ }
    reader.releaseLock();
  }
}

/**
 * Interface for a same-origin server endpoint. Only fetches fixed public HTML
 * source hosts, follows at most two same-item redirects, and returns metadata.
 * It never fetches/proxies the media URL; native playback must handle errors.
 */
export async function resolvePublicMedia(provider, id, {
  fetchImpl = globalThis.fetch,
  now,
  signal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxHtmlBytes = MAX_HTML_BYTES,
} = {}) {
  provider = providerName(provider);
  checkedId(provider, id);
  if (typeof fetchImpl !== 'function') fail('fetch_unavailable');
  if (!Number.isInteger(maxHtmlBytes) || maxHtmlBytes < 1 || maxHtmlBytes > MAX_HTML_BYTES) fail('invalid_size_limit');
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) fail('invalid_timeout');
  if (signal?.aborted) fail('request_aborted');
  const controller = new AbortController();
  let timedOut = false, timeout;
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const task = (async () => {
    let url = publicPageUrl(provider, id);
    for (let redirects = 0; redirects <= 2; redirects++) {
      if (controller.signal.aborted) fail('request_aborted');
      // No User-Agent/Referer forgery, authorization, cookies, or platform API.
      const response = await fetchImpl(url, { method: 'GET', redirect: 'manual', credentials: 'omit', signal: controller.signal });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        if (redirects === 2) fail('too_many_redirects');
        const location = response.headers.get('location');
        if (!location) fail('unsafe_redirect');
        try { await response.body?.cancel(); } catch { /* Redirect bodies are unused. */ }
        url = validateRedirect(new URL(location, url).href, provider, id);
        continue;
      }
      if (response.status !== 200) {
        try { await response.body?.cancel(); } catch { /* The response is unavailable. */ }
        fail([401, 403, 429].includes(response.status) ? 'source_access_denied' : 'source_unavailable');
      }
      // Defense if a custom fetch implementation ignores redirect:manual.
      if (response.url && response.url !== url) validateRedirect(response.url, provider, id);
      const html = await boundedHtml(response, maxHtmlBytes, controller.signal);
      return provider === 'tiktok'
        ? extractTikTokPublicMedia(html, id, { now })
        : extractInstagramPublicMedia(html, id, { now });
    }
    fail('too_many_redirects');
  })();
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new PublicMediaUnavailable('source_timeout'));
    }, timeoutMs);
  });
  try {
    return await Promise.race([task, deadline]);
  } catch (error) {
    if (timedOut) fail('source_timeout');
    if (signal?.aborted) fail('request_aborted');
    if (error instanceof PublicMediaUnavailable) throw error;
    fail('source_fetch_failed');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
    controller.abort();
  }
}
