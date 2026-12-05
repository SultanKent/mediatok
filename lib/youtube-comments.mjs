// Official YouTube Data API v3 comment & reply thread loader (paginated, bounded cache).
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const YT_PARENT_ID = /^[A-Za-z0-9._-]{8,64}$/;
const YT_TOKEN = /^[A-Za-z0-9_+=/~.:-]{1,1024}$/;
const SAFE_AVATAR = /^https:\/\/(?:yt3\.ggpht\.com|yt3\.googleusercontent\.com|lh3\.googleusercontent\.com)\//;
const MAX_CACHE = 256;
const TTL_MS = 180_000;

/** @type {Map<string, { value: any, until: number }>} */
const cache = new Map();

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.until) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  if (cache.size >= MAX_CACHE) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  cache.set(key, { value, until: Date.now() + TTL_MS });
}

function safeAvatar(raw) {
  const s = String(raw || '').trim();
  return SAFE_AVATAR.test(s) ? s : '';
}

function parseTimestamp(iso) {
  const ts = Date.parse(String(iso || ''));
  return Number.isFinite(ts) && ts > 0 ? ts : 0;
}

function mapSnippet(id, sn) {
  if (!sn || typeof sn !== 'object') return null;
  const text = String(sn.textOriginal || sn.textDisplay || '').trim().slice(0, 1500);
  if (!text) return null;
  const author = String(sn.authorDisplayName || 'YouTube').replace(/^@/, '').trim().slice(0, 60) || 'YouTube';
  const avatar = safeAvatar(sn.authorProfileImageUrl);
  const likes = Math.max(0, Number(sn.likeCount) || 0);
  const at = parseTimestamp(sn.publishedAt);
  const out = { id: String(id || ''), author, text };
  if (avatar) out.avatar = avatar;
  if (likes > 0) out.likes = likes;
  if (at > 0) out.at = at;
  return out;
}

/**
 * Load paginated YouTube comments (50 per page) via official YouTube Data API v3.
 * @param {string} videoId
 * @param {{ apiKey?: string, pageToken?: string, order?: string, fetchImpl?: typeof fetch }} opts
 */
