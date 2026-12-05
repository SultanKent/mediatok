import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMediaPlayer, prepareNextVideo, clearPreparedVideo, resolvedStreamUrl } from '../public/media-player.js';
import { parseMediaLink, providerOf, providerLabel, mediaKey } from '../public/providers.js';

class Element extends EventTarget {
  constructor(tag = 'div') {
    super(); this.tagName = tag.toUpperCase(); this.children = []; this.attributes = new Map();
    this.style = {}; this.dataset = {}; this.paused = true; this.ended = false; this.currentTime = 0; this.duration = 39.36; this.playCalls = 0;
    this.contentWindow = { postMessage() {} };
  }
  get src() { return this.getAttribute('src') || ''; }
  set src(value) { this.setAttribute('src', value); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  replaceChildren(...nodes) { this.children.forEach(node => { node.parent = null; }); this.children = []; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); this.parent = null; }
  querySelector(selector) { return this.children.find(node => node.tagName.toLowerCase() === selector) || null; }
  load() {}
  play() { this.playCalls++; this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
  pause() { if (this.paused) return; this.paused = true; this.dispatchEvent(new Event('pause')); }
}
class Document extends EventTarget {
  hidden = false;
  head = new Element('head');
  createElement(tag) { return new Element(tag); }
  querySelector() { return null; }
}
globalThis.HTMLElement = Element;
globalThis.document = new Document();
globalThis.window = new EventTarget();
globalThis.location = { origin: 'https://mediatok.example' };
const tt = { provider: 'tiktok', tiktokId: '7691519137155190017', url: 'https://www.tiktok.com/@greedm7/video/7691519137155190017', title: 'Reverend Insanity' };
const ig = { provider: 'instagram', instagramId: 'DcYdiobTu5R', url: 'https://www.instagram.com/reel/DcYdiobTu5R/', title: 'Mushoku Tensei' };
function result(provider) {
  return {
    provider, id: provider === 'tiktok' ? tt.tiktokId : ig.instagramId,
    mediaUrl: provider === 'tiktok' ? 'https://v16-webapp-prime.tiktok.com/video/tos/fixture/?mime_type=video_mp4&expire=1996592573' : 'https://scontent-ord5-1.cdninstagram.com/o1/v/t2/f2/m86/fixture.mp4?oe=6B151858',
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    sourceUrl: provider === 'tiktok' ? tt.url : 'https://www.instagram.com/animeindian_official/reel/DcYdiobTu5R/',
    author: { handle: provider === 'tiktok' ? 'greedm7' : 'animeindian_official', name: 'Author' }, durationSeconds: 39.36,
  };
}
const response = data => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
function deferred() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }

test('resolved streams must use trusted TLS CDN hosts and unexpired URLs', () => {
  const data = result('instagram');
  assert.equal(resolvedStreamUrl(data, 'instagram'), data.mediaUrl);
  const canonicalCdn={...data,mediaUrl:data.mediaUrl.replace('scontent-ord5-1.cdninstagram.com','scontent.cdninstagram.com')};
  assert.equal(resolvedStreamUrl(canonicalCdn,'instagram'),canonicalCdn.mediaUrl);
  assert.equal(resolvedStreamUrl({...canonicalCdn,mediaUrl:canonicalCdn.mediaUrl.replace('scontent.cdninstagram.com','scontent.cdninstagram.com.evil.test')},'instagram'),null);
  for (const change of [{ mediaUrl: data.mediaUrl.replace('https:', 'http:') }, { mediaUrl: data.mediaUrl.replace('cdninstagram.com', 'cdninstagram.com.evil.test') }, { expiresAt: new Date(Date.now() - 1).toISOString() }, { mediaUrl: 'https://example.com/fake.mp4' }]) {
    assert.equal(resolvedStreamUrl({ ...data, ...change }, 'instagram'), null);
  }
});

