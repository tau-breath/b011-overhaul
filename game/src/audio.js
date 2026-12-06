// A procedural soundscape: oscillators and filtered noise, no files and no network, so the entry
// stays static files. main.js forwards the events stepWorld already publishes; every sound is
// throttled so an ion front cannot stack sixty noise bursts into a second.

let audio = null;
let master = null;
let hum = null;
let humGain = null;
let noiseSeed = 0x9e3779b9;
const lastPlayed = {};

function context() {
  if (audio !== null) return audio;
  const Ctor = typeof window === 'undefined' ? null : (window.AudioContext || window.webkitAudioContext);
  if (!Ctor) return null;
  audio = new Ctor();
  master = audio.createGain();
  master.gain.value = 0.20;
  master.connect(audio.destination);
  return audio;
}

/** Browsers start a context asleep until a gesture: call this on the first key press. */
export function unlockAudio() {
  const ctx = context();
  if (ctx !== null && ctx.state === 'suspended') ctx.resume();
}

/** One sound per event per gap: the same hit at 60 fps is one hit, not sixty. */
function ready(name, gap) {
  const ctx = context();
  if (ctx === null) return null;
  const now = ctx.currentTime * 1000;
  if (now - (Number(lastPlayed[name]) || 0) < gap) return null;
  lastPlayed[name] = now;
  return ctx;
}

function noiseValue() {
  // Deterministic white noise: the same storm sounds the same on every run.
  noiseSeed = (noiseSeed * 1664525 + 1013904223) % 4294967296;
  return (noiseSeed / 2147483648) - 1;
}

function tone(ctx, freq, to, dur, type, gain, delay = 0) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  const at = ctx.currentTime + delay;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (to !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + dur);
  amp.gain.setValueAtTime(0.0001, at);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.001, gain), at + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(amp);
  amp.connect(master);
  osc.start(at);
  osc.stop(at + dur + 0.06);
}

function hiss(ctx, dur, gain, cutoff) {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * dur));
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = noiseValue() * (1 - i / length);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  const amp = ctx.createGain();
  amp.gain.value = gain;
  src.connect(filter);
  filter.connect(amp);
  amp.connect(master);
  src.start();
}

/** Play one mission event: the same six sounds a pilot learns to steer by. */
export function playEvent(name) {
  if (name === 'scan') {
    const ctx = ready('scan', 140);
    if (ctx === null) return;
    tone(ctx, 880, 300, 0.55, 'sine', 0.12);
    tone(ctx, 1760, 1180, 0.30, 'sine', 0.04, 0.02);
  } else if (name === 'mine_success') {
    const ctx = ready('mine_success', 140);
    if (ctx === null) return;
    tone(ctx, 520, 520, 0.12, 'triangle', 0.11);
    tone(ctx, 780, 780, 0.16, 'triangle', 0.09, 0.10);
  } else if (name === 'mine_hostile') {
    const ctx = ready('mine_hostile', 200);
    if (ctx === null) return;
    tone(ctx, 150, 70, 0.60, 'sawtooth', 0.10);
  } else if (name === 'mine_abort') {
    const ctx = ready('mine_abort', 200);
    if (ctx === null) return;
    tone(ctx, 340, 220, 0.20, 'triangle', 0.09);
  } else if (name === 'mine_empty') {
    const ctx = ready('mine_empty', 300);
    if (ctx === null) return;
    tone(ctx, 240, 180, 0.16, 'sine', 0.07);
  } else if (name === 'damage') {
    const ctx = ready('damage', 170);
    if (ctx === null) return;
    hiss(ctx, 0.18, 0.14, 900);
    tone(ctx, 96, 58, 0.22, 'sawtooth', 0.07);
  } else if (name === 'dock') {
    const ctx = ready('dock', 600);
    if (ctx === null) return;
    tone(ctx, 392, 392, 0.70, 'sine', 0.06);
    tone(ctx, 494, 494, 0.70, 'sine', 0.05, 0.02);
    tone(ctx, 587, 587, 0.80, 'sine', 0.05, 0.04);
    tone(ctx, 784, 784, 0.45, 'sine', 0.03, 0.06);
  } else if (name === 'dock_empty') {
    const ctx = ready('dock_empty', 400);
    if (ctx === null) return;
    tone(ctx, 300, 300, 0.22, 'sine', 0.06);
  } else if (name === 'warning') {
    const ctx = ready('warning', 420);
    if (ctx === null) return;
    tone(ctx, 740, 740, 0.09, 'square', 0.05);
    tone(ctx, 740, 740, 0.09, 'square', 0.05, 0.15);
  } else if (name === 'lost') {
    const ctx = ready('lost', 900);
    if (ctx === null) return;
    tone(ctx, 220, 55, 1.10, 'sawtooth', 0.10);
  }
}

/** The engine: one saw hum whose gain follows the thrust, so the ship is heard as well as seen. */
export function setThrust(on) {
  const ctx = context();
  if (ctx === null) return;
  if (hum === null) {
    hum = ctx.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.value = 58;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    humGain = ctx.createGain();
    humGain.gain.value = 0;
    hum.connect(filter);
    filter.connect(humGain);
    humGain.connect(master);
    hum.start();
  }
  humGain.gain.setTargetAtTime(on ? 0.05 : 0, ctx.currentTime, 0.09);
}