export async function loadYouTubeComments(videoId, opts = {}) {
  if (!YT_ID.test(String(videoId || ''))) throw new Error('invalid_id');
  const apiKey = String(opts.apiKey || '').trim();
  if (!apiKey) throw new Error('missing_api_key');

  const order = opts.order === 'time' ? 'time' : 'relevance';
  const pageToken = opts.pageToken ? String(opts.pageToken).trim() : '';
  if (pageToken && !YT_TOKEN.test(pageToken)) throw new Error('invalid_page_token');

  const cacheKey = `yt:${videoId}:${order}:${pageToken}`;
  const hit = cacheGet(cacheKey);
  if (hit) return hit;

  const fetchImpl = opts.fetchImpl || fetch;
  const threadsUrl = new URL('https://www.googleapis.com/youtube/v3/commentThreads');
  threadsUrl.searchParams.set('part', 'snippet,replies');
  threadsUrl.searchParams.set('videoId', videoId);
  threadsUrl.searchParams.set('maxResults', '50');
  threadsUrl.searchParams.set('order', order);
  threadsUrl.searchParams.set('textFormat', 'plainText');
  threadsUrl.searchParams.set('key', apiKey);
  if (pageToken) threadsUrl.searchParams.set('pageToken', pageToken);

  let statsPromise = null;
  if (!pageToken) {
    const statsUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    statsUrl.searchParams.set('part', 'statistics');
    statsUrl.searchParams.set('id', videoId);
    statsUrl.searchParams.set('key', apiKey);
    statsPromise = fetchImpl(statsUrl, { signal: AbortSignal.timeout(5500) })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null);
  }

  const res = await fetchImpl(threadsUrl, { signal: AbortSignal.timeout(6500) });
  if (res.status === 403 || res.status === 404) {
    const errBody = await res.json().catch(() => null);
    const reason = errBody?.error?.errors?.[0]?.reason || '';
    if (reason === 'commentsDisabled') {
      const disabled = { comments: [], total: 0, nextPageToken: null, disabled: true };
      cacheSet(cacheKey, disabled);
      return disabled;
    }
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      throw new Error('quota_exceeded');
    }
    throw new Error('source_unavailable');
  }
  if (!res.ok) throw new Error('source_unavailable');

  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  const comments = [];
  const seen = new Set();

  for (const item of items) {
    const top = item?.snippet?.topLevelComment;
    const cid = String(top?.id || item?.id || '');
    if (!cid || seen.has(cid)) continue;
    const mapped = mapSnippet(cid, top?.snippet);
    if (!mapped) continue;
    seen.add(cid);

    const totalReplies = Math.max(0, Number(item?.snippet?.totalReplyCount) || 0);
    const rawReplies = Array.isArray(item?.replies?.comments) ? item.replies.comments : [];
    const replies = [];
    for (const r of rawReplies) {
      const sub = mapSnippet(r?.id, r?.snippet);
      if (sub) replies.push(sub);
    }
    // YouTube returns embedded replies newest-first; show chronologically oldest-first in thread.
    replies.reverse();
    if (replies.length) mapped.replies = replies;
    if (totalReplies > 0) mapped.rcount = totalReplies;
    comments.push(mapped);
  }

  let total = comments.length;
  if (statsPromise) {
    const stats = await statsPromise;
    const count = Number(stats?.items?.[0]?.statistics?.commentCount);
    if (Number.isFinite(count) && count >= 0) total = count;
  }

  const nextPageToken = typeof data?.nextPageToken === 'string' && YT_TOKEN.test(data.nextPageToken)
    ? data.nextPageToken
    : null;

  const result = { comments, total, nextPageToken, order };
  cacheSet(cacheKey, result);
  return result;
}

/**
 * Load paginated nested replies for a specific YouTube comment thread.
 * @param {string} parentId
 * @param {{ apiKey?: string, pageToken?: string, fetchImpl?: typeof fetch }} opts
 */
export async function loadYouTubeReplies(parentId, opts = {}) {
  if (!YT_PARENT_ID.test(String(parentId || ''))) throw new Error('invalid_id');
  const apiKey = String(opts.apiKey || '').trim();
  if (!apiKey) throw new Error('missing_api_key');

  const pageToken = opts.pageToken ? String(opts.pageToken).trim() : '';
  if (pageToken && !YT_TOKEN.test(pageToken)) throw new Error('invalid_page_token');

  const cacheKey = `ytr:${parentId}:${pageToken}`;
  const hit = cacheGet(cacheKey);
  if (hit) return hit;

  const fetchImpl = opts.fetchImpl || fetch;
  const url = new URL('https://www.googleapis.com/youtube/v3/comments');
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('parentId', parentId);
  url.searchParams.set('maxResults', '50');
  url.searchParams.set('textFormat', 'plainText');
  url.searchParams.set('key', apiKey);
  if (pageToken) url.searchParams.set('pageToken', pageToken);

  const res = await fetchImpl(url, { signal: AbortSignal.timeout(6500) });
  if (res.status === 403 || res.status === 404) {
    const errBody = await res.json().catch(() => null);
    const reason = errBody?.error?.errors?.[0]?.reason || '';
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      throw new Error('quota_exceeded');
    }
    throw new Error('source_unavailable');
  }
  if (!res.ok) throw new Error('source_unavailable');
  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  const replies = [];
  for (const r of items) {
    const sub = mapSnippet(r?.id, r?.snippet);
    if (sub) replies.push(sub);
  }
  const nextPageToken = typeof data?.nextPageToken === 'string' && YT_TOKEN.test(data.nextPageToken)
    ? data.nextPageToken
    : null;
  if (!pageToken && !nextPageToken) replies.reverse();
  const result = { replies, nextPageToken };
  cacheSet(cacheKey, result);
  return result;
}
