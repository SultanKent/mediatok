// Provider identities stay separate: an Instagram shortcode is not a YouTube ID.
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const TIKTOK_ID = /^\d{15,25}$/;
const INSTAGRAM_ID = /^[A-Za-z0-9_-]{5,32}$/;
const BILIBILI_ID = /^BV[0-9A-Za-z]{10}$/;
const PROVIDERS = new Set(['youtube', 'tiktok', 'instagram', 'bilibili', 'local']);

function mediaUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const input = value.trim();
  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    return url;
  } catch { return null; }
}

export function parseMediaLink(value) {
  const url = mediaUrl(value);
  if (!url) return null;
  const hostname = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);

  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com', 'youtu.be', 'www.youtu.be'].includes(hostname)) {
    let id;
    if (hostname === 'youtu.be' || hostname === 'www.youtu.be') {
      if (parts.length === 1) id = parts[0];
    } else if (parts.length === 1 && parts[0] === 'watch') id = url.searchParams.get('v');
    else if (parts.length === 2 && ['shorts', 'embed', 'live'].includes(parts[0])) id = parts[1];
    if (!YOUTUBE_ID.test(id || '')) return null;
    return { provider: 'youtube', externalId: id, youtubeId: id, url: `https://www.youtube.com/watch?v=${id}` };
  }

  if (['tiktok.com', 'www.tiktok.com', 'm.tiktok.com'].includes(hostname)) {
    if (parts.length !== 3 || !/^@[A-Za-z0-9._]{1,64}$/.test(parts[0]) || parts[1] !== 'video' || !TIKTOK_ID.test(parts[2])) return null;
    const username = parts[0];
    const id = parts[2]; // Never convert TikTok's large integer identifiers to Number.
    return {
      provider: 'tiktok', externalId: id, tiktokId: id,
      url: `https://www.tiktok.com/${username}/video/${id}`,
      channel: username, channelUrl: `https://www.tiktok.com/${username}`,
    };
  }

  if (['instagram.com', 'www.instagram.com', 'm.instagram.com'].includes(hostname)) {
    if (parts.length !== 2 || !['reel', 'p'].includes(parts[0]) || !INSTAGRAM_ID.test(parts[1])) return null;
    const id = parts[1];
    return { provider: 'instagram', externalId: id, instagramId: id, url: `https://www.instagram.com/${parts[0]}/${id}/` };
  }

  if (['bilibili.com', 'www.bilibili.com', 'm.bilibili.com'].includes(hostname)) {
    const id = parts[0] === 'video' ? parts[1] : null;
    if (!BILIBILI_ID.test(id || '')) return null;
    return { provider: 'bilibili', externalId: id, bilibiliId: id, url: `https://www.bilibili.com/video/${id}/` };
  }
  // Short TikTok links need an official redirect/oEmbed resolution before use.
  return null;
}

export function providerOf(item) {
  if (!item || item.local === true) return 'local';
  if (PROVIDERS.has(item.provider)) return item.provider;
  if (item.youtubeId) return 'youtube';
  if (item.tiktokId) return 'tiktok';
  if (item.instagramId) return 'instagram';
  if (item.bilibiliId) return 'bilibili';
  return parseMediaLink(item.url)?.provider || 'local';
}

export function providerLabel(provider) {
  return { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', bilibili: 'Bilibili', local: 'Моё видео' }[provider] || 'Видео';
}

export function mediaKey(item) {
  const provider = providerOf(item);
  const externalId = provider === 'youtube' ? item?.youtubeId
    : provider === 'tiktok' ? item?.tiktokId
      : provider === 'instagram' ? item?.instagramId
        : provider === 'bilibili' ? item?.bilibiliId : item?.id || item?.src;
  if (externalId || item?.externalId) return `${provider}:${externalId || item.externalId}`;
  const parsed = parseMediaLink(item?.url);
  return `${provider}:${(parsed?.provider === provider ? parsed.externalId : '') || item?.id || ''}`;
}
