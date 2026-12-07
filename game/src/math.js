// DRIFT SURVEY — math helpers (pure). Units: world units (u), seconds (s), radians.
// Conventions: y grows downward on canvas (so +angle rotates clockwise). No RNG side effects except createRandom.
// keep under ~170 lines.

export function vec2(x = 0, y = 0) {
  return { x, y };
}

export function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(a, k) {
  return { x: a.x * k, y: a.y * k };
}

export function dot(a, b) {
  return a.x * b.x + a.y * b.y;
}

export function len(a) {
  return Math.hypot(a.x, a.y);
}

export function norm(a) {
  const l = Math.hypot(a.x, a.y);
  if (l < 1e-9) return { x: 0, y: 0 };
  return { x: a.x / l, y: a.y / l };
}

export function clamp(v, lo, hi) {
  if (lo > hi) return lo;
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Exponential smoothing: b + (a - b) * exp(-rate * dt); rate <= 0 returns a; dt <= 0 returns a
export function damp(a, b, rate, dt) {
  if (rate <= 0 || dt <= 0) return a;
  return b + (a - b) * Math.exp(-rate * dt);
}

export function wrapAngle(a) {
  let x = a;
  const twoPi = Math.PI * 2;
  x = x % twoPi;
  if (x >= Math.PI) x -= twoPi;
  if (x < -Math.PI) x += twoPi;
  return x;
}

export function angleDiff(from, to) {
  return wrapAngle(to - from);
}

export function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function dist2(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return dx * dx + dy * dy;
}

export function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

export function heading(x, y) {
  return Math.atan2(y, x);
}

export function approach(v, target, step) {
  if (step <= 0) return v;
  const d = target - v;
  if (d > step) return v + step;
  if (d < -step) return v - step;
  return target;
}

// Deterministic PRNG (mulberry32). Coerce seed to a 32-bit int.
export function createRandom(seed) {
  let s = (Math.floor(Math.abs(Number(seed) || 0)) ^ 0x9E3779B9) >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministic 2D value noise in [-1,1]. Hash 4 lattice corners from (seed,ix,iy) with integer hash.
export function valueNoise2(seed, x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = x0 + 1;
  const y1 = y0 + 1;
  const sx = smoothstep(x - x0);
  const sy = smoothstep(y - y0);

  function hash2(s, ix, iy) {
    // Integer hash -> [-1,1]
    let n = (ix * 374761393 + iy * 668265263 + (s | 0) * 1442695041) | 0;
    n = (n ^ (n >>> 13)) | 0;
    n = Math.imul(n, 1274126177);
    n = (n ^ (n >>> 16)) | 0;
    // map to [0,1)
    const u = (n >>> 0) / 4294967296;
    return u * 2 - 1;
  }

  const n00 = hash2(seed, x0, y0);
  const n10 = hash2(seed, x1, y0);
  const n01 = hash2(seed, x0, y1);
  const n11 = hash2(seed, x1, y1);
  const ix0 = lerp(n00, n10, sx);
  const ix1 = lerp(n01, n11, sx);
  return lerp(ix0, ix1, sy);
}
