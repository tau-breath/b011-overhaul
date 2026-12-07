import { getAudio, playBgm } from './assets.js';

let audio = null;
let master = null;
let engine = null;
let unlocked = false;
let bgm = null;
let pendingBed = null;
const lastPlayed = {};
let launched = false;
let voicePlayingUntil = 0;
let createdCount = 0;
let liveCount = 0;
let noiseSeed = 0x9e3779b9;

function noiseValue() {
  noiseSeed = (noiseSeed * 1664525 + 1013904223) % 4294967296;
  return noiseSeed / 2147483648 - 1;
}

function startBed() {
  if (!unlocked || !bgm) return;
  try {
    playBgm(bgm, 0.3);
  } catch (e) {}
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
  master.connect(audio.destination);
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

export function unlockAudio() {
  const ctx = ensureCtx();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  unlocked = true;
  startBed();
  return true;
}

export function setThrust(on) {
  const ctx = ensureCtx();
  if (!ctx) return;
  if (!engine) {
    // create continuous engine hum lazily
    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 58;
    filt.type = 'lowpass';
    filt.frequency.value = 260;
    g.gain.value = 0;
    osc.connect(filt);
    filt.connect(g);
    g.connect(master);
    osc.start();
    track(osc);
    track(filt);
    track(g);
    engine = { osc, gain: g, filter: filt };
  }
  const g = engine.gain;
  const t = ctx.currentTime;
  try {
    g.gain.setTargetAtTime(on ? 0.05 : 0, t, 0.09);
  } catch (e) {}
  if (on && !launched) {
    launched = true;
    try {
      playEvent('launch');
    } catch (e) {}
  }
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
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gainPeak, start + 0.01);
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

  function makeNoise(duration, start, lpFreq, gainPeak) {
    const sr = ctx.sampleRate || 44100;
    const len = Math.floor(sr * duration);
    const buffer = ctx.createBuffer(1, Math.max(1, len), sr);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = noiseValue();
    const src = ctx.createBufferSource();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = buffer;
    filt.type = 'lowpass';
    filt.frequency.value = lpFreq || 1000;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gainPeak || 0.2, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    src.connect(filt);
    filt.connect(g);
    g.connect(master);
    src.start(start);
    try { src.stop(start + duration + 0.06); } catch (e) {}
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
    g1.gain.linearRampToValueAtTime(0.12, t + 0.05);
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
    g2.gain.linearRampToValueAtTime(0.04, t + 0.03);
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
  } else if (name === 'reveal') {
    makeOsc('triangle', 660, t, 0.12, 0.12);
    makeOsc('triangle', 990, t + 0.14, 0.12, 0.1);
  } else if (name === 'mine') {
    makeOsc('triangle', 520, t, 0.12, 0.14);
    makeOsc('triangle', 780, t + 0.12, 0.14, 0.12);
  } else if (name === 'graze') {
    makeNoise(0.18, t, 600, 0.15);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(150, t);
    o.frequency.linearRampToValueAtTime(70, t + 0.2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.02);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g);
    g.connect(master);
    o.start(t);
    safeStop(o, t + 0.28);
    track(o);
    track(g);
    o.onended = () => {
      safeDisconnect(g);
      release(o);
      release(g);
    };
  } else if (name === 'collide') {
    makeOsc('sine', 90, t, 0.25, 0.2);
    makeNoise(0.22, t, 900, 0.18);
  } else if (name === 'sling') {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, t);
    o.frequency.linearRampToValueAtTime(900, t + 0.35);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.04);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g);
    g.connect(master);
    o.start(t);
    safeStop(o, t + 0.46);
    track(o);
    track(g);
    o.onended = () => {
      safeDisconnect(g);
      release(o);
      release(g);
    };
  } else if (name === 'scoop') {
    makeNoise(0.5, t, 900, 0.12);
  } else if (name === 'settle') {
    makeOsc('sine', 392, t, 0.6, 0.12);
    makeOsc('sine', 494, t + 0.05, 0.55, 0.1);
    makeOsc('sine', 587, t + 0.1, 0.5, 0.08);
    makeOsc('sine', 784, t + 0.15, 0.45, 0.06);
  } else if (name === 'buy') {
    makeOsc('square', 740, t, 0.08, 0.1);
  } else if (name === 'deny') {
    makeOsc('square', 180, t, 0.12, 0.1);
    makeOsc('square', 180, t + 0.16, 0.12, 0.1);
  } else if (name === 'fuel_buy') {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(300, t);
    o.frequency.linearRampToValueAtTime(420, t + 0.14);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.02);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g);
    g.connect(master);
    o.start(t);
    safeStop(o, t + 0.2);
    track(o);
    track(g);
    o.onended = () => {
      safeDisconnect(g);
      release(o);
      release(g);
    };
  } else if (name === 'repair_buy') {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(420, t);
    o.frequency.linearRampToValueAtTime(300, t + 0.14);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.02);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g);
    g.connect(master);
    o.start(t);
    safeStop(o, t + 0.2);
    track(o);
    track(g);
    o.onended = () => {
      safeDisconnect(g);
      release(o);
      release(g);
    };
  } else if (name === 'fuel_dead') {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, t);
    o.frequency.linearRampToValueAtTime(55, t + 1.1);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.1);
    g.gain.linearRampToValueAtTime(0.0001, t + 1.2);
    o.connect(g);
    g.connect(master);
    o.start(t);
    safeStop(o, t + 1.3);
    track(o);
    track(g);
    o.onended = () => {
      safeDisconnect(g);
      release(o);
      release(g);
    };
  } else if (name === 'tow') {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, t);
    o.frequency.linearRampToValueAtTime(55, t + 1.1);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.1);
    g.gain.linearRampToValueAtTime(0.0001, t + 1.2);
    o.connect(g);
    g.connect(master);
    o.start(t);
    safeStop(o, t + 1.3);
    track(o);
    track(g);
    o.onended = () => {
      safeDisconnect(g);
      release(o);
      release(g);
    };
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
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(65, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.18, t + 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.9);
    o.connect(g);
    g.connect(master);
    o.start(t);
    safeStop(o, t + 0.96);
    track(o);
    track(g);
    o.onended = () => {
      safeDisconnect(g);
      release(o);
      release(g);
    };
    makeNoise(0.9, t, 800, 0.1);
  }
}

export function playEvent(name) {
  if (typeof name !== 'string' || !name) return;
  const ctx = ensureCtx();
  // Allow synth/voice attempts even if ctx missing? We return silently if no AC.
  if (!ctx) return;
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
  };
  const gap = gaps[name] !== undefined ? gaps[name] : 120;
  if (!throttle(name, gap)) return;
  try {
    playSynth(name);
  } catch (e) {
    // never throw
  }
}

export function setScene(screen) {
  let key = null;
  if (screen === 'guide' || screen === 'play' || screen === 'paused' || screen === 'tow') key = 'bgm_explore';
  else if (screen === 'title' || screen === 'debrief' || screen === 'hangar') key = 'bgm_hangar';
  else key = null;
  if (!key) return;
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
  return { supported, unlocked, bgm, created: createdCount, live: liveCount };
}