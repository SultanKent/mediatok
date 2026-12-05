import { parseMediaLink, providerOf } from './providers.js';

const MAX_PREPARED = 3;
const preparedPool = new Map();

function disposePreparedEntry(entry) {
  if (!entry) return;
  entry.controller.abort();
  if (entry.video) {
    entry.video.removeAttribute('src');
    entry.video.load();
    entry.video = null;
  }
}

export function clearPreparedVideo() {
  for (const entry of preparedPool.values()) disposePreparedEntry(entry);
  preparedPool.clear();
}

function attachPreparedBuffer(entry) {
  if (!entry?.stream || entry.video) return;
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = entry.stream;
  entry.video = video;
}

export function prepareNextVideo(item, { bufferMedia = true } = {}) {
  const provider = providerOf(item);
  if (provider === 'youtube') {
    if (typeof document !== 'undefined' && typeof window !== 'undefined') void loadYouTubeApi().catch(() => {});
    return Promise.resolve();
  }
  const id = provider === 'tiktok' ? item?.tiktokId : provider === 'instagram' ? item?.instagramId : null;
  if (!id) return Promise.resolve();
  const key = `${provider}:${id}`;
  const existing = preparedPool.get(key);
  if (existing) {
    preparedPool.delete(key);
    preparedPool.set(key, existing);
    if (bufferMedia) {
      existing.wantsBuffer = true;
      attachPreparedBuffer(existing);
    }
    return existing.promise;
  }
  while (preparedPool.size >= MAX_PREPARED) {
    const oldestKey = preparedPool.keys().next().value;
    disposePreparedEntry(preparedPool.get(oldestKey));
    preparedPool.delete(oldestKey);
  }
  const entry = { key, controller: new AbortController(), wantsBuffer: bufferMedia, settled: false, promise: null };
  preparedPool.set(key, entry);
  const timeout = setTimeout(() => entry.controller.abort(), 4500);
  entry.promise = (async () => {
    try {
      const response = await fetch(`/api/media/${provider}/${encodeURIComponent(id)}`, {
        signal: entry.controller.signal, credentials: 'same-origin'
      });
      if (preparedPool.get(key) !== entry) return;
      if (!response.ok) {
        if (response.status === 502) entry.unavailableUntil = Date.now() + 15000;
        return;
      }
      const result = await response.json();
      if (preparedPool.get(key) !== entry || result.id !== id || result.provider !== provider) return;
      const stream = resolvedStreamUrl(result, provider);
      if (!stream) return;
      entry.result = result;
      entry.stream = stream;
      if (entry.wantsBuffer) attachPreparedBuffer(entry);
    } catch { /* Foreground playback retries any incomplete preparation. */ }
    finally {
      entry.settled = true;
      clearTimeout(timeout);
    }
  })();
  return entry.promise;
}

// One current media player. Public original streams use the Mediatok video
// controls; unavailable streams fall back once to an official embedded player.
// https://developers.google.com/youtube/iframe_api_reference
// https://developers.tiktok.com/docs/en/embed-player
// https://developers.facebook.com/documentation/instagram-platform/oembed
let youtubeApiPromise;
let instagramApiPromise;
let activeMediaInstance;
const TIKTOK_ORIGIN = 'https://www.tiktok.com';

function loadInstagramApi() {
  if (window.instgrm?.Embeds?.process) return Promise.resolve(window.instgrm);
  if (instagramApiPromise) return instagramApiPromise;
  instagramApiPromise = new Promise((resolve, reject) => {
    let settled = false;
    let ownedScript = false;
    let script = document.querySelector('script[src="https://www.instagram.com/embed.js"]');
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      script?.removeEventListener('load', onLoad);
      script?.removeEventListener('error', onError);
      if (error) {
        if (ownedScript) script?.remove();
        reject(error);
      } else resolve(window.instgrm);
    };
    const onLoad = () => {
      if (window.instgrm?.Embeds?.process) finish();
      else finish(new Error('Instagram не смог подготовить свой виджет. Попробуй открыть оригинал.'));
    };
    const onError = () => finish(new Error('Не удалось загрузить Instagram. Открой оригинал или попробуй позже.'));
    const timeout = setTimeout(onError, 12000);
    if (!script) {
      ownedScript = true;
      script = document.createElement('script');
      script.src = 'https://www.instagram.com/embed.js';
      script.async = true;
    }
    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    if (ownedScript) document.head.append(script);
  }).catch(error => {
    instagramApiPromise = undefined;
    throw error;
  });
  return instagramApiPromise;
}

function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (youtubeApiPromise) return youtubeApiPromise;

  youtubeApiPromise = new Promise((resolve, reject) => {
    let settled = false;
    let ownedScript = false;
    const previousCallback = window.onYouTubeIframeAPIReady;
    let script = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      script?.removeEventListener('error', onScriptError);
      if (window.onYouTubeIframeAPIReady === readyCallback) {
        if (previousCallback) window.onYouTubeIframeAPIReady = previousCallback;
        else delete window.onYouTubeIframeAPIReady;
      }
      if (error) {
        if (ownedScript) script?.remove();
        reject(error);
      } else resolve(window.YT);
    };
    const readyCallback = () => {
      try {
        if (typeof previousCallback === 'function') previousCallback();
      } finally {
        if (window.YT?.Player) finish();
      }
    };
    const onScriptError = () => finish(new Error('Не удалось подключить плеер YouTube. Проверь соединение или открой ролик у автора.'));
    const timeout = setTimeout(() => finish(new Error('YouTube не ответил вовремя. Попробуй ещё раз или открой ролик у автора.')), 12000);

    window.onYouTubeIframeAPIReady = readyCallback;
    if (!script) {
      ownedScript = true;
      script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.addEventListener('error', onScriptError, { once: true });
      document.head.append(script);
    } else script.addEventListener('error', onScriptError, { once: true });
  }).catch(error => {
    youtubeApiPromise = undefined;
    throw error;
  });
  return youtubeApiPromise;
}

