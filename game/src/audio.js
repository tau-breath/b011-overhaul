// DRIFT SURVEY — one procedural sound engine for the whole game.
//
// Three rules keep it clean:
//   1. ONE BED. A scene change stops the previous track before the next one starts (assets.js owns
//      the single BGM slot, so no caller can stack two loops), and the same track is never
//      re-triggered while it is already playing.
//   2. EVERY CUE HAS A SYNTH FALLBACK. Files are optional; the game never waits for audio.
//   3. NOTHING STACKS UNBOUNDED. One-shots are released on `ended`, repeated cues go through a
//      throttle, and a limiter sits on the master bus so a pile of hits cannot clip.

import { getAudio, playBgm, playingBgmKeys } from './assets.js';

let audio = null;
let master = null;
let limiter = null;
let engine = null;
let unlocked = false;
let bgm = null;
let pendingBed = null;
const lastPlayed = {};
let launched = false;
let rcsSide = 0;
let windowOpen = false;
let voicePlayingUntil = 0;
let createdCount = 0;
let liveCount = 0;
let bedPlays = 0;
let noiseSeed = 0x9e3779b9;

// The thruster: a held low rumble that ignites with a short attack and falls away on release.
const SFX_BOOST = 3.0;
const ENGINE_IDLE = 0.0001;
const ENGINE_ON = 0.05 * SFX_BOOST;
const ENGINE_ATTACK = 0.07;
const ENGINE_RELEASE = 0.17;
const SUB_LEVEL = 0.55;
const RUMBLE_LEVEL = 0.34;

function noiseValue() {
  noiseSeed = (noiseSeed * 1664525 + 1013904223) % 4294967296;
  return noiseSeed / 2147483648 - 1;
}

function track(node) {
  if (!node) return node;
  if (node.__tracked) return node;
  node.__tracked = true;
  node.__released = false;
  createdCount += 1;
  liveCount += 1;
  node.onended = () => release(node);
  return node;
}

function release(node) {
  if (!node) return;
  if (node.__released) return;
  node.__released = true;
  liveCount = Math.max(0, liveCount - 1);
}

function ensureCtx() {
  if (audio) return audio;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    audio = new AC();
  } catch (e) {
    audio = null;
    return null;
  }
  master = audio.createGain();
  master.gain.value = 0.22;
  if (typeof audio.createDynamicsCompressor === 'function') {
    // A soft limiter on the only bus: the engine bed plus six one-shots never clips.
    limiter = audio.createDynamicsCompressor();
    try {
      limiter.threshold.value = -16;
      limiter.knee.value = 24;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.22;
    } catch (e) {}
    master.connect(limiter);
    limiter.connect(audio.destination);
    track(limiter);
  } else {
    master.connect(audio.destination);
  }
  track(master);
  return audio;
}

function nowMs() {
  if (!audio) return performance.now();
  return audio.currentTime * 1000;
}

function throttle(name, gapMs) {
  const t = nowMs();
  const last = lastPlayed[name];
  if (last !== undefined && t - last < gapMs) return false;
  lastPlayed[name] = t;
  return true;
}

function safeStop(node, at) {
  try {
    node.stop(at);
  } catch (e) {}
}

function safeDisconnect(node) {
  try {
    node.disconnect();
  } catch (e) {}
}

/** Start (or keep) the bed for the current scene. One slot: the caller cannot stack a second. */
function startBed() {
  if (!unlocked || !bgm) return false;
  const started = playBgm(bgm, 0.3);
  if (started) bedPlays += 1;
  return started;
}

/** Browsers start a context asleep until a gesture: call this on the first key press or tap. */
export function unlockAudio() {
  const ctx = ensureCtx();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  unlocked = true;
  if (pendingBed) {
    bgm = pendingBed;
    pendingBed = null;
  }
  startBed();
  return true;
}

