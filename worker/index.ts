import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { handleMediaApi } from "../lib/media-api.mjs";
import { loadTikTokComments } from "../lib/tiktok-comments.mjs";
import { loadYouTubeComments, loadYouTubeReplies } from "../lib/youtube-comments.mjs";
import { fetchBilibiliComments, searchBilibiliVideos } from "../lib/bilibili-api";
import { INDEXNOW_KEY, renderRobotsTxt, renderSeoPage, renderSitemapXml } from "../lib/seo-pages";
import mediatokHtml from "../public/index.html?raw";

const translateCache = new Map<string, string>();
const MAX_TRANSLATE_CACHE = 512;

const TRANSLATE_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function detectSourceLang(text: string): string {
  if (/[\u3040-\u30ff]/.test(text)) return "ja";
  if (/[\uac00-\ud7af]/.test(text)) return "ko";
  if (/[\u3400-\u9fff]/.test(text)) return "zh-CN";
  return "en";
}

async function tryGoogleGtx(clean: string): Promise<string | null> {
  const endpoint = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ru&dt=t&q=${encodeURIComponent(clean)}`;
  const res = await fetch(endpoint, {
    headers: { "User-Agent": TRANSLATE_UA, Accept: "application/json,*/*" },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as unknown[];
  const chunks = Array.isArray(data?.[0]) ? (data[0] as unknown[]) : [];
  const translated = chunks
    .map((part) => (Array.isArray(part) && typeof part[0] === "string" ? part[0] : ""))
    .join("")
    .trim();
  return translated || null;
}

async function tryGoogleClients5(clean: string): Promise<string | null> {
  const endpoint = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=ru&q=${encodeURIComponent(clean)}`;
  const res = await fetch(endpoint, {
    headers: { "User-Agent": TRANSLATE_UA, Accept: "application/json,*/*" },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as unknown;
  if (Array.isArray(data)) {
    const first = data[0];
    if (typeof first === "string" && first.trim()) return first.trim();
    if (Array.isArray(first) && typeof first[0] === "string" && first[0].trim()) return first[0].trim();
  }
  return null;
}

async function tryMyMemory(clean: string): Promise<string | null> {
  const sl = detectSourceLang(clean);
  const endpoint = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=${encodeURIComponent(`${sl}|ru`)}`;
  const res = await fetch(endpoint, {
    headers: { "User-Agent": TRANSLATE_UA, Accept: "application/json" },
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { responseStatus?: number; responseData?: { translatedText?: string } };
  const text = data?.responseData?.translatedText?.trim();
  if (!text || data?.responseStatus === 429 || /MYMEMORY WARNING/i.test(text)) return null;
  return text;
}

async function translateOneToRu(text: string): Promise<string> {
  const clean = text.trim().slice(0, 500);
  if (!clean) return "";
  const hit = translateCache.get(clean);
  if (hit !== undefined) return hit;
  let translated: string | null = null;
  for (const provider of [tryGoogleGtx, tryGoogleClients5, tryMyMemory]) {
    try {
      translated = await provider(clean);
      if (translated && translated.toLowerCase() !== clean.toLowerCase()) break;
    } catch { /* Try next translation provider. */ }
  }
  const result = translated || clean;
  if (translated && translated.toLowerCase() !== clean.toLowerCase()) {
    if (translateCache.size >= MAX_TRANSLATE_CACHE) {
      const firstKey = translateCache.keys().next().value;
      if (firstKey !== undefined) translateCache.delete(firstKey);
    }
    translateCache.set(clean, result);
  }
  return result;
}

const worker = {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const url = new URL(request.url);
    if (url.pathname === '/api/translate') {
      if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
      if (request.headers.get('sec-fetch-site') === 'cross-site') {
        return Response.json({ error: 'same_origin_required' }, { status: 403 });
      }
      try {
        const body = (await request.json()) as { texts?: unknown };
        if (!Array.isArray(body?.texts) || !body.texts.length || body.texts.length > 45) {
          return Response.json({ error: 'invalid_request' }, { status: 400 });
        }
        const texts = body.texts.map((t) => (typeof t === 'string' ? t.trim().slice(0, 500) : ''));
        const translations = await Promise.all(texts.map((t) => (t ? translateOneToRu(t).catch(() => t) : Promise.resolve(''))));
        return Response.json({ translations }, { headers: { 'Cache-Control': 'private, max-age=300' } });
      } catch {
        return Response.json({ error: 'translate_failed' }, { status: 502 });
      }
    }
    if (url.pathname.startsWith('/api/comments/')) {
      if (request.method !== 'GET') return new Response(null, { status: 405 });
      const ytVideoId = /^\/api\/comments\/youtube\/([A-Za-z0-9_-]{11})$/.exec(url.pathname)?.[1];
      if (ytVideoId) {
        if (request.headers.get('sec-fetch-site') === 'cross-site') {
          return Response.json({ error: 'same_origin_required' }, { status: 403 });
        }
        const pageToken = url.searchParams.get('pageToken') || '';
        const order = url.searchParams.get('order') === 'time' ? 'time' : 'relevance';
        try {
          const data = await loadYouTubeComments(ytVideoId, {
            apiKey: env.YOUTUBE_API_KEY,
            pageToken,
            order,
          });
          return Response.json(data, { headers: { 'Cache-Control': 'public, max-age=180' } });
        } catch (err) {
          const code = err instanceof Error ? err.message : 'source_unavailable';
          const status = code === 'invalid_id' || code === 'invalid_page_token' ? 400 : 503;
          return Response.json({ error: code }, { status, headers: { 'Cache-Control': 'no-store' } });
        }
      }
      const ytParentId = /^\/api\/comments\/youtube-replies\/([A-Za-z0-9._-]{8,64})$/.exec(url.pathname)?.[1];
      if (ytParentId) {
        if (request.headers.get('sec-fetch-site') === 'cross-site') {
          return Response.json({ error: 'same_origin_required' }, { status: 403 });
        }
        const pageToken = url.searchParams.get('pageToken') || '';
        try {
          const data = await loadYouTubeReplies(ytParentId, {
            apiKey: env.YOUTUBE_API_KEY,
            pageToken,
          });
          return Response.json(data, { headers: { 'Cache-Control': 'public, max-age=180' } });
        } catch (err) {
          const code = err instanceof Error ? err.message : 'source_unavailable';
          const status = code === 'invalid_id' || code === 'invalid_page_token' ? 400 : 503;
          return Response.json({ error: code }, { status, headers: { 'Cache-Control': 'no-store' } });
        }
      }
      const biliAid = /^\/api\/comments\/bilibili\/(\d{1,18})$/.exec(url.pathname)?.[1];
      if (biliAid && !url.search) {
        try {
          return Response.json(await fetchBilibiliComments(biliAid), { headers: { 'Cache-Control': 'public, max-age=180' } });
        } catch {
          return Response.json({ error: 'source_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
        }
      }
      const id = /^\/api\/comments\/tiktok\/(\d{16,22})$/.exec(url.pathname)?.[1];
      if (!id || url.search) return new Response(null, { status: 400 });
      try {
        return Response.json({ comments: await loadTikTokComments(id) }, { headers: { 'Cache-Control': 'public, max-age=60' } });
      } catch {
        return Response.json({ error: 'source_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
    }
    if (url.pathname === '/api/bilibili/search') {
      if (request.method !== 'GET') return new Response(null, { status: 405 });
      if (request.headers.get('sec-fetch-site') === 'cross-site') {
        return Response.json({ error: 'same_origin_required' }, { status: 403 });
      }
      const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
      const page = Math.max(1, Math.min(5, Math.floor(Number(url.searchParams.get('page')) || 1)));
      if (!q) return Response.json({ error: 'empty_query' }, { status: 400 });
      try {
        return Response.json({ items: await searchBilibiliVideos(q, page) }, { headers: { 'Cache-Control': 'public, max-age=180' } });
      } catch {
        return Response.json({ error: 'search_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
    }
    if (url.pathname.startsWith('/api/cover/')) {
      const id = /^\/api\/cover\/tiktok\/(\d{16,22})$/.exec(url.pathname)?.[1];
      if (!id || request.method !== 'GET') return new Response(null, { status: 404 });
      try {
        const endpoint = new URL('https://www.tiktok.com/oembed');
        endpoint.searchParams.set('url', `https://www.tiktok.com/@_/video/${id}`);
        const response = await fetch(endpoint, { signal: AbortSignal.timeout(3000) });
        if (response.ok) {
          const data = await response.json() as { thumbnail_url?: string };
          const image = new URL(data.thumbnail_url || '');
          if (image.protocol === 'https:' && !image.username && !image.password &&
              /\.(?:tiktokcdn(?:-us|-eu)?\.com|tiktokcdn\.eu|tiktokv\.com)$/.test(image.hostname)) {
            return new Response(null, { status: 302, headers: { Location: image.href, 'Cache-Control': 'public, max-age=300' } });
          }
        }
      } catch { /* The card already has a local cover. */ }
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'public, max-age=120' } });
    }
    if (url.pathname.startsWith('/api/media/')) {
      const response = await handleMediaApi(request);
      if (response) return response;
    }
    if (['GET', 'HEAD'].includes(request.method)) {
      if (url.pathname === '/robots.txt') return renderRobotsTxt();
      if (url.pathname === '/sitemap.xml') return renderSitemapXml();
      if (url.pathname === `/${INDEXNOW_KEY}.txt`) {
        return new Response(INDEXNOW_KEY, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
      const seoHtml = renderSeoPage(url.pathname, mediatokHtml);
      if (seoHtml) {
        return new Response(request.method === 'HEAD' ? null : seoHtml, {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
        });
      }
    }
    let binding = ctx.props?.CONNECTORS;
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
};

export default worker;
