import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  MAX_HTML_BYTES, PublicMediaUnavailable, publicPageUrl, identifyPublicSource,
  extractTikTokPublicMedia, extractInstagramPublicMedia, validateMediaUrl,
  resolvePublicMedia,
} from '../lib/public-media-resolver.mjs';

const ttId = '7691519137155190017';
const igId = 'DcYdiobTu5R';
const now = Date.parse('2026-12-05T03:00:00Z');
const ttHtml = await readFile(new URL('./fixtures/tiktok-public.html', import.meta.url), 'utf8');
const igHtml = await readFile(new URL('./fixtures/instagram-public-embed.html', import.meta.url), 'utf8');
const expectedError = code => error => error instanceof PublicMediaUnavailable && error.code === code;
const htmlResponse = (body, headers = {}) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });

test('parses observed public TikTok payload with exact identity, canonical credit and signed expiry', () => {
  const result = extractTikTokPublicMedia(ttHtml, ttId, { now });
  assert.equal(result.id, ttId);
  assert.equal(result.author.handle, 'greedm7');
  assert.equal(result.author.name, '𝖌𝖗𝖊𝖊𝖉𝖒𝟟');
  assert.equal(result.sourceUrl, `https://www.tiktok.com/@greedm7/video/${ttId}`);
  assert.equal(result.durationSeconds, 61);
  assert.deepEqual([result.width, result.height], [576, 1024]);
  assert.equal(result.expiresAt, '2026-12-06T21:29:33.000Z');
  assert.equal(result.cacheTtlSeconds, 120);
});

test('parses observed Instagram embed contextJSON without executing the script', () => {
  globalThis.__resolverScriptExecuted = false;
  const result = extractInstagramPublicMedia(igHtml.replace('<script>', '<script>globalThis.__resolverScriptExecuted=true;'), igId, { now });
  assert.equal(globalThis.__resolverScriptExecuted, false);
  delete globalThis.__resolverScriptExecuted;
  assert.equal(result.provider, 'instagram');
  assert.equal(result.author.handle, 'animeindian_official');
  assert.equal(result.sourceUrl, `https://www.instagram.com/animeindian_official/reel/${igId}/`);
  assert.equal(result.durationSeconds, 39.36);
  assert.deepEqual([result.width, result.height], [640, 1136]);
  assert.equal(result.expiresAt, '2026-12-06T08:10:00.000Z');
  assert.equal(result.cacheTtlSeconds, 120);
});

test('uses a valid alternative MP4 from the same Reel when the main stream expired', () => {
  const mediaUrl = extractInstagramPublicMedia(igHtml, igId, { now }).mediaUrl;
  const expired = mediaUrl.replace('6B151858', '00000001');
  const fixture = igHtml.replace(mediaUrl, expired + '\\"' + ', \\"video_versions\\": [{\\"url\\": \\"' + mediaUrl + '\\"}], \\"unused\\": \\"');
  assert.equal(extractInstagramPublicMedia(fixture, igId, { now }).mediaUrl, mediaUrl);
});

test('requires matching requested IDs, even when an otherwise valid video is present', () => {
  assert.throws(() => extractTikTokPublicMedia(ttHtml, '7691503280152792326', { now }), expectedError('source_id_mismatch'));
  assert.throws(() => extractInstagramPublicMedia(igHtml, 'De9Mpd9AE_Z', { now }), expectedError('source_id_mismatch'));
});

test('rejects inaccessible/private TikTok and copyright-blocked Instagram data', () => {
  assert.throws(() => extractTikTokPublicMedia(ttHtml.replace('"statusCode": 0', '"statusCode": 10204'), ttId, { now }), expectedError('source_unavailable'));
  assert.throws(() => extractTikTokPublicMedia(ttHtml.replace('"privateItem": false', '"privateItem": true'), ttId, { now }), expectedError('source_unavailable'));
  assert.throws(() => extractInstagramPublicMedia(igHtml.replace('copyright_blocked\\": false', 'copyright_blocked\\": true'), igId, { now }), expectedError('source_unavailable'));
});

test('never substitutes unrelated thumbnails or finds guessed media in regular Instagram pages', () => {
  assert.throws(() => extractInstagramPublicMedia('<meta property="og:image" content="https://example.com/image.jpg"><script type="application/json">{"shortcode":"DcYdiobTu5R","poster":"https://example.com/file.mp4"}</script>', igId, { now }), expectedError('no_public_media'));
  assert.throws(() => extractTikTokPublicMedia('<script id="other">{"playAddr":"https://example.com"}</script>', ttId, { now }), expectedError('no_public_media'));
});