function buildEngine(ctx) {
  const osc = ctx.createOscillator();
  const sub = ctx.createOscillator();
  const noise = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const noiseFilter = ctx.createBiquadFilter();
  const subGain = ctx.createGain();
  const rumbleGain = ctx.createGain();
  const gain = ctx.createGain();

  osc.type = 'sawtooth';
  osc.frequency.value = 58;
  sub.type = 'sine';
  sub.frequency.value = 31;
  filter.type = 'lowpass';
  filter.frequency.value = 230;
  try {
    filter.Q.value = 0.7;
  } catch (e) {}
  subGain.gain.value = Math.min(1, SUB_LEVEL * SFX_BOOST);
  rumbleGain.gain.value = Math.min(1, RUMBLE_LEVEL * SFX_BOOST);
  gain.gain.value = ENGINE_IDLE;

  // A looping noise buffer is the air of the rocket: deterministic, cheap, needs no file.
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(1, Math.floor(sr * 2));
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = noiseValue();
  noise.buffer = buf;
  noise.loop = true;
  noiseFilter.type = 'lowpass';
  noiseFilter.frequency.value = 420;

  osc.connect(filter);
  filter.connect(gain);
  sub.connect(subGain);
  subGain.connect(gain);
  noise.connect(noiseFilter);
  noiseFilter.connect(rumbleGain);
  rumbleGain.connect(gain);
  gain.connect(master);
  osc.start();
  sub.start();
  noise.start();
  [osc, sub, noise, filter, noiseFilter, subGain, rumbleGain, gain].forEach(track);
  return { osc, sub, noise, filter, noiseFilter, subGain, rumbleGain, gain, on: false };
}

/**
 * The thruster follows the key: ignition gets a short attack and a burst, holding keeps the low
 * rumble at a steady level that rises with speed, and releasing falls away instead of cutting.
 */
export function setThrust(on, level = 1) {
  const ctx = ensureCtx();
  if (!ctx) return;
  const wasOn = engine ? engine.on === true : false;
  if (!engine) engine = buildEngine(ctx);
  engine.on = !!on;
  const t = ctx.currentTime;
  const power = Math.max(0.4, Math.min(1, Number(level) || 1));
  try {
    engine.gain.gain.cancelScheduledValues(t);
    engine.gain.gain.setTargetAtTime(on ? ENGINE_ON * power : ENGINE_IDLE, t, on ? ENGINE_ATTACK : ENGINE_RELEASE);
    engine.filter.frequency.setTargetAtTime(on ? 300 + 120 * power : 220, t, 0.12);
    engine.rumbleGain.gain.setTargetAtTime(on ? Math.min(1, RUMBLE_LEVEL * SFX_BOOST) * power : Math.min(1, RUMBLE_LEVEL * SFX_BOOST) * 0.15, t, 0.12);
  } catch (e) {}
  if (on && !wasOn) {
    playSynth('thrust_ignite');
    if (!launched) {
      launched = true;
      playEvent('launch');
    }
  }
}

/** A/D attitude jets: one puff when the stick moves, silence while it is held, nothing for 0. */
export function setRcs(turn) {
  const want = turn > 0 ? 1 : turn < 0 ? -1 : 0;
  if (want === rcsSide) return;
  rcsSide = want;
  if (want === 0) return;
  const ctx = ensureCtx();
  if (!ctx) return;
  if (!throttle('rcs' + want, 90)) return;
  playSynth(want > 0 ? 'rcs_right' : 'rcs_left');
}

/** V-WINDOW: the speed band where a pass cuts. One rising ping on entry, nothing on exit. */
export function setCutWindow(open) {
  const next = !!open;
  if (next === windowOpen) return;
  windowOpen = next;
  if (!next) return;
  const ctx = ensureCtx();
  if (!ctx) return;
  if (!throttle('window_in', 550)) return;
  playSynth('window_in');
}

