import { PALETTE, CFG } from '../config.js';

export const shipStats = { bloom: 0, frames: 0, particles: 0 };

const W = CFG.DESIGN.width;
const H = CFG.DESIGN.height;
const CX = W / 2;
const CY = H / 2;
const TRAIL_MAX = 40;
const TRAIL_LIFE = 0.55;
const PARTICLE_MAX = 48;
const SHIP_SCALE_MIN = 1.8;

function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 1831565813;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(424242);
const trail = [];
const particles = [];
let lastCargo = 0;
let lastGrazes = 0;
let lastHull = -1;
let lastT = 0;
let seeded = false;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const w2s = (x, y, cam, zoom) => ({ sx: (x - cam.x) * zoom + CX, sy: (y - cam.y) * zoom + CY });

function resetIfNeeded(ship) {
  if (seeded) return;
  lastCargo = ship?.cargo?.units ?? 0;
  lastGrazes = ship?.grazes ?? 0;
  lastHull = ship?.hull ?? CFG.HULL_MAX;
  seeded = true;
}
function glow(ctx, blur, colour) {
  if (shipStats.bloom < 1) { shipStats.bloom += 1; ctx.shadowBlur = blur; ctx.shadowColor = colour; }
  else { ctx.shadowBlur = 0; ctx.shadowColor = PALETTE.space; }
}
function noGlow(ctx) { ctx.shadowBlur = 0; ctx.shadowColor = PALETTE.space; }
function pushTrail(x, y, t) { trail.push({ x, y, born: t }); while (trail.length > TRAIL_MAX) trail.shift(); }
function pruneTrail(t) { while (trail.length > 0 && t - trail[0].born > TRAIL_LIFE) trail.shift(); }
function spawn(x, y, vx, vy, born, life, colour) {
  if (particles.length >= PARTICLE_MAX) particles.shift();
  particles.push({ x, y, vx, vy, born, life, colour });
}
function burst(x, y, baseVx, baseVy, count, speed, born, life, colour) {
  for (let i = 0; i < count; i += 1) {
    if (particles.length >= PARTICLE_MAX) break;
    const a = rng() * Math.PI * 2;
    const m = rng() * speed;
    spawn(x, y, baseVx + Math.cos(a) * m, baseVy + Math.sin(a) * m, born, life, colour);
  }
}
function hullPath(ctx) {
  ctx.beginPath();
  ctx.moveTo(16, 0); ctx.lineTo(-10, -10); ctx.lineTo(-5, -2);
  ctx.lineTo(-5, 2); ctx.lineTo(-10, 10); ctx.closePath();
}

function drawTrail(ctx, cam, zoom, t) {
  if (trail.length < 2) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const s = Math.max(zoom, 1.2);
  for (let i = 1; i < trail.length; i += 1) {
    const p0 = trail[i - 1], p1 = trail[i];
    const a0 = w2s(p0.x, p0.y, cam, zoom);
    const a1 = w2s(p1.x, p1.y, cam, zoom);
    const age = clamp((t - p1.born) / TRAIL_LIFE, 0, 1);
    const k = i / (trail.length - 1);
    ctx.globalAlpha = (1 - age) * (0.05 + k * 0.5);
    ctx.strokeStyle = PALETTE.cyan;
    ctx.lineWidth = 1 + k * 6 * s;
    const mx = (a0.sx + a1.sx) * 0.5, my = (a0.sy + a1.sy) * 0.5;
    ctx.beginPath();
    if (i === 1) { ctx.moveTo(a0.sx, a0.sy); ctx.lineTo(mx, my); }
    else {
      const ap = w2s(trail[i - 2].x, trail[i - 2].y, cam, zoom);
      ctx.moveTo((ap.sx + a0.sx) * 0.5, (ap.sy + a0.sy) * 0.5);
      ctx.quadraticCurveTo(a0.sx, a0.sy, mx, my);
    }
    ctx.stroke();
  }
  const pN = trail[trail.length - 1], pM = trail[trail.length - 2];
  const aN = w2s(pN.x, pN.y, cam, zoom), aM = w2s(pM.x, pM.y, cam, zoom);
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 1 + 6 * s;
  ctx.beginPath();
  ctx.moveTo((aM.sx + aN.sx) * 0.5, (aM.sy + aN.sy) * 0.5);
  ctx.lineTo(aN.sx, aN.sy);
  ctx.stroke();
  ctx.restore();
}

