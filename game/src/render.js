// Drawing only: world state and the current screen in, pixels out. The sector is painted through a
// slow camera on a letterboxed 1280x800 stage: cached parallax starfield, lit planets, storms,
// scan rings, the drift ship and its instrument arc. No images, only gradients and paths.

import { BALANCE, DESIGN } from './config.js';
import { createRandom } from './random.js';
import { navFor, guideTarget } from './world.js';
import { updateHud, setHudMode } from './hud.js';
import { drawTitleHero, drawPause, drawReport, drawLost } from './screens.js';
import { drawBody as drawCelestialBody, drawStar as drawCelestialStar, drawPlanetRing as drawCelestialRing } from './celestial.js';
import { fbm2, ridged2, hash2i } from './noise.js';
export const drawPlanetRing = drawCelestialRing;

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_REPORT = 'report';
export const SCREEN_LOST = 'lost';

const STAGE = { width: DESIGN.width, height: DESIGN.height };
const TAU = Math.PI * 2;
const INK = '#070a14';
const ACCENT = '#5fe3ff';
const AMBER = '#ffb347';
const DANGER = '#ff5a6e';
const TEXT = '#cfe9f5';
const MONO = 'ui-monospace, "SFMono-Regular", "Cascadia Mono", "Roboto Mono", Menlo, Consolas, "Liberation Mono", monospace';
const CAMERA_LERP = 0.09;
const PARALLAX = 0.15;
const TRAIL_MAX = 40;
const PARTICLE_MAX = 180;


const SILHOUETTE = {
  base: '#28313d',
  light: '#3d4956',
  dark: '#090d15',
  accent: '#45525f',
};


