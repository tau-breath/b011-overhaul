// DRIFT SURVEY — static media registry and loader (frozen at freeze/v1, integrator-owned).
// Images, music, voice and video live under game/assets/ and are listed in assets/manifest.json.
// The game NEVER waits for media and NEVER fails without it: every getter returns null until the
// file is decoded, and every drawing/audio path must keep a procedural fallback.
//
// Manifest shape (game/assets/manifest.json), every key optional:
// {
//   "images": { "nebula": "images/nebula.webp" },
//   "bgm":    { "drift":  "audio/bgm/drift.ogg" },
//   "sfx":    { "ping":   "audio/sfx/ping.wav" },
//   "voice":  { "intro":  "audio/voice/intro.mp3" },
//   "video":  { "intro":  "video/intro.mp4" }
// }
// Paths are relative to game/assets/. Only list a file that exists in the same commit: a listed
// file that 404s is a console error and the gate reads console errors.

const ROOT = 'assets/';
const MANIFEST = 'manifest.json';
const TIMEOUT_MS = 8000;

/** Fallback slice used before the manifest is read and when everything fails. */
export function createAssetState() {
  return { ready: false, total: 0, loaded: 0, missing: [], manifest: null, base: ROOT };
}

const store = { images: new Map(), audio: new Map(), video: new Map(), state: createAssetState() };

/** Decoded image, or null while it loads / after it failed. */
export function getImage(key) {
  return store.images.get(key) ?? null;
}

/** HTMLAudioElement (bgm, sfx or voice), or null while it loads / after it failed. */
export function getAudio(key) {
  return store.audio.get(key) ?? null;
}

/** HTMLVideoElement (muted, looping, playsinline), or null while it loads / after it failed. */
export function getVideo(key) {
  return store.video.get(key) ?? null;
}

/** True once the named key has decoded into its store. */
export function hasAsset(key) {
  return store.images.has(key) || store.audio.has(key) || store.video.has(key);
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('asset timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function loadImage(url) {
  return withTimeout(
    new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`image ${url}`));
      image.src = url;
    }),
    TIMEOUT_MS,
  );
}

function loadAudio(url) {
  // Audio elements never reject on a missing file; readiness is what we wait for, with a timeout.
  return withTimeout(
    new Promise((resolve, reject) => {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.src = url;
      audio.addEventListener('canplaythrough', () => resolve(audio), { once: true });
      audio.addEventListener('error', () => reject(new Error(`audio ${url}`)), { once: true });
      audio.load();
    }),
    TIMEOUT_MS,
  );
}

function loadVideo(url) {
  return withTimeout(
    new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = url;
      video.addEventListener('loadeddata', () => resolve(video), { once: true });
      video.addEventListener('error', () => reject(new Error(`video ${url}`)), { once: true });
      video.load();
    }),
    TIMEOUT_MS,
  );
}

async function loadOne(kind, key, src) {
  const url = ROOT + src;
  try {
    if (kind === 'images') store.images.set(key, await loadImage(url));
    else if (kind === 'video') store.video.set(key, await loadVideo(url));
    else store.audio.set(key, await loadAudio(url));
  } catch {
    // Missing or unsupported media is a normal state: the procedural fallback stays on.
    store.state.missing.push(`${kind}/${key}`);
  }
  store.state.loaded += 1;
  return store.state;
}

/**
 * Read assets/manifest.json and load everything it lists, in parallel. Resolves with (and
 * reports through onProgress) the asset state; never rejects. A missing manifest simply means
 * the game runs on its procedural fallbacks.
 */
export function loadAssets(onProgress) {
  const state = createAssetState();
  store.state = state;
  return fetch(ROOT + MANIFEST, { cache: 'no-store' })
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null)
    .then(async (manifest) => {
      state.manifest = manifest ?? null;
      const jobs = [];
      if (manifest && typeof manifest === 'object') {
        for (const kind of ['images', 'bgm', 'sfx', 'voice', 'video']) {
          const group = manifest[kind];
          if (!group || typeof group !== 'object') continue;
          for (const [key, src] of Object.entries(group)) {
            if (typeof src !== 'string' || !src) continue;
            jobs.push(loadOne(kind === 'images' ? 'images' : kind === 'video' ? 'video' : 'audio', key, src));
          }
        }
      }
      state.total = jobs.length;
      if (jobs.length === 0) {
        state.ready = true;
        onProgress?.(state);
        return state;
      }
      // Report as each file lands; every job resolves (failures are recorded, never thrown).
      await Promise.all(jobs.map((job) => job.then((next) => onProgress?.(next))));
      state.ready = true;
      onProgress?.(state);
      return state;
    });
}

// ---- one bed, one track -------------------------------------------------------------------
// A scene change may ask for another bed. `activeBgm` is the single slot: every other bed is stopped
// before the new one starts, and a track that is already playing is left alone instead of being
// re-triggered, so two loops can never stack (hangar playing over explore was exactly that bug).
let activeBgm = null;

/** Every key that has been used as a bed (the manifest may arrive after the first play). */
const bgmKeys = new Set();

function bedKeys() {
  const keys = new Set(bgmKeys);
  const group = (store.state.manifest && store.state.manifest.bgm) || {};
  for (const key of Object.keys(group)) keys.add(key);
  return keys;
}

/** Pause and rewind every bed except `keep`. Returns how many were stopped. */
export function pauseBgmExcept(keep) {
  let stopped = 0;
  for (const key of bedKeys()) {
    if (key === keep) continue;
    const el = store.audio.get(key);
    if (!el) continue;
    if (!el.paused) {
      try {
        el.pause();
        el.currentTime = 0;
      } catch (e) {}
      stopped += 1;
    }
  }
  return stopped;
}

/** Keys whose bed element is playing right now (empty while autoplay is still locked). */
export function playingBgmKeys() {
  const playing = [];
  for (const key of bedKeys()) {
    const el = store.audio.get(key);
    if (el && !el.paused) playing.push(key);
  }
  return playing;
}

/** Start one looping bed at a modest level; the previous bed is stopped first. */
export function playBgm(key, volume = 0.35) {
  const audio = getAudio(key);
  bgmKeys.add(key);
  pauseBgmExcept(key);
  if (!audio) {
    activeBgm = null;
    return false;
  }
  activeBgm = key;
  audio.loop = true;
  audio.muted = false;
  audio.volume = volume;
  if (audio.paused) {
    try {
      audio.currentTime = 0;
    } catch (e) {}
    const started = audio.play();
    if (started && started.catch) started.catch(() => {});
  }
  return true;
}

/** Stop the bed entirely (a paused screen keeps it; this is the hard stop). */
export function stopBgm() {
  pauseBgmExcept(null);
  activeBgm = null;
}