function updateAndDrawParticles(ctx, cam, zoom, t, dt) {
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    if (t - p.born > p.life) { particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96;
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const n = Math.min(particles.length, PARTICLE_MAX);
  const s = 2 * Math.max(zoom, 1.2);
  for (let i = 0; i < n; i += 1) {
    const p = particles[i];
    const a = clamp(1 - (t - p.born) / p.life, 0, 1);
    const sp = w2s(p.x, p.y, cam, zoom);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.colour;
    ctx.fillRect(sp.sx - s * 0.5, sp.sy - s * 0.5, s, s);
  }
  ctx.restore();
}

export function drawShip(ctx, ship, cam, t) {
  shipStats.frames += 1;
  shipStats.bloom = 0;

  const zoom = cam?.zoom > 0 ? cam.zoom : 1;
  const camera = { x: cam?.x ?? 0, y: cam?.y ?? 0, zoom };
  const x = ship?.x ?? 0;
  const y = ship?.y ?? 0;
  const vx = ship?.vx ?? 0;
  const vy = ship?.vy ?? 0;
  const speed = Math.sqrt(vx * vx + vy * vy);
  const angle = ship?.angle ?? 0;
  const thrusting = !!ship?.thrusting && (ship?.fuel ?? 0) > 0;
  const invuln = ship?.invuln ?? 0;
  const hull = ship?.hull ?? CFG.HULL_MAX;
  const cargoUnits = ship?.cargo?.units ?? 0;
  const grazes = ship?.grazes ?? 0;

  // A new run respawns the ship far from the last trail point: drop the stale trail instead of
  // drawing a streak across the sector.
  if (trail.length > 0) {
    const last = trail[trail.length - 1];
    if (Math.hypot(x - last.x, y - last.y) > 300) trail.length = 0;
  }

  resetIfNeeded(ship);
  const now = t ?? 0;
  const dt = clamp(now - lastT, 0, 0.1);
  lastT = now;

  pruneTrail(now);
  if (speed > 45) pushTrail(x, y, now);

  // events: compare against previous frame
  if (cargoUnits > lastCargo) burst(x, y, -vx * 0.25, -vy * 0.25, 10, 40, now, 0.45, PALETTE.green);
  if (grazes > lastGrazes) burst(x, y, 0, 0, 12, 70, now, 0.5, PALETTE.red);
  if (lastHull >= 0 && hull < lastHull) burst(x, y, 0, 0, 6, 50, now, 0.35, PALETTE.gold);
  const grazeHappened = grazes > lastGrazes;
  lastCargo = cargoUnits;
  lastGrazes = grazes;
  lastHull = hull;

  drawTrail(ctx, camera, zoom, now);
  updateAndDrawParticles(ctx, camera, zoom, now, dt);

  const p = w2s(x, y, camera, zoom);
  const scale = Math.max(zoom, SHIP_SCALE_MIN);

  // ship body in local space
  ctx.save();
  ctx.translate(p.sx, p.sy);
  ctx.scale(scale, scale);
  ctx.rotate(angle);

  // dark core for readability
  ctx.globalAlpha = 0.85;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = PALETTE.space;
  hullPath(ctx); ctx.fill();

  // glow outline
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 2.2;
  glow(ctx, 10, PALETTE.cyan);
  hullPath(ctx); ctx.stroke();
  noGlow(ctx);

  // crisp outline
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 1.2;
  hullPath(ctx); ctx.stroke();

  // spine
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-4, 0); ctx.stroke();

  // cockpit
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = PALETTE.gold;
  ctx.beginPath(); ctx.arc(3, 0, 2.4, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.8;
  ctx.fillStyle = PALETTE.cyan;
  ctx.beginPath(); ctx.arc(3, 0, 1.1, 0, Math.PI * 2); ctx.fill();

  // wing tip accents
  ctx.globalAlpha = 0.6;
  ctx.strokeStyle = PALETTE.purple;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-10, -10); ctx.lineTo(-6, -4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-10, 10); ctx.lineTo(-6, 4); ctx.stroke();

  // thruster flame
  if (thrusting) {
    const flameLen = 14 + 5 * Math.sin(now * 37) + 3 * Math.sin(now * 61) + clamp(speed / 220, 0, 1) * 6;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = PALETTE.cyan;
    ctx.beginPath(); ctx.moveTo(-5, -3); ctx.lineTo(-5, 3); ctx.lineTo(-5 - flameLen, 0); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = PALETTE.gold;
    ctx.beginPath(); ctx.moveTo(-5, -1.6); ctx.lineTo(-5, 1.6); ctx.lineTo(-5 - flameLen * 0.62, 0); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.18;
    ctx.beginPath(); ctx.moveTo(-5, -4); ctx.lineTo(-5, 4); ctx.lineTo(-5 - flameLen * 1.15, 0); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.10; ctx.fillStyle = PALETTE.cyan;
    ctx.beginPath(); ctx.moveTo(-5, -6); ctx.lineTo(-5, 6); ctx.lineTo(-5 - flameLen * 1.45, 0); ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  // invulnerability ring
  if (invuln > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = PALETTE.cyan;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -(now * 2) * 6;
    ctx.beginPath(); ctx.arc(p.sx, p.sy, 24 * scale, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]); ctx.lineDashOffset = 0;
    ctx.restore();
  }

  // low hull arcs
  if (hull / CFG.HULL_MAX < 0.35) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5 + 0.4 * Math.sin(now * 9);
    ctx.strokeStyle = PALETTE.red;
    ctx.lineWidth = 2;
    glow(ctx, 10, PALETTE.red);
    const r = 20 * scale;
    ctx.beginPath(); ctx.arc(p.sx, p.sy, r, -0.25, 0.25); ctx.stroke();
    ctx.beginPath(); ctx.arc(p.sx, p.sy, r, Math.PI - 0.25, Math.PI + 0.25); ctx.stroke();
    noGlow(ctx);
    ctx.restore();
  }

  // graze flash ring
  if (grazeHappened) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = PALETTE.red;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.sx, p.sy, 26 * scale, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  shipStats.particles = particles.length;

  // restore baseline canvas state
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.shadowBlur = 0;
  ctx.shadowColor = PALETTE.space;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
}