let backgroundCache = null;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / ((edge1 - edge0) || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hexToRgb(hex) {
  const v = Number.parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function mixRgb(a, b, t) {
  return [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
}

function rgba(r, g, b, a) {
  return `rgba(${r|0},${g|0},${b|0},${a})`;
}

function toRgba(hex, alpha) {
  const value = Number.parseInt(hex.slice(1), 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red},${green},${blue},${alpha})`;
}

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawContactShadow(ctx, x, y, radius) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, 0.34);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  gradient.addColorStop(0, 'rgba(0,0,0,0.50)');
  gradient.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function makeStarLayer(width, height, seed, count, options) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const cols = [
    { rgb: hexToRgb('#BFD7FF'), w: 0.15 },
    { rgb: hexToRgb('#F4F7FF'), w: 0.35 },
    { rgb: hexToRgb('#FFF2D6'), w: 0.25 },
    { rgb: hexToRgb('#FFD0A1'), w: 0.18 },
    { rgb: hexToRgb('#FF9E7A'), w: 0.07 },
  ];
  // cumulative
  let sum = 0;
  for (const c of cols) { sum += c.w; c.cw = sum; }
  const pickColor = (r) => {
    for (const c of cols) if (r < c.cw) return c.rgb;
    return cols[cols.length - 1].rgb;
  };

  // precompute clump centers (10 gaussian clumps, 12% clustered)
  const clumps = [];
  for (let i = 0; i < 10; i += 1) {
    clumps.push({
      x: hash2i(i * 7 + 3, 19, seed + 9001) * width,
      y: hash2i(41, i * 11 + 5, seed + 9002) * height,
      sx: width * (0.03 + hash2i(i * 13, 7, seed + 9003) * 0.05),
      sy: height * (0.03 + hash2i(2, i * 17, seed + 9004) * 0.05),
    });
  }

  const clusterCount = Math.floor(count * 0.12);
  for (let i = 0; i < count; i += 1) {
    let x, y;
    const r0 = hash2i(i * 2, 0, seed + 100);
    const r1 = hash2i(i * 2 + 1, 0, seed + 101);
    if (i < clusterCount) {
      const c = clumps[i % clumps.length];
      // Box-Muller-ish from two uniforms (deterministic)
      const u1 = Math.max(0.0001, hash2i(i, 77, seed + 500));
      const u2 = hash2i(i, 78, seed + 501);
      const mag = Math.sqrt(-2 * Math.log(u1));
      const ang = TAU * u2;
      x = c.x + Math.cos(ang) * mag * c.sx;
      y = c.y + Math.sin(ang) * mag * c.sy * 0.6;
      if (x < 0) x += width; if (x >= width) x -= width;
      if (y < 0) y += height; if (y >= height) y -= height;
    } else {
      x = r0 * width;
      y = r1 * height;
    }

    const rPow = hash2i(i, 1, seed + 200);
    const radius = 0.35 + Math.pow(rPow, 4.5) * 1.7 * (options.sizeScale || 1);
    const rCol = hash2i(i, 2, seed + 300);
    const rgb = pickColor(rCol);
    const alphaBase = 0.35 + hash2i(i, 3, seed + 400) * 0.55;
    const brightRoll = hash2i(i, 4, seed + 600);

    // Brightest 0.4% halo, brightest 1.5% spikes
    const isHalo = brightRoll > 0.996;
    const isSpike = brightRoll > 0.985;
    const alpha = isHalo ? Math.min(1, alphaBase + 0.25) : (isSpike ? Math.min(1, alphaBase + 0.12) : alphaBase);

    if (isHalo) {
      const haloR = 6 + radius * 2;
      const g = ctx.createRadialGradient(x, y, 0, x, y, haloR);
      g.addColorStop(0, rgba(rgb[0], rgb[1], rgb[2], 0.18 * alpha));
      g.addColorStop(0.35, rgba(rgb[0], rgb[1], rgb[2], 0.06 * alpha));
      g.addColorStop(1, rgba(rgb[0], rgb[1], rgb[2], 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - haloR, y - haloR, haloR * 2, haloR * 2);
    }

    ctx.fillStyle = rgba(rgb[0], rgb[1], rgb[2], alpha);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fill();

    if (isSpike) {
      const len = 5 + hash2i(i, 5, seed + 700) * 6;
      ctx.strokeStyle = rgba(rgb[0], rgb[1], rgb[2], 0.4 * alpha);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(x - len, y); ctx.lineTo(x + len, y);
      ctx.moveTo(x, y - len); ctx.lineTo(x, y + len);
      ctx.stroke();
    }
  }
  return canvas;
}

function buildBackground() {
  const width = STAGE.width * 2;
  const height = STAGE.height * 2;
  const nebulaCanvas = document.createElement('canvas');
  nebulaCanvas.width = width;
  nebulaCanvas.height = height;
  const ctx = nebulaCanvas.getContext('2d');

  // 1. Base vertical gradient #03050A -> #060A14 -> #03050A
  const base = ctx.createLinearGradient(0, 0, 0, height);
  base.addColorStop(0, '#03050A');
  base.addColorStop(0.5, '#060A14');
  base.addColorStop(1, '#03050A');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  // 2. Milky Way band
  const bandCx = width * 0.5;
  const bandCy = height * 0.52;
  const angle = -0.55;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const sigma = 240;
  const colA = hexToRgb('#1B2B4E');
  const colB = hexToRgb('#2A1E3D');
  const bandImg = ctx.createImageData(width, height);
  const bd = bandImg.data;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x - bandCx;
      const dy = y - bandCy;
      // rotate point into band space
      const rx = dx * cosA + dy * sinA;
      const ry = -dx * sinA + dy * cosA;
      const d = Math.abs(ry);
      const band = Math.exp(-(d * d) / (2 * sigma * sigma));
      if (band < 0.002) continue;
      const u = (rx / width) + 0.5;
      const v = (ry / height) + 0.5;
      const n = fbm2(u * 3, v * 3, 4242, 4);
      const brightness = 0.5 + 0.5 * n;
      const tcol = clamp(n, 0, 1);
      const c = mixRgb(colA, colB, tcol);
      const a = 0.10 * band * brightness;
      const idx = (y * width + x) * 4;
      bd[idx] = c[0];
      bd[idx + 1] = c[1];
      bd[idx + 2] = c[2];
      bd[idx + 3] = Math.round(clamp(a, 0, 1) * 255);
    }
  }
  // draw band
  const bandCanvas = document.createElement('canvas');
  bandCanvas.width = width; bandCanvas.height = height;
  bandCanvas.getContext('2d').putImageData(bandImg, 0, 0);
  ctx.drawImage(bandCanvas, 0, 0);

  // 3. Dark dust lanes over band only (half res then scale up 2x)
  const dw = Math.floor(width / 2);
  const dh = Math.floor(height / 2);
  const dustCanvas = document.createElement('canvas');
  dustCanvas.width = dw; dustCanvas.height = dh;
  const dctx = dustCanvas.getContext('2d');
  const dustImg = dctx.createImageData(dw, dh);
  const dd = dustImg.data;
  for (let y = 0; y < dh; y += 1) {
    for (let x = 0; x < dw; x += 1) {
      // map to full coords
      const fx = x * 2 + 1;
      const fy = y * 2 + 1;
      const dxp = fx - bandCx;
      const dyp = fy - bandCy;
      const ry = -dxp * sinA + dyp * cosA;
      const dBand = Math.abs(ry);
      const bandMask = Math.exp(-(dBand * dBand) / (2 * sigma * sigma));
      if (bandMask < 0.01) continue;
      const n = fbm2(fx * 0.0016, fy * 0.0016, 4242 + 9, 3);
      const r = 1 - Math.abs(2 * n - 1);
      if (r > 0.58) {
        const a = 0.55 * smoothstep(0.58, 0.78, r) * bandMask;
        const idx = (y * dw + x) * 4;
        dd[idx] = 2;
        dd[idx + 1] = 4;
        dd[idx + 2] = 8;
        dd[idx + 3] = Math.round(clamp(a, 0, 1) * 255);
      }
    }
  }
  dctx.putImageData(dustImg, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(dustCanvas, 0, 0, width, height);
  ctx.restore();

  // 4. Three nebula tints, modulated with fbm2, placed away from band
  const nebulae = [
    { x: 0.18, y: 0.78, r: 0.42, color: [0x0E, 0x3A, 0x46], a: 0.10 }, // teal
    { x: 0.82, y: 0.24, r: 0.36, color: [0x3A, 0x1C, 0x46], a: 0.09 }, // magenta
    { x: 0.78, y: 0.78, r: 0.30, color: [0x3A, 0x2A, 0x18], a: 0.08 }, // warm
  ];
  for (let ni = 0; ni < nebulae.length; ni += 1) {
    const nb = nebulae[ni];
    const cx = width * nb.x;
    const cy = height * nb.y;
    const radius = width * nb.r;
    // modulate by fbm2 in a low-res pass
    const nw = 320;
    const nh = 200;
    const nCanvas = document.createElement('canvas');
    nCanvas.width = nw; nCanvas.height = nh;
    const nctx = nCanvas.getContext('2d');
    const nImg = nctx.createImageData(nw, nh);
    const nd = nImg.data;
    for (let y = 0; y < nh; y += 1) {
      for (let x = 0; x < nw; x += 1) {
        const px = (x / nw) * width;
        const py = (y / nh) * height;
        const ddx = (px - cx) / radius;
        const ddy = (py - cy) / radius;
        const dist = Math.sqrt(ddx * ddx + ddy * ddy);
        if (dist > 1.1) continue;
        const n = fbm2(px * 0.0012 + ni * 10, py * 0.0012 + ni * 7, 7000 + ni * 99, 4);
        const mask = smoothstep(1.0, 0.1, dist) * (0.45 + 0.55 * n);
        const a = nb.a * mask;
        const idx = (y * nw + x) * 4;
        nd[idx] = nb.color[0];
        nd[idx + 1] = nb.color[1];
        nd[idx + 2] = nb.color[2];
        nd[idx + 3] = Math.round(clamp(a, 0, 1) * 255);
      }
    }
    nctx.putImageData(nImg, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.drawImage(nCanvas, 0, 0, width, height);
    ctx.restore();
  }

  // 6. Three distant galaxies
  const galaxies = [
    { x: 0.22, y: 0.30, rx: 22, ry: 9, rot: -0.7, a: 0.10 },
    { x: 0.74, y: 0.68, rx: 16, ry: 7, rot: 0.5, a: 0.09 },
    { x: 0.58, y: 0.18, rx: 12, ry: 5, rot: -1.1, a: 0.10 },
  ];
  for (let gi = 0; gi < galaxies.length; gi += 1) {
    const gax = galaxies[gi];
    const gx = width * gax.x;
    const gy = height * gax.y;
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(gax.rot);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, gax.rx);
    grad.addColorStop(0, rgba(235, 240, 255, gax.a * 1.8));
    grad.addColorStop(0.35, rgba(200, 215, 240, gax.a));
    grad.addColorStop(1, rgba(180, 200, 230, 0));
    ctx.fillStyle = grad;
    ctx.scale(1, gax.ry / gax.rx);
    ctx.beginPath();
    ctx.arc(0, 0, gax.rx, 0, TAU);
    ctx.fill();
    ctx.restore();
    // core dot
    ctx.fillStyle = rgba(255, 248, 235, gax.a * 2.2);
    ctx.beginPath();
    ctx.arc(gx, gy, 1.2, 0, TAU);
    ctx.fill();
  }

  // 7. Vignette
  const vig = ctx.createRadialGradient(width * 0.5, height * 0.5, Math.min(width, height) * 0.25, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(0.55, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // Star layers
  const starsFar = makeStarLayer(width, height, 0x5eed1234, 900, { sizeScale: 0.9 });
  const starsNear = makeStarLayer(width, height, 0x5eed5678, 300, { sizeScale: 1.0 });
  // A sparse bright-only layer for the 0.22 parallax feel
  const starsSpark = makeStarLayer(width, height, 0x5eed9abc, 120, { sizeScale: 1.1 });
  // A mid-distance dust layer that scrolls faster than the far stars, so the field has a middle.
  const dust = makeStarLayer(width, height, 0x5eedbeef, 90, { sizeScale: 1.9 });

  return { nebula: nebulaCanvas, starsFar, starsNear, starsSpark, dust, width, height };
}

function drawLayerTiled(ctx, layer, camera, parallax) {
  const offsetX = -camera.x * parallax;
  const offsetY = -camera.y * parallax;
  const width = layer.width;
  const height = layer.height;
  const startX = ((offsetX % width) + width) % width - width;
  const startY = ((offsetY % height) + height) % height - height;
  for (let x = startX; x < STAGE.width; x += width) {
    for (let y = startY; y < STAGE.height; y += height) {
      ctx.drawImage(layer, x, y);
    }
  }
}

export function drawBackground(ctx, camera, world, t) {
  const cam = camera || { x: 0, y: 0 };
  ctx.fillStyle = '#03050A';
  ctx.fillRect(0, 0, STAGE.width, STAGE.height);

  if (typeof document === 'undefined') return;
  if (backgroundCache === null) backgroundCache = buildBackground();

  // nebula layer at parallax 0.06, star layers at 0.16 and 0.22
  drawLayerTiled(ctx, backgroundCache.nebula, cam, 0.06);
  drawLayerTiled(ctx, backgroundCache.starsFar, cam, 0.16);
  drawLayerTiled(ctx, backgroundCache.starsNear, cam, 0.22);
  // a few bright sparks on top for depth (same parallax as near)
  drawLayerTiled(ctx, backgroundCache.starsSpark, cam, 0.22);
  // the mid-field dust at 0.42: closer than the stars, far behind the sector
  ctx.save();
  ctx.globalAlpha = 0.45;
  drawLayerTiled(ctx, backgroundCache.dust, cam, 0.42);
  ctx.restore();
}


function drawOrbitRings(ctx, system) {
  ctx.save();
  ctx.lineWidth = 0.75;
  ctx.strokeStyle = 'rgba(95,227,255,0.12)';
  for (const orbit of system.orbits) {
    const a = orbit.a || orbit.radius;
    const b = orbit.b || orbit.radius * 0.72;
    ctx.beginPath();
    ctx.ellipse(system.x, system.y, a, b, orbit.rotation || 0, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawStar(ctx, system, t) {
  drawCelestialStar(ctx, system, t);
}

export function drawSystem(ctx, system, t) {
  ctx.save();
  ctx.translate(system.x, system.y);
  ctx.scale(0.84, 0.84);
  ctx.translate(-system.x, -system.y);
  drawCelestialStar(ctx, system, t);
  ctx.restore();
}

/** Draw a celestial body using the procedural sprite renderer. */
export function drawBody(ctx, body, system, t) {
  drawCelestialBody(ctx, body, system, t);
}

export function drawStorm(ctx, storm, t) {
  const r = storm.radius;
  const rotation = (storm.drift || 0.04) * t;

  ctx.save();
  ctx.translate(storm.x, storm.y);

  let gradient = ctx.createRadialGradient(0, 0, r * 0.05, 0, 0, r);
  gradient.addColorStop(0, 'rgba(64,30,104,0.44)');
  gradient.addColorStop(0.55, 'rgba(52,24,92,0.27)');
  gradient.addColorStop(0.85, 'rgba(38,18,70,0.13)');
  gradient.addColorStop(1, 'rgba(24,10,44,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();

  // The front has a heading: a leading edge and three short wake ticks show where it is going.
  if (Number.isFinite(storm.vx) && Number.isFinite(storm.vy) && (storm.vx !== 0 || storm.vy !== 0)) {
    const heading = Math.atan2(storm.vy, storm.vx);
    ctx.strokeStyle = 'rgba(176,140,255,0.42)';
    ctx.lineWidth = Math.max(1.2, r * 0.009);
    for (let i = -1; i <= 1; i += 1) {
      const off = i * 0.22;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.9, heading - 0.42 + off, heading + 0.42 + off);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(Math.cos(heading + off) * r * 1.02, Math.sin(heading + off) * r * 1.02);
      ctx.lineTo(Math.cos(heading + off) * r * 1.18, Math.sin(heading + off) * r * 1.18);
      ctx.stroke();
    }
  }

  ctx.rotate(rotation);
  for (let i = 0; i < 7; i += 1) {
    const radius = r * (0.18 + i * 0.115);
    const start = i * 1.7;
    const span = 1.4 + (i % 3) * 0.6;
    ctx.strokeStyle = `rgba(${120 + i * 4},${78 + i * 3},${180 + i * 3},${0.10 + (i % 2) * 0.05})`;
    ctx.lineWidth = Math.max(1, r * 0.008);
    ctx.beginPath();
    ctx.arc(0, 0, radius, start, start + span);
    ctx.stroke();
  }

  ctx.rotate(-rotation * 1.4);
  for (let i = 0; i < 11; i += 1) {
    const start = i * (TAU / 11) + Math.sin(t * 0.2 + i) * 0.05;
    const span = (TAU / 11) * (0.35 + ((i * 7) % 5) * 0.10);
    ctx.strokeStyle = `rgba(142,104,210,${0.10 + ((i * 3) % 4) * 0.045})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.98, start, start + span);
    ctx.stroke();
  }

  gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.28);
  gradient.addColorStop(0, 'rgba(8,4,18,0.35)');
  gradient.addColorStop(1, 'rgba(8,4,18,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.28, 0, TAU);
  ctx.fill();

  ctx.restore();
}

