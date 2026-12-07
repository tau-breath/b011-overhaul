import { CFG, PALETTE } from '../config.js';
import { playEvent } from '../audio.js';

export const HINTS = [
  { key: 'W', label: 'THRUST' },
  { key: 'A/D', label: 'TURN' },
  { key: 'SPACE', label: 'SCAN · 2 FUEL' },
  { key: 'F', label: 'FUEL · 2 CR/u' },
  { key: 'R', label: 'REPAIR · 2.5 CR/pt' },
  { key: 'ENTER', label: 'SETTLE AT GATE' },
];
export const HINT_LINES = HINTS.map((h) => h.key + ' ' + h.label);
export const HINT_TEXT = HINT_LINES.join('   ·   ');

let lowFuelWarned = false;

function text(ctx, str, x, y, px, color, align = 'left', alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = px + 'px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.fillText(String(str ?? ''), x, y);
  ctx.restore();
}

// A 10px stencilled label: the HUD separates what a thing is from what it reads.
function label(ctx, str, x, y, color, align, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha == null ? 0.5 : alpha;
  ctx.fillStyle = color || PALETTE.cyan;
  ctx.font = '14px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'top';
  ctx.letterSpacing = '1.1px';
  ctx.fillText(String(str), x, y);
  ctx.letterSpacing = '0px';
  ctx.restore();
}

function bar(ctx, x, y, w, h, ratio, fill, alphaTrack = 0.35, alphaFill = 1) {
  ctx.save();
  ctx.globalAlpha = alphaTrack;
  ctx.fillStyle = PALETTE.space;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = alphaTrack;
  ctx.strokeStyle = fill;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.globalAlpha = alphaFill;
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, Math.max(0, Math.min(w, w * Math.max(0, Math.min(1, ratio)))), h);
  ctx.restore();
}

function drawPopup(ctx, state, p) {
  if (!p || typeof p.text !== 'string') return;
  const cam = state.cam || { x: 0, y: 0, zoom: 1 };
  const sx = (p.x - cam.x) * (cam.zoom || 1) + CFG.DESIGN.width / 2;
  const sy = (p.y - cam.y) * (cam.zoom || 1) + CFG.DESIGN.height / 2;
  const life = Number(p.life) || 1.2;
  const tLeft = Number(p.t) || 0;
  const alpha = Math.max(0, Math.min(1, (life - tLeft) / 1.2));
  const col = p.colour || PALETTE.cyan;
  text(ctx, p.text, sx, sy - 10, 16, col, 'center', alpha);
}

