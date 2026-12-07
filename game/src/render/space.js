import { PALETTE, CFG } from '../config.js';
import { getImage } from '../assets.js';

export const artStats = { bloom: 0, frames: 0 };
const W = CFG.DESIGN.width, H = CFG.DESIGN.height, CX = W / 2, CY = H / 2;
const LOCAL = { LABEL_PX: 11, BLOOM_MAX: 1, STAR_N: 240 };

function mulberry32(seed) { let t = seed >>> 0; return () => { t += 1831565813; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
function hashStr(str) { let h = 2166136261; const s = String(str ?? ''); for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function wrap(v, size) { let out = v % size; if (out < 0) out += size; return out; }
function rotPt(x, y, cx, cy, ang) { const dx = x - cx, dy = y - cy, c = Math.cos(ang), s = Math.sin(ang); return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c }; }
function w2s(x, y, cam, zoom) { return { sx: (x - cam.x) * zoom + CX, sy: (y - cam.y) * zoom + CY }; }

const rng = mulberry32(1337);
const stars = [];
for (let i = 0; i < LOCAL.STAR_N; i += 1) {
  const roll = rng();
  stars.push({ x: rng() * 2560, y: rng() * 1600, r: 1 + rng(), b: 0.25 + rng() * 0.65, c: roll > 0.9 ? PALETTE.purple : roll > 0.7 ? PALETTE.gold : PALETTE.cyan, p: rng() * Math.PI * 2 });
}
let nebulaCanvas = null;
function getNebula() {
  if (nebulaCanvas) return nebulaCanvas;
  if (typeof document === 'undefined') return null;
  const NW = W + 160, NH = H + 160;
  const c = document.createElement('canvas'); c.width = NW; c.height = NH;
  const g = c.getContext('2d'); if (!g) return null;
  g.fillStyle = PALETTE.space; g.fillRect(0, 0, NW, NH);
  const nr = mulberry32(9001);
  for (let i = 0; i < 26; i += 1) {
    const roll = nr(); const colour = roll > 0.85 ? PALETTE.gold : roll > 0.65 ? PALETTE.cyan : PALETTE.purple;
    const cx = nr() * NW, cy = nr() * NH, base = (30 + nr() * 90) * 2.25;
    for (let k = 7; k >= 1; k -= 1) {
      g.globalAlpha = 0.012 + nr() * 0.008; g.fillStyle = colour;
      g.beginPath(); g.arc(cx, cy, base * (k / 7), 0, Math.PI * 2); g.fill();
    }
  }
  g.globalAlpha = 1; nebulaCanvas = c; return nebulaCanvas;
}

function canGlow() { return artStats.bloom < LOCAL.BLOOM_MAX; }
function glowOn(ctx, blur, colour) { if (!canGlow()) { ctx.shadowBlur = 0; ctx.shadowColor = PALETTE.space; return false; } artStats.bloom += 1; ctx.shadowBlur = blur; ctx.shadowColor = colour; return true; }
function glowOff(ctx) { ctx.shadowBlur = 0; ctx.shadowColor = PALETTE.space; }

// Fake bloom: three passes of the same shape, each wider and fainter, composited with 'lighter'.
// A real shadowBlur costs ~1.3 ms per call in software rendering, so only the star keeps one.
function haloStroke(ctx, colour, px, alpha, draw) {
  const layers = [[3.4, 0.07], [2.1, 0.16], [1.0, alpha]];
  for (let i = 0; i < 3; i += 1) {
    ctx.globalAlpha = layers[i][1]; ctx.strokeStyle = colour; ctx.lineWidth = px * layers[i][0]; draw(); ctx.stroke();
  }
}
function haloFill(ctx, colour, alpha, draw) {
  const layers = [[1.55, 0.10], [1.28, 0.18], [1.0, alpha]];
  for (let i = 0; i < 3; i += 1) {
    ctx.globalAlpha = layers[i][1]; ctx.fillStyle = colour; draw(layers[i][0]); ctx.fill();
  }
}

function drawBackdrop(ctx, cam, t) {
  const ox = -((cam.x * 0.02) % 160) - 80, oy = -((cam.y * 0.02) % 160) - 80;
  const neb = getImage('nebula_bg');
  if (neb) {
    ctx.save(); ctx.globalAlpha = 0.3; ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(neb, ox, oy, W + 160, H + 160);
    ctx.restore();
  } else {
    const n = getNebula();
    if (n) { ctx.save(); ctx.globalAlpha = 0.55; ctx.drawImage(n, ox, oy); ctx.restore(); }
  }
  for (let i = 0; i < stars.length; i += 1) {
    const s = stars[i], sx = wrap(s.x - cam.x * 0.12, 2560) - 300, sy = wrap(s.y - cam.y * 0.12, 1600) - 200;
    if (sx < -4 || sx > W + 4 || sy < -4 || sy > H + 4) continue;
    ctx.globalAlpha = s.b * (0.72 + 0.28 * Math.sin(t * 1.7 + s.p)); ctx.fillStyle = s.c; ctx.fillRect(sx, sy, s.r, s.r);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

function bodyAngle(body) { const o = body?.orbit; if (!o) return 0; const rot = typeof o.inclination === 'number' ? o.inclination : 0; const p = rotPt(body.x, body.y, o.cx, o.cy, -rot); return Math.atan2(p.y - o.cy, p.x - o.cx); }

function drawGravityWells(ctx, bodies, zoom, t) {
  for (let i = 0; i < bodies.length; i += 1) {
    const b = bodies[i]; if (!b || !b.revealed) continue;
    const radius = b.kind === 'star' ? CFG.WELL_STAR : CFG.WELL_PLANET;
    ctx.globalAlpha = 0.05; ctx.fillStyle = PALETTE.purple; ctx.beginPath(); ctx.arc(b.x, b.y, radius, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.1; ctx.strokeStyle = PALETTE.purple; ctx.lineWidth = 1 / zoom; ctx.setLineDash([]); ctx.beginPath(); ctx.arc(b.x, b.y, radius, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([18 / zoom, 26 / zoom]); ctx.lineDashOffset = -t * 4; ctx.beginPath(); ctx.arc(b.x, b.y, radius, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.globalAlpha = 1;
}

function drawOrbits(ctx, bodies, zoom) {
  for (let i = 0; i < bodies.length; i += 1) {
    const b = bodies[i]; if (!b || !b.revealed || !b.orbit) continue;
    const o = b.orbit, a = o.a, e = o.e ?? 0, bb = a * Math.sqrt(Math.max(0, 1 - e * e)), rot = typeof o.inclination === 'number' ? o.inclination : 0;
    const pts = [];
    for (let j = 0; j < 64; j += 1) { const u = (j / 64) * Math.PI * 2; let px = o.cx + a * Math.cos(u), py = o.cy + bb * Math.sin(u); if (rot) { const rp = rotPt(px, py, o.cx, o.cy, rot); px = rp.x; py = rp.y; } pts.push({ x: px, y: py, u }); }
    ctx.strokeStyle = PALETTE.purple; ctx.lineWidth = 1 / zoom; ctx.globalAlpha = 0.16; ctx.setLineDash([]); ctx.beginPath();
    for (let j = 0; j < pts.length; j += 1) { const p = pts[j]; if (j === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); } ctx.closePath(); ctx.stroke();
    const ang = bodyAngle(b), span = 0.35; ctx.globalAlpha = 0.42; ctx.beginPath(); let started = false;
    for (let j = 0; j <= 64; j += 1) {
      const u = (j / 64) * Math.PI * 2; let du = u - ang; while (du > Math.PI) du -= Math.PI * 2; while (du < -Math.PI) du += Math.PI * 2;
      if (Math.abs(du) > span) { started = false; continue; }
      let px = o.cx + a * Math.cos(u), py = o.cy + bb * Math.sin(u); if (rot) { const rp = rotPt(px, py, o.cx, o.cy, rot); px = rp.x; py = rp.y; }
      if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawBodyIcon(ctx, body, zoom) {
  const size = 6 / zoom, x = body.x, y = body.y - body.r - 18 / zoom;
  ctx.save(); ctx.globalAlpha = 0.6; ctx.strokeStyle = PALETTE.cyan; ctx.fillStyle = PALETTE.cyan; ctx.lineWidth = 1 / zoom; ctx.beginPath();
  if (body.kind === 'star') { ctx.moveTo(x - size, y); ctx.lineTo(x + size, y); ctx.moveTo(x, y - size); ctx.lineTo(x, y + size); ctx.moveTo(x - size * 0.7, y - size * 0.7); ctx.lineTo(x + size * 0.7, y + size * 0.7); ctx.moveTo(x + size * 0.7, y - size * 0.7); ctx.lineTo(x - size * 0.7, y + size * 0.7); ctx.stroke(); }
  else if (body.kind === 'planet') { ctx.arc(x, y, size * 0.7, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.ellipse(x, y, size * 1.2, size * 0.45, 0, 0, Math.PI * 2); ctx.stroke(); }
  else if (body.kind === 'comet') { ctx.moveTo(x - size, y - size * 0.6); ctx.lineTo(x + size, y); ctx.lineTo(x - size, y + size * 0.6); ctx.stroke(); }
  else { for (let i = -1; i <= 1; i += 1) ctx.fillRect(x + i * size * 0.8 - 0.8 / zoom, y - 0.8 / zoom, 1.6 / zoom, 1.6 / zoom); }
  ctx.restore();
}

function drawStar(ctx, body, zoom) {
  const r = Math.max(body.r || 0, CFG.STAR_RADIUS);
  ctx.save(); ctx.globalAlpha = 0.9; ctx.fillStyle = PALETTE.gold; ctx.beginPath(); ctx.arc(body.x, body.y, r, 0, Math.PI * 2); ctx.fill();
  const rings = [[r * 0.78, 0.45], [r * 0.92, 0.28], [r * 1.0, 0.16]];
  for (let i = 0; i < rings.length; i += 1) { ctx.globalAlpha = rings[i][1]; ctx.strokeStyle = PALETTE.gold; ctx.lineWidth = 1.5 / zoom; ctx.beginPath(); ctx.arc(body.x, body.y, rings[i][0], 0, Math.PI * 2); ctx.stroke(); }
  ctx.globalAlpha = 0.22; ctx.strokeStyle = PALETTE.gold; ctx.lineWidth = 1.2 / zoom;
  for (let i = 0; i < 8; i += 1) { const a = (i / 8) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(body.x + Math.cos(a) * r * 1.06, body.y + Math.sin(a) * r * 1.06); ctx.lineTo(body.x + Math.cos(a) * r * 1.16, body.y + Math.sin(a) * r * 1.16); ctx.stroke(); }
  ctx.globalAlpha = 0.9; ctx.globalCompositeOperation = 'lighter'; glowOn(ctx, 18, PALETTE.gold); ctx.fillStyle = PALETTE.gold; ctx.beginPath(); ctx.arc(body.x, body.y, r * 0.98, 0, Math.PI * 2); ctx.fill(); glowOff(ctx); ctx.globalCompositeOperation = 'source-over';
  if (body.surveyed) { ctx.globalAlpha = 0.8; ctx.strokeStyle = PALETTE.cyan; ctx.lineWidth = 1.2 / zoom; ctx.beginPath(); ctx.arc(body.x, body.y, r * 1.2, -0.5, 0.8); ctx.stroke(); }
  ctx.restore();
}

function drawPlanet(ctx, body, zoom) {
  const r = body.r || 30;
  ctx.save(); ctx.globalAlpha = 0.82; ctx.fillStyle = PALETTE.purple; ctx.beginPath(); ctx.arc(body.x, body.y, r, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.arc(body.x, body.y, r, 0, Math.PI * 2); ctx.clip(); ctx.globalAlpha = 0.55; ctx.fillStyle = PALETTE.space; ctx.beginPath(); ctx.arc(body.x - r * 0.45, body.y - r * 0.4, r * 1.05, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  ctx.globalAlpha = 0.9; ctx.strokeStyle = PALETTE.purple; ctx.lineWidth = 1.5 / zoom; ctx.beginPath(); ctx.arc(body.x, body.y, r, 0, Math.PI * 2); ctx.stroke();
  const arcs = [[-0.2, 1.0, body.rich ? PALETTE.gold : PALETTE.purple], [1.25, 2.45, PALETTE.purple], [2.7, 3.9, PALETTE.purple]];
  for (let i = 0; i < arcs.length; i += 1) { const a = arcs[i]; ctx.save(); ctx.translate(body.x, body.y); ctx.rotate(0.35); ctx.scale(1, 0.38); ctx.globalAlpha = 0.45; ctx.strokeStyle = a[2]; ctx.lineWidth = 1.5 / zoom; ctx.beginPath(); ctx.arc(0, 0, r * 1.65, a[0], a[1]); ctx.stroke(); ctx.restore(); }
  if (body.revealed && body.surveyed) {
    ctx.globalCompositeOperation = 'lighter';
    haloFill(ctx, PALETTE.purple, 0.12, (k) => { ctx.beginPath(); ctx.arc(body.x, body.y, r * k, 0, Math.PI * 2); });
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.8; ctx.strokeStyle = PALETTE.cyan; ctx.lineWidth = 1.2 / zoom;
    ctx.beginPath(); ctx.arc(body.x, body.y, r * 1.2, -0.5, 0.8); ctx.stroke();
  }
  ctx.restore();
}

function drawBelt(ctx, body, zoom) {
  const r = body.r || 60; ctx.save(); ctx.globalAlpha = 0.3; ctx.strokeStyle = PALETTE.purple; ctx.lineWidth = 1 / zoom; ctx.setLineDash([6 / zoom, 8 / zoom]); ctx.beginPath(); ctx.arc(body.x, body.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  const rr = mulberry32(hashStr(body.id || body.name || 'belt'));
  for (let i = 0; i < 7; i += 1) { const a = rr() * Math.PI * 2, d = rr() * r * 0.85, px = body.x + Math.cos(a) * d, py = body.y + Math.sin(a) * d, s = 4 / zoom; ctx.globalAlpha = 0.55; ctx.fillStyle = PALETTE.green; ctx.beginPath(); ctx.moveTo(px, py - s); ctx.lineTo(px + s * 0.8, py + s * 0.7); ctx.lineTo(px - s * 0.8, py + s * 0.7); ctx.closePath(); ctx.fill(); }
  ctx.restore();
}

function drawComet(ctx, body, zoom) {
  const r = body.r || 18, o = body.orbit; let tx = 1, ty = 0; if (o) { const ang = Math.atan2(body.y - o.cy, body.x - o.cx) + Math.PI / 2; tx = Math.cos(ang); ty = Math.sin(ang); }
  ctx.save(); ctx.globalAlpha = 0.28; ctx.strokeStyle = PALETTE.green; ctx.lineWidth = 2 / zoom;
  for (let i = 0; i < 3; i += 1) { const off = (i - 1) * 0.18, len = r * (4 - i * 0.6); ctx.beginPath(); ctx.moveTo(body.x - tx * r * 0.3, body.y - ty * r * 0.3); ctx.lineTo(body.x - tx * len + (-ty) * off * r, body.y - ty * len + tx * off * r); ctx.stroke(); }
  ctx.globalCompositeOperation = 'lighter';
  haloFill(ctx, PALETTE.green, 0.16, (k) => { ctx.beginPath(); ctx.arc(body.x, body.y, r * 0.45 * k, 0, Math.PI * 2); });
  ctx.globalAlpha = 0.95; ctx.fillStyle = PALETTE.green; ctx.beginPath(); ctx.arc(body.x, body.y, r * 0.45, 0, Math.PI * 2); ctx.fill();
  ctx.globalCompositeOperation = 'source-over'; ctx.restore();
}

function drawBody(ctx, body, zoom) {
  if (!body) return;
  if (!body.revealed) { ctx.save(); ctx.globalAlpha = 0.16; ctx.strokeStyle = PALETTE.purple; ctx.lineWidth = 1 / zoom; ctx.setLineDash([4 / zoom, 7 / zoom]); ctx.beginPath(); ctx.arc(body.x, body.y, body.r || 20, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.restore(); return; }
  if (body.kind === 'star') drawStar(ctx, body, zoom); else if (body.kind === 'planet') drawPlanet(ctx, body, zoom); else if (body.kind === 'belt') drawBelt(ctx, body, zoom); else if (body.kind === 'comet') drawComet(ctx, body, zoom); else drawPlanet(ctx, body, zoom);
  drawBodyIcon(ctx, body, zoom);
}

function drawContracts(ctx, contracts, bodies, zoom, t) {
  for (let i = 0; i < contracts.length; i += 1) {
    const c = contracts[i]; if (!c || c.done) continue;
    let body = null; for (let j = 0; j < bodies.length; j += 1) { if (bodies[j] && bodies[j].id === c.bodyId) { body = bodies[j]; break; } }
    if (!body || !body.revealed) continue;
    const x = body.x + (body.r || 20) + 16 / zoom, y = body.y; ctx.save(); ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t * 3); ctx.strokeStyle = PALETTE.gold; ctx.lineWidth = 2 / zoom; ctx.beginPath(); ctx.moveTo(x - 4 / zoom, y - 6 / zoom); ctx.lineTo(x + 4 / zoom, y); ctx.lineTo(x - 4 / zoom, y + 6 / zoom); ctx.stroke(); ctx.restore();
  }
}

function drawHotspots(ctx, hotspots, bodyMap, zoom, t) {
  for (let i = 0; i < hotspots.length; i += 1) {
    const h = hotspots[i]; if (!h) continue;
    const parent = bodyMap.get(h.bodyId); if (!parent || !parent.revealed) continue;
    const cd = Number(h.cooldown) > 0 ? Number(h.cooldown) : 0, active = cd <= 0, r = h.r || CFG.MINE_RADIUS;
    ctx.save(); ctx.globalAlpha = active ? 1 : 0.3; ctx.strokeStyle = PALETTE.green; ctx.lineWidth = 2 / zoom;
    const rot = t * (h.rich ? 1.6 : 1.1);
    if (active) {
      ctx.globalCompositeOperation = 'lighter';
      haloStroke(ctx, PALETTE.green, 2 / zoom, 0.8, () => { ctx.beginPath(); ctx.arc(h.x, h.y, r, rot - Math.PI / 2, rot + Math.PI * 1.5); });
      ctx.globalCompositeOperation = 'source-over';
    }
    for (let k = 0; k < 2; k += 1) { const a0 = rot + k * Math.PI; ctx.globalAlpha = active ? 0.85 : 0.25; ctx.beginPath(); ctx.arc(h.x, h.y, r, a0, a0 + 2.1); ctx.stroke(); }
    ctx.globalAlpha = active ? 0.7 : 0.2; ctx.lineWidth = 1 / zoom;
    for (let k = 0; k < 4; k += 1) { const a = -rot * 1.2 + (k / 4) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(h.x + Math.cos(a) * r * 0.72, h.y + Math.sin(a) * r * 0.72); ctx.lineTo(h.x + Math.cos(a) * r * 0.58, h.y + Math.sin(a) * r * 0.58); ctx.stroke(); }
    ctx.globalAlpha = active ? 0.95 : 0.28; ctx.fillStyle = PALETTE.green; const d = 5; ctx.beginPath(); ctx.moveTo(h.x, h.y - d); ctx.lineTo(h.x + d, h.y); ctx.lineTo(h.x, h.y + d); ctx.lineTo(h.x - d, h.y); ctx.closePath(); ctx.fill();
    if (h.rich) { ctx.globalAlpha = active ? 1 : 0.3; ctx.fillStyle = PALETTE.gold; ctx.beginPath(); ctx.arc(h.x, h.y, 1.8, 0, Math.PI * 2); ctx.fill(); }
    if (!active) { const frac = clamp(cd / CFG.HOTSPOT_COOLDOWN, 0, 1); ctx.globalAlpha = 0.45; ctx.strokeStyle = PALETTE.green; ctx.lineWidth = 1.2 / zoom; ctx.beginPath(); ctx.arc(h.x, h.y, r * 0.45, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke(); }
    ctx.restore();
  }
}

function drawGate(ctx, gate, zoom, t) {
  if (!gate) return;
  const x = gate.x || 0, y = gate.y || 0, r = Math.min(Math.max(gate.r || 34, 34), 44);
  ctx.save();
  ctx.globalAlpha = 0.1; ctx.strokeStyle = PALETTE.cyan; ctx.lineWidth = 1 / zoom; ctx.setLineDash([6 / zoom, 8 / zoom]); ctx.beginPath(); ctx.arc(x, y, CFG.SETTLE_RANGE, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 0.05; ctx.beginPath(); ctx.arc(x, y, CFG.GATE_RANGE, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.globalCompositeOperation = 'lighter';
  haloStroke(ctx, PALETTE.cyan, 2 / zoom, 0.95, () => {
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) { const a = (i / 6) * Math.PI * 2 - Math.PI / 2, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
    ctx.closePath();
  });
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.95; ctx.strokeStyle = PALETTE.cyan; ctx.lineWidth = 2 / zoom;
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) { const a = (i / 6) * Math.PI * 2 - Math.PI / 2, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
  ctx.closePath(); ctx.stroke();
  ctx.globalAlpha = 0.35; ctx.lineWidth = 1.2 / zoom; ctx.beginPath(); for (let i = 0; i < 6; i += 1) { const a = (i / 6) * Math.PI * 2 - Math.PI / 2, px = x + Math.cos(a) * r * 0.62, py = y + Math.sin(a) * r * 0.62; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); } ctx.closePath(); ctx.stroke();
  ctx.globalAlpha = 0.7; ctx.lineWidth = 1.5 / zoom; for (let i = 0; i < 3; i += 1) { const a = t * 0.7 + (i / 3) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r * 1.15, y + Math.sin(a) * r * 1.15); ctx.lineTo(x + Math.cos(a) * r * 1.35, y + Math.sin(a) * r * 1.35); ctx.stroke(); }
  ctx.globalAlpha = 0.8; ctx.lineWidth = 1 / zoom; ctx.beginPath(); ctx.moveTo(x - 8, y); ctx.lineTo(x + 8, y); ctx.moveTo(x, y - 8); ctx.lineTo(x, y + 8); ctx.stroke();
  ctx.globalAlpha = 0.9; ctx.fillStyle = PALETTE.cyan; for (let i = 0; i < 6; i += 1) { const a = (i / 6) * Math.PI * 2 - Math.PI / 2; ctx.fillRect(x + Math.cos(a) * r - 1.5 / zoom, y + Math.sin(a) * r - 1.5 / zoom, 3 / zoom, 3 / zoom); }
  ctx.restore();
}

function drawStorm(ctx, storm, zoom, t) {
  if (!storm) return;
  const x = storm.x || 0, y = storm.y || 0, r = storm.r || 120;
  ctx.save(); ctx.globalAlpha = 0.1; ctx.fillStyle = PALETTE.red; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i += 1) {
    const a0 = t * (0.7 + i * 0.25) + (i / 3) * Math.PI * 2;
    haloStroke(ctx, PALETTE.red, 2 / zoom, 0.4, () => { ctx.beginPath(); ctx.arc(x, y, r * 0.95, a0, a0 + 1.9); });
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.25; ctx.strokeStyle = PALETTE.red; ctx.lineWidth = 1.2 / zoom; for (let i = 0; i < 12; i += 1) { const a = (i / 12) * Math.PI * 2 + t * 0.4; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8); ctx.lineTo(x + Math.cos(a) * r * (0.86 + (i % 2) * 0.05), y + Math.sin(a) * r * (0.86 + (i % 2) * 0.05)); ctx.stroke(); }
  ctx.restore();
}

function drawFlare(ctx, flare, star, zoom, t) {
  if (!flare || !star) return;
  const state = flare.state || 'idle'; if (state === 'idle') return;
  if (state === 'warn') { ctx.save(); ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 10); ctx.strokeStyle = PALETTE.gold; ctx.lineWidth = 2 / zoom; ctx.setLineDash([10 / zoom, 10 / zoom]); ctx.beginPath(); ctx.arc(star.x, star.y, CFG.FLARE_RADIUS_END, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.restore(); return; }
  if (state === 'burn') {
    const radius = clamp(typeof flare.radius === 'number' ? flare.radius : CFG.FLARE_RADIUS_START, CFG.FLARE_RADIUS_START, CFG.FLARE_RADIUS_END * 2);
    const mid = (CFG.FLARE_RADIUS_START + radius) / 2, width = Math.max(2, radius - CFG.FLARE_RADIUS_START);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = PALETTE.gold;
    for (let i = 0; i < 3; i += 1) {
      ctx.globalAlpha = [0.22, 0.12, 0.06][i]; ctx.lineWidth = width * (1 + i * 0.35);
      ctx.beginPath(); ctx.arc(star.x, star.y, mid, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.6; ctx.strokeStyle = PALETTE.red; ctx.lineWidth = 2 / zoom; ctx.beginPath(); ctx.arc(star.x, star.y, radius, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }
}

function drawScan(ctx, scan, gate, zoom) {
  if (!scan || !scan.active || !(scan.radius > 0)) return;
  const cx = typeof scan.x === 'number' ? scan.x : gate?.x ?? 0, cy = typeof scan.y === 'number' ? scan.y : gate?.y ?? 0, r = scan.radius;
  const alpha = clamp(0.85 * (1 - r / CFG.SCAN_RADIUS), 0, 0.85);
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  haloStroke(ctx, PALETTE.cyan, 3 / zoom, alpha, () => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); });
  ctx.globalAlpha = alpha; ctx.strokeStyle = PALETTE.cyan; ctx.lineWidth = 3 / zoom;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = alpha * 0.35; ctx.strokeStyle = PALETTE.cyan; ctx.lineWidth = 2 / zoom; ctx.beginPath(); ctx.arc(cx, cy, r * 0.94, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
}

function drawLabels(ctx, world, cam, zoom) {
  const bodies = world?.bodies ?? [], gate = world?.gate;
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i < bodies.length; i += 1) {
    const b = bodies[i]; if (!b || !b.revealed) continue;
    const p = w2s(b.x, b.y, cam, zoom); if (p.sx < -80 || p.sx > W + 80 || p.sy < -80 || p.sy > H + 80) continue;
    const rOnScreen = (b.r || 20) * zoom, labelY = p.sy + rOnScreen + 12;
    ctx.globalAlpha = 0.25; ctx.strokeStyle = PALETTE.cyan; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.sx, p.sy + rOnScreen + 2); ctx.lineTo(p.sx, labelY - 5); ctx.stroke();
    ctx.globalAlpha = 0.72; ctx.fillStyle = PALETTE.cyan; ctx.font = `600 ${LOCAL.LABEL_PX}px ui-monospace, "Roboto Mono", monospace`; ctx.fillText(String(b.name || '').toUpperCase(), p.sx, labelY);
    if (b.surveyed && b.resource) { ctx.globalAlpha = 0.5; ctx.fillStyle = PALETTE.green; ctx.font = '600 9px ui-monospace, "Roboto Mono", monospace'; ctx.fillText(String(b.resource).slice(0, 14), p.sx, labelY + 11); }
  }
  if (gate) { const gp = w2s(gate.x || 0, gate.y || 0, cam, zoom); ctx.globalAlpha = 0.8; ctx.fillStyle = PALETTE.gold; ctx.font = `600 ${LOCAL.LABEL_PX}px ui-monospace, "Roboto Mono", monospace`; ctx.fillText('KEPLER GATE', gp.sx, gp.sy - Math.max(gate.r || 0, 34) * zoom - 16); }
  ctx.globalAlpha = 1; ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic'; ctx.restore();
}

export function drawSpace(ctx, world, cam, t) {
  artStats.frames += 1; artStats.bloom = 0;
  const zoom = cam?.zoom > 0 ? cam.zoom : 1;
  const camera = { x: cam?.x ?? 0, y: cam?.y ?? 0, zoom };
  const bodies = world?.bodies ?? [];
  const hotspots = world?.hotspots ?? [];
  const contracts = world?.contracts ?? [];
  const scan = world?.scan, flare = world?.flare, storm = world?.storm, gate = world?.gate;

  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.shadowBlur = 0; ctx.shadowColor = PALETTE.space; ctx.fillStyle = PALETTE.space; ctx.fillRect(0, 0, W, H);
  drawBackdrop(ctx, camera, t || 0);
  ctx.save(); ctx.translate(CX - camera.x * zoom, CY - camera.y * zoom); ctx.scale(zoom, zoom);
  drawGravityWells(ctx, bodies, zoom, t || 0);
  drawOrbits(ctx, bodies, zoom);

  const bodyMap = new Map();
  for (let i = 0; i < bodies.length; i += 1) { const b = bodies[i]; if (b && b.id) bodyMap.set(b.id, b); }
  for (let i = 0; i < bodies.length; i += 1) drawBody(ctx, bodies[i], zoom);
  drawContracts(ctx, contracts, bodies, zoom, t || 0);
  drawHotspots(ctx, hotspots, bodyMap, zoom, t || 0);
  drawGate(ctx, gate, zoom, t || 0);
  drawStorm(ctx, storm, zoom, t || 0);

  let star = null; for (let i = 0; i < bodies.length; i += 1) { if (bodies[i] && bodies[i].kind === 'star') { star = bodies[i]; break; } }
  drawFlare(ctx, flare, star, zoom, t || 0);
  drawScan(ctx, scan, gate, zoom);
  ctx.restore();
  drawLabels(ctx, world, camera, zoom);
  ctx.restore();
}