export function drawScanPulse(ctx, pulse, t) {
  const r = Math.max(0.1, pulse.r || 0);
  const max = pulse.max || 1;
  const fade = clamp(1 - r / max, 0, 1);
  const alpha = 0.12 + fade * 0.88;

  ctx.save();

  const gradient = ctx.createRadialGradient(pulse.x, pulse.y, r * 0.2, pulse.x, pulse.y, r);
  gradient.addColorStop(0, 'rgba(95,227,255,0)');
  gradient.addColorStop(0.70, `rgba(95,227,255,${0.015 * fade})`);
  gradient.addColorStop(0.92, `rgba(95,227,255,${0.08 * fade})`);
  gradient.addColorStop(1, 'rgba(95,227,255,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(pulse.x, pulse.y, r, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = `rgba(95,227,255,${0.16 * alpha})`;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(pulse.x, pulse.y, r, 0, TAU);
  ctx.stroke();

  ctx.save();
  ctx.shadowColor = 'rgba(95,227,255,0.85)';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = `rgba(150,240,255,${0.85 * alpha})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(pulse.x, pulse.y, r, 0, TAU);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawHomeBeacon(ctx, home, t) {
  const r = home.radius;
  const pulse = (Math.sin(t * 2) + 1) / 2;

  drawContactShadow(ctx, home.x + r * 0.35, home.y + r * 0.55, r);

  ctx.save();
  ctx.shadowColor = 'rgba(95,227,255,0.9)';
  ctx.shadowBlur = 18 + pulse * 8;
  ctx.strokeStyle = `rgba(95,227,255,${0.45 + pulse * 0.25})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(home.x, home.y, r * 1.25, 0, TAU);
  ctx.stroke();

  ctx.shadowBlur = 12;
  const gradient = ctx.createRadialGradient(
    home.x - r * 0.3, home.y - r * 0.3, r * 0.1,
    home.x, home.y, r,
  );
  gradient.addColorStop(0, '#e9fbff');
  gradient.addColorStop(0.35, '#8fdcf2');
  gradient.addColorStop(0.75, '#2b5f74');
  gradient.addColorStop(1, '#0a1620');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(home.x, home.y, r * 0.72, 0, TAU);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(159,220,240,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(home.x, home.y, r * 0.72, 0, TAU);
  ctx.stroke();

  ctx.save();
  ctx.translate(home.x, home.y);
  ctx.rotate(t * 0.4);
  ctx.strokeStyle = 'rgba(95,227,255,0.6)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i += 1) {
    const a = i * TAU / 4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85);
    ctx.lineTo(Math.cos(a) * r * 1.18, Math.sin(a) * r * 1.18);
    ctx.stroke();
  }
  ctx.restore();

  ctx.shadowBlur = 14;
  ctx.fillStyle = pulse > 0.5 ? 'rgba(255,255,255,0.95)' : 'rgba(95,227,255,0.8)';
  ctx.beginPath();
  ctx.arc(home.x + r * 0.9, home.y - r * 0.75, 2.4, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(4,7,15,0.8)';
  ctx.font = `600 11px ${MONO}`;
  ctx.strokeText(home.name, home.x, home.y + r * 1.45);
  ctx.fillStyle = 'rgba(207,233,245,0.95)';
  ctx.fillText(home.name, home.x, home.y + r * 1.45);
  ctx.font = `10px ${MONO}`;
  ctx.strokeText('HOME STATION', home.x, home.y + r * 1.45 + 15);
  ctx.fillStyle = 'rgba(95,227,255,0.75)';
  ctx.fillText('HOME STATION', home.x, home.y + r * 1.45 + 15);
  ctx.restore();
}

const HUD_BLOCKS = [
  { x: 14, y: 12, width: 548, height: 360 },
  { x: 14, y: 508, width: 366, height: 282 },
  { x: 838, y: 12, width: 428, height: 130 },
  { x: 940, y: 566, width: 330, height: 222 },
  { x: 376, y: 676, width: 572, height: 112 },
  { x: 92, y: 382, width: 116, height: 116 },
];

function cameraZoom(camera) {
  const zoom = Number(camera && camera.zoom);
  return Number.isFinite(zoom) && zoom > 0.5 ? zoom : 1;
}

function worldToScreen(camera, x, y) {
  const zoom = cameraZoom(camera);
  return {
    x: (x - camera.x) * zoom + STAGE.width / 2,
    y: (y - camera.y) * zoom + STAGE.height / 2,
  };
}

function screenToWorld(camera, x, y) {
  const zoom = cameraZoom(camera);
  return {
    x: (x - STAGE.width / 2) / zoom + camera.x,
    y: (y - STAGE.height / 2) / zoom + camera.y,
  };
}
function rectsOverlap(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}
function rectIntersectsDisc(rect, cx, cy, r) {
  const nx = clamp(cx, rect.x, rect.x + rect.width);
  const ny = clamp(cy, rect.y, rect.y + rect.height);
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}
function rectOnScreen(rect, margin) {
  const m = margin || 0;
  return rect.x >= m && rect.y >= m && rect.x + rect.width <= STAGE.width - m && rect.y + rect.height <= STAGE.height - m;
}

function collectObstacles(world, camera, extraRects) {
  const discs = [];
  for (const system of world.sector.systems) {
    const s = worldToScreen(camera, system.x, system.y);
    discs.push({ x: s.x, y: s.y, r: (system.starRadius || 60) + 14 });
    for (const body of system.bodies) {
      const p = worldToScreen(camera, body.x, body.y);
      discs.push({ x: p.x, y: p.y, r: (body.radius || 20) + 8 });
    }
  }
  const shipP = worldToScreen(camera, world.ship.x, world.ship.y);
  const rects = HUD_BLOCKS.slice();
  rects.push({ x: shipP.x - 36, y: shipP.y - 26, width: 72, height: 52 });
  if (extraRects) {
    for (const r of extraRects) if (r) rects.push(r);
  }
  return { discs, rects };
}

function rectBlocked(rect, obstacles) {
  if (!rectOnScreen(rect, 8)) return true;
  for (const b of obstacles.rects) if (rectsOverlap(rect, b)) return true;
  for (const d of obstacles.discs) if (rectIntersectsDisc(rect, d.x, d.y, d.r)) return true;
  return false;
}

function measureTag(ctx, lines) {
  ctx.save();
  ctx.font = `600 10px ${MONO}`;
  let w = 0;
  let h = 4;
  for (const line of lines) {
    w = Math.max(w, ctx.measureText(line.text).width);
    h += line.h || 13;
  }
  ctx.restore();
  return { width: Math.ceil(w + 10), height: Math.ceil(h + 2) };
}

function bodyLabelCandidates(bodyS, radius, starS) {
  const gap = radius + 30;
  const farGap = radius + 44;
  const dirs = [
    { name: 'right', dx: 1, dy: 0 },
    { name: 'down', dx: 0, dy: 1 },
    { name: 'up', dx: 0, dy: -1 },
    { name: 'left', dx: -1, dy: 0 },
    { name: 'dr', dx: 0.72, dy: 0.72 },
    { name: 'ur', dx: 0.72, dy: -0.72 },
    { name: 'dl', dx: -0.72, dy: 0.72 },
    { name: 'ul', dx: -0.72, dy: -0.72 },
  ];
  const starDx = bodyS.x - starS.x;
  const starDy = bodyS.y - starS.y;
  const starLen = Math.hypot(starDx, starDy) || 1;
  const sdx = starDx / starLen;
  const sdy = starDy / starLen;
  const make = (g) => dirs.map((d) => {
    const away = d.dx * (-sdx) + d.dy * (-sdy);
    const towardStar = d.dx * sdx + d.dy * sdy;
    return {
      dx: d.dx, dy: d.dy, gap: g,
      ax: bodyS.x + d.dx * (radius + 6),
      ay: bodyS.y + d.dy * (radius + 6),
      px: bodyS.x + d.dx * g,
      py: bodyS.y + d.dy * g,
      towardStar: towardStar > 0.5,
      awayScore: away,
    };
  });
  const first = make(gap);
  const second = make(farGap);
  const order = (arr) => {
    const preferred = arr.filter((c) => !c.towardStar).sort((a, b) => b.awayScore - a.awayScore);
    const rest = arr.filter((c) => c.towardStar).sort((a, b) => b.awayScore - a.awayScore);
    return preferred.concat(rest);
  };
  return order(first).concat(order(second));
}

function placeLabelBox(cand, size) {
  // Anchor point is cand.px/py; place text to the right of anchor by default.
  // For left-pointing candidates, place text to the left of anchor.
  let x = cand.px + 4;
  let y = cand.py - size.height / 2;
  if (cand.dx < -0.2) {
    x = cand.px - size.width - 4;
  } else if (Math.abs(cand.dx) <= 0.2) {
    x = cand.px - size.width / 2;
    y = cand.dy > 0 ? cand.py + 4 : cand.py - size.height - 4;
  }
  return { x, y, width: size.width, height: size.height };
}

function inHudCornerZone(box) {
  const x = box.x;
  const y = box.y;
  const r = box.x + box.width;
  const b = box.y + box.height;
  if (x < 300 && y < 200) return true;
  if (r > 980 && y < 160) return true;
  if (b > 700) return true;
  return false;
}

export function drawBodyLabels(ctx, world, camera, avoid) {
  const obstacles = collectObstacles(world, camera, avoid);
  const placed = [];
  const candidates = [];
  const signals = [];
  for (const system of world.sector.systems) {
    for (const body of system.bodies) {
      const s = worldToScreen(camera, body.x, body.y);
      if (s.x < -120 || s.y < -120 || s.x > STAGE.width + 120 || s.y > STAGE.height + 120) continue;
      const dist = Math.hypot(body.x - world.ship.x, body.y - world.ship.y);
      if (body.surveyed) candidates.push({ body, system, screen: s, dist });
      else signals.push({ body, screen: s, dist });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist);

  ctx.save();

  // An unsurveyed world is a bare tick on the glass: no name, no figure, and only where the ship is
  // close enough to feel it. The map is true only where it was scanned.
  ctx.strokeStyle = 'rgba(127,227,255,0.26)';
  ctx.lineWidth = 1;
  for (const signal of signals) {
    if (signal.dist > 560) continue;
    const cx = signal.screen.x;
    const cy = signal.screen.y;
    const r = 5 + (signal.body.radius || 18) * 0.08;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy); ctx.lineTo(cx - r * 0.5, cy);
    ctx.moveTo(cx + r * 0.5, cy); ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy - r * 0.5);
    ctx.moveTo(cx, cy + r * 0.5); ctx.lineTo(cx, cy + r);
    ctx.stroke();
  }

  for (let index = 0; index < candidates.length; index += 1) {
    const item = candidates[index];
    const { body, system, screen } = item;
    // Only the closest few contacts carry the full two-line tag; every other surveyed world gets a
    // single small name, so a wide scan does not turn the sky into a wall of labels.
    const full = index < 4 && item.dist < 900;
    if (index === 0) {
      const cx = screen.x;
      const cy = screen.y;
      const s = 13;
      const tlen = 6;
      ctx.strokeStyle = 'rgba(127,227,255,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - s, cy - s + tlen); ctx.lineTo(cx - s, cy - s); ctx.lineTo(cx - s + tlen, cy - s);
      ctx.moveTo(cx + s - tlen, cy - s); ctx.lineTo(cx + s, cy - s); ctx.lineTo(cx + s, cy - s + tlen);
      ctx.moveTo(cx + s, cy + s - tlen); ctx.lineTo(cx + s, cy + s); ctx.lineTo(cx + s - tlen, cy + s);
      ctx.moveTo(cx - s + tlen, cy + s); ctx.lineTo(cx - s, cy + s); ctx.lineTo(cx - s, cy + s - tlen);
      ctx.stroke();
    }
    const name = body.name;
    const kind = String(body.kind || '').toUpperCase();
    ctx.font = `10px ${MONO}`;
    const nameW = ctx.measureText(name.toUpperCase()).width;
    const kindW = ctx.measureText(kind).width;
    const width = Math.ceil(full ? Math.max(nameW, kindW) : nameW) + 2;
    const size = { width, height: full ? 26 : 13 };
    const starS = worldToScreen(camera, system.x, system.y);
    const candList = bodyLabelCandidates(screen, body.radius || 18, starS);
    let picked = null;
    let pickedCand = null;
    for (const cand of candList) {
      const box = placeLabelBox(cand, size);
      let bad = rectBlocked(box, { discs: obstacles.discs, rects: obstacles.rects.concat(placed) });
      if (!bad && inHudCornerZone(box)) bad = true;
      if (!bad) { picked = box; pickedCand = cand; break; }
    }
    if (!picked) {
      // A crowded frame must never erase a name: fall back to the candidate that costs the fewest
      // overlaps, clamped inside the stage, so a world keeps its label somewhere it can be read.
      const allObstacles = { discs: obstacles.discs, rects: obstacles.rects.concat(placed) };
      let leastCost = Infinity;
      for (const cand of candList) {
        const box = placeLabelBox(cand, size);
        const clamped = {
          x: clamp(box.x, 8, STAGE.width - box.width - 8),
          y: clamp(box.y, 68, STAGE.height - box.height - 88),
          width: box.width,
          height: box.height,
        };
        let cost = 0;
        for (const disc of allObstacles.discs) {
          if (rectIntersectsDisc(clamped, disc.x, disc.y, disc.r)) cost += 3;
        }
        for (const rect of allObstacles.rects) {
          if (rectsOverlap(clamped, rect)) cost += 10;
        }
        if (cost < leastCost) {
          leastCost = cost;
          picked = clamped;
          pickedCand = cand;
        }
      }
    }
    if (!picked) continue;

    placed.push(picked);

    const anchorW = screenToWorld(camera, pickedCand.ax, pickedCand.ay);
    const anchorPx = screenToWorld(camera, pickedCand.px, pickedCand.py);
    const pw = screenToWorld(camera, picked.x, picked.y);

    // leader line from the body edge to the anchor point
    ctx.strokeStyle = full ? 'rgba(127,227,255,0.38)' : 'rgba(127,227,255,0.20)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(anchorW.x, anchorW.y);
    ctx.lineTo(anchorPx.x, anchorPx.y);
    ctx.stroke();

    // anchor dot
    ctx.fillStyle = 'rgba(232,246,255,0.82)';
    ctx.beginPath();
    ctx.arc(anchorPx.x, anchorPx.y, full ? 2 : 1.4, 0, TAU);
    ctx.fill();

    // text with dark under-stroke; the plate shrinks with the tag
    const plateH = full ? 27 : 16;
    roundRect(ctx, pw.x - 3, pw.y - 3, size.width + 6, plateH, 2);
    ctx.fillStyle = full ? 'rgba(4,7,12,0.42)' : 'rgba(4,7,12,0.28)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(127,227,255,0.13)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    ctx.font = `10px ${MONO}`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(3,6,11,0.92)';
    ctx.strokeText(name.toUpperCase(), pw.x, pw.y);
    ctx.fillStyle = full ? '#E8F6FF' : 'rgba(232,246,255,0.74)';
    ctx.fillText(name.toUpperCase(), pw.x, pw.y);

    if (full) {
      ctx.font = `10px ${MONO}`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(3,6,11,0.92)';
      ctx.strokeText(kind, pw.x, pw.y + 13);
      ctx.fillStyle = 'rgba(232,246,255,0.62)';
      ctx.fillText(kind, pw.x, pw.y + 13);
    }
  }

  ctx.restore();
}