export function drawHUD(ctx, state) {
  if (!ctx || !state) return;
  const ship = state.ship || {};
  const world = state.world || null;
  const time = Number(state.time) || 0;

  // Panel 1: left top. Label, then the measurement — never one flat wall of mono.
  const px = 24;
  let py = 24;

  // FUEL — the reserve that decides the run, so it alone carries the amber
  label(ctx, 'FUEL', px, py, PALETTE.cyan, 'left', 0.5);
  py += 14;
  const fuel = Number(ship.fuel) || 0;
  const fuelMax = Number(CFG.FUEL_MAX) || 1;
  bar(ctx, px, py + 2, 206, 8, fuel / fuelMax, PALETTE.gold, 0.22, 1);
  const fuelTxt = Math.floor(fuel) + '/' + Math.floor(fuelMax);
  text(ctx, fuelTxt, px + 218, py - 4, 17, PALETTE.gold, 'left', 1);
  py += 28;

  // HULL
  label(ctx, 'HULL', px, py, PALETTE.cyan, 'left', 0.5);
  py += 14;
  const hull = Number(ship.hull) || 0;
  const hullMax = Number(CFG.HULL_MAX) || 1;
  let hullCol = PALETTE.green;
  if (hull <= 20) hullCol = PALETTE.red;
  else if (hull <= 50) hullCol = PALETTE.gold;
  bar(ctx, px, py + 2, 206, 8, hull / hullMax, hullCol, 0.22, 1);
  text(ctx, Math.floor(hull).toString(), px + 218, py - 4, 17, hullCol, 'left', 1);
  py += 28;

  // CARGO
  const cargo = ship.cargo || { units: 0, value: 0 };
  const units = Number(cargo.units) || 0;
  const value = Math.round(Number(cargo.value) || 0);
  label(ctx, 'CARGO', px, py, PALETTE.cyan, 'left', 0.5);
  py += 16;
  let cargoStr = units + ' u · ' + value + ' CR';
  if (units > (Number(CFG.CARGO_OVERLOAD) || 0)) cargoStr += ' · OVERLOAD';
  text(ctx, cargoStr, px, py, 14, units > (Number(CFG.CARGO_OVERLOAD) || 0) ? PALETTE.red : PALETTE.cyan, 'left', 0.9);
  py += 26;

  // SCORE (local)
  const bodies = Number(state.stats && state.stats.bodies) || 0;
  const contracts = Number(state.stats && state.stats.contracts) || 0;
  const runTime = Number(state.runTime) || 0;
  const hullPct = hull / hullMax;
  const score = Math.max(
    0,
    Math.round(
      (Number(CFG.START_CREDIT || 0) + bodies * Number(CFG.SCORE_BODY || 0) + contracts * Number(CFG.SCORE_CONTRACT || 0)) *
        hullPct -
        runTime * Number(CFG.TIME_PENALTY || 0),
    ),
  );
  label(ctx, 'RUN SCORE', px, py, PALETTE.cyan, 'left', 0.45);
  py += 14;
  text(ctx, String(score), px, py, 19, PALETTE.cyan, 'left', 1);
  py += 26;

  label(ctx, 'CREDIT', px, py, PALETTE.cyan, 'left', 0.45);
  text(ctx, Math.round(Number(ship.credit) || 0) + ' CR', px + 58, py, 14, PALETTE.cyan, 'left', 0.8);

  // Right top block
  const rx = 1256;
  let ry = 24;
  const speed = Math.hypot(Number(ship.vx) || 0, Number(ship.vy) || 0);
  text(ctx, String(Math.round(speed)), rx, ry - 4, 26, PALETTE.cyan, 'right', 1);
  label(ctx, 'SPEED u/s', rx, ry + 24, PALETTE.cyan, 'right', 0.45);
  ry += 56;

  // V-WINDOW
  let nearest = null;
  let nearestDist = Infinity;
  if (world && Array.isArray(world.hotspots)) {
    for (const hs of world.hotspots) {
      const dx = (Number(hs.x) || 0) - (Number(ship.x) || 0);
      const dy = (Number(hs.y) || 0) - (Number(ship.y) || 0);
      const d = Math.hypot(dx, dy);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = hs;
      }
    }
  }
  label(ctx, 'V-WINDOW', rx, ry, PALETTE.cyan, 'right', 0.45);
  ry += 22;

  if (nearest && nearestDist <= 600) {
    const vStar = Number(nearest.vStar) || 0;
    const vMin = Math.max(Number(CFG.MINE_V_MIN) || 0, vStar - (Number(CFG.MINE_WINDOW) || 0));
    const vMax = Math.min(Number(CFG.MINE_V_MAX) || 400, vStar + (Number(CFG.MINE_WINDOW) || 0));
    const barW = 280;
    const barH = 12;
    const bx = rx - barW;
    // track
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillRect(bx, ry, barW, barH);
    ctx.restore();
    // valid band
    const bandL = Math.max(0, Math.min(barW, (vMin / 400) * barW));
    const bandR = Math.max(0, Math.min(barW, (vMax / 400) * barW));
    const bandW = Math.max(0, bandR - bandL);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = PALETTE.green;
    ctx.fillRect(bx + bandL, ry, bandW, barH);
    ctx.restore();
    // marker
    const mx = bx + Math.max(0, Math.min(barW, (speed / 400) * barW));
    const inBand = speed >= vMin && speed <= vMax;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = inBand ? PALETTE.cyan : PALETTE.red;
    ctx.fillRect(mx - 1.5, ry - 1, 3, barH + 2);
    ctx.restore();
    ry += barH + 10;
    label(ctx, 'CUT WINDOW · IDEAL ' + Math.round(vStar) + ' u/s', rx, ry, PALETTE.cyan, 'right', 0.45);
    ry += 26;
    // cut hint
    const inMineRange = nearestDist <= (Number(CFG.MINE_RADIUS) || 34) + 60;
    if (speed > (Number(CFG.MINE_GRAZE_V) || 380)) {
      text(ctx, 'TOO FAST — GRAZE', rx, ry, 15, PALETTE.red, 'right', 1);
      ry += 28;
    } else if (inMineRange && inBand) {
      const blink = 0.5 + 0.5 * Math.sin(time * 4);
      text(ctx, 'CUT NOW', rx, ry, 15, PALETTE.green, 'right', Math.max(0.25, blink));
      ry += 28;
    }
  } else {
    text(ctx, 'NO HOTSPOT IN RANGE', rx, ry, 14, PALETTE.gold, 'right', 1);
    ry += 20;
  }

  // Scan hint
  const scanCost = Number(CFG.SCAN_COST) || 2;
  if (fuel < scanCost) {
    text(ctx, 'SPACE · SCAN 2 FUEL', rx, ry, 14, PALETTE.red, 'right', 0.5);
  } else {
    text(ctx, 'SPACE · SCAN 2 FUEL', rx, ry, 14, PALETTE.cyan, 'right', 0.8);
  }

  // Bottom-left discovery log
  const logX = 24;
  const logBaseY = CFG.DESIGN.height - 96;
  const logLines = Array.isArray(state.log) ? state.log : [];
  const maxLines = Number(CFG.LOG_LINES) || 3;
  const start = Math.max(0, logLines.length - maxLines);
  if (logLines.length === 0) {
    text(ctx, '· NO CONTACTS — SPACE TO SCAN', logX, logBaseY, 14, PALETTE.cyan, 'left', 1);
  } else {
    for (let i = start; i < logLines.length; i++) {
      const entry = logLines[i] || {};
      const name = entry.name || 'UNK';
      const kind = entry.kind || '?';
      const res = entry.resource || '';
      const amt = Number(entry.amount) || 0;
      const line = '· ' + name + ' · ' + kind + (res ? ' · ' + res + ' ' + amt : '');
      text(ctx, line, logX, logBaseY + (i - start) * 18, 14, PALETTE.cyan, 'left', 0.85);
    }
  }

  // Bottom-centre control strip
  {
    ctx.save();
    ctx.font = '14px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
    const gap = 24;
    const widths = HINT_LINES.map((s) => ctx.measureText(s).width);
    const total = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, HINT_LINES.length - 1);
    let x = CFG.DESIGN.width / 2 - total / 2;
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = PALETTE.cyan;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (let i = 0; i < HINT_LINES.length; i++) {
      ctx.fillText(HINT_LINES[i], x, 784);
      x += widths[i] + gap;
    }
    ctx.restore();
  }

  // Bottom-right minimap
  const mapCx = 1170;
  const mapCy = 690;
  const mapR = 72;
  label(ctx, 'SECTOR', mapCx, mapCy - mapR - 18, PALETTE.cyan, 'center', 0.45);
  ctx.save();
  ctx.beginPath();
  ctx.arc(mapCx, mapCy, mapR, 0, Math.PI * 2);
  ctx.clip();
  // fill sector disc
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = PALETTE.space;
  ctx.fillRect(mapCx - mapR, mapCy - mapR, mapR * 2, mapR * 2);
  ctx.restore();
  // outline
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(mapCx, mapCy, mapR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  const sectorR = Number(CFG.SECTOR_RADIUS) || 2800;
  const scale = (mapR - 8) / sectorR;
  ctx.save();
  ctx.beginPath();
  ctx.arc(mapCx, mapCy, mapR, 0, Math.PI * 2);
  ctx.clip();
  // bodies
  if (world && Array.isArray(world.bodies)) {
    for (const b of world.bodies) {
      const bxw = (Number(b.x) || 0) * scale + mapCx;
      const byw = (Number(b.y) || 0) * scale + mapCy;
      let col = PALETTE.purple;
      if (b.kind === 'star') col = PALETTE.gold;
      else if (b.kind === 'planet') col = PALETTE.purple;
      ctx.globalAlpha = 1;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(bxw, byw, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // hotspots
  if (world && Array.isArray(world.hotspots)) {
    for (const hs of world.hotspots) {
      const hx = (Number(hs.x) || 0) * scale + mapCx;
      const hy = (Number(hs.y) || 0) * scale + mapCy;
      ctx.globalAlpha = 1;
      ctx.fillStyle = PALETTE.green;
      ctx.fillRect(hx - 1, hy - 1, 2, 2);
    }
  }
  // gate
  if (world && world.gate) {
    const gx = (Number(world.gate.x) || 0) * scale + mapCx;
    const gy = (Number(world.gate.y) || 0) * scale + mapCy;
    ctx.globalAlpha = 1;
    ctx.strokeStyle = PALETTE.cyan;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(gx, gy, 3, 0, Math.PI * 2);
    ctx.stroke();
  }
  // ship
  const sxm = (Number(ship.x) || 0) * scale + mapCx;
  const sym = (Number(ship.y) || 0) * scale + mapCy;
  const ang = Number(ship.angle) || 0;
  ctx.save();
  ctx.translate(sxm, sym);
  ctx.rotate(ang);
  ctx.globalAlpha = 1;
  ctx.fillStyle = PALETTE.cyan;
  ctx.beginPath();
  ctx.moveTo(4, 0);
  ctx.lineTo(-3, -3);
  ctx.lineTo(-3, 3);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.restore();

  // Low fuel warning
  if (fuel <= 20) {
    const blink = 0.5 + 0.5 * Math.sin(time * 4);
    text(ctx, 'LOW FUEL', px, CFG.DESIGN.height - 40, 16, PALETTE.red, 'left', Math.max(0.3, blink));
    if (!lowFuelWarned) {
      lowFuelWarned = true;
      try {
        playEvent('low_fuel');
      } catch (e) {}
    }
  } else {
    lowFuelWarned = false;
  }

  // Popups
  if (Array.isArray(state.popups)) {
    for (const p of state.popups) {
      drawPopup(ctx, state, p);
    }
  }
}