test('Instagram uses native full controls and becomes ready only after real video data', async () => {
  const modes = [], caps = [], ready = [], sources = [];
  const host = new Element();
  globalThis.fetch = async (url, options) => { assert.equal(url, `/api/media/instagram/${ig.instagramId}`); assert.equal(options.credentials, 'same-origin'); return response(result('instagram')); };
  const media = createMediaPlayer({ onMode: info => modes.push(info.mode), onCapabilities: info => caps.push(info), onReady: info => ready.push(info), onSource: info => sources.push(info) });
  try {
    await media.mount(host, ig, { muted: true, speed: 1.25, autoScroll: true });
    const video = host.children[0];
    assert.equal(video.tagName, 'VIDEO');
    assert.equal(video.controls, false);
    assert.equal(video.muted, true);
    assert.equal(video.playbackRate, 1.25);
    assert.equal(video.loop, false);
    assert.deepEqual(modes, ['resolving', 'native']);
    assert.equal(caps.at(-1).seek, true);
    assert.equal(caps.at(-1).speed, true);
    assert.equal(caps.at(-1).externalControls, false);
    video.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(ready.length, 0);
    video.dispatchEvent(new Event('loadeddata'));
    assert.equal(ready.length, 1);
    assert.equal(ready[0].provider, 'instagram');
    assert.equal(sources[0].author.handle, 'animeindian_official');
    media.seek(12); assert.equal(video.currentTime, 12);
    media.setMuted(false); assert.equal(video.muted, false);
    media.setRate(1.5); assert.equal(video.playbackRate, 1.5);
    media.pause(); assert.equal(video.paused, true);
  } finally { media.dispose(); }
});

test('late resolver completion cannot replace a newer local video or emit stale credit', async () => {
  const waiting = deferred(), host = new Element(), credits = [];
  let signal;
  globalThis.fetch = (_url, options) => { signal = options.signal; return waiting.promise; };
  const media = createMediaPlayer({ onSource: value => credits.push(value) });
  try {
    const first = media.mount(host, tt);
    await media.mount(host, { local: true, src: 'blob:local-current-video', title: 'Local' });
    const active = host.children[0];
    assert.equal(signal.aborted, true);
    waiting.resolve(response(result('tiktok')));
    await first;
    assert.equal(host.children[0], active);
    assert.equal(active.src, 'blob:local-current-video');
    assert.equal(credits.length, 0);
  } finally { media.dispose(); }
});

test('native failure switches once to a clean official TikTok start surface and never resolves again', async () => {
  let requests = 0;
  const host = new Element(), modes = [], errors = [], readiness = [];
  globalThis.fetch = async () => { requests++; return response(result('tiktok')); };
  const media = createMediaPlayer({ onMode: value => modes.push(value.mode), onError: value => errors.push(value), onReady: value => readiness.push(value) });
  try {
    await media.mount(host, tt);
    const obsolete = host.children[0];
    obsolete.error = { code: 2 };
    obsolete.dispatchEvent(new Event('error'));
    const frame = host.children[0];
    assert.equal(frame.tagName, 'IFRAME');
    assert.equal(new URL(frame.src).origin, 'https://www.tiktok.com');
    assert.equal(new URL(frame.src).searchParams.get('autoplay'), '1');
    assert.equal(new URL(frame.src).searchParams.get('muted'), '1');
    for (const key of ['controls', 'progress_bar', 'play_button', 'volume_control', 'fullscreen_button', 'timestamp', 'closed_caption']) {
      assert.equal(new URL(frame.src).searchParams.get(key), '0');
    }
    assert.equal(frame.tabIndex, 0, 'The real initial Play remains keyboard reachable');
    assert.equal(frame.allowFullscreen, false, 'Fullscreen must use Mediatok rather than escape the crop');
    assert.equal(requests, 1);
    assert.deepEqual(modes, ['resolving', 'native', 'embed']);
    frame.dispatchEvent(new Event('load'));
    assert.equal(readiness.length, 1);
    assert.equal(readiness[0].externalControls, true);
    obsolete.dispatchEvent(new Event('error'));
    obsolete.dispatchEvent(new Event('loadeddata'));
    assert.equal(host.children[0], frame);
    assert.equal(requests, 1);
    frame.dispatchEvent(new Event('error'));
    assert.equal(errors.length, 1);
    assert.equal(host.children[0], frame);
  } finally { media.dispose(); }
});

test('resolver rejection and invalid URLs fall back once without blank native players', async () => {
  for (const data of [null, { ...result('tiktok'), mediaUrl: 'https://evil.test/stream.mp4' }, { ...result('tiktok'), id: '7691503280152792326' }]) {
    let requests = 0;
    const host = new Element();
    globalThis.fetch = async () => { requests++; return data ? response(data) : new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } }); };
    const media = createMediaPlayer();
    try {
      await media.mount(host, tt);
      assert.equal(host.children[0].tagName, 'IFRAME');
      assert.equal(requests, 1);
    } finally { media.dispose(); }
  }
});

