import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaApi } from '../lib/media-api.mjs';
import { PublicMediaUnavailable } from '../lib/public-media-resolver.mjs';

const request = (path = '/api/media/instagram/DcYdiobTu5R', options) => new Request(`https://mediatok.test${path}`, options);
const payload = now => ({ mediaUrl: 'https://scontent-test.cdninstagram.com/v/clip.mp4', expiresAt: new Date(now + 300_000).toISOString(), cacheTtlSeconds: 120 });

test('API only accepts the fixed post route and GET, without arbitrary source URLs', async () => {
  let calls = 0;
  const api = createMediaApi({ resolve: async () => { calls++; } });
  assert.equal(await api(request('/catalog.json')), null);
  for (const path of ['/api/media/https/example', '/api/media/instagram/x', '/api/media/tiktok/not-a-number', '/api/media/instagram/DcYdiobTu5R?url=https://evil.test']) {
    assert.equal((await api(request(path))).status, 400);
  }
  assert.equal((await api(request(undefined, { method: 'POST' }))).status, 405);
  assert.equal((await api(request(undefined, { headers: { 'sec-fetch-site': 'cross-site' } }))).status, 403);
  assert.equal(calls, 0);
});

test('temporary URLs get a bounded server cache and never a browser or SW cache', async () => {
  let now = Date.parse('2026-12-05T03:00:00Z'), calls = 0;
  const api = createMediaApi({ now: () => now, resolve: async (provider, id, { signal }) => {
    calls++;
    assert.equal(provider, 'instagram');
    assert.equal(id, 'DcYdiobTu5R');
    assert.ok(signal instanceof AbortSignal);
    return payload(now);
  } });
  const first = await api(request());
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await first.json(), payload(now));
  await api(request());
  assert.equal(calls, 1);
  now += 120_001;
  await api(request());
  assert.equal(calls, 2);
});

test('blocked sources get one short negative cache and a working embed fallback response', async () => {
  let now = 0, calls = 0;
  const api = createMediaApi({ now: () => now, resolve: async () => { calls++; throw new PublicMediaUnavailable('source_access_denied'); } });
  const response = await api(request());
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: 'source_access_denied', fallback: 'official_embed' });
  await api(request());
  assert.equal(calls, 1);
  now = 20_001;
  await api(request());
  assert.equal(calls, 2);
});

test('scroll cancellation does not cache a failure for the next viewer', async () => {
  let calls = 0;
  const api = createMediaApi({ resolve: async () => { calls++; throw new PublicMediaUnavailable('request_aborted'); } });
  await api(request());
  await api(request());
  assert.equal(calls, 2);
});

test('simultaneous loads have a fixed upstream limit and release capacity on completion', async () => {
  const releases = [];
  const now = Date.now();
  const api = createMediaApi({ resolve: async () => new Promise(resolve => releases.push(() => resolve(payload(now)))) });
  const pending = Array.from({ length: 12 }, (_, i) => api(request(`/api/media/instagram/example_${i}`)));
  const busy = await api(request('/api/media/instagram/example_extra'));
  assert.equal(busy.status, 503);
  assert.equal(busy.headers.get('retry-after'), '3');
  assert.equal(releases.length, 12);
  releases.forEach(release => release());
  const responses = await Promise.all(pending);
  assert.ok(responses.every(response => response.status === 200));
  const next = api(request('/api/media/instagram/example_extra'));
  assert.equal(releases.length, 13);
  releases[12]();
  assert.equal((await next).status, 200);
});