function playVoiceIfAny(key) {
  if (performance.now() < voicePlayingUntil) return false;
  const el = getAudio(key);
  if (!el) return false;
  try {
    el.currentTime = 0;
    el.volume = 0.9;
    const p = el.play();
    if (p && p.catch) p.catch(() => {});
    voicePlayingUntil = performance.now() + 900;
    return true;
  } catch (e) {
    return false;
  }
}

function playSynth(name) {
  const ctx = ensureCtx();
  if (!ctx || !master) return;
  const t = ctx.currentTime;

  function makeOsc(type, freq, start, dur, gainPeak, dest) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const peak = gainPeak * SFX_BOOST;
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g);
    g.connect(dest || master);
    o.start(start);
    safeStop(o, start + dur + 0.06);
    track(o);
    track(g);
    o.onended = () => {
      try {
        g.disconnect();
      } catch (e) {}
      release(o);
      release(g);
    };
  }

  /** A tone that glides from one pitch to another: the shape of every jet and alarm here. */
  function sweep(type, from, to, dur, gainPeak, delay = 0, curve = 'linear') {
    const start = t + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const peak = gainPeak * SFX_BOOST;
    o.type = type;
    o.frequency.setValueAtTime(from, start);
    if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + dur);
    else o.frequency.linearRampToValueAtTime(Math.max(20, to), start + dur);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(peak, start + Math.min(0.03, dur * 0.3));
    g.gain.linearRampToValueAtTime(0.0001, start + dur);
    o.connect(g);
    g.connect(master);
    o.start(start);
    safeStop(o, start + dur + 0.06);
    track(o);
    track(g);
    o.onended = () => {
      safeDisconnect(g);
      release(o);
      release(g);
    };
  }

  function makeNoise(duration, start, lpFreq, gainPeak) {
    const sr = ctx.sampleRate || 44100;
    const len = Math.floor(sr * duration);
    const buffer = ctx.createBuffer(1, Math.max(1, len), sr);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = noiseValue() * (1 - i / Math.max(1, len));
    const src = ctx.createBufferSource();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const peak = (gainPeak || 0.2) * SFX_BOOST;
    src.buffer = buffer;
    filt.type = 'lowpass';
    filt.frequency.value = lpFreq || 1000;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    src.connect(filt);
    filt.connect(g);
    g.connect(master);
    src.start(start);
    try {
      src.stop(start + duration + 0.06);
    } catch (e) {}
    track(src);
    track(filt);
    track(g);
    src.onended = () => {
      try {
        src.disconnect();
        g.disconnect();
        filt.disconnect();
      } catch (e) {}
      release(src);
      release(filt);
      release(g);
    };
  }

  if (name === 'scan') {
    // rising sweep
    const o1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(880, t);
    o1.frequency.linearRampToValueAtTime(300, t + 0.55);
    g1.gain.setValueAtTime(0.001, t);
    g1.gain.linearRampToValueAtTime(0.12 * SFX_BOOST, t + 0.05);
    g1.gain.linearRampToValueAtTime(0.0001, t + 0.55);
    o1.connect(g1);
    g1.connect(master);
    o1.start(t);
    safeStop(o1, t + 0.6);
    track(o1);
    track(g1);
    o1.onended = () => {
      safeDisconnect(g1);
      release(o1);
      release(g1);
    };
    const o2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(1760, t);
    o2.frequency.linearRampToValueAtTime(1180, t + 0.3);
    g2.gain.setValueAtTime(0.0005, t);
    g2.gain.linearRampToValueAtTime(0.04 * SFX_BOOST, t + 0.03);
    g2.gain.linearRampToValueAtTime(0.0001, t + 0.3);
    o2.connect(g2);
    g2.connect(master);
    o2.start(t);
    safeStop(o2, t + 0.36);
    track(o2);
    track(g2);
    o2.onended = () => {
      safeDisconnect(g2);
      release(o2);
      release(g2);
    };
    // The pulse itself: a soft ping that trails the sweep, so a scan reads as a sonar echo.
    sweep('sine', 1500, 2200, 0.22, 0.05, 0.16, 'exp');
  } else if (name === 'reveal') {
    makeOsc('triangle', 660, t, 0.12, 0.12);
    makeOsc('triangle', 990, t + 0.14, 0.12, 0.1);
  } else if (name === 'mine') {
    // Fly-by cut chime: a bright three-note pickup, the reward for threading the window.
    makeOsc('triangle', 520, t, 0.12, 0.14);
    makeOsc('triangle', 780, t + 0.12, 0.14, 0.12);
    makeOsc('sine', 1040, t + 0.26, 0.2, 0.07);
    makeNoise(0.1, t, 2600, 0.05);
  } else if (name === 'graze') {
    makeNoise(0.18, t, 600, 0.15);
    sweep('sawtooth', 150, 70, 0.2, 0.12, 0, 'exp');
  } else if (name === 'collide') {
    makeOsc('sine', 90, t, 0.25, 0.2);
    makeNoise(0.22, t, 900, 0.18);
  } else if (name === 'sling') {
    // Slingshot: the ramp of the gravity assist plus the whoosh of the pass.
    sweep('sawtooth', 220, 900, 0.35, 0.14);
    makeNoise(0.5, t, 1200, 0.12);
  } else if (name === 'window_in') {
    sweep('triangle', 1320, 1760, 0.16, 0.075, 0, 'exp');
    sweep('sine', 1980, 1980, 0.1, 0.03, 0.07);
  } else if (name === 'thrust_ignite') {
    // Ignition attack: a low thump under a short air burst, then the bed takes over.
    makeNoise(0.26, t, 340, 0.2);
    sweep('sine', 104, 42, 0.34, 0.16, 0, 'exp');
    sweep('sawtooth', 70, 120, 0.24, 0.05, 0.02);
  } else if (name === 'rcs_left' || name === 'rcs_right') {
    // Attitude jet: a tight filtered hiss, swept the other way for the other side.
    const up = name === 'rcs_right';
    makeNoise(0.09, t, up ? 2200 : 1600, 0.075);
    sweep('triangle', up ? 900 : 1100, up ? 620 : 760, 0.09, 0.03);
  } else if (name === 'scoop') {
    makeNoise(0.5, t, 900, 0.12);
    sweep('sine', 220, 330, 0.45, 0.03, 0, 'exp');
  } else if (name === 'settle') {
    // Docking and settlement: a four-note chord with a soft hull thump at each contact.
    makeOsc('sine', 392, t, 0.6, 0.12);
    makeOsc('sine', 494, t + 0.05, 0.55, 0.1);
    makeOsc('sine', 587, t + 0.1, 0.5, 0.08);
    makeOsc('sine', 784, t + 0.15, 0.45, 0.06);
    sweep('sine', 96, 52, 0.3, 0.1, 0, 'exp');
    makeNoise(0.18, t + 0.02, 500, 0.05);
  } else if (name === 'buy') {
    makeOsc('square', 740, t, 0.08, 0.1);
    makeOsc('sine', 1180, t + 0.05, 0.12, 0.05);
  } else if (name === 'deny') {
    makeOsc('square', 180, t, 0.12, 0.1);
    makeOsc('square', 180, t + 0.16, 0.12, 0.1);
  } else if (name === 'fuel_buy') {
    // Fuel transfer: a pump run that rises as the tank fills.
    sweep('triangle', 300, 420, 0.16, 0.12);
    makeNoise(0.22, t, 700, 0.06);
    sweep('sine', 120, 170, 0.2, 0.04, 0.02, 'exp');
  } else if (name === 'repair_buy') {
    // Repair: two metallic ticks of a tool on the hull.
    sweep('triangle', 520, 360, 0.1, 0.11);
    makeOsc('square', 900, t + 0.09, 0.05, 0.05);
    makeNoise(0.08, t + 0.08, 1800, 0.05);
  } else if (name === 'fuel_dead') {
    sweep('sawtooth', 220, 55, 1.1, 0.16, 0, 'exp');
    makeNoise(0.9, t, 260, 0.07);
  } else if (name === 'tow') {
    sweep('sawtooth', 220, 55, 1.1, 0.14, 0, 'exp');
    makeNoise(0.8, t, 300, 0.08);
  } else if (name === 'flare_warn') {
    makeOsc('square', 740, t, 0.09, 0.1);
    makeOsc('square', 740, t + 0.24, 0.09, 0.1);
  } else if (name === 'flare_burn') {
    makeNoise(0.5, t, 400, 0.16);
  } else if (name === 'flare_end') {
    makeOsc('sine', 300, t, 0.25, 0.1);
  } else if (name === 'storm_hit') {
    makeNoise(0.2, t, 600, 0.14);
    makeOsc('sine', 60, t, 0.25, 0.12);
  } else if (name === 'low_fuel') {
    makeOsc('square', 880, t, 0.08, 0.1);
    makeOsc('square', 880, t + 0.26, 0.08, 0.1);
  } else if (name === 'launch') {
    sweep('sine', 65, 38, 0.9, 0.18, 0, 'exp');
    makeNoise(0.9, t, 800, 0.1);
  }
}