test('manual pause while resolution is pending prevents late automatic playback', async () => {
  const waiting = deferred(), host = new Element();
  globalThis.fetch = () => waiting.promise;
  const media = createMediaPlayer();
  try {
    const mounting = media.mount(host, ig);
    media.pause();
    waiting.resolve(response(result('instagram')));
    await mounting;
    assert.equal(host.children[0].tagName, 'VIDEO');
    assert.equal(host.children[0].playCalls, 0);
    assert.equal(media.isPaused(), true);
  } finally { media.dispose(); }
});

test('resolver timeout aborts its request and opens the official fallback', async () => {
  const originalTimeout = globalThis.setTimeout;
  let deadline;
  globalThis.setTimeout = (fn, ms, ...args) => ms === 4500 ? (deadline = fn, originalTimeout(() => {}, 4500)) : originalTimeout(fn, ms, ...args);
  const host = new Element();
  let aborted = false;
  globalThis.fetch = (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => { aborted = true; reject(new DOMException('Aborted', 'AbortError')); }, { once: true }));
  const media = createMediaPlayer();
  try {
    const mounting = media.mount(host, tt);
    deadline();
    await mounting;
    assert.equal(aborted, true);
    assert.equal(host.children[0].tagName, 'IFRAME');
  } finally { media.dispose(); globalThis.setTimeout = originalTimeout; }
});

function playerMessage(frame, type, value, { origin = 'https://www.tiktok.com', source = frame.contentWindow, raw } = {}) {
  const event = new Event('message');
  Object.defineProperties(event, { origin: { value: origin }, source: { value: source }, data: { value: raw ?? { 'x-tiktok-player': true, type, ...(value === undefined ? {} : { value }) } } });
  window.dispatchEvent(event);
}

test('late documented TikTok ready activates Mediatok controls on the same frame with actual state/time/end', async () => {
  const host = new Element(), times = [], states = [], ready = [], caps = [], sent = [];
  let ends = 0;
  globalThis.fetch = async () => new Response('{}', { status: 502 });
  const media = createMediaPlayer({ onTime: (...value) => times.push(value), onState: value => states.push(value), onReady: value => ready.push(value), onCapabilities: value => caps.push(value), onEnd: () => ends++ });
  try {
    await media.mount(host, tt);
    const frame = host.children[0], source = frame.src;
    frame.contentWindow.postMessage = (data, origin) => sent.push({ data, origin });
    frame.dispatchEvent(new Event('load'));
    times.length = 0; states.length = 0;
    assert.equal(ready.at(-1).externalControls, true);
    assert.equal(caps.at(-1).play, false, 'Do not expose ineffective controls before API readiness');
    playerMessage(frame, 'onStateChange', 1);
    playerMessage(frame, 'onCurrentTime', { currentTime: 4, duration: 61.93 });
    assert.equal(times.length, 0);
    assert.equal(states.length, 0);
    playerMessage(frame, 'onPlayerReady', undefined, { origin: 'https://evil.test' });
    playerMessage(frame, 'onPlayerReady', undefined, { source: {} });
    playerMessage(frame, 'onPlayerReady', undefined, { raw: 'onload' });
    assert.equal(ready.length, 1);
    playerMessage(frame, 'onPlayerReady');
    assert.equal(ready.at(-1).apiReady, true);
    assert.equal(ready.at(-1).externalControls, false);
    assert.equal(caps.at(-1).externalControls, false);
    for (const capability of ['play', 'seek', 'mute', 'time', 'fullscreen']) assert.equal(caps.at(-1)[capability], true);
    assert.equal(caps.at(-1).speed, false, 'TikTok does not offer a supported speed command');
    assert.equal(frame.tabIndex, -1, 'Keyboard focus now belongs to Mediatok controls');
    assert.equal(frame.src, source);
    assert.equal(host.children[0], frame);
    assert.deepEqual(sent.map(message => message.data.type), ['mute', 'play']);
    playerMessage(frame, 'onPlayerReady');
    assert.equal(sent.length, 2, 'Duplicate readiness must not repeat sound synchronization');
    playerMessage(frame, 'onStateChange', 1);
    playerMessage(frame, 'onCurrentTime', { currentTime: 24.52, duration: 61.93 });
    assert.equal(media.isPaused(), false);
    assert.deepEqual(times, [[24.52, 61.93]]);
    media.pause();
    assert.equal(sent.at(-1).data.type, 'pause');
    assert.equal(sent.at(-1).origin, 'https://www.tiktok.com');
    assert.equal(frame.src, source);
    assert.equal(media.isPaused(), false, 'No fabricated pause acknowledgment');
    playerMessage(frame, 'onStateChange', 2);
    assert.equal(media.isPaused(), true);
    await media.resume();
    assert.equal(sent.at(-1).data.type, 'play');
    assert.equal(frame.src, source);
    media.seek(30);
    assert.deepEqual(sent.at(-1).data, { 'x-tiktok-player': true, type: 'seekTo', value: 30 });
    assert.deepEqual(times.at(-1), [24.52, 61.93], 'Seek command does not invent a time event');
    playerMessage(frame, 'onStateChange', 1);
    playerMessage(frame, 'onCurrentTime', { currentTime: 61.93, duration: 61.93 });
    playerMessage(frame, 'onStateChange', 0);
    playerMessage(frame, 'onStateChange', 0);
    assert.equal(ends, 1, 'Only the actual transition to ended invokes auto-scroll callback');
  } finally { media.dispose(); document.hidden = false; }
});

