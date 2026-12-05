import { resolvedStreamUrl } from './media-player.js';

// A canvas can display a frame from a public cross-origin video without reading
// its pixels back. Keep the decoded image in memory, never the signed video URL.
const frames = new Map();
const retryAfter = new Map();
const queue = [];
let active = 0;

async function capture(provider, id) {
  const response = await fetch(`/api/media/${provider}/${id}`, { signal: AbortSignal.timeout(6500) });
  if (!response.ok) throw new Error('Stream unavailable');
  const result = await response.json();
  const src = result.id === id && result.provider === provider && resolvedStreamUrl(result, provider);
  if (!src) throw new Error('Stream unavailable');
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(false), 8000);
      function finish(ok) {
        clearTimeout(timer);
        video.onloadeddata = video.onseeked = video.onerror = null;
        ok ? resolve() : reject(new Error('Frame unavailable'));
      }
      video.onerror = () => finish(false);
      video.onloadeddata = () => {
        if (Number.isFinite(video.duration) && video.duration > 0.1) {
          video.onseeked = () => finish(true);
          video.currentTime = Math.min(0.5, video.duration / 3);
        } else finish(true);
      };
      video.src = src;
    });
    if (!video.videoWidth || !video.videoHeight) throw new Error('Empty frame');
    const scale = Math.min(1, 360 / Math.max(video.videoWidth, video.videoHeight));
    const frame = document.createElement('canvas');
    frame.width = Math.max(1, Math.round(video.videoWidth * scale));
    frame.height = Math.max(1, Math.round(video.videoHeight * scale));
    frame.getContext('2d').drawImage(video, 0, 0, frame.width, frame.height);
    return frame;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

async function cover(img) {
  const { coverProvider: provider, coverId: id, coverArt: art } = img.dataset;
  const key = `${provider}:${id}`;
  const label = img.parentElement?.querySelector('.art-cover-label');
  try {
    let frame = frames.get(key);
    if (!frame) {
      if (Date.now() < (retryAfter.get(key) || 0)) throw new Error('Recently unavailable');
      frame = await capture(provider, id);
      frames.set(key, frame);
      if (frames.size > 64) frames.delete(frames.keys().next().value);
    }
    if (!img.isConnected) return;
    const copy = document.createElement('canvas');
    copy.width = frame.width;
    copy.height = frame.height;
    copy.getContext('2d').drawImage(frame, 0, 0);
    copy.setAttribute('aria-hidden', 'true');
    img.replaceWith(copy);
    if (label) label.hidden = true;
  } catch {
    if (!retryAfter.has(key) || retryAfter.get(key) <= Date.now()) retryAfter.set(key, Date.now() + 60000);
    if (!img.isConnected) return;
    img.style.opacity = '';
    img.src = art;
    if (label) label.hidden = false;
  }
}

function pump() {
  while (active < 2 && queue.length) {
    const img = queue.shift();
    if (!img.isConnected) continue;
    active++;
    cover(img).finally(() => { active--; pump(); });
  }
}

const visible = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.target.isConnected || entry.isIntersecting) visible.unobserve(entry.target);
    if (entry.isIntersecting) queue.push(entry.target);
  }
  pump();
});

export function requestCoverFrame(img) {
  if (!img.dataset.coverProvider || !img.dataset.coverId) return false;
  if (navigator.connection?.saveData) return false;
  visible.observe(img);
  return true;
}
