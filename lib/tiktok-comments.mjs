// Only short-lived public display fields are retained, keyed by the exact video.
const cache = new Map();
const pending = new Map();
export async function loadTikTokComments(id, fetchImpl = fetch) {
  if (!/^\d{16,22}$/.test(id)) throw new Error('invalid_id');
  const cached = cache.get(id);
  if (cached && cached.until > Date.now()) return cached.comments;
  if (pending.has(id)) return pending.get(id);
  if (pending.size >= 16) throw new Error('busy');
  const task = (async () => {
    const url = new URL('https://www.tiktok.com/api/comment/list/');
    url.search = new URLSearchParams({ aid: '1988', aweme_id: id, count: '20', cursor: '0' }).toString();
    const response = await fetchImpl(url, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(5500) });
    if (!response.ok) throw new Error('source_unavailable');
    const data = await response.json();
    if (data.status_code !== 0 || !Array.isArray(data.comments)) throw new Error('source_unavailable');
    const comments = data.comments.filter(c =>
      c?.aweme_id === id && c.status === 1 && !c.no_show && typeof c.cid === 'string' &&
      /^\d+$/.test(c.cid) && typeof c.text === 'string' && c.text.trim()
    ).slice(0,20).map(c => ({
      id: c.cid, text: c.text.trim().slice(0,4000),
      author: String(c.user?.nickname || c.user?.unique_id || 'Пользователь TikTok').slice(0,120)
    }));
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    cache.set(id, { comments, until: Date.now() + 120000 });
    return comments;
  })();
  pending.set(id, task);
  try { return await task; } finally { pending.delete(id); }
}