export function playEvent(name) {
  if (typeof name !== 'string' || !name) return;
  const ctx = ensureCtx();
  // Allow synth/voice attempts even if ctx missing? We return silently if no AC.
  if (!ctx) return;
  // Two names the screens use for the same cue.
  if (name === 'dock') name = 'settle';
  if (name === 'module') name = 'buy';
  // Voice mapping
  const voiceMap = {
    sling: 'voice_slingshot',
    mine: 'voice_mine',
    tow: 'voice_tow',
    settle: 'voice_dock',
    low_fuel: 'voice_low_fuel',
    launch: 'voice_launch',
  };
  if (voiceMap[name]) {
    const played = playVoiceIfAny(voiceMap[name]);
    if (played) return;
    // fall through to synth
  }
  // throttles
  const gaps = {
    scan: 140,
    mine: 140,
    graze: 170,
    settle: 600,
    buy: 160,
    deny: 200,
    collide: 200,
    sling: 250,
    scoop: 500,
    fuel_dead: 900,
    tow: 900,
    fuel_buy: 160,
    repair_buy: 160,
    flare_warn: 500,
    flare_burn: 400,
    flare_end: 400,
    storm_hit: 300,
    reveal: 220,
    low_fuel: 1200,
    launch: 900,
    thrust_ignite: 140,
    rcs_left: 90,
    rcs_right: 90,
    window_in: 550,
  };
  const gap = gaps[name] !== undefined ? gaps[name] : 120;
  if (!throttle(name, gap)) return;
  try {
    playSynth(name);
  } catch (e) {
    // never throw
  }
}

/**
 * The scene decides the bed; the same bed is never re-started, and the track it replaces is
 * stopped inside playBgm before the new one begins. A screen with no bed (lost, paused) keeps
 * whatever is already playing, so a pause does not restart the track on resume.
 */
export function setScene(screen) {
  let key = null;
  if (screen === 'guide' || screen === 'play' || screen === 'paused' || screen === 'tow') key = 'bgm_explore';
  else if (screen === 'title' || screen === 'debrief' || screen === 'hangar') key = 'bgm_hangar';
  else return;
  if (key === bgm) return;
  bgm = key;
  if (!unlocked) {
    pendingBed = key;
    return;
  }
  startBed();
}

export function audioStats() {
  const supported = !!(window && (window.AudioContext || window.webkitAudioContext));
  return {
    supported,
    unlocked,
    bgm,
    bedPlays,
    beds: playingBgmKeys(),
    engine: engine ? engine.on === true : false,
    created: createdCount,
    live: liveCount,
  };
}