const defaults = { muted: true, speed: 1, autoScroll: false, saver: false };
const youtubeErrors = {
  2: 'Некорректная ссылка на ролик YouTube.',
  5: 'Этот браузер не смог воспроизвести ролик YouTube.',
  100: 'Ролик удалён, скрыт или больше недоступен.',
  101: 'Автор ограничил просмотр на других сайтах. Открой ролик на YouTube.',
  150: 'Автор ограничил просмотр на других сайтах. Открой ролик на YouTube.',
  153: 'YouTube не смог подтвердить источник встраивания. Открой ролик у автора.',
};
const tiktokErrors = {
  1001: 'Ролик TikTok удалён, скрыт или недоступен для встраивания. Открой оригинал.',
  2001: 'TikTok сейчас не отвечает. Попробуй ещё раз или открой оригинал.',
  3001: 'TikTok не смог воспроизвести этот ролик. Открой оригинал.',
};
const NO_CAPABILITIES = Object.freeze({ play: false, seek: false, mute: false, speed: false, fullscreen: false, time: false, externalControls: false });
const FULL_CAPABILITIES = Object.freeze({ play: true, seek: true, mute: true, speed: true, fullscreen: true, time: true, externalControls: false });

export function capabilitiesFor(provider, { externalControls = false } = {}) {
  if (provider === 'instagram' || provider === 'bilibili' || externalControls) return { ...NO_CAPABILITIES, fullscreen: true, externalControls: true };
  if (provider === 'tiktok') return { ...FULL_CAPABILITIES, speed: false };
  return { ...FULL_CAPABILITIES };
}