test('malformed or duplicated public payloads fail closed', () => {
  assert.throws(() => extractTikTokPublicMedia('<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">{broken}</script>', ttId, { now }), expectedError('invalid_public_payload'));
  assert.throws(() => extractTikTokPublicMedia(ttHtml + ttHtml, ttId, { now }), expectedError('ambiguous_public_payload'));
  assert.throws(() => extractInstagramPublicMedia(igHtml + igHtml, igId, { now }), expectedError('ambiguous_public_payload'));
  assert.throws(() => extractTikTokPublicMedia('x'.repeat(MAX_HTML_BYTES + 1), ttId, { now }), expectedError('html_too_large'));
});

test('accepts only fixed public source patterns and upgrades submitted http to https', () => {
  assert.equal(publicPageUrl('tiktok', ttId), `https://www.tiktok.com/@_/video/${ttId}`);
  assert.equal(publicPageUrl('reels', igId), `https://www.instagram.com/reel/${igId}/embed/`);
  assert.equal(identifyPublicSource(`http://tiktok.com/@greedm7/video/${ttId}`).sourceUrl, publicPageUrl('tiktok', ttId));
  for (const value of [`https://www.tiktok.com.evil.test/@greedm7/video/${ttId}`, `https://user@www.tiktok.com/@greedm7/video/${ttId}`, 'http://127.0.0.1/secret', 'file:///etc/passwd']) {
    assert.throws(() => identifyPublicSource(value), expectedError('invalid_source_url'));
  }
  assert.throws(() => publicPageUrl('tiktok', `${ttId}/../../api`), expectedError('invalid_id'));
});

test('media URLs require observed CDN families, https, supported paths and formats', () => {
  const original = extractTikTokPublicMedia(ttHtml, ttId, { now }).mediaUrl;
  for (const url of [original.replace('https:', 'http:'), original.replace('https://', 'https://user@'), `${original}#fragment`]) {
    assert.throws(() => validateMediaUrl('tiktok', url, { now }), expectedError('invalid_media_url'));
  }
  for (const url of [original.replace('v16-webapp-prime.tiktok.com', 'evil.test'), original.replace('v16-webapp-prime.tiktok.com', 'v16-webapp-prime.tiktok.com.evil.test'), original.replace('/video/tos/', '/private/')]) {
    assert.throws(() => validateMediaUrl('tiktok', url, { now }), expectedError('untrusted_media_host'));
  }
  assert.throws(() => validateMediaUrl('tiktok', original.replace('video_mp4', 'text_html'), { now }), expectedError('unsupported_media_format'));
  const instagram = extractInstagramPublicMedia(igHtml, igId, { now }).mediaUrl;
  assert.throws(() => validateMediaUrl('instagram', instagram.replace('cdninstagram.com', 'cdninstagram.com.evil.test'), { now }), expectedError('untrusted_media_host'));
  assert.throws(() => validateMediaUrl('instagram', instagram.replace('.mp4', '.html'), { now }), expectedError('unsupported_media_format'));
});

test('expiry is mandatory, unambiguous, future bounded, and shortens cache near expiration', () => {
  const original = extractTikTokPublicMedia(ttHtml, ttId, { now }).mediaUrl;
  assert.throws(() => validateMediaUrl('tiktok', original.replace(/&expire=\d+/, ''), { now }), expectedError('unknown_expiry'));
  assert.throws(() => validateMediaUrl('tiktok', `${original}&expire=1796592573`, { now }), expectedError('unknown_expiry'));
  assert.throws(() => validateMediaUrl('tiktok', original, { now: Date.parse('2026-12-07T00:00:00Z') }), expectedError('expired_media'));
  assert.throws(() => validateMediaUrl('tiktok', original.replace('1796592573', '1996592573'), { now }), expectedError('invalid_expiry'));
  assert.equal(validateMediaUrl('tiktok', original, { now: Date.parse('2026-12-06T21:28:33Z') }).cacheTtlSeconds, 30);
});

test('accepts the canonical Instagram CDN host observed in production without accepting lookalikes', () => {
  const regional = extractInstagramPublicMedia(igHtml, igId, { now }).mediaUrl;
  const canonical = regional.replaceAll('scontent-ord5-1.cdninstagram.com', 'scontent.cdninstagram.com');
  assert.equal(new URL(validateMediaUrl('instagram', canonical, { now }).mediaUrl).hostname, 'scontent.cdninstagram.com');
  assert.throws(() => validateMediaUrl('instagram', canonical.replace('scontent.cdninstagram.com', 'scontent.cdninstagram.com.evil.test'), { now }), expectedError('untrusted_media_host'));
});