function drawLegPin(ctx, camera, option, selected) {
  const bodyS = worldToScreen(camera, option.body.x, option.body.y);
  const ring = 16 + (option.body.radius || 20) * 0.13;
  const tint = option.short ? 'rgba(255,138,152,0.95)' : 'rgba(127,227,255,0.95)';
  const lines = [`LEG ${option.key}`, `FUEL ${option.burn.toFixed(1)}`];
  ctx.font = `10px ${MONO}`;
  const bw = Math.ceil(Math.max(ctx.measureText(lines[0]).width, ctx.measureText(lines[1]).width)) + 2;
  const bh = 24;
  const gapPx = 24;
  const cands = [
    { x: bodyS.x + ring + gapPx, y: bodyS.y - 9, ax: bodyS.x + ring, ay: bodyS.y - 2, ex: bodyS.x + ring + gapPx - 8, ey: bodyS.y + 1 },
    { x: bodyS.x - ring - gapPx - bw, y: bodyS.y - 9, ax: bodyS.x - ring, ay: bodyS.y - 2, ex: bodyS.x - ring - gapPx + 8, ey: bodyS.y + 1 },
    { x: bodyS.x - bw / 2, y: bodyS.y - ring - gapPx - bh + 6, ax: bodyS.x, ay: bodyS.y - ring, ex: bodyS.x, ey: bodyS.y - ring - gapPx - bh + 14 },
    { x: bodyS.x - bw / 2, y: bodyS.y + ring + gapPx - 6, ax: bodyS.x, ay: bodyS.y + ring, ex: bodyS.x, ey: bodyS.y + ring + gapPx - 4 },
  ];
  let pick = cands[0];
  for (const c of cands) {
    if (c.x < 12 || c.x + bw > STAGE.width - 12 || c.y < 60 || c.y + bh > STAGE.height - 96) continue;
    pick = c;
    break;
  }
  ctx.save();
  const zoom = cameraZoom(camera);
  ctx.translate(camera.x - STAGE.width / (2 * zoom), camera.y - STAGE.height / (2 * zoom));
  ctx.scale(1 / zoom, 1 / zoom);
  ctx.globalAlpha = selected ? 1 : 0.66;
  ctx.strokeStyle = tint;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pick.ax, pick.ay);
  ctx.lineTo(pick.ex, pick.ey);
  ctx.stroke();
  ctx.fillStyle = tint;
  ctx.beginPath();
  ctx.arc(pick.ax, pick.ay, 1.8, 0, TAU);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `10px ${MONO}`;
  for (let i = 0; i < 2; i += 1) {
    ctx.fillStyle = 'rgba(4,7,12,0.80)';
    ctx.fillText(lines[i], pick.x, pick.y + i * 12 + 1);
    ctx.fillStyle = i === 0 ? 'rgba(232,246,255,0.92)' : tint;
    ctx.fillText(lines[i], pick.x, pick.y + i * 12);
  }
  ctx.restore();
  return { x: pick.x, y: pick.y, width: bw, height: bh };
}

function drawLegEdgePin(ctx, camera, option) {
  const s = worldToScreen(camera, option.body.x, option.body.y);
  const x = clamp(s.x, 430, STAGE.width - 470);
  const y = clamp(s.y, 140, STAGE.height - 200);
  const tint = option.short ? 'rgba(255,138,152,0.90)' : 'rgba(127,227,255,0.85)';
  const dir = Math.atan2(s.y - y, s.x - x);
  ctx.save();
  const zoom = cameraZoom(camera);
  ctx.translate(camera.x - STAGE.width / (2 * zoom), camera.y - STAGE.height / (2 * zoom));
  ctx.scale(1 / zoom, 1 / zoom);
  ctx.globalAlpha = 0.80;
  ctx.translate(x, y);
  ctx.strokeStyle = tint;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(Math.cos(dir) * 16, Math.sin(dir) * 16);
  ctx.lineTo(Math.cos(dir - 0.4) * 10, Math.sin(dir - 0.4) * 10);
  ctx.lineTo(Math.cos(dir + 0.4) * 10, Math.sin(dir + 0.4) * 10);
  ctx.closePath();
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `10px ${MONO}`;
  ctx.fillStyle = 'rgba(4,7,12,0.80)';
  ctx.fillText(`LEG ${option.key}`, 17, -6);
  ctx.fillText(`${option.dist} u · ${option.burn.toFixed(1)} fuel`, 17, 7);
  ctx.fillStyle = 'rgba(232,246,255,0.92)';
  ctx.fillText(`LEG ${option.key}`, 17, -7);
  ctx.fillStyle = tint;
  ctx.fillText(`${option.dist} u · ${option.burn.toFixed(1)} fuel`, 17, 6);
  ctx.restore();
  return { x, y, width: 150, height: 28 };
}