test('TikTok API readiness before iframe load is not downgraded by its later UI load', async () => {
  const host = new Element(), readiness = [], modes = [], caps = [], actualStates = [], actualMutes = [], sent = [];
  globalThis.fetch = async () => new Response('{}', { status: 502 });
  const media = createMediaPlayer({ onReady: value => readiness.push(value), onMode: value => modes.push(value.mode), onCapabilities: value => caps.push(value), onEmbedState: value => actualStates.push(value.state), onMute: value => actualMutes.push(value) });
  try {
    await media.mount(host, tt);
    const frame = host.children[0], source = frame.src;
    frame.contentWindow.postMessage = data => sent.push(data);
    playerMessage(frame, 'onPlayerReady');
    assert.equal(modes.at(-1), 'embed-api');
    assert.equal(readiness.length, 1);
    assert.equal(readiness[0].externalControls, false);
    assert.equal(caps.at(-1).seek, true);
    assert.deepEqual(actualStates, []);
    assert.deepEqual(sent.map(message => message.type), ['mute', 'play']);
    assert.deepEqual(actualMutes, [], 'Initial synchronization does not fabricate a sound acknowledgment');
    playerMessage(frame, 'onMute', true);
    assert.deepEqual(actualMutes, [true]);
    frame.dispatchEvent(new Event('load'));
    assert.equal(readiness.length, 1, 'UI load must not reintroduce vendor controls');
    assert.equal(frame.src, source);
    playerMessage(frame, 'onStateChange', 2);
    assert.deepEqual(actualStates, [2]);
    await media.resume();
    assert.equal(sent.at(-1).type, 'play');
  } finally { media.dispose(); }
});

test('TikTok mute control follows actual mute/volume acknowledgments without confusing volume with muted', async () => {
  const host = new Element(), muted = [], sent = [];
  globalThis.fetch = async () => new Response('{}', { status: 502 });
  const media = createMediaPlayer({ onMute: value => muted.push(value) });
  try {
    await media.mount(host, tt, { muted: false });
    const frame = host.children[0];
    frame.contentWindow.postMessage = data => sent.push(data);
    playerMessage(frame, 'onVolumeChange', 100);
    assert.deepEqual(muted, [], 'Ignore volume claims before actual readiness');
    playerMessage(frame, 'onPlayerReady');
    assert.equal(sent.at(-2).type, 'unMute', 'The selected audible preference is synchronized too');
    playerMessage(frame, 'onVolumeChange', 100);
    assert.deepEqual(muted, [false]);
    media.setMuted(true);
    assert.equal(sent.at(-1).type, 'mute');
    assert.deepEqual(muted, [false], 'A command does not fabricate a mute acknowledgment');
    playerMessage(frame, 'onMute', false);
    assert.deepEqual(muted, [false], 'Ignore a stale acknowledgment that contradicts the pending command');
    playerMessage(frame, 'onMute', true);
    playerMessage(frame, 'onVolumeChange', 100);
    assert.equal(muted.at(-1), true, 'A muted video may retain volume=100');
    media.setMuted(false);
    playerMessage(frame, 'onMute', false);
    assert.equal(muted.at(-1), false);
    playerMessage(frame, 'onVolumeChange', 0);
    assert.equal(muted.at(-1), true, 'Volume zero is also inaudible');
    playerMessage(frame, 'onVolumeChange', 35);
    assert.equal(muted.at(-1), false);
    const count = muted.length;
    for (const value of [-1, 101, NaN, '0']) playerMessage(frame, 'onVolumeChange', value);
    assert.equal(muted.length, count, 'Reject malformed or out-of-range volume messages');
  } finally { media.dispose(); }
});

