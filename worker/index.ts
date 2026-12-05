import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { handleMediaApi } from "../lib/media-api.mjs";
import { loadTikTokComments } from "../lib/tiktok-comments.mjs";
import { INDEXNOW_KEY, renderRobotsTxt, renderSeoPage, renderSitemapXml } from "../lib/seo-pages";
import mediatokHtml from "../public/index.html?raw";

const worker = {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/comments/')) {
      const id = /^\/api\/comments\/tiktok\/(\d{16,22})$/.exec(url.pathname)?.[1];
      if (request.method !== 'GET') return new Response(null, { status: 405 });
      if (!id || url.search) return new Response(null, { status: 400 });
      try {
        return Response.json({ comments: await loadTikTokComments(id) }, { headers: { 'Cache-Control': 'public, max-age=60' } });
      } catch {
        return Response.json({ error: 'source_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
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