/**
 * The way home, priced: the dotted curve is the flight the ship would actually fly from the drift it
 * has now, and it turns red the moment the tank can no longer pay for it. The caption picks the
 * clearest stretch of the curve, offset off the line, and its plate is returned in screen space so
 * body labels steer around it instead of printing on top.
 */
function drawReturnCurve(ctx, trip, short, needed, world, camera) {
  const points = trip.points;
  if (points.length < 2) return null;
  const tint = short ? 'rgba(255,90,110,' : 'rgba(95,227,255,';

  const clearanceAt = (point) => {
    let clearance = Infinity;
    const bodies = world && world.sector ? world.sector.bodies : [];
    for (const body of bodies) {
      const d = Math.hypot(body.x - point.x, body.y - point.y) - (body.radius || 20);
      if (d < clearance) clearance = d;
    }
    const systems = world && world.sector ? world.sector.systems : [];
    for (const system of systems) {
      const d = Math.hypot(system.x - point.x, system.y - point.y) - (system.starRadius || 70);
      if (d < clearance) clearance = d;
    }
    return clearance;
  };

  let tagIndex = Math.min(14, points.length - 2);
  let bestClearance = -Infinity;
  for (const index of [10, 16, 22, 28, 34, 40]) {
    if (index > points.length - 2) break;
    const clearance = clearanceAt(points[index]);
    if (clearance > bestClearance) {
      bestClearance = clearance;
      tagIndex = index;
    }
  }
  const tag = points[tagIndex];
  const ahead = points[Math.min(tagIndex + 4, points.length - 1)];
  const heading = Math.atan2(ahead.y - tag.y, ahead.x - tag.x);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.setLineDash([1, 7]);

  ctx.strokeStyle = 'rgba(4,7,12,0.60)';
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  }
  ctx.stroke();

  ctx.strokeStyle = `${tint}0.80)`;
  ctx.lineWidth = short ? 1.9 : 1.6;
  ctx.beginPath();
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // A chevron every 120 units shows which way the curve runs without turning it into a solid rope.
  let travelled = 0;
  let nextChevron = 120;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    travelled += Math.hypot(b.x - a.x, b.y - a.y);
    if (travelled < nextChevron) continue;
    nextChevron += 120;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const alpha = 0.85 * (1 - index / points.length);
    ctx.strokeStyle = 'rgba(4,7,12,0.55)';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(b.x - Math.cos(angle - 0.5) * 6, b.y - Math.sin(angle - 0.5) * 6);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x - Math.cos(angle + 0.5) * 6, b.y - Math.sin(angle + 0.5) * 6);
    ctx.stroke();
    ctx.strokeStyle = `${tint}${alpha.toFixed(2)})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(b.x - Math.cos(angle - 0.5) * 6, b.y - Math.sin(angle - 0.5) * 6);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x - Math.cos(angle + 0.5) * 6, b.y - Math.sin(angle + 0.5) * 6);
    ctx.stroke();
  }

  const end = points[points.length - 1];
  ctx.strokeStyle = `${tint}0.62)`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(end.x, end.y, trip.reached ? 7 : 4, 0, TAU);
  ctx.stroke();

  // Put the caption on the clearest stretch, on the side of the curve away from the nearest world.
  // A flight the projection could not finish inside its limit is quoted as a floor, not a promise.
  const label = trip.reached ? `RETURN ${needed.toFixed(1)} FUEL` : `RETURN ${needed.toFixed(1)}+ FUEL`;
  ctx.font = `10px ${MONO}`;
  const plateW = ctx.measureText(label).width + 10;
  const plateH = 16;
  const nx = -Math.sin(heading);
  const ny = Math.cos(heading);
  const sideA = { x: tag.x + nx * 22, y: tag.y + ny * 22 };
  const sideB = { x: tag.x - nx * 22, y: tag.y - ny * 22 };
  const anchor = clearanceAt(sideB) > clearanceAt(sideA) ? sideB : sideA;

  ctx.strokeStyle = short ? 'rgba(255,138,152,0.30)' : 'rgba(95,227,255,0.24)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tag.x, tag.y);
  ctx.lineTo(anchor.x, anchor.y);
  ctx.stroke();

  const plateX = anchor.x - plateW / 2;
  const plateY = anchor.y - plateH / 2;
  ctx.fillStyle = 'rgba(4,7,12,0.72)';
  ctx.fillRect(plateX, plateY, plateW, plateH);
  ctx.strokeStyle = short ? 'rgba(255,138,152,0.40)' : 'rgba(95,227,255,0.32)';
  ctx.lineWidth = 1;
  ctx.strokeRect(plateX + 0.5, plateY + 0.5, plateW - 1, plateH - 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = short ? 'rgba(255,150,162,0.95)' : 'rgba(168,236,255,0.95)';
  ctx.fillText(label, plateX + 5, plateY + 8);
  ctx.restore();

  const box = worldToScreen(camera || { x: 0, y: 0, zoom: 1 }, plateX, plateY);
  return { x: box.x - 3, y: box.y - 2, width: plateW + 6, height: plateH + 4 };
}

/**
 * The guided opening's beacon and lesson panel. A blinking ring sits on the current target (an
 * edge arrow when it is off frame), a dashed line runs from the hull to it, and the panel at the
 * foot of the frame holds one verb at a time, with the live distance under it. Always on while
 * the guide runs: the new pilot is never left guessing where to go.
 */
function drawGuide(ctx, world, camera, t) {
  const guide = guideTarget(world);
  if (guide === null) return;
  const ship = world.ship;
  const blink = 0.55 + 0.45 * Math.sin(t * 5);
  const anchor = worldToScreen(camera, guide.x, guide.y);
  const shipS = worldToScreen(camera, ship.x, ship.y);
  const onScreen = anchor.x > 30 && anchor.x < STAGE.width - 30
    && anchor.y > 30 && anchor.y < STAGE.height - 30;

  ctx.save();

  ctx.strokeStyle = `rgba(255,179,71,${0.22 + blink * 0.30})`;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(shipS.x, shipS.y);
  ctx.lineTo(anchor.x, anchor.y);
  ctx.stroke();
  ctx.setLineDash([]);

  if (onScreen) {
    const r = 16 + blink * 5;
    ctx.strokeStyle = `rgba(255,179,71,${0.45 + blink * 0.5})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(anchor.x, anchor.y, r, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,209,140,0.95)';
    ctx.font = `600 10px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(guide.name, anchor.x, anchor.y + r + 5);
  } else {
    const cx = clamp(anchor.x, 52, STAGE.width - 52);
    const cy = clamp(anchor.y, 120, STAGE.height - 190);
    const dir = Math.atan2(anchor.y - cy, anchor.x - cx);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(dir);
    ctx.fillStyle = `rgba(255,179,71,${0.55 + blink * 0.4})`;
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-8, -9);
    ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,209,140,0.95)';
    ctx.font = `600 10px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const edgeLabel = `${guide.name} · ${guide.dist} u`;
    const labelHalf = ctx.measureText(edgeLabel).width / 2;
    const labelX = clamp(cx, labelHalf + 6, STAGE.width - labelHalf - 6);
    ctx.fillText(edgeLabel, labelX, cy + 16);
  }

  const lines = wrapGuideText(ctx, guide.text, 600);
  ctx.font = `600 13px ${MONO}`;
  const titleW = ctx.measureText(guide.title).width;
  ctx.font = `11px ${MONO}`;
  let textW = 0;
  for (const line of lines) textW = Math.max(textW, ctx.measureText(line).width);
  const status = `${guide.name} · DIST ${guide.dist} u`;
  const statusW = ctx.measureText(status).width;
  const panelW = Math.ceil(Math.max(titleW, textW, statusW)) + 30;
  const panelH = 36 + lines.length * 15 + 18;
  const panelX = (STAGE.width - panelW) / 2;
  const panelY = STAGE.height - 104 - panelH;
  roundRect(ctx, panelX, panelY, panelW, panelH, 6);
  ctx.fillStyle = 'rgba(5,9,16,0.84)';
  ctx.fill();
  ctx.strokeStyle = `rgba(255,179,71,${0.40 + blink * 0.30})`;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `600 13px ${MONO}`;
  ctx.fillStyle = '#FFB347';
  ctx.fillText(guide.title, STAGE.width / 2, panelY + 9);
  ctx.font = `11px ${MONO}`;
  ctx.fillStyle = TEXT;
  lines.forEach((line, i) => {
    ctx.fillText(line, STAGE.width / 2, panelY + 31 + i * 15);
  });
  ctx.font = `10px ${MONO}`;
  ctx.fillStyle = 'rgba(255,209,140,0.9)';
  ctx.fillText(status, STAGE.width / 2, panelY + 33 + lines.length * 15);
  ctx.restore();
}