test('known late TikTok API pauses/resumes on visibility without unloading; unknown API still unloads', async () => {
  globalThis.fetch = async () => new Response('{}', { status: 502 });
  for (const apiReady of [false, true]) {
    const host = new Element(), sent = [];
    const media = createMediaPlayer();
    try {
      await media.mount(host, tt);
      const frame = host.children[0], source = frame.src;
      frame.contentWindow.postMessage = data => sent.push(data);
      frame.dispatchEvent(new Event('load'));
      if (apiReady) { playerMessage(frame, 'onPlayerReady'); playerMessage(frame, 'onStateChange', 1); }
      document.hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      if (apiReady) {
        assert.equal(frame.src, source);
        assert.equal(sent.at(-1).type, 'pause');
        playerMessage(frame, 'onStateChange', 2);
      } else {
        assert.equal(frame.src, 'about:blank');
        assert.equal(sent.length, 0);
        playerMessage(frame, 'onPlayerReady');
      }
      document.hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      assert.equal(frame.src, source);
      if (apiReady) assert.equal(sent.at(-1).type, 'play');
      else assert.equal(sent.length, 0);
    } finally { document.hidden = false; media.dispose(); }
  }
});

test('embed-api mode and pause-cover events require actual trusted readiness/state, not commands or UI load', async () => {
  const host = new Element(), modes = [], actualStates = [], sent = [];
  globalThis.fetch = async () => new Response('{}', { status: 502 });
  const media = createMediaPlayer({ onMode: value => modes.push(value.mode), onEmbedState: value => actualStates.push(value.state) });
  try {
    await media.mount(host, tt);
    const frame = host.children[0], source = frame.src;
    frame.contentWindow.postMessage = data => sent.push(data);
    frame.dispatchEvent(new Event('load'));
    assert.equal(modes.at(-1), 'embed');
    assert.deepEqual(actualStates, []);
    playerMessage(frame, 'onStateChange', 2);
    assert.deepEqual(actualStates, [], 'No cover before actual APIready');
    playerMessage(frame, 'onPlayerReady');
    assert.equal(modes.at(-1), 'embed-api');
    assert.deepEqual(actualStates, [], 'Ready alone does not claim pause');
    media.pause();
    assert.equal(sent.at(-1).type, 'pause');
    assert.deepEqual(actualStates, [], 'Pause command is not a pause acknowledgment');
    playerMessage(frame, 'onStateChange', 2);
    assert.deepEqual(actualStates, [2], 'Actual state2 is emitted even if generic paused flag was already true');
    await media.resume();
    assert.equal(sent.at(-1).type, 'play');
    assert.equal(frame.src, source);
    assert.deepEqual(actualStates, [2], 'Resume retains the cover until an actual state reply');
    playerMessage(frame, 'onStateChange', 1);
    assert.deepEqual(actualStates, [2, 1]);
    playerMessage(frame, 'onPlayerError', { errorCode: 3001 });
    assert.deepEqual(actualStates, [2, 1], 'An error/generic reportState(true) never fabricates a pause-cover state');
  } finally { media.dispose(); }
});

