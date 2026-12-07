import { CFG, PALETTE } from '../config.js';
import { getImage, getVideo } from '../assets.js';
import { HINTS, HINT_LINES, HINT_TEXT } from './hud.js';
import { drawHangar } from './hangar.js';
import { setScene } from '../audio.js';

const FONT = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
const SERIF = 'Georgia, "DejaVu Serif", "Liberation Serif", "Times New Roman", serif';

function setFont(ctx, px, alpha, color, align, baseline) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = px + 'px ' + FONT;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = baseline || 'top';
}

function setSerif(ctx, px, alpha, color, align, baseline) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = px + 'px ' + SERIF;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = baseline || 'top';
  ctx.letterSpacing = '0px';
}

function fillRect(ctx, x, y, w, h, color, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

function rectStroke(ctx, x, y, w, h, color, alpha, width) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width || 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.restore();
}

function line(ctx, x1, y1, x2, y2, color, alpha, width) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width || 1;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function blinkAlpha(time, speed) {
  return 0.55 + 0.45 * (0.5 + 0.5 * Math.sin((Number(time) || 0) * (speed || 4)));
}

function seeded(seed) {
  let s = (Number(seed) || 7) >>> 0;
  return function rand() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function wrapLines(ctx, text, maxChars) {
  const words = String(text || '').split(' ');
  const lines = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = cur ? cur + ' ' + w : w;
    if (next.length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function drawCover(ctx, img, x, y, w, h, alpha) {
  if (!img) return false;
  const iw = img.naturalWidth || img.videoWidth || img.width || 0;
  const ih = img.naturalHeight || img.videoHeight || img.height || 0;
  if (iw <= 0 || ih <= 0) return false;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
  return true;
}

function drawTitleBackground(ctx, state, W, H) {
  const still = getImage('title_bg');
  let drew = false;
  if (still) {
    drew = drawCover(ctx, still, 0, 0, W, H, 0.85);
  }
  if (!drew) {
    fillRect(ctx, 0, 0, W, H, PALETTE.space, 1);
    const rand = seeded(state && state.seed);
    for (let i = 0; i < 140; i++) {
      const x = rand() * W;
      const y = rand() * H;
      const r = 1 + rand();
      const a = 0.2 + rand() * 0.5;
      fillRect(ctx, x, y, r, r, PALETTE.cyan, a);
    }
    // purple nebula: 5 overlapping alpha circles
    const neb = [
      { x: 260, y: 220, r: 220 },
      { x: 460, y: 300, r: 180 },
      { x: 640, y: 240, r: 200 },
      { x: 820, y: 340, r: 160 },
      { x: 540, y: 420, r: 190 },
    ];
    for (let i = 0; i < neb.length; i++) {
      const n = neb[i];
      ctx.save();
      ctx.globalAlpha = 0.05;
      ctx.fillStyle = PALETTE.purple;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // planet limb partly off-screen right
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = PALETTE.gold;
    ctx.beginPath();
    ctx.arc(W + 120, H * 0.62, 340, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // 2 thin broken rings
    for (let ring = 0; ring < 2; ring++) {
      const rr = 390 + ring * 34;
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = PALETTE.purple;
      ctx.lineWidth = 1.5;
      for (let seg = 0; seg < 18; seg++) {
        if (seg % 3 === 0) continue;
        const a0 = Math.PI * 0.7 + seg * (Math.PI * 0.8 / 18);
        const a1 = a0 + (Math.PI * 0.8 / 18) * 0.7;
        ctx.beginPath();
        ctx.arc(W + 120, H * 0.62, rr, a0, a1);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  const vid = getVideo('intro_warp');
  // The bed carries the music: the warp clip is a picture only and stays muted.
  if (vid) vid.muted = true;
  if (vid && vid.readyState >= 2) {
    try {
      drawCover(ctx, vid, 0, 0, W, H, 0.35);
    } catch (e) {
      // ignore draw errors
    }
  } else {
    // warp streaks radiating from centre
    const t = Number(state && state.time) || 0;
    const cx = W / 2;
    const cy = H / 2;
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const base = 40 + ((i * 37) % 120);
      const pulse = (t * 90 + i * 23) % 420;
      const r1 = base + pulse;
      const r2 = r1 + 20 + (i % 5) * 8;
      const x1 = cx + Math.cos(a) * r1;
      const y1 = cy + Math.sin(a) * r1;
      const x2 = cx + Math.cos(a) * r2;
      const y2 = cy + Math.sin(a) * r2;
      line(ctx, x1, y1, x2, y2, PALETTE.cyan, 0.25, 1);
    }
  }

  // darken for legibility
  fillRect(ctx, 0, 0, W, H, PALETTE.space, 0.45);
}

function titleLabel(ctx, str, x, y, color, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha == null ? 0.55 : alpha;
  ctx.fillStyle = color || PALETTE.cyan;
  ctx.font = '10px ' + FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.letterSpacing = '1.8px';
  ctx.fillText(String(str), x, y);
  ctx.letterSpacing = '0px';
  ctx.restore();
}

function drawTitle(ctx, state, W, H) {
  drawTitleBackground(ctx, state, W, H);
  const meta = (state && state.meta) || { runs: 0, best: 0, credits: 0, modules: {} };

  // The name is set as a plaque on the hull: serif caps, no glow, a rule that measures it.
  setSerif(ctx, 74, 1, PALETTE.cyan, 'left', 'alphabetic');
  ctx.letterSpacing = '-1px';
  ctx.fillText('DRIFT SURVEY', 92, 268);
  ctx.letterSpacing = '0px';
  line(ctx, 96, 288, 96 + 344, 288, PALETTE.gold, 0.8, 2);
  titleLabel(ctx, 'DEEP SPACE EXPEDITION · KEPLER GATE', 98, 302, PALETTE.gold, 0.9);

  setFont(ctx, 20, blinkAlpha(state && state.time, 4), PALETTE.cyan, 'left', 'alphabetic');
  ctx.fillText('PRESS ENTER', 96, 392);
  titleLabel(ctx, 'OR CLICK TO LAUNCH', 98, 404, PALETTE.cyan, 0.6);

  const runs = Math.floor(Number(meta.runs) || 0);
  const best = Math.floor(Number(meta.best) || 0);
  const credits = Math.floor(Number(meta.credits) || 0);
  titleLabel(ctx, 'RUNS', 96, 448, PALETTE.cyan, 0.45);
  setFont(ctx, 15, 0.95, PALETTE.cyan, 'left', 'top');
  ctx.fillText(String(runs), 96, 460);
  titleLabel(ctx, 'BEST', 168, 448, PALETTE.cyan, 0.45);
  setFont(ctx, 15, 0.95, PALETTE.cyan, 'left', 'top');
  ctx.fillText(best + ' CR', 168, 460);
  titleLabel(ctx, 'HANGAR', 272, 448, PALETTE.cyan, 0.45);
  setFont(ctx, 15, 0.95, PALETTE.gold, 'left', 'top');
  ctx.fillText(credits + ' CR', 272, 460);

  // Controls: two measured columns, key in amber, action in the reading colour.
  const leftX = 96;
  const rightX = 420;
  const startY = 516;
  const lineH = 21;
  const half = Math.ceil(HINT_LINES.length / 2);
  for (let i = 0; i < HINT_LINES.length; i++) {
    const col = i < half ? 0 : 1;
    const row = i < half ? i : i - half;
    const x = col === 0 ? leftX : rightX;
    const y = startY + row * lineH;
    setFont(ctx, 12, 0.62, PALETTE.cyan, 'left', 'top');
    ctx.fillText(HINT_LINES[i], x, y);
  }

  const fitted = [];
  const mods = Array.isArray(CFG.MODULES) ? CFG.MODULES : [];
  for (let i = 0; i < mods.length; i++) {
    const mod = mods[i];
    if (mod && meta.modules && Number(meta.modules[mod.id]) > 0) fitted.push(String(mod.name || mod.id));
  }
  titleLabel(ctx, 'FITTED MODULES', 96, 612, PALETTE.cyan, 0.45);
  setFont(ctx, 13, 0.9, fitted.length ? PALETTE.green : PALETTE.cyan, 'left', 'top');
  ctx.fillText(fitted.length ? fitted.join(' · ') : 'NONE · 1-4 TO FIT AT THE HANGAR', 96, 624);
}

function drawGuide(ctx, state, W, H) {
  fillRect(ctx, 0, 0, W, H, PALETTE.space, 0.72);
  const panelW = 900;
  const panelH = 520;
  const px = (W - panelW) / 2;
  const py = (H - panelH) / 2;
  fillRect(ctx, px, py, panelW, panelH, PALETTE.space, 0.45);
  rectStroke(ctx, px, py, panelW, panelH, PALETTE.cyan, 0.5, 1.5);

  setSerif(ctx, 34, 1, PALETTE.cyan, 'center', 'top');
  ctx.fillText('FLIGHT SCHOOL', W / 2, py + 28);

  const lines = [
    '1 SPACE fires the survey ring (costs 2 fuel) and reveals orbits and hotspots.',
    '2 Dive close to a planet inside its gravity band with the engine off — a slingshot adds speed for free.',
    '3 Cut a hotspot at 120-320 u/s. Never stop: speed IS the drill.',
    '4 F buys fuel, R repairs hull, both within 140 u of the gate. ENTER inside 70 u settles the run.',
  ];

  let y = py + 96;
  for (let i = 0; i < lines.length; i++) {
    const wrapped = wrapLines(ctx, lines[i], 76);
    for (let j = 0; j < wrapped.length; j++) {
      setFont(ctx, 16, 0.95, PALETTE.cyan, 'left', 'top');
      ctx.fillText(wrapped[j], px + 52, y);
      y += 26;
    }
    y += 18;
  }

  setFont(ctx, 18, blinkAlpha(state && state.time, 4), PALETTE.cyan, 'center', 'alphabetic');
  ctx.fillText('PRESS ENTER · LAUNCH', W / 2, py + panelH - 50);

  if (state && state.guide && state.guide.active) {
    const step = Math.max(0, Math.floor(Number(state.guide.step) || 0));
    setFont(ctx, 14, 1, PALETTE.gold, 'center', 'alphabetic');
    ctx.fillText('STEP ' + (step + 1) + ' / 4', W / 2, py + panelH - 18);
  }
}

function drawPaused(ctx, state, W, H) {
  fillRect(ctx, 0, 0, W, H, PALETTE.space, 0.62);
  setSerif(ctx, 48, 1, PALETTE.cyan, 'center', 'alphabetic');
  ctx.fillText('PAUSED', W / 2, 330);
  setFont(ctx, 18, 0.95, PALETTE.cyan, 'center', 'alphabetic');
  ctx.fillText('ENTER / ESC · RESUME', W / 2, 374);
  const runTime = Math.floor(Number(state && state.runTime) || 0);
  setFont(ctx, 14, 0.85, PALETTE.cyan, 'center', 'alphabetic');
  ctx.fillText('RUN TIME ' + runTime + 's', W / 2, 404);
  setFont(ctx, 14, 0.6, PALETTE.cyan, 'center', 'alphabetic');
  ctx.fillText(HINT_TEXT, W / 2, 560);
}

function drawTow(ctx, state, W, H) {
  fillRect(ctx, 0, 0, W, H, PALETTE.space, 0.78);
  setSerif(ctx, 46, 1, PALETTE.gold, 'center', 'alphabetic');
  ctx.fillText('EMERGENCY TOW', W / 2, 300);
  setFont(ctx, 18, 1, PALETTE.red, 'center', 'alphabetic');
  ctx.fillText('HULL OR FUEL LOST — 50% OF CARGO JETTISONED', W / 2, 360);
  setFont(ctx, 16, 0.75, PALETTE.cyan, 'center', 'alphabetic');
  ctx.fillText('TUG LOCKED · RETURNING TO THE GATE', W / 2, 400);
  setFont(ctx, 20, blinkAlpha(state && state.time, 4), PALETTE.cyan, 'center', 'alphabetic');
  ctx.fillText('PRESS ENTER · NEW RUN', W / 2, 470);
}

function rowColor(value) {
  const n = Number(value) || 0;
  if (n < 0) return PALETTE.red;
  if (n > 0) return PALETTE.green;
  return PALETTE.cyan;
}

function formatRowValue(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value ?? '');
  if (n > 0) return '+' + Math.round(n);
  return String(Math.round(n));
}

function drawDebrief(ctx, state, W, H) {
  fillRect(ctx, 0, 0, W, H, PALETTE.space, 0.8);
  const panelW = 760;
  const panelH = 440;
  const px = (W - panelW) / 2;
  const py = (H - panelH) / 2;
  fillRect(ctx, px, py, panelW, panelH, PALETTE.space, 0.35);
  rectStroke(ctx, px, py, panelW, panelH, PALETTE.cyan, 0.5, 1.5);

  setSerif(ctx, 34, 1, PALETTE.cyan, 'center', 'top');
  ctx.fillText('Expedition debrief', W / 2, py + 22);

  const rows = Array.isArray(state && state.settleRows) ? state.settleRows : [];
  let y = py + 92;
  const leftX = px + 44;
  const rightX = px + panelW - 44;
  if (rows.length === 0) {
    setFont(ctx, 18, 0.9, PALETTE.gold, 'left', 'top');
    ctx.fillText('NO SETTLEMENT DATA', leftX, y);
    y += 30;
  } else {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] || {};
      const label = String(row.label ?? 'ROW');
      const value = row.value;
      const col = rowColor(value);
      setFont(ctx, 14, 0.55, PALETTE.cyan, 'left', 'top');
      ctx.letterSpacing = '1.1px';
      ctx.fillText(label, leftX, y + 3);
      ctx.letterSpacing = '0px';
      setFont(ctx, 17, 1, col, 'right', 'top');
      ctx.fillText(formatRowValue(value), rightX, y);
      y += 30;
    }
  }

  line(ctx, leftX, y + 6, rightX, y + 6, PALETTE.cyan, 0.35, 1);
  y += 24;
  const total = Math.round(Number(state && state.settleTotal) || 0);
  setSerif(ctx, 36, 1, PALETTE.gold, 'right', 'top');
  ctx.fillText('TOTAL ' + total + ' CR', rightX, y - 6);

  const banked = Math.round(total * (Number(CFG.HANGAR_SHARE) || 0));
  const best = Math.round(Number(state && state.meta && state.meta.best) || 0);
  const ship = (state && state.ship) || {};
  setFont(ctx, 14, 0.9, PALETTE.cyan, 'left', 'top');
  ctx.fillText('BANKED TO HANGAR ' + banked + ' CR · BEST ' + best, leftX, y + 4);
  setFont(ctx, 14, 0.8, PALETTE.cyan, 'left', 'top');
  ctx.fillText('HULL ' + Math.round((Number(ship.hull) || 0) / ((CFG && CFG.HULL_MAX) || 1) * 100) + '% · RUN TIME ' + Math.round(Number(state && state.runTime) || 0) + 's · GRAZES ' + (Number(ship.grazes) || 0), leftX, y + 26);

  // Discovery log on left under rows
  const log = Array.isArray(state && state.log) ? state.log : [];
  const start = Math.max(0, log.length - 8);
  let ly = y + 92;
  setFont(ctx, 14, 0.75, PALETTE.cyan, 'left', 'top');
  ctx.fillText('DISCOVERY LOG', leftX, ly);
  ly += 20;
  if (start >= log.length) {
    setFont(ctx, 14, 0.6, PALETTE.cyan, 'left', 'top');
    ctx.fillText('· NO DISCOVERIES', leftX, ly);
  } else {
    for (let i = start; i < log.length; i++) {
      const entry = log[i] || {};
      const name = String(entry.name || 'UNK');
      const kind = String(entry.kind || 'contact');
      setFont(ctx, 14, 0.8, PALETTE.cyan, 'left', 'top');
      ctx.fillText('· ' + name + ' · ' + kind, leftX, ly);
      ly += 18;
    }
  }

  setFont(ctx, 20, blinkAlpha(state && state.time, 4), PALETTE.cyan, 'center', 'alphabetic');
  ctx.fillText('PRESS ENTER · NEXT RUN', W / 2, py + panelH - 28);
}

export function drawScreen(ctx, state) {
  if (!ctx || !state) return;
  const screen = state.screen || 'title';
  try {
    setScene(screen);
  } catch (e) {
    // audio is optional
  }

  if (screen === 'play') {
    return;
  }

  const W = (CFG.DESIGN && CFG.DESIGN.width) || 1280;
  const H = (CFG.DESIGN && CFG.DESIGN.height) || 800;

  if (screen === 'title') {
    drawTitle(ctx, state, W, H);
    return;
  }
  if (screen === 'guide') {
    drawGuide(ctx, state, W, H);
    return;
  }
  if (screen === 'paused') {
    drawPaused(ctx, state, W, H);
    return;
  }
  if (screen === 'tow') {
    drawTow(ctx, state, W, H);
    return;
  }
  if (screen === 'debrief') {
    drawDebrief(ctx, state, W, H);
    return;
  }
  if (screen === 'hangar') {
    drawHangar(ctx, state);
  }
}