/** Split a guide sentence onto at most a few short lines, the way the panel can hold them. */
function wrapGuideText(ctx, text, maxWidth) {
  ctx.font = `11px ${MONO}`;
  if (ctx.measureText(text).width <= maxWidth) return [text];
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line === '' ? word : `${line} ${word}`;
    if (ctx.measureText(next).width > maxWidth && line !== '') {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line !== '') lines.push(line);
  return lines;
}

export function drawRouteLine(ctx, world, t, camera) {
  const ship = world.ship;
  const home = world.sector.home;
  if (!home) return [];
  const avoid = [];
  const nav = navFor(world);
  const legs = nav.legs;
  const routeKey = world.route === 'B' ? 'B' : 'A';
  const leg = legs.find((option) => option.key === routeKey) || legs[0] || null;
  let legBox = null;
  if (leg !== null) {
    ctx.save();
    ctx.setLineDash([3, 9]);
    ctx.strokeStyle = leg.short ? 'rgba(255,90,110,0.38)' : 'rgba(95,227,255,0.34)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ship.x, ship.y);
    ctx.lineTo(leg.body.x, leg.body.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const onScreen = Math.abs(leg.body.x - camera.x) < STAGE.width / 2 - 40
      && Math.abs(leg.body.y - camera.y) < STAGE.height / 2 - 70;
    if (onScreen) {
      const ring = 16 + (leg.body.radius || 20) * 0.13;
      ctx.strokeStyle = leg.short ? 'rgba(255,90,110,0.66)' : 'rgba(95,227,255,0.62)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(leg.body.x, leg.body.y, ring, 0, TAU);
      ctx.stroke();
      for (let i = 0; i < 4; i += 1) {
        const a = i * (Math.PI / 2) + Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(leg.body.x + Math.cos(a) * (ring - 5), leg.body.y + Math.sin(a) * (ring - 5));
        ctx.lineTo(leg.body.x + Math.cos(a) * (ring + 5), leg.body.y + Math.sin(a) * (ring + 5));
        ctx.stroke();
      }
      const pinBox = drawLegPin(ctx, camera, leg, true);
      legBox = pinBox;
      avoid.push(pinBox);
    }
    for (const option of legs) {
      const s = worldToScreen(camera, option.body.x, option.body.y);
      const inside = s.x > 40 && s.x < STAGE.width - 40 && s.y > 95 && s.y < STAGE.height - 145;
      if (inside) {
        if (option.key !== leg.key) avoid.push(drawLegPin(ctx, camera, option, false));
      } else {
        avoid.push(drawLegEdgePin(ctx, camera, option));
      }
    }
    ctx.restore();
  }

  const trip = nav.trip;
  const needed = nav.return.fuel;
  const short = needed > ship.fuel;
  const returnBox = drawReturnCurve(ctx, trip, short, needed, world, camera);
  if (returnBox !== null) avoid.push(returnBox);

  ctx.save();
  ctx.strokeStyle = short ? 'rgba(255,90,110,0.6)' : 'rgba(95,227,255,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(home.x, home.y, 5, 0, TAU);
  ctx.stroke();
  ctx.restore();

  // The priority contract: an amber diamond on the marked body and one plate, so the target is
  // findable from the first frame without naming a body the survey has not paid for yet. It stays
  // quiet while the guided opening runs and once the site is worked out.
  const contract = world.sector.contract;
  if (contract !== undefined && contract !== null
    && !(world.guide !== undefined && world.guide !== null && world.guide.active)) {
    const mark = world.sector.bodies.find((body) => body.id === contract.bodyId);
    if (mark !== undefined && !mark.mined) {
      const s = worldToScreen(camera, mark.x, mark.y);
      if (s.x > -20 && s.x < STAGE.width + 20 && s.y > -20 && s.y < STAGE.height + 20) {
        const r = 15 + (mark.radius || 20) * 0.22;
        ctx.save();
        ctx.translate(mark.x, mark.y);
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = 'rgba(255,179,71,0.88)';
        ctx.lineWidth = 1.3;
        ctx.strokeRect(-r / 2, -r / 2, r, r);
        ctx.restore();

        const label = `PRIORITY CONTRACT +${contract.bonus}`;
        ctx.font = `10px ${MONO}`;
        const width = ctx.measureText(label).width + 10;
        const px = mark.x - width / 2;
        const py = mark.y - (mark.radius || 20) - 30;
        ctx.fillStyle = 'rgba(4,7,12,0.74)';
        ctx.fillRect(px, py, width, 16);
        ctx.strokeStyle = 'rgba(255,179,71,0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, width - 1, 15);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(255,209,140,0.96)';
        ctx.fillText(label, px + 5, py + 8);

        const box = worldToScreen(camera, px, py);
        avoid.push({ x: box.x - 2, y: box.y - 2, width: width + 4, height: 20 });
      }
    }
  }
  return avoid;
}

/**
 * The cut in progress: a ring around the hull that empties as the hold runs down, with the speed
 * the hold needs. This is the one rule a pilot can only learn from watching the ship.
 */
function drawMiningArc(ctx, ship) {
  const left = Math.max(0, Math.min(1, (Number(ship.mining) || 0) / BALANCE.MINE_TIME));
  const speed = Number.isFinite(ship.holdSpeed)
    ? Number(ship.holdSpeed)
    : Math.hypot(Number(ship.vx) || 0, Number(ship.vy) || 0);
  const mineSpeed = Number(ship.mineSpeed) || BALANCE.MINE_SPEED;
  const tooFast = speed > mineSpeed;
  const tint = tooFast ? 'rgba(255,138,152,0.95)' : 'rgba(127,227,255,0.92)';
  const r = 26;
  const start = -Math.PI / 2;

  ctx.save();
  ctx.translate(ship.x, ship.y);
  ctx.strokeStyle = 'rgba(4,7,12,0.72)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(127,227,255,0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = tint;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, start, start + TAU * (1 - left));
  ctx.stroke();

  ctx.font = `10px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const label = tooFast ? `CUT ${left.toFixed(1)}s · HOLD UNDER ${Math.round(mineSpeed)} u/s` : `CUT ${left.toFixed(1)}s`;
  ctx.fillStyle = 'rgba(4,7,12,0.82)';
  ctx.fillText(label, 0, r + 10);
  ctx.fillStyle = tint;
  ctx.fillText(label, 0, r + 9);
  ctx.restore();
}

export function drawShip(ctx, ship, t, fx, world) {
  const state = fx || { trail: [], particles: [], rand: createRandom(1), dt: 0 };
  const dt = state.dt || 0;

  // Seed a visible trail for static/shot frames.
  if (state.trail.length < 8) {
    const speed = Math.hypot(ship.vx || 0, ship.vy || 0);
    const bx = speed > 0.1 ? -ship.vx / speed : -Math.cos(ship.angle);
    const by = speed > 0.1 ? -ship.vy / speed : -Math.sin(ship.angle);
    for (let i = 18; i >= 1; i -= 1) {
      state.trail.push({ x: ship.x + bx * i * 3.2, y: ship.y + by * i * 3.2 });
    }
  }

  const last = state.trail[state.trail.length - 1];
  if (!last || Math.hypot(ship.x - last.x, ship.y - last.y) > 1.2) {
    state.trail.push({ x: ship.x, y: ship.y });
    if (state.trail.length > TRAIL_MAX) state.trail.shift();
  }

  if (ship.thrusting) {
    const back = ship.angle + Math.PI;
    const baseX = ship.x + Math.cos(back) * 12;
    const baseY = ship.y + Math.sin(back) * 12;
    for (let i = 0; i < 4; i += 1) {
      const spread = (state.rand() - 0.5) * 0.55;
      const angle = back + spread;
      const speed = 55 + state.rand() * 80;
      const life = 0.35 + state.rand() * 0.35;
      const warm = state.rand() < 0.55;
      state.particles.push({
        x: baseX + (state.rand() - 0.5) * 4,
        y: baseY + (state.rand() - 0.5) * 4,
        vx: Math.cos(angle) * speed + ship.vx * 0.15,
        vy: Math.sin(angle) * speed + ship.vy * 0.15,
        life,
        maxLife: life,
        size: 0.8 + state.rand() * 1.6,
        red: warm ? 255 : 95,
        green: warm ? 179 : 227,
        blue: warm ? 71 : 255,
      });
    }
  }

  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const particle = state.particles[i];
    particle.life -= dt;
    if (particle.life <= 0) {
      state.particles.splice(i, 1);
      continue;
    }
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vx *= Math.max(0, 1 - 1.5 * dt);
    particle.vy *= Math.max(0, 1 - 1.5 * dt);
  }
  while (state.particles.length > PARTICLE_MAX) state.particles.shift();

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 1; i < state.trail.length; i += 1) {
    const alpha = i / state.trail.length;
    ctx.strokeStyle = `rgba(95,227,255,${alpha * 0.18})`;
    ctx.lineWidth = 0.6 + alpha * 2;
    ctx.beginPath();
    ctx.moveTo(state.trail[i - 1].x, state.trail[i - 1].y);
    ctx.lineTo(state.trail[i].x, state.trail[i].y);
    ctx.stroke();
  }
  for (const particle of state.particles) {
    const alpha = Math.max(0, particle.life / particle.maxLife);
    ctx.fillStyle = `rgba(${particle.red},${particle.green},${particle.blue},${alpha * 0.75})`;
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.size * alpha + 0.3, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Find nearest star for warm rim light
  let rimX = 1, rimY = 0;
  if (world && world.sector && world.sector.systems && world.sector.systems.length) {
    let best = null, bd = Infinity;
    for (const sys of world.sector.systems) {
      const d = Math.hypot(sys.x - ship.x, sys.y - ship.y);
      if (d < bd) { bd = d; best = sys; }
    }
    if (best) {
      const a = Math.atan2(best.y - ship.y, best.x - ship.x) - ship.angle;
      rimX = Math.cos(a); rimY = Math.sin(a);
    }
  }

  ctx.save();
  ctx.translate(ship.x, ship.y);
  ctx.rotate(ship.angle);

  // Soft drop-glow under hull for separation from dark backgrounds
  const under = ctx.createRadialGradient(0, 2, 1, 0, 2, 14);
  under.addColorStop(0, 'rgba(120,210,255,0.18)');
  under.addColorStop(0.5, 'rgba(80,160,210,0.08)');
  under.addColorStop(1, 'rgba(80,160,210,0)');
  ctx.fillStyle = under;
  ctx.beginPath();
  ctx.ellipse(0, 2, 16, 10, 0, 0, TAU);
  ctx.fill();

  if (ship.thrusting) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Two-tone exhaust plume (8-14 px)
    const plumeLen = 10 + (Math.sin(t * 18) * 2);
    const pg = ctx.createLinearGradient(-10, 0, -10 - plumeLen, 0);
    pg.addColorStop(0, 'rgba(255,235,180,0.95)');
    pg.addColorStop(0.35, 'rgba(255,170,70,0.75)');
    pg.addColorStop(1, 'rgba(255,90,30,0)');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.moveTo(-10, -4.5);
    ctx.quadraticCurveTo(-10 - plumeLen * 0.55, -2.2, -10 - plumeLen, 0);
    ctx.quadraticCurveTo(-10 - plumeLen * 0.55, 2.2, -10, 4.5);
    ctx.closePath();
    ctx.fill();
    // hot inner core
    const core = ctx.createLinearGradient(-10, 0, -10 - plumeLen * 0.55, 0);
    core.addColorStop(0, 'rgba(220,250,255,0.9)');
    core.addColorStop(1, 'rgba(120,210,255,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.moveTo(-10, -2.2);
    ctx.quadraticCurveTo(-10 - plumeLen * 0.35, -1, -10 - plumeLen * 0.6, 0);
    ctx.quadraticCurveTo(-10 - plumeLen * 0.35, 1, -10, 2.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Hull gradient (top-lit)
  const hull = ctx.createLinearGradient(0, -9, 0, 9);
  hull.addColorStop(0, '#9FD8E8');
  hull.addColorStop(0.45, '#4F8FA3');
  hull.addColorStop(1, '#1B3442');
  ctx.fillStyle = hull;
  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(1, -7);
  ctx.lineTo(-8, -9);
  ctx.lineTo(-6, -3);
  ctx.lineTo(-12, -4);
  ctx.lineTo(-12, 4);
  ctx.lineTo(-6, 3);
  ctx.lineTo(-8, 9);
  ctx.lineTo(1, 7);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(207,239,251,0.9)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Warm rim light on star-facing side
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const rimAlpha = 0.22 + 0.12 * Math.max(0, rimX);
  ctx.strokeStyle = `rgba(255,210,150,${rimAlpha.toFixed(3)})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  if (rimY < 0) {
    ctx.moveTo(13.5, -0.5); ctx.lineTo(1, -6.8); ctx.lineTo(-8, -8.8); ctx.lineTo(-6, -3.2);
  } else {
    ctx.moveTo(-6, 3.2); ctx.lineTo(-8, 8.8); ctx.lineTo(1, 6.8); ctx.lineTo(13.5, 0.5);
  }
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#0a1620';
  ctx.fillRect(-14, -7, 3, 4);
  ctx.fillRect(-14, 3, 3, 4);
  ctx.strokeStyle = 'rgba(95,227,255,0.6)';
  ctx.strokeRect(-14, -7, 3, 4);
  ctx.strokeRect(-14, 3, 3, 4);

  ctx.strokeStyle = 'rgba(95,227,255,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(2, -1.5);
  ctx.lineTo(8, 0);
  ctx.lineTo(2, 1.5);
  ctx.stroke();

  // Faint cyan glow behind sensor dot
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const sensorGlow = ctx.createRadialGradient(12.5, 0, 0.5, 12.5, 0, 10);
  sensorGlow.addColorStop(0, 'rgba(160,245,255,0.35)');
  sensorGlow.addColorStop(0.5, 'rgba(95,227,255,0.12)');
  sensorGlow.addColorStop(1, 'rgba(95,227,255,0)');
  ctx.fillStyle = sensorGlow;
  ctx.beginPath();
  ctx.arc(12.5, 0, 10, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = 'rgba(180,245,255,0.95)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(12.5, 0, 1.7, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.restore();

  if (Number(ship.mining) > 0) drawMiningArc(ctx, ship);
}

/** A lit sphere with a hard terminator, an atmosphere rim and a few cloud bands. */
/** The survey ship at title scale: chevron hull, cyan sensor, warm engine. */
function drawHeroShip(ctx, x, y, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(1.7, 1.7);

  ctx.save();
  ctx.shadowColor = 'rgba(255,196,120,0.85)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = 'rgba(255,214,150,0.95)';
  ctx.beginPath();
  ctx.arc(-14, 0, 2.1, 0, TAU);
  ctx.fill();
  ctx.restore();

  const hull = ctx.createLinearGradient(-16, 0, 16, 0);
  hull.addColorStop(0, '#16232f');
  hull.addColorStop(0.55, '#5f9fb4');
  hull.addColorStop(1, '#e8fbff');
  ctx.fillStyle = hull;
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(2, -8);
  ctx.lineTo(-9, -10);
  ctx.lineTo(-6, -3);
  ctx.lineTo(-14, -4);
  ctx.lineTo(-14, 4);
  ctx.lineTo(-6, 3);
  ctx.lineTo(-9, 10);
  ctx.lineTo(2, 8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,251,255,0.9)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(13.5, 0, 1.9, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** The parked-sector hero frame the title type sits on: nebula, a lit world, the ship on its arc. */
function drawTitleScene(ctx, w, h, t) {
  const stamp = Number(t) || 0;

  ctx.save();

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#04060d');
  sky.addColorStop(0.52, '#070b14');
  sky.addColorStop(1, '#03050b');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  if (typeof document !== 'undefined') {
    if (backgroundCache === null) backgroundCache = buildBackground();
    ctx.globalAlpha = 0.9;
    ctx.drawImage(backgroundCache.nebula, 0, 0, backgroundCache.width, backgroundCache.height, 0, 0, w, h);
    ctx.globalAlpha = 0.75;
    ctx.drawImage(backgroundCache.starsFar, 0, 0, backgroundCache.width, backgroundCache.height, 0, 0, w, h);
    ctx.globalAlpha = 0.55;
    ctx.drawImage(backgroundCache.starsNear, 0, 0, backgroundCache.width, backgroundCache.height, 0, 0, w, h);
    ctx.globalAlpha = 1;
  }

  const clouds = [
    { x: w * 0.3, y: h * 0.3, r: w * 0.44, inner: 'rgba(28,62,104,0.5)', mid: 'rgba(16,34,60,0.2)' },
    { x: w * 0.78, y: h * 0.66, r: w * 0.38, inner: 'rgba(66,32,80,0.46)', mid: 'rgba(36,18,48,0.18)' },
    { x: w * 0.46, y: h * 0.88, r: w * 0.3, inner: 'rgba(16,78,92,0.26)', mid: 'rgba(10,44,54,0.1)' },
  ];
  for (const cloud of clouds) {
    const glow = ctx.createRadialGradient(cloud.x, cloud.y, 0, cloud.x, cloud.y, cloud.r);
    glow.addColorStop(0, cloud.inner);
    glow.addColorStop(0.55, cloud.mid);
    glow.addColorStop(1, 'rgba(4,7,15,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cloud.x, cloud.y, cloud.r, 0, TAU);
    ctx.fill();
  }

  const sun = ctx.createRadialGradient(w * 0.02, h * 0.1, 0, w * 0.02, h * 0.1, w * 0.34);
  sun.addColorStop(0, 'rgba(255,196,120,0.16)');
  sun.addColorStop(0.5, 'rgba(255,150,80,0.05)');
  sun.addColorStop(1, 'rgba(255,140,70,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w * 0.5, h * 0.6);

  const lightA = -2.35;
  const heroLight = (b) => ({ x: b.x + Math.cos(lightA) * 1400, y: b.y + Math.sin(lightA) * 1400 });
  const heroSmall = { id: 'hero-rock', kind: 'rock', radius: 26, x: 128, y: 152, surveyed: true, mined: false };
  drawBody(ctx, heroSmall, heroLight(heroSmall), t);

  const heroRing = { id: 'hero-gas', kind: 'gas', radius: 40, x: 1128, y: 636, surveyed: true, mined: false, ringed: true };
  drawBody(ctx, heroRing, heroLight(heroRing), t);

  const heroOcean = { id: 'hero-ocean', kind: 'ocean', radius: 268, x: 962, y: 342, surveyed: true, mined: false };
  drawBody(ctx, heroOcean, heroLight(heroOcean), t);

  const p0 = { x: 96, y: 704 };
  const p1 = { x: 508, y: 512 };
  const p2 = { x: 806, y: 268 };
  const at = (u) => ({
    x: (1 - u) * (1 - u) * p0.x + 2 * (1 - u) * u * p1.x + u * u * p2.x,
    y: (1 - u) * (1 - u) * p0.y + 2 * (1 - u) * u * p1.y + u * u * p2.y,
  });

  const KEEP = { x0: 300, y0: 292, x1: 980, y1: 424 };
  const keepDist = (px, py) => {
    const gx0 = KEEP.x0 - 24;
    const gy0 = KEEP.y0 - 24;
    const gx1 = KEEP.x1 + 24;
    const gy1 = KEEP.y1 + 24;
    const dx = px < gx0 ? gx0 - px : (px > gx1 ? px - gx1 : 0);
    const dy = py < gy0 ? gy0 - py : (py > gy1 ? py - gy1 : 0);
    return Math.hypot(dx, dy);
  };

  ctx.save();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = 'rgba(95,227,255,0.4)';
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  const samples = 260;
  let phase = ((stamp * 14) % 17 + 17) % 17;
  let prev = at(0);
  for (let i = 1; i <= samples; i += 1) {
    const u = i / samples;
    const cur = at(u);
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;
    const len = Math.hypot(dx, dy);
    if ((phase % 17) < 9 && len > 0) {
      const mx = (prev.x + cur.x) * 0.5;
      const my = (prev.y + cur.y) * 0.5;
      const d = keepDist(mx, my);
      const fade = smoothstep(24, 96, d);
      ctx.globalAlpha = 0.40 * fade;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(cur.x, cur.y);
      ctx.stroke();
    }
    phase += len;
    prev = cur;
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  const shipAt = at(0.56);
  const ahead = at(0.6);
  const heading = Math.atan2(ahead.y - shipAt.y, ahead.x - shipAt.x);

  const pulse = (stamp * 0.24) % 1;
  for (const offset of [0, 0.45]) {
    const u = (pulse + offset) % 1;
    ctx.strokeStyle = `rgba(95,227,255,${0.34 * (1 - u)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(shipAt.x, shipAt.y, 40 + u * 190, 0, TAU);
    ctx.stroke();
  }

  const disc = ctx.createRadialGradient(shipAt.x, shipAt.y, 4, shipAt.x, shipAt.y, 120);
  disc.addColorStop(0, 'rgba(95,227,255,0.1)');
  disc.addColorStop(1, 'rgba(95,227,255,0)');
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(shipAt.x, shipAt.y, 120, 0, TAU);
  ctx.fill();

  drawHeroShip(ctx, shipAt.x, shipAt.y, heading);

  ctx.restore();
}


function drawMessage(ctx, world) {
  if (!world.message) return;
  const danger = /SHORT|DEFICIT|STORM|LOST|ION FRONT|HOSTILE FIRE|NO CREDIT/.test(world.message);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 10px ${MONO}`;
  const width = ctx.measureText(world.message).width + 26;
  const x = STAGE.width / 2;
  const y = 96;

  ctx.fillStyle = 'rgba(7,10,20,0.24)';
  ctx.strokeStyle = danger ? 'rgba(255,90,110,0.3)' : 'rgba(95,227,255,0.22)';
  ctx.lineWidth = 1;
  roundRect(ctx, x - width / 2, y - 12, width, 24, 3);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = danger ? '#ff8a98' : 'rgba(207,233,245,0.82)';
  ctx.fillText(world.message, x, y);
  ctx.restore();
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { dpr: 1, scale: 1, offsetX: 0, offsetY: 0 };
  const camera = { x: DESIGN.width / 2, y: DESIGN.height / 2, zoom: 1, ready: false };
  const fx = {
    trail: [],
    particles: [],
    rand: createRandom(0x51f15e),
    dt: 0,
  };
  let lastNow = 0;

  function resize() {
    const cssWidth = canvas.clientWidth || DESIGN.width;
    const cssHeight = canvas.clientHeight || DESIGN.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    canvas.height = Math.max(1, Math.round(cssHeight * dpr));
    view.dpr = dpr;
    view.scale = Math.min(cssWidth / DESIGN.width, cssHeight / DESIGN.height);
    view.offsetX = (cssWidth - DESIGN.width * view.scale) / 2;
    view.offsetY = (cssHeight - DESIGN.height * view.scale) / 2;
  }

  function updateCamera(world) {
    const ship = world.ship;
    if (!camera.ready) {
      camera.x = ship.x;
      camera.y = ship.y;
      camera.ready = true;
    } else {
      camera.x += (ship.x - camera.x) * CAMERA_LERP;
      camera.y += (ship.y - camera.y) * CAMERA_LERP;
    }

    // The lens pulls back near mass: a star fills more of the frame, the ship reads small against
    // it, and the ground scrolls a touch faster than the far field. That is the depth a flat
    // top-down camera lacks, and it costs one number.
    let pull = 0;
    for (const system of world.sector.systems) {
      const d = Math.hypot(system.x - ship.x, system.y - ship.y);
      const near = 1 - smoothstep(260, 980, d);
      if (near > pull) pull = near;
    }
    for (const body of world.sector.bodies) {
      const d = Math.hypot(body.x - ship.x, body.y - ship.y);
      const near = (1 - smoothstep((body.radius || 20) * 1.6, 360, d)) * 0.6;
      if (near > pull) pull = near;
    }
    const targetZoom = 1 - 0.07 * pull;
    if (!camera.ready) camera.zoom = targetZoom;
    else camera.zoom += (targetZoom - camera.zoom) * 0.05;

    const halfWidth = STAGE.width / 2;
    const halfHeight = STAGE.height / 2;
    const sectorWidth = world.sector.width;
    const sectorHeight = world.sector.height;
    camera.x = clamp(
      camera.x,
      Math.min(halfWidth, sectorWidth / 2),
      Math.max(sectorWidth - halfWidth, sectorWidth / 2),
    );
    camera.y = clamp(
      camera.y,
      Math.min(halfHeight, sectorHeight / 2),
      Math.max(sectorHeight - halfHeight, sectorHeight / 2),
    );
  }

  function draw(world, screen, now) {
    const stamp = typeof now === 'number' ? now : performance.now();
    const dt = lastNow === 0 ? 1 / 60 : clamp((stamp - lastNow) / 1000, 0, 0.05);
    lastNow = stamp;
    fx.dt = dt;

    const t = world.t || stamp / 1000;
    updateCamera(world);

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#04060c';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(
      view.dpr * view.scale, 0, 0, view.dpr * view.scale,
      view.dpr * view.offsetX, view.dpr * view.offsetY,
    );

    context.save();
    context.beginPath();
    context.rect(0, 0, STAGE.width, STAGE.height);
    context.clip();

    if (screen === SCREEN_TITLE) {
      drawTitleScene(context, STAGE.width, STAGE.height, t);
    } else {
      drawBackground(context, camera, world, t);

      context.save();
      const zoom = cameraZoom(camera);
      context.translate(STAGE.width / 2, STAGE.height / 2);
      context.scale(zoom, zoom);
      context.translate(-camera.x, -camera.y);

      const cullMargin = 900;
      const halfW = STAGE.width / (2 * zoom);
      const halfH = STAGE.height / (2 * zoom);
      const onScreen = (x, y, pad = 0) => Math.abs(x - camera.x) < halfW + cullMargin + pad
        && Math.abs(y - camera.y) < halfH + cullMargin + pad;
      for (const storm of world.sector.storms) {
        if (onScreen(storm.x, storm.y, storm.radius || 0)) drawStorm(context, storm, t);
      }
      for (const system of world.sector.systems) {
        if (onScreen(system.x, system.y, 600)) drawOrbitRings(context, system);
      }
      for (const system of world.sector.systems) {
        if (onScreen(system.x, system.y, (system.starRadius || 60) * 4)) drawSystem(context, system, t);
      }
      for (const system of world.sector.systems) {
        if (!onScreen(system.x, system.y, 900)) continue;
        for (const body of system.bodies) {
          if (onScreen(body.x, body.y, (body.radius || 20) * 3)) drawBody(context, body, system, t);
        }
      }
      const beacon = world.sector.home;
      if (beacon !== null
        && Math.abs(beacon.x - camera.x) < halfW + 40
        && Math.abs(beacon.y - camera.y) < halfH + 40) {
        drawHomeBeacon(context, beacon, t);
      }
      for (const pulse of world.pulses) drawScanPulse(context, pulse, t);
      const avoidRects = drawRouteLine(context, world, t, camera) || [];
      drawShip(context, world.ship, t, fx, world);
      drawBodyLabels(context, world, camera, avoidRects);

      context.restore();

      if (screen === SCREEN_PLAY || screen === SCREEN_PAUSED) {
        if (world.guide && world.guide.active) drawGuide(context, world, camera, t);
        drawMessage(context, world);
      }
    }

    if (screen !== SCREEN_REPORT) {
      // cinematic edge falloff: deepens the frame and lifts HUD text off the starfield
      context.save();
      const vg = context.createRadialGradient(
        STAGE.width * 0.5, STAGE.height * 0.48, STAGE.height * 0.32,
        STAGE.width * 0.5, STAGE.height * 0.5, STAGE.height * 0.92,
      );
      vg.addColorStop(0, 'rgba(3,6,12,0)');
      vg.addColorStop(0.62, 'rgba(3,6,12,0.16)');
      vg.addColorStop(1, 'rgba(3,6,12,0.52)');
      context.fillStyle = vg;
      context.fillRect(0, 0, STAGE.width, STAGE.height);
      context.restore();
    }

    if (screen === SCREEN_TITLE) {
      setHudMode('title');
      drawTitleHero(context, STAGE.width, STAGE.height, world, stamp / 1000);
    } else if (screen === SCREEN_PAUSED) {
      setHudMode('play');
      drawPause(context, STAGE.width, STAGE.height);
    } else if (screen === SCREEN_REPORT) {
      setHudMode('hidden');
      drawReport(context, STAGE.width, STAGE.height, world);
    } else if (screen === SCREEN_LOST) {
      setHudMode('hidden');
      drawLost(context, STAGE.width, STAGE.height, world);
    } else {
      setHudMode('play');
    }

    context.restore();

    if (screen === SCREEN_PLAY || screen === SCREEN_PAUSED) updateHud(world);
  }

  resize();
  window.addEventListener('resize', resize);

  return { draw, resize };
}