test('multi-video preload reuses in-flight resolver requests and keeps neighbor buffers intact', async () => {
  const firstFetch = deferred(), secondFetch = deferred();
  const calls = [];
  globalThis.fetch = (url) => {
    calls.push(url);
    return url.includes(tt.tiktokId) ? firstFetch.promise : secondFetch.promise;
  };
  const tt2 = { provider: 'tiktok', tiktokId: '7691503280152792326', url: 'https://www.tiktok.com/@aguxx/video/7691503280152792326', title: 'Next' };
  const host = new Element();
  const media = createMediaPlayer();
  try {
    void prepareNextVideo(tt, { bufferMedia: true });
    void prepareNextVideo(tt2, { bufferMedia: true });
    assert.equal(calls.length, 2, 'Both upcoming edits start resolving ahead of swipe');
    // User swipes onto tt BEFORE firstFetch finishes: mount must reuse firstFetch, not abort & re-fetch!
    const mounting = media.mount(host, tt);
    firstFetch.resolve(response(result('tiktok')));
    await mounting;
    assert.equal(calls.length, 2, 'In-flight preload was reused with zero duplicate network request');
    assert.equal(host.children[0].tagName, 'VIDEO');
    // Meanwhile tt2 finishes preloading in the background and stays warm for the next swipe!
    secondFetch.resolve(response({ ...result('tiktok'), id: tt2.tiktokId }));
    await new Promise(r => setTimeout(r, 0));
    await media.mount(host, tt2);
    assert.equal(calls.length, 2, 'Second swipe used pre-buffered video at 0 network cost');
    assert.equal(host.children[0].tagName, 'VIDEO');
  } finally {
    clearPreparedVideo();
    media.dispose();
  }
});

test('Bilibili links parse cleanly and mount official player.bilibili.com iframe with strict-origin referrer', async () => {
  const parsed = parseMediaLink('https://www.bilibili.com/video/BV1ZE1eBTEx2/?spm_id_from=333');
  assert.equal(parsed.provider, 'bilibili');
  assert.equal(parsed.bilibiliId, 'BV1ZE1eBTEx2');
  assert.equal(parsed.url, 'https://www.bilibili.com/video/BV1ZE1eBTEx2/');
  assert.equal(providerOf(parsed), 'bilibili');
  assert.equal(providerLabel('bilibili'), 'Bilibili');
  assert.equal(mediaKey(parsed), 'bilibili:BV1ZE1eBTEx2');
  assert.equal(parseMediaLink('https://www.bilibili.com/video/invalid'), null);

  const host = new Element(), caps = [], ready = [];
  const media = createMediaPlayer({ onCapabilities: c => caps.push(c), onReady: r => ready.push(r) });
  try {
    await media.mount(host, { ...parsed, title: 'Lord of the Mysteries MAD' }, { muted: true });
    const frame = host.children[0];
    assert.equal(frame.tagName, 'IFRAME');
    const url = new URL(frame.src);
    assert.equal(url.origin, 'https://player.bilibili.com');
    assert.equal(url.pathname, '/player.html');
    assert.equal(url.searchParams.get('bvid'), 'BV1ZE1eBTEx2');
    assert.equal(url.searchParams.get('danmaku'), '0');
    assert.equal(url.searchParams.get('high_quality'), '1');
    assert.equal(frame.referrerPolicy, 'strict-origin-when-cross-origin');
    assert.equal(caps.at(-1).externalControls, true);
    frame.dispatchEvent(new Event('load'));
    assert.equal(ready.length, 1);
    assert.equal(ready[0].provider, 'bilibili');
    assert.equal(ready[0].externalControls, true);
  } finally {
    media.dispose();
  }
});

test('compact bilibili-catalog.json has valid unique BV IDs, categories and safe hdslb cover refs', () => {
  const pack = JSON.parse(fs.readFileSync(new URL('../public/bilibili-catalog.json', import.meta.url), 'utf8'));
  assert.equal(pack.v, 1);
  assert.ok(Array.isArray(pack.series) && pack.series.length >= 30);
  assert.ok(Array.isArray(pack.categories) && pack.categories.length >= 2);
  assert.ok(Array.isArray(pack.items) && pack.items.length >= 10000);
  const seen = new Set();
  for (const r of pack.items) {
    assert.match(r[0], /^BV[0-9A-Za-z]{10}$/);
    assert.equal(seen.has(r[0]), false, `Duplicate bvid ${r[0]}`);
    seen.add(r[0]);
    assert.ok(typeof r[2] === 'string' && r[2].length > 0);
    assert.ok(pack.series[r[3]], 'Valid series index');
    assert.ok(pack.categories[r[4]], 'Valid category index');
    if (r[8]) assert.match(r[8], /^[0-2]:[A-Za-z0-9._/-]+$/);
  }
});