// Defense in depth for our same-origin resolver. Never persist signed streams
// in the catalog or accept arbitrary URLs returned by a stale/broken response.
export function resolvedStreamUrl(result, sourceProvider, now = Date.now()) {
  if (!result || typeof result.mediaUrl !== 'string' || result.mediaUrl.length > 16384) return null;
  let url;
  try { url = new URL(result.mediaUrl); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return null;
  const trusted = sourceProvider === 'tiktok'
    ? url.hostname === 'v16-webapp-prime.tiktok.com' && url.pathname.startsWith('/video/tos/')
    : sourceProvider === 'instagram' && (url.hostname === 'scontent.cdninstagram.com' || /^scontent-[a-z0-9-]+\.cdninstagram\.com$/.test(url.hostname)) && /^\/(?:o1\/)?v\//.test(url.pathname) && url.pathname.endsWith('.mp4');
  const expires = Date.parse(result.expiresAt);
  return trusted && Number.isFinite(expires) && expires > now + 5000 ? url.href : null;
}

function normalizeSettings(value) {
  const speed = Number(value.speed);
  return {
    muted: value.muted !== false,
    speed: Number.isFinite(speed) ? Math.min(2, Math.max(0.25, speed)) : 1,
    autoScroll: value.autoScroll === true,
    saver: value.saver === true,
  };
}

export function createMediaPlayer(callbacks = {}) {
  let generation = 0;
  let host;
  let nativeVideo;
  let youtubePlayer;
  let embedFrame;
  let embedAbort;
  let messageHandler;
  let instagramObserver;
  let externalFrameUrl;
  let externalSuspended = false;
  let externalManualPause = false;
  let tiktokNativeControls = false;
  let tiktokApiReady = false;
  let tiktokApiGraceTimeout;
  let tiktokTime = 0;
  let tiktokDuration = 0;
  let tiktokState = -1;
  let tiktokReportedMuted;
  let tiktokReportedVolume;
  let pendingMute;
  let provider;
  let ready = false;
  let paused = true;
  let desiredPlaying = false;
  let settings = { ...defaults };
  let interval;
  let playerReadyTimeout;
  let playbackWatchdog;
  let lastPlaybackPosition;
  let visibilityHandler;
  let nativeAbort;
  let resolverAbort;
  let resolverTimeout;
  let nativeFallback;
  let nativeSocialProvider;
  let pendingSeek;
  let api;

  const emit = (name, ...args) => {
    if (typeof callbacks[name] === 'function') callbacks[name](...args);
  };
  const isCurrent = token => token === generation && activeMediaInstance === api && !!host;
  const stopClock = () => { clearInterval(interval); interval = undefined; };
  // TikTok needs its real initial Play click, then the verified message API
  // hands playback to Mediatok without replacing the running iframe.
  const usesExternalControls = () => provider === 'instagram' || provider === 'bilibili' || (provider === 'tiktok' && !tiktokApiReady);
  const needsExternalSuspension = () => usesExternalControls();

  function postTikTok(type, value) {
    if (provider !== 'tiktok' || !tiktokApiReady || !embedFrame?.contentWindow || externalSuspended) return false;
    const message = { 'x-tiktok-player': true, type };
    if (value !== undefined) message.value = value;
    embedFrame.contentWindow.postMessage(message, TIKTOK_ORIGIN);
    return true;
  }

  function reportTikTokMute() {
    // TikTok emits muted and volume separately: muted=true with volume=100 is
    // valid. A later volume event must not undo that actual muted flag.
    const value = tiktokReportedMuted === true || tiktokReportedVolume === 0;
    if (pendingMute !== undefined && value !== pendingMute) return;
    pendingMute = undefined;
    settings.muted = value;
    emit('onMute', value);
  }

  // Native embeds without a working playback API cannot be paused remotely.
  // Unloading them stops their audio. Restoring the same official embed URL
  // reloads their own controls, without claiming to restore playback position.
  function suspendExternal() {
    externalSuspended = true;
    if (provider === 'tiktok') tiktokApiReady = false;
    clearTimeout(playerReadyTimeout);
    playerReadyTimeout = undefined;
    if (embedFrame && embedFrame.getAttribute('src') !== 'about:blank') embedFrame.src = 'about:blank';
  }

  function resumeExternal() {
    if (!usesExternalControls() || !host || document.hidden) return false;
    const wasSuspended = externalSuspended;
    externalSuspended = false;
    if (wasSuspended && embedFrame && externalFrameUrl) {
      ready = false;
      embedFrame.src = externalFrameUrl;
    }
    return Boolean(embedFrame);
  }

  function stopPlaybackWatchdog() {
    clearTimeout(playbackWatchdog);
    playbackWatchdog = undefined;
    lastPlaybackPosition = undefined;
  }

  function currentPosition() {
    try {
      const value = provider === 'youtube' ? youtubePlayer?.getCurrentTime()
        : provider === 'tiktok' ? tiktokTime : nativeVideo?.currentTime;
      return Number.isFinite(value) ? value : undefined;
    } catch { return undefined; }
  }

  function armPlaybackWatchdog(reset = false) {
    if (!host || needsExternalSuspension() || document.hidden || !desiredPlaying) return;
    if (playbackWatchdog && !reset) return;
    clearTimeout(playbackWatchdog);
    const token = generation;
    lastPlaybackPosition = currentPosition();
    playbackWatchdog = setTimeout(() => {
      playbackWatchdog = undefined;
      if (!isCurrent(token) || document.hidden || !desiredPlaying) {
        stopPlaybackWatchdog();
        return;
      }
      // A paused or normally ended player is never a buffering failure.
      try {
        const state = provider === 'youtube' ? youtubePlayer?.getPlayerState() : provider === 'tiktok' ? tiktokState : undefined;
        if (state === 2 || state === 0 || (nativeVideo && (nativeVideo.paused || nativeVideo.ended))) {
          stopPlaybackWatchdog();
          return;
        }
      } catch { /* The generation guard prevents an obsolete player from reporting. */ }
      const position = currentPosition();
      if (Number.isFinite(position) && Number.isFinite(lastPlaybackPosition) && Math.abs(position - lastPlaybackPosition) > 0.05) {
        armPlaybackWatchdog(true);
        return;
      }
      desiredPlaying = false;
      stopPlaybackWatchdog();
      pauseActual();
      if (nativeFallback) { nativeFallback(); return; }
      if (isCurrent(token)) emit('onError', 'Видео не продвинулось за 20 секунд: загрузка, вероятно, задержалась. Попробуй ещё раз или открой ролик у автора.');
    }, 20000);
  }

  function notePlaybackProgress(position) {
    if (!desiredPlaying || document.hidden || !Number.isFinite(position)) return;
    if (!Number.isFinite(lastPlaybackPosition) || Math.abs(position - lastPlaybackPosition) > 0.05) {
      armPlaybackWatchdog(true);
    }
  }

  function reportTime() {
    if (!host || !ready || needsExternalSuspension() || (provider === 'tiktok' && !tiktokApiReady) || document.hidden) return;
    try {
      const current = provider === 'youtube' ? youtubePlayer.getCurrentTime() : provider === 'tiktok' ? tiktokTime : nativeVideo.currentTime;
      const duration = provider === 'youtube' ? youtubePlayer.getDuration() : provider === 'tiktok' ? tiktokDuration : nativeVideo.duration;
      notePlaybackProgress(current);
      emit('onTime', Number.isFinite(current) ? current : 0, Number.isFinite(duration) ? duration : 0);
    } catch { /* A destroyed iframe can finish an already queued event. */ }
  }

  function startClock() {
    if (interval || !ready || paused || document.hidden || !host || provider === 'instagram' || provider === 'tiktok') return;
    interval = setInterval(reportTime, 500);
  }

  function reportState(nextPaused) {
    const changed = paused !== nextPaused;
    paused = nextPaused;
    if (paused) {
      stopClock();
      stopPlaybackWatchdog();
    } else {
      startClock();
      armPlaybackWatchdog();
    }
    if (changed) emit('onState', paused);
  }

  function pauseActual() {
    if (!host) return;
    if (needsExternalSuspension()) { suspendExternal(); return; }
    try {
      if (provider === 'youtube' && ready) youtubePlayer?.pauseVideo();
      else if (provider === 'tiktok' && postTikTok('pause')) return; // State changes only on its real reply.
      else nativeVideo?.pause();
    } catch { /* No media remains after a concurrent dispose. */ }
    reportState(true);
    reportTime();
  }

  function pause() {
    desiredPlaying = false;
    if (usesExternalControls()) externalManualPause = true;
    pauseActual();
  }

  function resume() {
    externalManualPause = false;
    if (!needsExternalSuspension()) return play();
    return Promise.resolve(resumeExternal());
  }

  async function play() {
    if (needsExternalSuspension()) return false;
    externalManualPause = false;
    desiredPlaying = true;
    if (!host || document.hidden || (['youtube', 'tiktok'].includes(provider) && !ready) || (['native', 'resolving'].includes(provider) && !nativeVideo)) return false;
    const token = generation;
    try {
      armPlaybackWatchdog(true);
      if (provider === 'youtube') youtubePlayer.playVideo();
      else if (provider === 'tiktok') postTikTok('play');
      else await nativeVideo.play();
      return isCurrent(token);
    } catch (error) {
      if (!isCurrent(token)) return false;
      if (error?.name === 'NotAllowedError') desiredPlaying = false;
      reportState(true);
      if (error?.name !== 'NotAllowedError' && error?.name !== 'AbortError') {
        if (nativeFallback) { nativeFallback(); return false; }
        emit('onError', 'Не удалось воспроизвести видео. Попробуй другой ролик или формат.');
      }
      return false;
    }
  }

  function setMuted(value) {
    settings.muted = Boolean(value);
    try {
      if (provider === 'youtube' && ready) settings.muted ? youtubePlayer.mute() : youtubePlayer.unMute();
      else if (provider === 'tiktok' && tiktokApiReady) {
        pendingMute = settings.muted;
        postTikTok(settings.muted ? 'mute' : 'unMute');
      }
      else if (nativeVideo) nativeVideo.muted = settings.muted;
    } catch { /* Setting is retained and reapplied when the player is ready. */ }
  }

  function setRate(value) {
    settings.speed = normalizeSettings({ ...settings, speed: value }).speed;
    try {
      if (provider === 'youtube' && ready) youtubePlayer.setPlaybackRate(settings.speed);
      else if (nativeVideo) nativeVideo.playbackRate = settings.speed;
    } catch { /* YouTube decides which playback rates its video supports. */ }
  }

  function seek(seconds) {
    if (needsExternalSuspension()) return false;
    if (!Number.isFinite(Number(seconds))) return;
    let target = Math.max(0, Number(seconds));
    if (!ready) { pendingSeek = target; return; }
    try {
      const duration = provider === 'youtube' ? youtubePlayer.getDuration() : provider === 'tiktok' ? tiktokDuration : nativeVideo.duration;
      if (Number.isFinite(duration) && duration > 0) target = Math.min(target, duration);
      if (provider === 'youtube') youtubePlayer.seekTo(target, true);
      else if (provider === 'tiktok') { postTikTok('seekTo', target); return; }
      else nativeVideo.currentTime = target;
      if (!document.hidden) emit('onTime', target, Number.isFinite(duration) ? duration : 0);
    } catch { pendingSeek = target; }
  }

  function applySettings(next = {}) {
    settings = normalizeSettings({ ...settings, ...next });
    setMuted(settings.muted);
    setRate(settings.speed);
    if (nativeVideo) {
      nativeVideo.loop = !settings.autoScroll;
      nativeVideo.preload = settings.saver ? 'none' : 'auto';
    }
  }

  function dispose() {
    generation += 1;
    ready = false;
    desiredPlaying = false;
    paused = true;
    pendingSeek = undefined;
    resolverAbort?.abort();
    resolverAbort = undefined;
    clearTimeout(resolverTimeout);
    resolverTimeout = undefined;
    nativeFallback = undefined;
    nativeSocialProvider = undefined;
    stopClock();
    stopPlaybackWatchdog();
    clearTimeout(playerReadyTimeout);
    playerReadyTimeout = undefined;
    clearTimeout(tiktokApiGraceTimeout);
    tiktokApiGraceTimeout = undefined;
    if (visibilityHandler) document.removeEventListener('visibilitychange', visibilityHandler);
    visibilityHandler = undefined;
    if (messageHandler) window.removeEventListener('message', messageHandler);
    messageHandler = undefined;
    instagramObserver?.disconnect();
    instagramObserver = undefined;
    embedAbort?.abort();
    embedAbort = undefined;
    if (embedFrame) {
      embedFrame.src = 'about:blank';
      embedFrame.remove();
      embedFrame = undefined;
    }
    externalFrameUrl = undefined;
    externalSuspended = false;
    externalManualPause = false;
    tiktokNativeControls = false;
    tiktokApiReady = false;
    tiktokTime = 0;
    tiktokDuration = 0;
    tiktokState = -1;
    tiktokReportedMuted = undefined;
    tiktokReportedVolume = undefined;
    pendingMute = undefined;
    nativeAbort?.abort();
    nativeAbort = undefined;
    if (nativeVideo) {
      nativeVideo.pause();
      nativeVideo.removeAttribute('src');
      nativeVideo.load();
      nativeVideo = undefined;
    }
    if (youtubePlayer) {
      try { youtubePlayer.destroy(); } catch { /* Its iframe may already have been removed. */ }
      youtubePlayer = undefined;
    }
    host?.replaceChildren();
    host = undefined;
    provider = undefined;
    if (activeMediaInstance === api) activeMediaInstance = undefined;
    emit('onCapabilities', { ...NO_CAPABILITIES });
  }

  async function mount(hostElement, item, nextSettings = {}, internal = {}) {
    dispose();
    if (activeMediaInstance && activeMediaInstance !== api) activeMediaInstance.dispose();
    activeMediaInstance = api;
    if (!(hostElement instanceof HTMLElement)) {
      emit('onError', 'Не удалось подготовить место для видеоплеера.');
      return;
    }
    host = hostElement;
    const token = generation;
    settings = normalizeSettings({ ...defaults, ...nextSettings });
    provider = providerOf(item);
    const sourceProvider = provider;
    const originalItem = item;
    let bufferedVideo;
    const parsedLink = parseMediaLink(item?.url);
    desiredPlaying = provider !== 'instagram';
    host.replaceChildren();
    emit('onCapabilities', capabilitiesFor(provider));
    emit('onState', true);
    if (!document.hidden && provider !== 'instagram') emit('onTime', 0, 0);

    visibilityHandler = () => {
      if (!isCurrent(token)) return;
      if (needsExternalSuspension()) {
        if (document.hidden) suspendExternal();
        else if (!externalManualPause) resumeExternal();
        return;
      }
      if (document.hidden) pauseActual();
      else if (desiredPlaying) void play();
    };
    document.addEventListener('visibilitychange', visibilityHandler);

    if (['tiktok', 'instagram'].includes(sourceProvider) && !internal.officialOnly) {
      const id = String(sourceProvider === 'tiktok' ? item?.tiktokId || item?.externalId || parsedLink?.tiktokId || ''
        : item?.instagramId || item?.externalId || parsedLink?.instagramId || '');
      const validId = sourceProvider === 'tiktok' ? /^\d{15,25}$/.test(id) : /^[A-Za-z0-9_-]{5,32}$/.test(id);
      let fallbackStarted = false;
      const useOfficialEmbed = () => {
        if (!isCurrent(token) || fallbackStarted) return;
        fallbackStarted = true;
        // A new generation aborts the fetch, detaches native media listeners and
        // prevents late play()/loadeddata events from changing the next video.
        void mount(host, originalItem, settings, { officialOnly: true, startPlaying: desiredPlaying });
      };
      if (!validId) { useOfficialEmbed(); return; }
      provider = 'resolving';
      desiredPlaying = true;
      emit('onCapabilities', { ...NO_CAPABILITIES });
      emit('onMode', { mode: 'resolving', provider: sourceProvider });
      const warmKey = `${sourceProvider}:${id}`;
      const warm = preparedPool.get(warmKey) || null;
      if (warm?.unavailableUntil > Date.now()) {
        disposePreparedEntry(warm);
        preparedPool.delete(warmKey);
        useOfficialEmbed();
        return;
      }
      resolverAbort = new AbortController();
      const controller = resolverAbort;
      resolverTimeout = setTimeout(() => controller.abort(), 4500);
      try {
        if (warm && !warm.settled && warm.promise) {
          await Promise.race([
            warm.promise,
            new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('resolver_timeout')), { once: true }))
          ]);
          if (!isCurrent(token)) return;
          if (warm.unavailableUntil > Date.now()) {
            disposePreparedEntry(warm);
            preparedPool.delete(warmKey);
            useOfficialEmbed();
            return;
          }
        }
        let result = warm?.result;
        if (result && resolvedStreamUrl(result, sourceProvider) && !warm.video?.error) {
          bufferedVideo = warm.video || null;
          warm.video = null;
          preparedPool.delete(warmKey);
        } else {
          if (warm) {
            disposePreparedEntry(warm);
            preparedPool.delete(warmKey);
          }
          result = null;
        }
        if (!result) {
          const response = await fetch(`/api/media/${sourceProvider}/${encodeURIComponent(id)}`, { signal: controller.signal, credentials: 'same-origin', cache: 'no-store' });
        if (!isCurrent(token)) return;
        if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('resolver_unavailable');
          result = await response.json();
        }
        if (!isCurrent(token)) return;
        if (controller.signal.aborted) throw new Error('resolver_timeout');
        const stream = resolvedStreamUrl(result, sourceProvider);
        if (!stream || (result.id && result.id !== id) || (result.provider && result.provider !== sourceProvider)) throw new Error('invalid_stream');
        provider = 'native';
        nativeSocialProvider = sourceProvider;
        nativeFallback = useOfficialEmbed;
        item = { ...originalItem, src: stream };
        emit('onCapabilities', capabilitiesFor('native'));
        emit('onMode', { mode: 'native', provider: sourceProvider });
        emit('onSource', { ...result, provider: sourceProvider, id });
        if (!isCurrent(token)) return;
      } catch {
        if (isCurrent(token)) useOfficialEmbed();
        return;
      } finally {
        if (resolverAbort === controller) {
          clearTimeout(resolverTimeout);
          resolverTimeout = undefined;
          resolverAbort = undefined;
        }
      }
    } else emit('onMode', { mode: sourceProvider === 'local' ? 'native' : 'embed', provider: sourceProvider });

    if (provider === 'tiktok') {
      const id = String(item?.tiktokId || item?.externalId || parsedLink?.tiktokId || '');
      if (!/^\d{15,25}$/.test(id)) {
        desiredPlaying = false;
        emit('onError', 'Нужна полная ссылка TikTok вида @автор/video/номер.');
        return;
      }
      const frame = document.createElement('iframe');
      embedFrame = frame;
      embedAbort = new AbortController();
      const source = new URL(`/player/v1/${id}`, TIKTOK_ORIGIN);
      for (const [key, value] of Object.entries({ controls: 0, progress_bar: 0, play_button: 0, volume_control: 0, fullscreen_button: 0, timestamp: 0, closed_caption: 0, loop: 0, autoplay: Number(!document.hidden && internal.startPlaying !== false), muted: Number(settings.muted), music_info: 0, description: 0, rel: 0, native_context_menu: 0 })) source.searchParams.set(key, String(value));
      frame.title = item.title || 'Видео TikTok';
      // Fullscreen belongs to Mediatok's surrounding player, so the iframe
      // cannot escape the presentation crop via its own native fullscreen.
      frame.allow = 'autoplay; encrypted-media; picture-in-picture';
      frame.allowFullscreen = false;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.style.cssText = 'display:block;width:100%;height:100%;border:0';
      frame.tabIndex = 0;
      externalFrameUrl = source.href;
      desiredPlaying = false;
      emit('onCapabilities', capabilitiesFor('tiktok', { externalControls: true }));
      if (!isCurrent(token)) return;
      let playerFailed = false;
      const useNativeTikTok = () => {
        if (!isCurrent(token) || ready || playerFailed || tiktokNativeControls) return;
        clearTimeout(playerReadyTimeout);
        playerReadyTimeout = undefined;
        clearTimeout(tiktokApiGraceTimeout);
        tiktokApiGraceTimeout = undefined;
        stopClock();
        stopPlaybackWatchdog();
        desiredPlaying = false;
        paused = true;
        pendingSeek = undefined;
        pendingMute = undefined;
        tiktokNativeControls = true;
        tiktokApiReady = false;
        // Keep the official central Play surface available while the API is
        // unknown. Vendor toolbars stay disabled in this fallback as well.
        externalFrameUrl = source.href;
        frame.tabIndex = 0;
        frame.title = item.title ? `${item.title} — нажми Play для запуска` : 'Видео TikTok — нажми Play для запуска';
        emit('onCapabilities', capabilitiesFor('tiktok', { externalControls: true }));
        if (!isCurrent(token)) return;
        emit('onState', true);
        frame.src = externalFrameUrl;
        playerReadyTimeout = setTimeout(() => {
          if (isCurrent(token) && !ready && !externalSuspended) emit('onError', 'TikTok не загрузил плеер. Открой оригинал или выбери следующий эдит.');
        }, 15000);
        if (document.hidden || externalManualPause) suspendExternal();
      };
      const playerError = code => {
        if (tiktokNativeControls && !tiktokApiReady) return;
        clearTimeout(playerReadyTimeout);
        playerReadyTimeout = undefined;
        clearTimeout(tiktokApiGraceTimeout);
        tiktokApiGraceTimeout = undefined;
        desiredPlaying = false;
        reportState(true);
        // A browser's autoplay decision is recoverable through the play button.
        if (code === 3002) { emit('onState', true); return; }
        playerFailed = true;
        emit('onError', tiktokErrors[code] || 'Этот TikTok сейчас недоступен в плеере. Попробуй открыть оригинал.');
      };
      messageHandler = event => {
        if (!isCurrent(token) || externalSuspended || frame.getAttribute('src') === 'about:blank' || event.origin !== TIKTOK_ORIGIN || event.source !== frame.contentWindow) return;
        const data = event.data;
        if (!data || typeof data !== 'object' || data['x-tiktok-player'] !== true) return;
        if (data.type === 'onPlayerReady') {
          if (tiktokApiReady) return;
          tiktokApiReady = true;
          ready = true;
          clearTimeout(playerReadyTimeout);
          playerReadyTimeout = undefined;
          clearTimeout(tiktokApiGraceTimeout);
          tiktokApiGraceTimeout = undefined;
          // A real Play click can initialize the API long after iframe.load.
          // Promote this same iframe without restarting or seeking. TikTok may
          // omit its initial mute event, so sync Mediatok's selected sound once;
          // only the real mute/volume acknowledgment updates the sound state.
          pendingSeek = undefined;
          pendingMute = undefined;
          frame.tabIndex = -1;
          frame.title = item.title || 'Видео TikTok';
          emit('onCapabilities', capabilitiesFor('tiktok'));
          if (!isCurrent(token)) return;
          emit('onMode', { mode: 'embed-api', provider: 'tiktok' });
          if (!isCurrent(token)) return;
          emit('onReady', { provider: 'tiktok', externalControls: false, apiReady: true });
          if (!isCurrent(token)) return;
          setMuted(settings.muted);
          if (document.hidden || externalManualPause || internal.startPlaying === false) postTikTok('pause');
          else postTikTok('play');
        } else if (data.type === 'onStateChange' && tiktokApiReady && Number.isInteger(data.value) && [-1, 0, 1, 2, 3].includes(data.value)) {
          const previousState = tiktokState;
          tiktokState = data.value;
          // The pause cover is driven only by a real vendor state, never by
          // iframe.load, a command attempt, initial paused=true, or a timer.
          emit('onEmbedState', { provider: 'tiktok', state: data.value });
          if (!isCurrent(token)) return;
          if (data.value === 1) {
            if (document.hidden) { pauseActual(); return; }
            desiredPlaying = true;
            reportState(false);
          } else if (data.value === 2) {
            if (!document.hidden) desiredPlaying = false;
            reportState(true);
          } else if (data.value === 3) {
            if (document.hidden) { pauseActual(); return; }
            if (desiredPlaying) armPlaybackWatchdog();
          } else if (data.value === 0) {
            desiredPlaying = false;
            reportState(true);
            reportTime();
            if (previousState !== 0) emit('onEnd');
          }
        } else if (data.type === 'onCurrentTime' && tiktokApiReady && data.value && typeof data.value === 'object') {
          const { currentTime, duration } = data.value;
          if (!Number.isFinite(currentTime) || currentTime < 0 || !Number.isFinite(duration) || duration < 0) return;
          tiktokTime = currentTime;
          tiktokDuration = duration;
          reportTime();
        } else if (data.type === 'onMute' && tiktokApiReady && typeof data.value === 'boolean') {
          tiktokReportedMuted = data.value;
          reportTikTokMute();
        } else if (data.type === 'onVolumeChange' && tiktokApiReady && Number.isFinite(data.value) && data.value >= 0 && data.value <= 100) {
          tiktokReportedVolume = data.value;
          reportTikTokMute();
        } else if (data.type === 'onPlayerError') {
          const code = data.value?.errorCode;
          if (Number.isFinite(code)) playerError(code);
        } else if (data.type === 'onError' && Number.isFinite(data.value)) playerError(data.value);
      };
      window.addEventListener('message', messageHandler);
      frame.addEventListener('error', () => {
        if (!isCurrent(token)) return;
        if (tiktokNativeControls) {
          clearTimeout(playerReadyTimeout);
          playerReadyTimeout = undefined;
          emit('onError', 'Не удалось загрузить TikTok. Открой оригинал или выбери следующий эдит.');
        } else playerError(2001);
      }, { signal: embedAbort.signal });
      frame.addEventListener('load', () => {
        if (!isCurrent(token) || externalSuspended || frame.getAttribute('src') === 'about:blank') return;
        if (tiktokNativeControls) {
          ready = true;
          clearTimeout(playerReadyTimeout);
          playerReadyTimeout = undefined;
          if (document.hidden || externalManualPause) {
            if (tiktokApiReady) postTikTok('pause');
            else suspendExternal();
            return;
          }
          // Only the embed page loaded. Native playback and availability are
          // intentionally not inferred, and no time/end events are fabricated.
          if (!tiktokApiReady) emit('onReady', { provider: 'tiktok', externalControls: true });
        } else if (!ready && !playerFailed) {
          clearTimeout(tiktokApiGraceTimeout);
          tiktokApiGraceTimeout = setTimeout(useNativeTikTok, 3000);
        }
      }, { signal: embedAbort.signal });
      playerReadyTimeout = setTimeout(() => {
        if (!isCurrent(token) || ready) return;
        useNativeTikTok();
      }, 15000);
      if (internal.officialOnly) {
        host.append(frame);
        useNativeTikTok();
      } else {
        frame.src = source.href;
        host.append(frame);
      }
      return;
    }

    if (provider === 'bilibili') {
      const id = String(item?.bilibiliId || item?.externalId || parsedLink?.bilibiliId || '');
      if (!/^BV[0-9A-Za-z]{10}$/.test(id)) {
        desiredPlaying = false;
        emit('onError', 'Нужна ссылка Bilibili вида bilibili.com/video/BV…');
        return;
      }
      const frame = document.createElement('iframe');
      embedFrame = frame;
      embedAbort = new AbortController();
      const source = new URL('https://player.bilibili.com/player.html');
      source.searchParams.set('bvid', id);
      source.searchParams.set('page', '1');
      source.searchParams.set('high_quality', '1');
      source.searchParams.set('danmaku', '0');
      source.searchParams.set('autoplay', String(Number(!document.hidden)));
      source.searchParams.set('muted', String(Number(settings.muted)));
      frame.title = item.title || 'Видео Bilibili';
      frame.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
      frame.allowFullscreen = true;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.style.cssText = 'display:block;width:100%;height:100%;border:0;background:#000';
      externalFrameUrl = source.href;
      desiredPlaying = false;
      emit('onCapabilities', capabilitiesFor('bilibili', { externalControls: true }));
      if (!isCurrent(token)) return;
      frame.addEventListener('load', () => {
        if (!isCurrent(token) || externalSuspended || frame.getAttribute('src') === 'about:blank') return;
        clearTimeout(playerReadyTimeout);
        playerReadyTimeout = undefined;
        ready = true;
        if (document.hidden || externalManualPause) { suspendExternal(); return; }
        emit('onReady', { provider: 'bilibili', externalControls: true });
      }, { signal: embedAbort.signal });
      frame.addEventListener('error', () => {
        if (!isCurrent(token)) return;
        clearTimeout(playerReadyTimeout);
        playerReadyTimeout = undefined;
        emit('onError', 'Не удалось загрузить Bilibili. Открой оригинал или выбери следующий эдит.');
      }, { signal: embedAbort.signal });
      playerReadyTimeout = setTimeout(() => {
        if (isCurrent(token) && !ready && !externalSuspended) emit('onError', 'Bilibili не ответил вовремя. Попробуй открыть оригинал.');
      }, 15000);
      frame.src = externalFrameUrl;
      host.append(frame);
      if (document.hidden || externalManualPause) suspendExternal();
      return;
    }

    if (provider === 'instagram') {
      const id = String(item?.instagramId || item?.externalId || parsedLink?.instagramId || '');
      const permalink = parsedLink?.provider === 'instagram' ? parsedLink.url
        : /^[A-Za-z0-9_-]{5,32}$/.test(id) ? `https://www.instagram.com/reel/${id}/` : undefined;
      if (!permalink) { emit('onError', 'Нужна ссылка на отдельный Reels или пост Instagram.'); return; }
      embedAbort = new AbortController();
      const quote = document.createElement('blockquote');
      quote.className = 'instagram-media';
      quote.dataset.instgrmPermalink = permalink;
      quote.dataset.instgrmVersion = '14';
      quote.style.cssText = 'margin:0;width:100%;min-width:0;max-width:100%;border:0';
      const link = document.createElement('a');
      link.href = permalink;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Открыть в Instagram';
      quote.append(link);
      host.append(quote);

      const observeFrame = () => {
        if (!isCurrent(token) || embedFrame) return;
        const frame = host.querySelector('iframe');
        if (!frame) return;
        let url;
        try { url = new URL(frame.src); } catch { return; }
        if (url.origin !== 'https://www.instagram.com') return;
        embedFrame = frame;
        if (!(frame.getAttribute('allow') || '').split(';').some(rule => /^autoplay(?:\s|$)/.test(rule.trim()))) {
          frame.allow = [frame.getAttribute('allow'), 'autoplay'].filter(Boolean).join('; ');
        }
        externalFrameUrl = url.href; // Only the URL generated by Instagram's own script.
        frame.title = item.title || 'Reels Instagram — управление внутри видео';
        frame.referrerPolicy = 'strict-origin-when-cross-origin';
        frame.style.maxWidth = '100%';
        frame.style.minWidth = '0';
        frame.style.margin = '0';
        frame.addEventListener('load', () => {
          if (!isCurrent(token) || externalSuspended || frame.getAttribute('src') === 'about:blank') return;
          clearTimeout(playerReadyTimeout);
          playerReadyTimeout = undefined;
          ready = true;
          if (document.hidden || externalManualPause) { suspendExternal(); return; }
          // The Instagram page loaded; its availability/play state stays native.
          emit('onReady', { provider: 'instagram', externalControls: true });
        }, { signal: embedAbort.signal });
        instagramObserver?.disconnect();
        instagramObserver = undefined;
        if (document.hidden || externalSuspended || externalManualPause) suspendExternal();
      };
      instagramObserver = new MutationObserver(observeFrame);
      instagramObserver.observe(host, { childList: true, subtree: true });
      playerReadyTimeout = setTimeout(() => {
        if (isCurrent(token) && !ready && !externalSuspended) emit('onError', 'Instagram не загрузил виджет. Открой оригинал: автор мог ограничить встраивание или просмотр.');
      }, 20000);
      try {
        const instagram = await loadInstagramApi();
        if (!isCurrent(token)) return;
        instagram.Embeds.process();
        observeFrame();
      } catch (error) {
        if (!isCurrent(token)) return;
        clearTimeout(playerReadyTimeout);
        playerReadyTimeout = undefined;
        emit('onError', error.message || 'Не удалось подключить Instagram. Открой оригинал.');
      }
      return;
    }

    if (provider === 'youtube') {
      provider = 'youtube';
      const youtubeId = String(item?.youtubeId || item?.externalId || parsedLink?.youtubeId || '');
      if (!/^[A-Za-z0-9_-]{11}$/.test(youtubeId)) {
        desiredPlaying = false;
        emit('onError', youtubeErrors[2]);
        return;
      }
      try {
        const YT = await loadYouTubeApi();
        if (!isCurrent(token)) return;
        const mountPoint = document.createElement('div');
        host.replaceChildren(mountPoint);
        playerReadyTimeout = setTimeout(() => {
          if (isCurrent(token) && !ready) emit('onError', 'Плеер YouTube не ответил. Попробуй ещё раз или открой ролик у автора.');
        }, 12000);
        youtubePlayer = new YT.Player(mountPoint, {
          host: 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          videoId: youtubeId,
          playerVars: {
            autoplay: Number(!document.hidden && desiredPlaying),
            controls: 0,
            color: 'white',
            hl: 'ru',
            fs: 0,
            iv_load_policy: 3,
            playsinline: 1,
            rel: 0,
            enablejsapi: 1,
            origin: location.origin,
          },
          events: {
            onReady(event) {
              if (!isCurrent(token)) { event.target.destroy(); return; }
              youtubePlayer = event.target;
              ready = true;
              clearTimeout(playerReadyTimeout);
              playerReadyTimeout = undefined;
              const frame = event.target.getIframe();
              frame.title = item.title || 'Видео YouTube';
              frame.tabIndex = -1;
              frame.style.cssText = 'display:block;width:100%;height:100%;border:0';
              frame.referrerPolicy = 'strict-origin-when-cross-origin';
              applySettings(settings);
              if (pendingSeek !== undefined) { const target = pendingSeek; pendingSeek = undefined; seek(target); }
              emit('onReady');
              if (!isCurrent(token)) return;
              reportTime();
              if (desiredPlaying && !document.hidden) void play();
            },
            onStateChange(event) {
              if (!isCurrent(token)) return;
              if (event.data === YT.PlayerState.PLAYING) {
                if (document.hidden) { pauseActual(); return; }
                desiredPlaying = true;
                reportState(false);
                reportTime();
              } else if (event.data === YT.PlayerState.PAUSED) {
                // A native control pause is intentional; a hidden-tab pause is temporary.
                if (!document.hidden) desiredPlaying = false;
                reportState(true);
                reportTime();
              } else if (event.data === YT.PlayerState.BUFFERING) {
                if (document.hidden) return;
                desiredPlaying = true;
                armPlaybackWatchdog();
              } else if (event.data === YT.PlayerState.ENDED) {
                desiredPlaying = false;
                reportState(true);
                reportTime();
                emit('onEnd');
              }
            },
            onError(event) {
              if (!isCurrent(token)) return;
              clearTimeout(playerReadyTimeout);
              playerReadyTimeout = undefined;
              desiredPlaying = false;
              reportState(true);
              emit('onError', youtubeErrors[event.data] || 'Этот ролик сейчас недоступен в плеере. Попробуй открыть его у автора.');
            },
            onAutoplayBlocked() {
              if (!isCurrent(token)) return;
              if (!settings.muted && desiredPlaying && !document.hidden) {
                setMuted(true);
                emit('onMute', true);
                void play();
                return;
              }
              desiredPlaying = false;
              paused = true;
              stopClock();
              stopPlaybackWatchdog();
              emit('onState', true);
            },
          },
        });
      } catch (error) {
        if (!isCurrent(token)) return;
        desiredPlaying = false;
        reportState(true);
        emit('onError', error.message || 'Не удалось подключить YouTube.');
      }
      return;
    }

    provider = 'native';
    if (!item?.src) {
      desiredPlaying = false;
      emit('onError', 'Файл видео не найден.');
      return;
    }
    const video = bufferedVideo || document.createElement('video');
    nativeVideo = video;
    nativeAbort = new AbortController();
    const listen = (name, handler) => video.addEventListener(name, handler, { signal: nativeAbort.signal });
    video.controls = false;
    video.playsInline = true;
    video.muted = settings.muted;
    video.defaultMuted = settings.muted;
    video.preload = settings.saver ? 'none' : 'auto';
    video.loop = !settings.autoScroll;
    video.playbackRate = settings.speed;
    video.setAttribute('aria-label', item.title || item.caption || 'Твоё видео');
    video.style.cssText = 'display:block;width:100%;height:100%;object-fit:contain;background:#000';
    if (item.poster) video.poster = item.poster;
    else if (item.thumbnail) video.poster = item.thumbnail;

    const nativeReady = () => {
      if (!isCurrent(token) || ready) return;
      ready = true;
      clearTimeout(playerReadyTimeout);
      playerReadyTimeout = undefined;
      applySettings(settings);
      if (pendingSeek !== undefined) { const target = pendingSeek; pendingSeek = undefined; seek(target); }
      emit('onReady', { provider: nativeSocialProvider || 'local', mode: 'native' });
      if (isCurrent(token)) {
        reportTime();
        if (!paused) startClock();
      }
    };
    listen('loadedmetadata', () => { if (!nativeSocialProvider) nativeReady(); });
    listen('loadeddata', nativeReady);
    listen('canplay', nativeReady);
    listen('play', () => {
      if (!isCurrent(token)) return;
      if (document.hidden) { pauseActual(); return; }
      desiredPlaying = true;
      reportState(false);
    });
    listen('pause', () => {
      if (!isCurrent(token)) return;
      if (!document.hidden) desiredPlaying = false;
      reportState(true);
      reportTime();
    });
    listen('seeked', () => { if (isCurrent(token)) reportTime(); });
    listen('ended', () => {
      if (!isCurrent(token)) return;
      desiredPlaying = false;
      reportState(true);
      reportTime();
      emit('onEnd');
    });
    listen('error', () => {
      if (!isCurrent(token)) return;
      if (nativeFallback) { nativeFallback(); return; }
      desiredPlaying = false;
      reportState(true);
      emit('onError', video.error?.code === 4 ? 'Этот формат не поддерживается браузером. Попробуй MP4 с H.264.' : 'Не удалось загрузить видео. Проверь соединение или выбери другой файл.');
    });
    if (!bufferedVideo) video.src = item.src;
    host.append(video);
    if (nativeSocialProvider) playerReadyTimeout = setTimeout(() => {
      if (isCurrent(token) && !document.hidden && !ready && nativeFallback) nativeFallback();
    }, 12000);
    if (bufferedVideo && video.readyState >= 2) nativeReady();
    // play() is needed even with preload=none; it starts only this current video.
    if (!document.hidden && desiredPlaying) {
      armPlaybackWatchdog(true);
      try { await video.play(); }
      catch (error) {
        if (!isCurrent(token)) return;
        if (error?.name === 'NotAllowedError' && !video.muted && desiredPlaying && !document.hidden) {
          setMuted(true);
          emit('onMute', true);
          try { await video.play(); return; } catch (retryError) { error = retryError; }
          if (!isCurrent(token)) return;
        }
        if (error?.name === 'NotAllowedError') desiredPlaying = false;
        reportState(true);
        if (error?.name !== 'NotAllowedError' && error?.name !== 'AbortError') {
          if (nativeFallback) { nativeFallback(); return; }
          emit('onError', 'Не удалось воспроизвести видео. Попробуй другой файл.');
        } else emit('onState', true);
      }
    }
  }

  api = { mount, pause, play, resume, toggle: () => paused ? play() : pause(), isPaused: () => paused, setMuted, setRate, seek, applySettings, updateSettings: applySettings, dispose };
  return api;
}
