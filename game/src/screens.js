import { BALANCE } from './config.js';
import { scoreBreakdown } from './world.js';
import { HANGAR_MODULES } from './hangar.js';

// Full-stage overlay screens for DRIFT SURVEY. The renderer paints the live sector first, then the
// current screen draws its typography, rules and ledger over it on the fixed 1280x800 stage.

const MONO = 'ui-monospace, "SFMono-Regular", "Cascadia Mono", "Roboto Mono", Menlo, Consolas, "Liberation Mono", monospace';
const DISPLAY = '"Arial Narrow", "Roboto Condensed", "Liberation Sans Narrow", "DejaVu Sans Condensed", "Helvetica Neue", Arial, sans-serif';
const ACCENT = '#5fe3ff';
const AMBER = '#ffb347';
const DANGER = '#ff5a6e';
const TEXT = '#cfe9f5';
const MUTED = 'rgba(207, 233, 245, .56)';
const LINE = 'rgba(95, 227, 255, .25)';
const MINT = '#52e5a0';
const { SURVEY_BONUS, TIME_PENALTY_PER_MIN } = BALANCE;
const KIND_COLOUR = {
  ice: '#9fdcf0',
  rock: '#c0b1a0',
  gas: '#ffd39a',
  desert: '#ffb066',
  ocean: '#64c8f0',
  hostile: '#ff5a6e',
  station: '#9fdcf0',
};

const KIND_LABEL = {
  rock: 'rock world',
  ice: 'ice world',
  gas: 'gas giant',
  desert: 'desert world',
  ocean: 'ocean world',
  hostile: 'hostile world',
  station: 'station',
};

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatClock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function kindLabel(kind) {
  const key = String(kind || '').toLowerCase();
  if (KIND_LABEL[key] !== undefined) return KIND_LABEL[key];
  if (key.endsWith(' world') || key === 'gas giant' || key === 'station') return key;
  return key === '' ? 'unknown body' : `${key} world`;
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

function measureSpaced(ctx, text, spacing) {
  let width = 0;
  for (let index = 0; index < text.length; index += 1) {
    width += ctx.measureText(text[index]).width;
    if (index < text.length - 1) width += spacing;
  }
  return width;
}

function fillSpaced(ctx, text, x, y, spacing, align, mode) {
  const width = measureSpaced(ctx, text, spacing);
  let cursor = x;
  if (align === 'center') cursor = x - width / 2;
  else if (align === 'right') cursor = x - width;

  const previousAlign = ctx.textAlign;
  const previousBaseline = ctx.textBaseline;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (mode === 'stroke' || mode === 'both') ctx.strokeText(character, cursor, y);
    if (mode !== 'stroke') ctx.fillText(character, cursor, y);
    cursor += ctx.measureText(character).width + spacing;
  }
  ctx.textAlign = previousAlign;
  ctx.textBaseline = previousBaseline;
  return width;
}

function drawRule(ctx, x, y, width, alpha) {
  const gradient = ctx.createLinearGradient(x - width / 2, 0, x + width / 2, 0);
  gradient.addColorStop(0, 'rgba(95,227,255,0)');
  gradient.addColorStop(0.5, `rgba(95,227,255,${alpha})`);
  gradient.addColorStop(1, 'rgba(95,227,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(x - width / 2, y, width, 1);
}

function drawFrame(ctx, x, y, width, height) {
  const gradient = ctx.createLinearGradient(x, y, x, y + height);
  gradient.addColorStop(0, 'rgba(10,17,31,0.90)');
  gradient.addColorStop(1, 'rgba(6,9,18,0.82)');

  roundRect(ctx, x, y, width, height, 5);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  ctx.strokeStyle = 'rgba(95,227,255,0.70)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - 1, y + 20);
  ctx.lineTo(x - 1, y - 1);
  ctx.lineTo(x + 20, y - 1);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(95,227,255,0.30)';
  ctx.beginPath();
  ctx.moveTo(x + width + 1, y + height - 20);
  ctx.lineTo(x + width + 1, y + height + 1);
  ctx.lineTo(x + width - 20, y + height + 1);
  ctx.stroke();
  ctx.restore();
}

function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 1 && ctx.measureText(`${result}…`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result}…`;
}

function rankFor(total) {
  if (total >= 3000) return 'PATHFINDER';
  if (total >= 2000) return 'CARTOGRAPHER';
  if (total >= 1200) return 'PROSPECTOR';
  return 'SURVEYOR';
}

export function drawPause(ctx, w, h) {
  const cx = w / 2;

  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 0, w, h);

  ctx.font = `600 11px ${MONO}`;
  ctx.fillStyle = 'rgba(95,227,255,0.64)';
  fillSpaced(ctx, 'MISSION SUSPENDED', cx, h * 0.395, 4.0, 'center');

  ctx.font = `800 66px ${DISPLAY}`;
  const gradient = ctx.createLinearGradient(0, h * 0.42, 0, h * 0.51);
  gradient.addColorStop(0, '#f4feff');
  gradient.addColorStop(1, '#8fdcf2');
  ctx.save();
  ctx.shadowColor = 'rgba(95,227,255,0.28)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = gradient;
  fillSpaced(ctx, 'PAUSED', cx, h * 0.482, 8.2, 'center');
  ctx.restore();

  drawRule(ctx, cx, h * 0.512, 360, 0.45);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 13px ${MONO}`;
  ctx.fillStyle = MUTED;
  fillSpaced(ctx, 'ESC OR P TO RESUME', cx, h * 0.568, 2.8, 'center');

  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = 'rgba(207,233,245,0.34)';
  ctx.fillText('THE SECTOR IS HOLDING ITS BREATH', cx, h * 0.606);
  ctx.restore();
}


function rankLetterFor(total) {
  const rank = rankFor(total);
  if (rank === 'PATHFINDER') return 'S';
  if (rank === 'CARTOGRAPHER') return 'A';
  if (rank === 'PROSPECTOR') return 'B';
  return 'C';
}