test('resolver fetches only the fixed logged-out page with no custom credentials or headers', async () => {
  const calls = [];
  const result = await resolvePublicMedia('tiktok', ttId, { now, fetchImpl: async (url, options) => {
    calls.push([url, options]);
    return htmlResponse(ttHtml);
  } });
  assert.equal(result.author.handle, 'greedm7');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], publicPageUrl('tiktok', ttId));
  assert.equal(calls[0][1].redirect, 'manual');
  assert.equal(calls[0][1].credentials, 'omit');
  assert.equal(calls[0][1].headers, undefined);
});

test('resolves Instagram through its public embed and retains original attribution', async () => {
  const result = await resolvePublicMedia('instagram', igId, { now, fetchImpl: async url => {
    assert.equal(url, `https://www.instagram.com/reel/${igId}/embed/`);
    return htmlResponse(igHtml);
  } });
  assert.equal(result.author.handle, 'animeindian_official');
});

test('allows a same-item canonical redirect and rejects login, cross-host, wrong ID and downgrade', async () => {
  let calls = 0;
  const result = await resolvePublicMedia('tiktok', ttId, { now, fetchImpl: async () => {
    calls++;
    return calls === 1 ? new Response(null, { status: 302, headers: { location: `/@greedm7/video/${ttId}` } }) : htmlResponse(ttHtml);
  } });
  assert.equal(result.id, ttId);
  assert.equal(calls, 2);
  for (const location of ['https://evil.test/video', '/login', '/@greedm7/video/7691503280152792326', `http://www.tiktok.com/@greedm7/video/${ttId}`]) {
    let attempts = 0;
    await assert.rejects(resolvePublicMedia('tiktok', ttId, { now, fetchImpl: async () => {
      attempts++;
      return new Response(null, { status: 302, headers: { location } });
    } }), expectedError('unsafe_redirect'));
    assert.equal(attempts, 1);
  }
});

test('bounds redirects and stops immediately at access-denied responses', async () => {
  let attempts = 0;
  await assert.rejects(resolvePublicMedia('tiktok', ttId, { now, fetchImpl: async () => {
    attempts++;
    return new Response(null, { status: 302, headers: { location: `/@greedm7/video/${ttId}` } });
  } }), expectedError('too_many_redirects'));
  assert.equal(attempts, 3);
  for (const status of [401, 403, 429]) {
    let attempts = 0;
    await assert.rejects(resolvePublicMedia('instagram', igId, { now, fetchImpl: async () => { attempts++; return new Response(null, { status }); } }), expectedError('source_access_denied'));
    assert.equal(attempts, 1);
  }
});

test('enforces size limits from headers and actual stream bytes, and rejects non-HTML', async () => {
  await assert.rejects(resolvePublicMedia('tiktok', ttId, { now, maxHtmlBytes: 10, fetchImpl: async () => htmlResponse('short', { 'content-length': '11' }) }), expectedError('html_too_large'));
  let cancelled = false;
  const stream = new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(8)); }, cancel() { cancelled = true; } });
  await assert.rejects(resolvePublicMedia('tiktok', ttId, { now, maxHtmlBytes: 10, fetchImpl: async () => htmlResponse(stream) }), expectedError('html_too_large'));
  assert.equal(cancelled, true);
  await assert.rejects(resolvePublicMedia('tiktok', ttId, { now, fetchImpl: async () => new Response(ttHtml, { headers: { 'content-type': 'application/json' } }) }), expectedError('unexpected_content_type'));
});

test('deadline bounds a stalled fetch and a stalled HTML body; abort never triggers retry', async () => {
  let aborted = false;
  await assert.rejects(resolvePublicMedia('tiktok', ttId, { now, timeoutMs: 15, fetchImpl: (_url, { signal }) => {
    signal.addEventListener('abort', () => { aborted = true; });
    return new Promise(() => {});
  } }), expectedError('source_timeout'));
  assert.equal(aborted, true);
  let cancelled = false;
  await assert.rejects(resolvePublicMedia('tiktok', ttId, { now, timeoutMs: 15, fetchImpl: async () => htmlResponse(new ReadableStream({ cancel() { cancelled = true; } })) }), expectedError('source_timeout'));
  assert.equal(cancelled, true);
  const controller = new AbortController();
  controller.abort();
  let attempts = 0;
  await assert.rejects(resolvePublicMedia('tiktok', ttId, { signal: controller.signal, fetchImpl: async () => { attempts++; return htmlResponse(ttHtml); } }), expectedError('request_aborted'));
  assert.equal(attempts, 0);
});