function clampReport(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function drawReportGrid(ctx, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = 'rgba(127,227,255,0.07)';
  ctx.lineWidth = 1;
  for (let gx = x; gx <= x + w; gx += 40) {
    const xx = Math.round(gx) + 0.5;
    ctx.beginPath();
    ctx.moveTo(xx, y);
    ctx.lineTo(xx, y + h);
    ctx.stroke();
  }
  for (let gy = y; gy <= y + h; gy += 40) {
    const yy = Math.round(gy) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, yy);
    ctx.lineTo(x + w, yy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMeterRow(ctx, x, y, w, label, valueText, ratio, fill, iconKind) {
  const box = 24;
  const barY = y + 34;
  const barH = 6;
  const segs = 20;
  const segW = (w - (segs - 1) * 2) / segs;
  const r = clampReport(ratio, 0, 1);

  ctx.save();
  ctx.translate(x + box / 2, y + 13);
  ctx.strokeStyle = 'rgba(232,246,255,0.72)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (iconKind === 'fuel') {
    ctx.moveTo(0, -8);
    ctx.lineTo(5, -1);
    ctx.quadraticCurveTo(6, 3, 0, 8);
    ctx.quadraticCurveTo(-6, 3, -5, -1);
    ctx.closePath();
  } else if (iconKind === 'hull') {
    ctx.moveTo(0, -8);
    ctx.lineTo(7, -4);
    ctx.lineTo(7, 2);
    ctx.lineTo(0, 8);
    ctx.lineTo(-7, 2);
    ctx.lineTo(-7, -4);
    ctx.closePath();
  } else if (iconKind === 'sites') {
    ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
    ctx.moveTo(0, -8); ctx.lineTo(0, -5.5);
    ctx.moveTo(0, 8); ctx.lineTo(0, 5.5);
    ctx.moveTo(-8, 0); ctx.lineTo(-5.5, 0);
    ctx.moveTo(8, 0); ctx.lineTo(5.5, 0);
  } else {
    ctx.moveTo(0, -8);
    ctx.lineTo(2.2, -2.4);
    ctx.lineTo(8, -2.0);
    ctx.lineTo(3.4, 1.8);
    ctx.lineTo(5.0, 7.5);
    ctx.lineTo(0, 4.2);
    ctx.lineTo(-5.0, 7.5);
    ctx.lineTo(-3.4, 1.8);
    ctx.lineTo(-8, -2.0);
    ctx.lineTo(-2.2, -2.4);
    ctx.closePath();
  }
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = 'rgba(232,246,255,0.56)';
  fillSpaced(ctx, label, x + 34, y + 15, 1.8, 'left');

  ctx.textAlign = 'right';
  ctx.font = `500 13px ${MONO}`;
  ctx.fillStyle = '#E8F6FF';
  ctx.fillText(valueText, x + w, y + 16);

  for (let i = 0; i < segs; i += 1) {
    const sx = x + i * (segW + 2);
    const on = (i + 1) / segs <= r + 0.001;
    ctx.fillStyle = on ? fill : 'rgba(127,227,255,0.10)';
    ctx.fillRect(sx, barY, segW, barH);
  }
}

export function drawReport(ctx, w, h, world) {
  const safeWorld = world && typeof world === 'object' ? world : {};
  const discoveries = Array.isArray(safeWorld.discoveries) ? safeWorld.discoveries : [];
  const sector = safeWorld.sector && typeof safeWorld.sector === 'object' ? safeWorld.sector : { width: 3600, height: 2600, home: { x: 320, y: 1300 }, name: 'VELA REACH' };
  const ship = safeWorld.ship && typeof safeWorld.ship === 'object' ? safeWorld.ship : { fuel: 0, fuelMax: 100, hull: 0, hullMax: 100 };
  const total = discoveries.reduce((sum, item) => sum + (Number(item.value) || 0), 0);
  const score = scoreBreakdown(safeWorld);
  const fuelMax = Number(ship.fuelMax) || 100;
  const hullMax = Number(ship.hullMax) || 100;
  // The ledger counts every unit the ship ever burned, so a refill mid-run cannot rewrite history.
  const fuelBurned = Math.max(0, Number(ship.fuelBurned) || 0);
  const hullKept = clampReport(Number(ship.hull) || 0, 0, hullMax);
  const sitesLogged = discoveries.length;
  const rating = rankLetterFor(score.total);
  const sectorName = typeof sector.name === 'string' && sector.name ? sector.name : 'VELA REACH';
  const missionId = safeWorld.seed != null ? `M-${String(safeWorld.seed % 1000).padStart(3, '0')}` : 'M-011';
  // The debrief clock is the mission clock the HUD showed: tutored minutes are never charged, so
  // the receipt and the time penalty in the settlement both read t - tutTime.
  const clock = formatClock(Math.max(0, (Number(safeWorld.t) || 0) - (Number(safeWorld.tutTime) || 0)));

  const inset = 24;
  const inner = 32;
  const leftX = 56;
  const leftW = 704;
  const rightX = 784;
  const rightW = 440;
  const panelTop = 100;
  const panelBottom = 740;
  const panelH = panelBottom - panelTop;

  ctx.save();
  ctx.fillStyle = '#040A12';
  ctx.fillRect(0, 0, w, h);

  // Edge vignette
  const vgTop = ctx.createLinearGradient(0, 0, 0, 180);
  vgTop.addColorStop(0, 'rgba(0,0,0,0.55)');
  vgTop.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = vgTop;
  ctx.fillRect(0, 0, w, 180);
  const vgBot = ctx.createLinearGradient(0, h - 180, 0, h);
  vgBot.addColorStop(0, 'rgba(0,0,0,0)');
  vgBot.addColorStop(1, 'rgba(0,0,0,0.60)');
  ctx.fillStyle = vgBot;
  ctx.fillRect(0, h - 180, w, 180);
  const vgL = ctx.createLinearGradient(0, 0, 220, 0);
  vgL.addColorStop(0, 'rgba(0,0,0,0.50)');
  vgL.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = vgL;
  ctx.fillRect(0, 0, 220, h);
  const vgR = ctx.createLinearGradient(w - 220, 0, w, 0);
  vgR.addColorStop(0, 'rgba(0,0,0,0)');
  vgR.addColorStop(1, 'rgba(0,0,0,0.50)');
  ctx.fillStyle = vgR;
  ctx.fillRect(w - 220, 0, 220, h);

  // Bezel
  ctx.save();
  roundRect(ctx, inset, inset, w - inset * 2, h - inset * 2, 10);
  ctx.strokeStyle = 'rgba(127,227,255,0.18)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
  ctx.save();
  roundRect(ctx, inner, inner, w - inner * 2, h - inner * 2, 8);
  ctx.strokeStyle = 'rgba(127,227,255,0.10)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Scanlines inside inner bezel
  ctx.save();
  ctx.beginPath();
  ctx.rect(inner, inner, w - inner * 2, h - inner * 2);
  ctx.clip();
  ctx.fillStyle = 'rgba(127,227,255,0.035)';
  for (let sy = inner; sy < h - inner; sy += 4) {
    ctx.fillRect(inner, sy, w - inner * 2, 1);
  }
  ctx.restore();

  // Header strip
  const headerTop = 40;
  const headerBottom = 76;
  ctx.fillStyle = 'rgba(127,227,255,0.03)';
  ctx.fillRect(inner, headerTop, w - inner * 2, headerBottom - headerTop);
  ctx.strokeStyle = 'rgba(127,227,255,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(inner, headerBottom + 0.5);
  ctx.lineTo(w - inner, headerBottom + 0.5);
  ctx.stroke();

  // Header title with chromatic offset
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = `500 12px ${MONO}`;
  ctx.fillStyle = 'rgba(127,227,255,0.25)';
  fillSpaced(ctx, 'MISSION DEBRIEF', leftX - 1, 62, 2.88, 'left');
  ctx.fillStyle = 'rgba(255,179,71,0.18)';
  fillSpaced(ctx, 'MISSION DEBRIEF', leftX + 1, 62, 2.88, 'left');
  ctx.fillStyle = AMBER;
  fillSpaced(ctx, 'MISSION DEBRIEF', leftX, 62, 2.88, 'left');

  // Header columns
  const cols = [
    { label: 'MISSION ID', value: missionId, x: 360 },
    { label: 'SECTOR', value: sectorName, x: 560 },
    { label: 'TIME', value: clock, x: 760 },
  ];
  for (let i = 0; i < cols.length; i += 1) {
    const col = cols[i];
    const lineX = col.x - 24;
    ctx.strokeStyle = 'rgba(127,227,255,0.18)';
    ctx.beginPath();
    ctx.moveTo(lineX + 0.5, 46);
    ctx.lineTo(lineX + 0.5, 70);
    ctx.stroke();
    ctx.font = `500 10px ${MONO}`;
    ctx.fillStyle = 'rgba(232,246,255,0.56)';
    ctx.textAlign = 'left';
    ctx.fillText(col.label, col.x, 53);
    ctx.font = `500 11px ${MONO}`;
    ctx.fillStyle = '#E8F6FF';
    ctx.fillText(col.value, col.x, 68);
  }

  // RETURNED stamp
  ctx.save();
  ctx.translate(1180, 96);
  ctx.rotate(-12 * Math.PI / 180);
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 40, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 10px ${MONO}`;
  ctx.fillStyle = AMBER;
  fillSpaced(ctx, 'RETURNED', 0, -4, 0, 'center');
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = 'rgba(255,179,71,0.85)';
  fillSpaced(ctx, 'CREW SAFE', 0, 14, 0, 'center');
  for (let i = 0; i < 6; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 6;
    const sx = Math.cos(a) * 26;
    const sy = Math.sin(a) * 26 - 2;
    ctx.fillStyle = 'rgba(255,179,71,0.75)';
    ctx.fillRect(sx - 1, sy - 1, 2, 2);
  }
  ctx.restore();

  // Left panel frame
  ctx.save();
  ctx.strokeStyle = 'rgba(127,227,255,0.16)';
  ctx.lineWidth = 1;
  ctx.strokeRect(leftX + 0.5, panelTop + 0.5, leftW - 1, panelH - 1);
  ctx.strokeRect(rightX + 0.5, panelTop + 0.5, rightW - 1, panelH - 1);
  ctx.restore();

  // Left panel title
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = '#7FE3FF';
  fillSpaced(ctx, 'ROUTE LOG', leftX + 16, 120, 2.2, 'left');
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = '#E8F6FF';
  ctx.fillText(sectorName, leftX + 16, 138);
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = 'rgba(232,246,255,0.52)';
  ctx.fillText(`GRID 40u · TRACK ${String((safeWorld.track || []).length).padStart(3, '0')} FIXES`, leftX + 16, 154);

  // Map area
  const mapX = leftX + 16;
  const mapY = 164;
  const mapW = leftW - 32;
  const mapH = 496;
  drawReportGrid(ctx, mapX, mapY, mapW, mapH);
  ctx.save();
  ctx.strokeStyle = 'rgba(127,227,255,0.10)';
  ctx.lineWidth = 1;
  ctx.strokeRect(mapX + 0.5, mapY + 0.5, mapW - 1, mapH - 1);
  ctx.restore();

  const sx = mapW / (Number(sector.width) || 3600);
  const sy = mapH / (Number(sector.height) || 2600);
  const px = (v) => mapX + (Number(v) || 0) * sx;
  const py = (v) => mapY + (Number(v) || 0) * sy;

  // Build waypoint list from discoveries (real data) in order
  const home = sector.home && typeof sector.home === 'object' ? sector.home : { x: 320, y: 1300, name: 'KEPLER GATE' };
  const bodies = Array.isArray(sector.bodies) ? sector.bodies : [];
  const track = Array.isArray(safeWorld.track) ? safeWorld.track : [];
  const pts = [];
  pts.push({ x: Number(home.x) || 320, y: Number(home.y) || 1300, name: 'KEPLER GATE', clock: '00:00', kind: 'launch' });
  for (let i = 0; i < discoveries.length; i += 1) {
    const d = discoveries[i];
    let bx = null;
    let by = null;
    for (let j = 0; j < bodies.length; j += 1) {
      const b = bodies[j];
      if (b && b.name === d.name) { bx = b.x; by = b.y; break; }
    }
    if (bx == null && track.length > 0) {
      const idx = Math.min(track.length - 1, Math.floor(((i + 1) / (discoveries.length + 1)) * (track.length - 1)));
      bx = track[idx].x; by = track[idx].y;
    }
    if (bx == null) {
      bx = (Number(sector.width) || 3600) * (0.15 + 0.7 * ((i + 1) / (discoveries.length + 1)));
      by = (Number(sector.height) || 2600) * (0.2 + 0.6 * ((i % 2) ? 0.65 : 0.25));
    }
    pts.push({ x: Number(bx) || 0, y: Number(by) || 0, name: String(d.name || 'UNKNOWN'), clock: formatClock(d.t), kind: 'waypoint' });
  }
  pts.push({ x: Number(home.x) || 320, y: Number(home.y) || 1300, name: 'KEPLER GATE', clock, kind: 'return' });

  // Uniform projection into map rect (mx,my,mw,mh) with pad; never stretch one axis.
  const mx = mapX;
  const my = mapY;
  const mw = mapW;
  const mh = mapH;
  const padX = 28;
  const padTop = 61;
  const padBottom = 30;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;
  const scale = Math.min((mw - 2 * padX) / spanX, (mh - padTop - padBottom) / spanY);
  // Nudge the route right of the frame's left edge so the home callout keeps a clear margin,
  // and leave the bottom-right gutter of the map for the key.
  const ox = mx + mw / 2 - ((minX + maxX) / 2) * scale + 24;
  const oy = my + padTop + (mh - padTop - padBottom) / 2 - ((minY + maxY) / 2) * scale;
  const proj = (p) => ({ x: p.x * scale + ox, y: p.y * scale + oy });
  const ppts = pts.map((p) => ({ ...p, px: proj(p).x, py: proj(p).y }));

  const placed = [];
  if (ppts.length < 2) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 11px ${MONO}`;
    ctx.fillStyle = 'rgba(232,246,255,0.42)';
    ctx.fillText('NO RECORD', mx + mw / 2, my + mh / 2);
    ctx.restore();
  } else {
    // Route: 6px halo then 2px segments interpolated amber -> accent.
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(127,227,255,0.10)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    for (let i = 0; i < ppts.length; i += 1) {
      const p = ppts[i];
      if (i === 0) ctx.moveTo(p.px, p.py);
      else ctx.lineTo(p.px, p.py);
    }
    ctx.stroke();
    const lastSeg = Math.max(1, ppts.length - 1);
    for (let i = 0; i < ppts.length - 1; i += 1) {
      const t = lastSeg === 1 ? 1 : i / (ppts.length - 2 || 1);
      const r = Math.round(255 + (95 - 255) * t);
      const g = Math.round(179 + (227 - 179) * t);
      const b = Math.round(71 + (255 - 71) * t);
      ctx.strokeStyle = `rgb(${r},${g},${b})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ppts[i].px, ppts[i].py);
      ctx.lineTo(ppts[i + 1].px, ppts[i + 1].py);
      ctx.stroke();
    }
    ctx.restore();

    const segs = [];
    for (let i = 0; i < ppts.length - 1; i += 1) {
      segs.push({ ax: ppts[i].px, ay: ppts[i].py, bx: ppts[i + 1].px, by: ppts[i + 1].py });
    }
    const segDistance = (rect, seg) => {
      const rx = rect.x;
      const ry = rect.y;
      const rw = rect.w;
      const rh = rect.h;
      const x2 = rx + rw;
      const y2 = ry + rh;
      const inRect = (px, py) => px >= rx && px <= x2 && py >= ry && py <= y2;
      if (inRect(seg.ax, seg.ay) || inRect(seg.bx, seg.by)) return 0;
      const ccw = (ax, ay, bx, by, cx, cy) => (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
      const intersect = (ax, ay, bx, by, cx, cy, dx, dy) => ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) && ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy);
      const edges = [[rx, ry, x2, ry], [x2, ry, x2, y2], [x2, y2, rx, y2], [rx, y2, rx, ry]];
      for (let e = 0; e < edges.length; e += 1) {
        const edge = edges[e];
        if (intersect(seg.ax, seg.ay, seg.bx, seg.by, edge[0], edge[1], edge[2], edge[3])) return 0;
      }
      const ptSeg = (px, py, ax, ay, bx, by) => {
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy || 1;
        let t = ((px - ax) * dx + (py - ay) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      };
      const segSeg = (ax, ay, bx, by, cx, cy, dx, dy) => Math.min(
        ptSeg(ax, ay, cx, cy, dx, dy),
        ptSeg(bx, by, cx, cy, dx, dy),
        ptSeg(cx, cy, ax, ay, bx, by),
        ptSeg(dx, dy, ax, ay, bx, by),
      );
      let best = Infinity;
      const corners = [[rx, ry], [x2, ry], [x2, y2], [rx, y2]];
      for (let c = 0; c < corners.length; c += 1) best = Math.min(best, ptSeg(corners[c][0], corners[c][1], seg.ax, seg.ay, seg.bx, seg.by));
      for (let e = 0; e < edges.length; e += 1) {
        const edge = edges[e];
        best = Math.min(best, segSeg(seg.ax, seg.ay, seg.bx, seg.by, edge[0], edge[1], edge[2], edge[3]));
      }
      return best;
    };
    const scoreRect = (rect, candidateIndex) => {
      let score = 0;
      if (rect.x < mx + 2 || rect.y < my + 2 || rect.x + rect.w > mx + mw - 2 || rect.y + rect.h > my + mh - 2) score += 1000;
      for (let i = 0; i < placed.length; i += 1) {
        const b = placed[i];
        if (rect.x < b.x + b.w + 4 && rect.x + rect.w + 4 > b.x && rect.y < b.y + b.h + 4 && rect.y + rect.h + 4 > b.y) score += 400;
      }
      for (let i = 0; i < segs.length; i += 1) {
        const d = segDistance(rect, segs[i]);
        if (d < 9) score += (9 - d) * 30;
        else if (d < 16) score += (16 - d) * 4;
      }
      score += candidateIndex * 1.5;
      return score;
    };
    const pickLabelRect = (candidates, bw, bh) => {
      let chosen = null;
      let best = Infinity;
      for (let c = 0; c < candidates.length; c += 1) {
        const r = { x: candidates[c].x, y: candidates[c].y, w: bw, h: bh };
        const score = scoreRect(r, c);
        if (score < best) {
          best = score;
          chosen = r;
        }
      }
      return chosen;
    };

    for (let i = 0; i < ppts.length; i += 1) {
      const p = ppts[i];
      const x = p.px;
      const y = p.py;
      ctx.save();
      ctx.textBaseline = 'top';
      ctx.font = `500 10px ${MONO}`;

      if (p.kind === 'launch' || p.kind === 'return') {
        if (p.kind === 'launch') {
          ctx.strokeStyle = AMBER;
          ctx.lineWidth = 1;
          ctx.translate(x, y);
          ctx.rotate(Math.PI / 4);
          ctx.strokeRect(-5, -5, 10, 10);
          ctx.fillStyle = 'rgba(255,179,71,0.18)';
          ctx.fillRect(-5, -5, 10, 10);
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.translate(0, 0);
        } else {
          ctx.strokeStyle = AMBER;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(x, y, 5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x, y, 9, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(255,179,71,0.18)';
          ctx.beginPath();
          ctx.arc(x, y, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }

      // Waypoint: 4px filled dot with 1px ring
      ctx.fillStyle = '#7FE3FF';
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(232,246,255,0.85)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.stroke();

      // Index + clock on one line, name below, haloed so a route segment never eats the type
      const idxText = String(i).padStart(2, '0');
      const line1 = `${idxText} · ${p.clock}`;
      const line2 = String(p.name).toUpperCase();
      ctx.font = `500 10px ${MONO}`;
      const w1 = ctx.measureText(line1).width;
      const w2 = ctx.measureText(line2).width;
      const bw = Math.max(w1, w2) + 2;
      const bh = 25;
      const gapPx = 20;
      const candidates = [
        { x: x + gapPx, y: y - 22 },
        { x: x - gapPx - bw, y: y - 22 },
        { x: x + gapPx, y: y + 8 },
        { x: x - gapPx - bw, y: y + 8 },
        { x: x - bw / 2, y: y - gapPx - bh },
        { x: x - bw / 2, y: y + gapPx },
        { x: x + gapPx, y: y - 38 },
        { x: x - gapPx - bw, y: y + 26 },
      ];
      const chosen = pickLabelRect(candidates, bw, bh);
      if (chosen) {
        const edgeX = chosen.x > x ? chosen.x : chosen.x + chosen.w;
        ctx.strokeStyle = 'rgba(127,227,255,0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + (chosen.x > x ? 5 : -5), y);
        ctx.lineTo(edgeX, chosen.y + 9);
        ctx.stroke();
        ctx.textAlign = 'left';
        ctx.font = `500 10px ${MONO}`;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(4,7,12,0.86)';
        ctx.strokeText(line1, chosen.x, chosen.y);
        ctx.strokeText(line2, chosen.x, chosen.y + 13);
        ctx.fillStyle = 'rgba(232,246,255,0.72)';
        ctx.fillText(line1, chosen.x, chosen.y);
        ctx.fillStyle = '#E8F6FF';
        ctx.fillText(line2, chosen.x, chosen.y + 13);
        placed.push(chosen);
      }
      ctx.restore();
    }

    const homePoint = ppts[0];
    const homeEnd = ppts[ppts.length - 1];
    const hx = homePoint.px;
    const hy = homePoint.py;
    const homeLines = [
      { text: 'KEPLER GATE · HOME', font: `600 10px ${MONO}`, fill: AMBER },
      { text: `LAUNCH ${homePoint.clock}`, font: `500 10px ${MONO}`, fill: 'rgba(232,246,255,0.80)' },
      { text: `RETURN ${homeEnd.clock}`, font: `500 10px ${MONO}`, fill: 'rgba(232,246,255,0.80)' },
    ];
    let hw = 0;
    for (let i = 0; i < homeLines.length; i += 1) {
      ctx.font = homeLines[i].font;
      hw = Math.max(hw, ctx.measureText(homeLines[i].text).width);
    }
    const hbw = hw + 2;
    const hbh = 36;
    const homeCandidates = [
      { x: hx - 18 - hbw, y: hy - 15 },
      { x: hx - hbw / 2, y: hy - 44 },
      { x: hx - hbw / 2, y: hy + 16 },
      { x: hx + 18, y: hy - 15 },
    ];
    const homeChosen = pickLabelRect(homeCandidates, hbw, hbh);
    if (homeChosen) {
      const lx = clamp(hx, homeChosen.x, homeChosen.x + homeChosen.w);
      const ly = clamp(hy, homeChosen.y, homeChosen.y + homeChosen.h);
      const dx = lx - hx;
      const dy = ly - hy;
      const d = Math.hypot(dx, dy) || 1;
      const sx0 = hx + (dx / d) * 10;
      const sy0 = hy + (dy / d) * 10;
      ctx.strokeStyle = 'rgba(255,179,71,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(lx, ly);
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      for (let i = 0; i < homeLines.length; i += 1) {
        const line = homeLines[i];
        const ly2 = homeChosen.y + i * 13;
        ctx.font = line.font;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(4,7,12,0.86)';
        ctx.strokeText(line.text, homeChosen.x, ly2);
        ctx.fillStyle = line.fill;
        ctx.fillText(line.text, homeChosen.x, ly2);
      }
      placed.push(homeChosen);
    }
  }

  // Legend
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = 'rgba(232,246,255,0.46)';
  ctx.fillText('ROUTE CYAN · HOME / RETURN AMBER', mapX, mapY + mapH + 24);
  ctx.fillStyle = 'rgba(232,246,255,0.62)';
  fillSpaced(ctx, `SECTOR ${sectorName} · ${String(bodies.length).padStart(2, '0')} BODIES · ${String(discoveries.length).padStart(2, '0')} SITES`, mapX + mapW, mapY + mapH + 22, 1.0, 'right');

  // Map furniture: scale bar (skip if overlapping a placed label)
  const furnitureOverlaps = (rect) => {
    for (let i = 0; i < placed.length; i += 1) {
      const b = placed[i];
      if (rect.x < b.x + b.w + 4 && rect.x + rect.w + 4 > b.x && rect.y < b.y + b.h + 4 && rect.y + rect.h + 4 > b.y) return true;
    }
    return false;
  };

  // Map key in the bottom-right gutter: the same three symbols the route uses.
  const keyRect = { x: mx + mw - 118, y: my + mh - 96, w: 106, h: 86 };
  const keyGuard = { x: keyRect.x - 6, y: keyRect.y - 6, w: keyRect.w + 12, h: keyRect.h + 12 };
  if (!furnitureOverlaps(keyGuard)) {
    ctx.save();
    ctx.fillStyle = 'rgba(4,7,12,0.34)';
    ctx.fillRect(keyRect.x, keyRect.y, keyRect.w, keyRect.h);
    ctx.strokeStyle = 'rgba(127,227,255,0.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(keyRect.x + 0.5, keyRect.y + 0.5, keyRect.w - 1, keyRect.h - 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `500 10px ${MONO}`;
    ctx.fillStyle = 'rgba(127,227,255,0.66)';
    fillSpaced(ctx, 'MAP KEY', keyRect.x + 10, keyRect.y + 17, 1.2, 'left');
    const keyRows = [
      { label: 'LAUNCH', y: keyRect.y + 40 },
      { label: 'SITE', y: keyRect.y + 59 },
      { label: 'RETURN', y: keyRect.y + 78 },
    ];
    const keyX = keyRect.x + 14;
    for (let i = 0; i < keyRows.length; i += 1) {
      const ky = keyRows[i].y - 3;
      if (i === 0) {
        ctx.strokeStyle = AMBER;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(keyX, ky - 4);
        ctx.lineTo(keyX + 4, ky);
        ctx.lineTo(keyX, ky + 4);
        ctx.lineTo(keyX - 4, ky);
        ctx.closePath();
        ctx.stroke();
      } else if (i === 1) {
        ctx.fillStyle = '#7FE3FF';
        ctx.beginPath();
        ctx.arc(keyX, ky, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(232,246,255,0.85)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(keyX, ky, 3, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeStyle = AMBER;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(keyX, ky, 2.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(keyX, ky, 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(232,246,255,0.74)';
      ctx.font = `500 10px ${MONO}`;
      ctx.fillText(keyRows[i].label, keyRect.x + 28, keyRows[i].y);
    }
    ctx.restore();
  }

  const scaleRect = { x: mx + 8, y: my + mh - 32, w: 80, h: 28 };
  if (!furnitureOverlaps(scaleRect)) {
    const sbX = mx + 12;
    const sbY = my + mh - 18;
    const sbW = 60;
    ctx.strokeStyle = 'rgba(232,246,255,0.62)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sbX + 0.5, sbY + 0.5);
    ctx.lineTo(sbX + sbW + 0.5, sbY + 0.5);
    ctx.moveTo(sbX + 0.5, sbY - 4.5);
    ctx.lineTo(sbX + 0.5, sbY + 0.5);
    ctx.moveTo(sbX + sbW + 0.5, sbY - 4.5);
    ctx.lineTo(sbX + sbW + 0.5, sbY + 0.5);
    ctx.moveTo(sbX + sbW / 2 + 0.5, sbY - 2.5);
    ctx.lineTo(sbX + sbW / 2 + 0.5, sbY + 0.5);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.font = `500 10px ${MONO}`;
    ctx.fillStyle = 'rgba(232,246,255,0.62)';
    ctx.fillText('400 u', sbX, sbY - 6);
  }

  // Right panel title
  ctx.textAlign = 'left';
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = '#7FE3FF';
  fillSpaced(ctx, 'NAVIGATION BLACK BOX', rightX + 16, 120, 2.2, 'left');

  // Mission score: credits + survey fees - time, the same sum finalScore() hands the mission.
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = 'rgba(232,246,255,0.56)';
  fillSpaced(ctx, 'MISSION SCORE', rightX + 16, 166, 1.8, 'left');

  const scoreStr = `${score.total >= 0 ? '+' : '-'}${Math.abs(Math.round(score.total))}`;
  ctx.font = `500 54px ${MONO}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(127,227,255,0.25)';
  ctx.fillText(scoreStr, rightX + 15, 226);
  ctx.fillStyle = 'rgba(255,179,71,0.18)';
  ctx.fillText(scoreStr, rightX + 17, 226);
  ctx.fillStyle = score.total >= 0 ? '#7FE3FF' : DANGER;
  ctx.fillText(scoreStr, rightX + 16, 226);
  const totalW = ctx.measureText(scoreStr).width;
  ctx.font = `500 16px ${MONO}`;
  ctx.fillStyle = 'rgba(232,246,255,0.70)';
  ctx.fillText('PTS', rightX + 16 + totalW + 10, 224);

  // Settlement: the three lines the score is made of, so anyone can check the total by hand.
  const gaugeX = rightX + 16;
  const gaugeW = 380;
  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = 'rgba(127,227,255,0.52)';
  fillSpaced(ctx, 'SETTLEMENT', gaugeX, 252, 1.9, 'left');

  const contract = score.contract || { name: '', done: false, bonus: 0 };
  const settlementRows = [
    { label: `CREDITS · ${pad2(score.discoveries)} SITES`, value: `+${score.credits}`, colour: AMBER },
    {
      label: contract.done ? `PRIORITY CONTRACT · ${contract.name}` : 'PRIORITY CONTRACT · MISSED',
      value: contract.bonus > 0 ? `+${contract.bonus}` : '0',
      colour: contract.bonus > 0 ? AMBER : 'rgba(232,246,255,0.42)',
    },
    { label: `SURVEY FEE · ${pad2(score.discoveries)} × ${SURVEY_BONUS}`, value: `+${score.surveyBonus}`, colour: MINT },
    { label: `TIME ${clock} × -${(TIME_PENALTY_PER_MIN / 60).toFixed(1)}/S`, value: score.timePenalty > 0 ? `-${score.timePenalty}` : '0', colour: DANGER },
  ];
  for (let i = 0; i < settlementRows.length; i += 1) {
    const rowY = 270 + i * 20;
    ctx.textAlign = 'left';
    ctx.font = `500 10px ${MONO}`;
    ctx.fillStyle = 'rgba(232,246,255,0.52)';
    fillSpaced(ctx, settlementRows[i].label, gaugeX, rowY, 1.2, 'left');
    ctx.textAlign = 'right';
    ctx.font = `500 13px ${MONO}`;
    ctx.fillStyle = settlementRows[i].colour;
    ctx.fillText(settlementRows[i].value, gaugeX + gaugeW, rowY);
  }
  ctx.strokeStyle = 'rgba(127,227,255,0.20)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(gaugeX, 344.5);
  ctx.lineTo(gaugeX + gaugeW, 344.5);
  ctx.stroke();
  // Below the rule sits the office's tenth of this balance. It is printed after the score is
  // fixed, so the number above never pays for it. A debrief that was reached without a settle (the
  // capture scene) previews the same arithmetic from the ledger it was handed.
  const savedHangar = safeWorld.hangar && typeof safeWorld.hangar === 'object' ? safeWorld.hangar : null;
  const bankEarn = Number.isFinite(Number(safeWorld.hangarEarn))
    ? Math.max(0, Math.round(Number(safeWorld.hangarEarn)))
    : Math.max(0, Math.floor(score.credits * BALANCE.HANGAR_SHARE));
  const bankHeld = Number.isFinite(Number(safeWorld.hangarBalance))
    ? Math.max(0, Math.round(Number(safeWorld.hangarBalance)))
    : Math.max(0, Math.round(Number(savedHangar && savedHangar.credits) || 0)) + bankEarn;
  ctx.textAlign = 'left';
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = 'rgba(127,227,255,0.58)';
  fillSpaced(ctx, `HANGAR BANK · 10% · ${bankHeld} CR HELD · NOT SCORED`, gaugeX, 362, 0.8, 'left');
  ctx.textAlign = 'right';
  ctx.font = `500 13px ${MONO}`;
  ctx.fillStyle = MINT;
  ctx.fillText(`+${bankEarn}`, gaugeX + gaugeW, 362);
  if (typeof safeWorld.hangarNote === 'string' && safeWorld.hangarNote !== '') {
    ctx.textAlign = 'left';
    ctx.font = `500 10px ${MONO}`;
    ctx.fillStyle = 'rgba(255,179,71,0.88)';
    ctx.fillText(safeWorld.hangarNote, gaugeX, 376);
  }
  ctx.textAlign = 'left';

  // Meter rows
  const meterX = rightX + 16;
  const meterW = 380;
  drawMeterRow(ctx, meterX, 386, meterW, 'FUEL BURNED', `${fuelBurned.toFixed(1)} / ${fuelMax.toFixed(0)}`, fuelBurned / Math.max(1, fuelMax), AMBER, 'fuel');
  drawMeterRow(ctx, meterX, 466, meterW, 'HULL KEPT', `${Math.round(hullKept)}%`, hullKept / Math.max(1, hullMax), '#7FE3FF', 'hull');
  drawMeterRow(ctx, meterX, 546, meterW, 'SITES LOGGED', String(sitesLogged).padStart(2, '0'), clampReport(sitesLogged / 6, 0, 1), '#52E5A0', 'sites');
  const ratingRatio = ({ S: 1, A: 0.8, B: 0.6, C: 0.45, D: 0.3, F: 0.1 }[rating] || 0.45);
  drawMeterRow(ctx, meterX, 626, meterW, 'MISSION RATING', rating, ratingRatio, AMBER, 'rating');

  // Footer
  ctx.strokeStyle = 'rgba(127,227,255,0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(inner, 748.5);
  ctx.lineTo(w - inner, 748.5);
  ctx.stroke();

  // The debrief ends the run, not the game: ENTER opens the next one, and the four fittings the
  // banked tenth can buy are printed on the page so the offer is never a secret.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 11px ${MONO}`;
  ctx.fillStyle = 'rgba(255,179,71,0.92)';
  fillSpaced(ctx, 'PRESS ENTER · NEXT RUN', w / 2, 730, 2.4, 'center');

  const footerItems = [
    // The guided opening ends at the settle, so its completion note belongs on this page: nothing in
    // the cockpit overwrites it here.
    { text: safeWorld.guideDone === true ? 'GUIDE COMPLETE · FREE FLIGHT' : 'LOG SYNC OK', x: leftX, align: 'left' },
    { text: `1 TANK ${HANGAR_MODULES[0].cost} · 2 PATCH ${HANGAR_MODULES[1].cost} · 3 SCAN ${HANGAR_MODULES[2].cost} · 4 CUT ${HANGAR_MODULES[3].cost} CR`, x: w / 2, align: 'center' },
    { text: 'RECORDING COMPLETE', x: w - inner - 16, align: 'right' },
  ];
  ctx.font = `500 10px ${MONO}`;
  ctx.textBaseline = 'alphabetic';
  for (const item of footerItems) {
    ctx.textAlign = item.align;
    const tw = ctx.measureText(item.text).width;
    let dotX = item.x;
    if (item.align === 'left') dotX = item.x + 4;
    else if (item.align === 'center') dotX = item.x - tw / 2 - 8;
    else dotX = item.x - tw - 8;
    ctx.fillStyle = '#52E5A0';
    ctx.beginPath();
    ctx.arc(dotX, 764, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(232,246,255,0.56)';
    if (item.align === 'left') ctx.fillText(item.text, item.x + 14, 768);
    else ctx.fillText(item.text, item.x, 768);
  }

  ctx.restore();
}

export function drawLost(ctx, w, h, world) {
  const cx = w / 2;
  const ship = world.ship || {};
  const hull = Number(ship.hull) || 0;
  const fuel = Number(ship.fuel) || 0;
  const hullLost = hull <= 0;
  const reason = hullLost ? 'HULL BREACH' : 'FUEL EXHAUSTED';
  const detail = hullLost
    ? 'HULL INTEGRITY FAILED AT LAST CONTACT'
    : 'FUEL RESERVES DEPLETED SHORT OF HOME';

  const home = world.sector && world.sector.home ? world.sector.home : { x: 0, y: 0 };
  const distance = Math.hypot(
    (Number(ship.x) || 0) - (Number(home.x) || 0),
    (Number(ship.y) || 0) - (Number(home.y) || 0),
  );
  const discoveries = Array.isArray(world.discoveries) ? world.discoveries.length : 0;

  const panelW = Math.min(720, w - 160);
  const panelH = 402;
  const panelX = cx - panelW / 2;
  const panelY = h * 0.205;

  ctx.save();
  ctx.fillStyle = 'rgba(3,5,12,0.78)';
  ctx.fillRect(0, 0, w, h);

  const halo = ctx.createRadialGradient(cx, h * 0.46, 0, cx, h * 0.46, w * 0.64);
  halo.addColorStop(0, 'rgba(255,90,110,0.09)');
  halo.addColorStop(0.44, 'rgba(92,18,34,0.10)');
  halo.addColorStop(0.72, 'rgba(4,6,13,0.40)');
  halo.addColorStop(1, 'rgba(2,3,8,0.78)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);

  drawFrame(ctx, panelX, panelY, panelW, panelH);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 11px ${MONO}`;
  ctx.fillStyle = 'rgba(255,90,110,0.74)';
  fillSpaced(ctx, 'LAST TRANSMISSION', cx, panelY + 44, 4.4, 'center');

  ctx.font = `800 62px ${DISPLAY}`;
  const gradient = ctx.createLinearGradient(0, panelY + 60, 0, panelY + 138);
  gradient.addColorStop(0, '#fff1f3');
  gradient.addColorStop(0.48, '#ffb4bd');
  gradient.addColorStop(1, '#ff5a6e');
  ctx.save();
  ctx.shadowColor = 'rgba(255,90,110,0.38)';
  ctx.shadowBlur = 28;
  ctx.fillStyle = gradient;
  fillSpaced(ctx, 'SIGNAL LOST', cx, panelY + 128, 8.0, 'center');
  ctx.restore();

  drawRule(ctx, cx, panelY + 150, 480, 0.38);

  ctx.font = `700 16px ${MONO}`;
  ctx.fillStyle = DANGER;
  fillSpaced(ctx, `REASON · ${reason}`, cx, panelY + 186, 2.6, 'center');

  ctx.font = `500 12px ${MONO}`;
  ctx.fillStyle = MUTED;
  fillSpaced(ctx, detail, cx, panelY + 210, 1.6, 'center');

  const statY = panelY + 248;
  const statWidth = 250;
  const statGap = 34;
  const statLeft = cx - statWidth - statGap / 2;
  const statRight = cx + statGap / 2;

  ctx.textAlign = 'left';
  ctx.font = `600 10px ${MONO}`;
  ctx.fillStyle = 'rgba(207,233,245,0.46)';
  fillSpaced(ctx, 'DISTANCE FROM HOME', statLeft, statY, 1.8, 'left');
  fillSpaced(ctx, 'DISCOVERIES', statRight, statY, 1.8, 'left');

  ctx.font = `700 25px ${MONO}`;
  ctx.fillStyle = TEXT;
  ctx.fillText(`${Math.round(distance)} u`, statLeft, statY + 31);
  ctx.fillStyle = ACCENT;
  ctx.fillText(pad2(discoveries), statRight, statY + 31);

  ctx.fillStyle = 'rgba(207,233,245,0.22)';
  ctx.fillRect(statLeft, statY + 42, statWidth, 1);
  ctx.fillRect(statRight, statY + 42, statWidth, 1);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 13px ${MONO}`;
  ctx.fillStyle = ACCENT;
  fillSpaced(ctx, 'PRESS ENTER OR SPACE TO FLY AGAIN', cx, panelY + panelH - 38, 3.2, 'center');

  ctx.restore();
}
/** Title overlay over the live sector scene: emblem, wordmark, foreground asteroid, and cockpit console. */
export function drawTitleHero(ctx, w, h, world, t) {
  const stamp = Number.isFinite(Number(t)) ? Number(t) : 0;
  const safeWorld = world && typeof world === 'object' ? world : {};
  const prand = (i) => {
    const s = Math.sin((i + 1) * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  };

  ctx.save();
  ctx.textBaseline = 'alphabetic';

  // 1. Foreground out-of-focus asteroid, bottom-left.
  ctx.save();
  ctx.filter = 'blur(4px)';
  const ax = 150;
  const ay = 845;
  const ar = 322;
  const rockG = ctx.createRadialGradient(ax, ay, ar * 0.35, ax, ay, ar);
  rockG.addColorStop(0, 'rgba(2,4,9,0.98)');
  rockG.addColorStop(0.82, 'rgba(3,6,11,0.96)');
  rockG.addColorStop(0.95, 'rgba(6,12,18,0.72)');
  rockG.addColorStop(1, 'rgba(8,16,24,0)');
  ctx.fillStyle = rockG;
  ctx.beginPath();
  ctx.arc(ax, ay, ar, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 9; i += 1) {
    const cx = ax + (prand(i * 5 + 1) - 0.4) * ar * 1.15;
    const cy = ay + (prand(i * 5 + 2) - 0.55) * ar * 1.05;
    const cr = 18 + prand(i * 5 + 3) * 46;
    const cg = ctx.createRadialGradient(cx, cy - cr * 0.3, 0, cx, cy, cr);
    cg.addColorStop(0, 'rgba(10,18,26,0.55)');
    cg.addColorStop(1, 'rgba(2,4,9,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx, cy, cr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(127,227,255,0.34)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(ax, ay, ar * 0.99, -1.22, -0.06);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,179,71,0.16)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(ax, ay, ar * 0.97, -2.5, -1.7);
  ctx.stroke();
  const debris = [
    { x: 388, y: 604, r: 34, a: 0.9 },
    { x: 236, y: 642, r: 18, a: 0.7 },
    { x: 470, y: 716, r: 12, a: 0.55 },
  ];
  for (const d of debris) {
    const dg = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.r);
    dg.addColorStop(0, `rgba(3,6,11,${(0.85 * d.a).toFixed(2)})`);
    dg.addColorStop(0.7, `rgba(4,8,14,${(0.5 * d.a).toFixed(2)})`);
    dg.addColorStop(1, 'rgba(4,8,14,0)');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const bx = 1268;
  const by = 452;
  const br = 76;
  const bg2 = ctx.createRadialGradient(bx, by, br * 0.4, bx, by, br);
  bg2.addColorStop(0, 'rgba(2,4,9,0.92)');
  bg2.addColorStop(0.9, 'rgba(4,8,14,0.55)');
  bg2.addColorStop(1, 'rgba(4,8,14,0)');
  ctx.fillStyle = bg2;
  ctx.beginPath();
  ctx.arc(bx, by, br, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,179,71,0.16)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(bx, by, br * 0.96, -2.6, -1.4);
  ctx.stroke();

  for (let i = 0; i < 14; i += 1) {
    const dx = prand(i * 3 + 1) * 300;
    const dy = 520 + prand(i * 3 + 2) * 280;
    const dr = 1.5 + prand(i * 3 + 3) * 1.7;
    ctx.fillStyle = 'rgba(200,225,235,0.32)';
    ctx.beginPath();
    ctx.arc(dx, dy, dr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Scrim behind wordmark for legibility over bright planets.
  const scrim = ctx.createLinearGradient(0, 90, 0, 470);
  scrim.addColorStop(0, 'rgba(4,7,12,0.00)');
  scrim.addColorStop(0.35, 'rgba(4,7,12,0.42)');
  scrim.addColorStop(0.75, 'rgba(4,7,12,0.30)');
  scrim.addColorStop(1, 'rgba(4,7,12,0.00)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 90, 1280, 380);

  // 2. Emblem at (640, 214).
  ctx.save();
  const ex = 640;
  const ey = 214;
  const glow = ctx.createRadialGradient(ex, ey, 0, ex, ey, 120);
  glow.addColorStop(0, 'rgba(127,227,255,0.12)');
  glow.addColorStop(0.55, 'rgba(127,227,255,0.05)');
  glow.addColorStop(1, 'rgba(127,227,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(ex, ey, 120, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(200,225,235,0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(ex, ey, 76, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(127,227,255,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(ex, ey, 62, 0, Math.PI * 2);
  ctx.stroke();

  const orbitSpin = stamp * 0.08;
  const drawOrbit = (rx, ry, rot, color) => {
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(rot + orbitSpin);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };
  drawOrbit(44, 44 * 0.42, -22 * Math.PI / 180, 'rgba(127,227,255,0.55)');
  drawOrbit(50, 50 * 0.42, 18 * Math.PI / 180, 'rgba(255,179,71,0.55)');

  ctx.save();
  ctx.translate(ex, ey);
  ctx.fillStyle = 'rgba(232,246,255,0.92)';
  ctx.beginPath();
  const outer = 30;
  const inner = 12;
  for (let i = 0; i < 8; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 4;
    const r = i % 2 === 0 ? outer : inner;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.restore();

  // 3. Wordmark.
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = `400 64px ${DISPLAY}`;
  ctx.fillStyle = '#E8F6FF';
  ctx.shadowColor = 'rgba(127,227,255,0.35)';
  ctx.shadowBlur = 20;
  fillSpaced(ctx, 'DRIFT SURVEY', 640, 352, 16.64, 'center');
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';

  ctx.strokeStyle = 'rgba(127,227,255,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(640 - 90, 382);
  ctx.lineTo(640 + 90, 382);
  ctx.stroke();

  // Soft elliptical shadow behind subtitle so the dashed route line never cuts through it.
  ctx.save();
  ctx.translate(640, 399);
  ctx.scale(1, 0.16);
  const subShadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 300);
  subShadow.addColorStop(0, 'rgba(3,6,12,0.55)');
  subShadow.addColorStop(1, 'rgba(3,6,12,0)');
  ctx.fillStyle = subShadow;
  ctx.beginPath();
  ctx.arc(0, 0, 300, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.font = `500 10.5px ${MONO}`;
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(4,7,12,0.85)';
  ctx.fillStyle = 'rgba(232,246,255,0.92)';
  fillSpaced(ctx, 'SURVEY VESSEL KESTREL-7 · READY', 640, 400, 3.4, 'center', 'both');
  ctx.restore();

  // 4. Cockpit console strip.
  ctx.save();
  const stripY = 700;
  const stripH = 100;
  const stripGrad = ctx.createLinearGradient(0, stripY, 0, stripY + stripH);
  stripGrad.addColorStop(0, '#0A1420');
  stripGrad.addColorStop(1, '#050A12');
  ctx.fillStyle = stripGrad;
  ctx.fillRect(0, stripY, w, stripH);

  ctx.strokeStyle = 'rgba(127,227,255,0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, stripY + 0.5);
  ctx.lineTo(w, stripY + 0.5);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(127,227,255,0.18)';
  ctx.beginPath();
  ctx.moveTo(0, stripY + 18);
  ctx.lineTo(24, stripY);
  ctx.moveTo(w, stripY + 18);
  ctx.lineTo(w - 24, stripY);
  ctx.moveTo(0, stripY + stripH - 18);
  ctx.lineTo(24, stripY + stripH);
  ctx.moveTo(w, stripY + stripH - 18);
  ctx.lineTo(w - 24, stripY + stripH);
  ctx.stroke();

  // Left: radar dial.
  const rx = 120;
  const ry = 744;
  ctx.strokeStyle = 'rgba(127,227,255,0.38)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(rx, ry, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(127,227,255,0.22)';
  ctx.beginPath();
  ctx.arc(rx, ry, 14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(rx, ry, 6, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    const innerR = 18;
    const outerR = 22;
    ctx.strokeStyle = 'rgba(127,227,255,0.35)';
    ctx.beginPath();
    ctx.moveTo(rx + Math.cos(a) * innerR, ry + Math.sin(a) * innerR);
    ctx.lineTo(rx + Math.cos(a) * outerR, ry + Math.sin(a) * outerR);
    ctx.stroke();
  }
  const sweep = stamp * 1.8;
  ctx.strokeStyle = 'rgba(127,227,255,0.75)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(rx, ry);
  ctx.lineTo(rx + Math.cos(sweep) * 20, ry + Math.sin(sweep) * 20);
  ctx.stroke();
  ctx.fillStyle = 'rgba(127,227,255,0.18)';
  ctx.beginPath();
  ctx.moveTo(rx, ry);
  ctx.arc(rx, ry, 20, sweep - 0.45, sweep);
  ctx.closePath();
  ctx.fill();

  // Centre: launch prompt.
  const cx = 640;
  const cy = 744;
  const pulse = 0.18 + 0.16 * (0.5 + 0.5 * Math.sin(stamp * 1.6));
  ctx.strokeStyle = `rgba(127,227,255,${pulse})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(127,227,255,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 44, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(232,246,255,0.9)';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 10);
  ctx.lineTo(cx + 7, cy + 8);
  ctx.lineTo(cx, cy + 4);
  ctx.lineTo(cx - 7, cy + 8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(127,227,255,0.75)';
  ctx.beginPath();
  ctx.moveTo(cx, cy + 5);
  ctx.lineTo(cx + 3, cy + 12);
  ctx.lineTo(cx, cy + 10);
  ctx.lineTo(cx - 3, cy + 12);
  ctx.closePath();
  ctx.fill();

  // PRESS SPACE caption: left of the launch ring, right-aligned, clear of bottom edge.
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = `10px ${MONO}`;
  ctx.fillStyle = 'rgba(232,246,255,0.82)';
  fillSpaced(ctx, 'PRESS SPACE', 568, 736, 1.8, 'right');

  // Right: gauges.
  const gaugeX = 1160;
  const gaugeW = 96;
  const gaugeH = 4;
  const gauges = [
    { y: 704, label: 'FUEL 82', value: 0.82, color: '#7FE3FF' },
    { y: 721, label: 'HULL 100', value: 1.0, color: '#FFB347' },
    { y: 738, label: 'SYS OK', value: 0.64, color: '#52E5A0' },
  ];
  for (const gdef of gauges) {
    ctx.fillStyle = 'rgba(127,227,255,0.16)';
    ctx.fillRect(gaugeX, gdef.y, gaugeW, gaugeH);
    ctx.fillStyle = gdef.color;
    ctx.fillRect(gaugeX, gdef.y, gaugeW * gdef.value, gaugeH);
    const tickX = gaugeX + gaugeW * gdef.value;
    ctx.fillStyle = gdef.color;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(tickX - 0.5, gdef.y - 1, 1, gaugeH + 2);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `10px ${MONO}`;
    ctx.fillStyle = 'rgba(232,246,255,0.86)';
    ctx.fillText(gdef.label, 1108, gdef.y + 5);
  }

  // Key row: segmented, readable at 100%.
  const segments = [
    ['W', 'THRUST'],
    ['A/D', 'TURN'],
    ['SPACE', 'SCAN'],
    ['E', 'MINE'],
    ['F', 'REFUEL'],
    ['R', 'REPAIR'],
    ['TAB', 'ROUTE'],
    ['P', 'PAUSE'],
  ];
  const keyFont = `500 10px ${MONO}`;
  const actionFont = `500 10px ${MONO}`;
  const dot = '·';
  const buildRow = (gap) => {
    let total = 0;
    const parts = [];
    for (let i = 0; i < segments.length; i += 1) {
      const [k, a] = segments[i];
      ctx.font = keyFont;
      const kw = ctx.measureText(k).width;
      ctx.font = actionFont;
      const aw = ctx.measureText(a).width;
      const sw = kw + 4 + aw;
      parts.push({ k, a, kw, aw, sw });
      total += sw;
      if (i < segments.length - 1) {
        ctx.font = actionFont;
        const dw = ctx.measureText(dot).width;
        total += gap + dw + gap;
        parts[parts.length - 1].dotW = dw;
      }
    }
    return { parts, total, gap };
  };
  let row = buildRow(12);
  if (1256 - row.total < 700) row = buildRow(8);
  let cursor = 1256 - row.total;
  const baseY = 772;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (let i = 0; i < row.parts.length; i += 1) {
    const p = row.parts[i];
    ctx.font = keyFont;
    ctx.fillStyle = 'rgba(159,233,255,0.92)';
    ctx.fillText(p.k, cursor, baseY);
    cursor += p.kw + 4;
    ctx.font = actionFont;
    ctx.fillStyle = 'rgba(232,246,255,0.80)';
    ctx.fillText(p.a, cursor, baseY);
    cursor += p.aw;
    if (i < row.parts.length - 1) {
      cursor += row.gap;
      ctx.font = actionFont;
      ctx.fillStyle = 'rgba(232,246,255,0.35)';
      ctx.fillText(dot, cursor, baseY);
      cursor += p.dotW + row.gap;
    }
  }

  // Hangar: the fittings a settled run's tenth buys, kept between runs on the title screen.
  ctx.save();
  const hgX = 40;
  const hgY = 470;
  const hgW = 330;
  const hgH = 200;
  const hangarSave = safeWorld.hangar && typeof safeWorld.hangar === 'object'
    ? safeWorld.hangar
    : { credits: 0, modules: {} };
  const hangarCredits = Math.max(0, Math.floor(Number(hangarSave.credits) || 0));
  const fitted = hangarSave.modules && typeof hangarSave.modules === 'object' ? hangarSave.modules : {};

  const hgGrad = ctx.createLinearGradient(0, hgY, 0, hgY + hgH);
  hgGrad.addColorStop(0, 'rgba(5,10,18,0.62)');
  hgGrad.addColorStop(1, 'rgba(4,8,14,0.84)');
  ctx.fillStyle = hgGrad;
  ctx.fillRect(hgX, hgY, hgW, hgH);
  ctx.strokeStyle = 'rgba(127,227,255,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(hgX, hgY + 0.5);
  ctx.lineTo(hgX + hgW, hgY + 0.5);
  ctx.moveTo(hgX, hgY + hgH - 0.5);
  ctx.lineTo(hgX + hgW, hgY + hgH - 0.5);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = 'rgba(127,227,255,0.74)';
  fillSpaced(ctx, 'HANGAR', hgX + 14, hgY + 24, 2.4, 'left');
  ctx.textAlign = 'right';
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = 'rgba(232,246,255,0.84)';
  ctx.fillText(`${hangarCredits} CR`, hgX + hgW - 14, hgY + 24);

  for (let index = 0; index < HANGAR_MODULES.length; index += 1) {
    const module = HANGAR_MODULES[index];
    const owned = fitted[module.id] === true;
    const rowY = hgY + 56 + index * 28;
    ctx.textAlign = 'left';
    ctx.font = `600 11px ${MONO}`;
    ctx.fillStyle = owned ? 'rgba(82,229,160,0.94)' : 'rgba(159,233,255,0.94)';
    ctx.fillText(module.key, hgX + 14, rowY);
    ctx.font = `500 11px ${MONO}`;
    ctx.fillStyle = owned ? 'rgba(232,246,255,0.94)' : 'rgba(232,246,255,0.80)';
    ctx.fillText(module.name, hgX + 32, rowY);
    ctx.textAlign = 'right';
    ctx.font = `500 10px ${MONO}`;
    if (owned) {
      ctx.fillStyle = 'rgba(82,229,160,0.88)';
      ctx.fillText('FITTED', hgX + hgW - 14, rowY);
    } else if (hangarCredits >= module.cost) {
      ctx.fillStyle = 'rgba(127,227,255,0.88)';
      ctx.fillText(`${module.cost} CR · BUY`, hgX + hgW - 14, rowY);
    } else {
      ctx.fillStyle = 'rgba(232,246,255,0.42)';
      ctx.fillText(`${module.cost} CR`, hgX + hgW - 14, rowY);
    }
  }

  ctx.textAlign = 'left';
  ctx.font = `500 10px ${MONO}`;
  ctx.fillStyle = 'rgba(232,246,255,0.40)';
  fillSpaced(ctx, '10% OF EACH SETTLED BALANCE BANKS HERE', hgX + 14, hgY + 168, 0.5, 'left');
  if (typeof safeWorld.hangarNote === 'string' && safeWorld.hangarNote !== '') {
    // A purchase result gets its own line: the hint above already runs to the panel's right edge.
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,179,71,0.92)';
    ctx.fillText(safeWorld.hangarNote, hgX + 14, hgY + 186);
  }
  ctx.restore();

  ctx.restore();
  ctx.restore();
}
