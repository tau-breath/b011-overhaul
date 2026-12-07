import { CFG, PALETTE } from '../config.js';

// Two voices, one console: a serif for the ship's plaques and headings, the mono for
// measured values only. Nothing else sets a family.
const FONT = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
const SERIF = 'Georgia, "DejaVu Serif", "Liberation Serif", "Times New Roman", serif';

function setFont(ctx, px, alpha, color, align, baseline) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = px + 'px ' + FONT;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = baseline || 'top';
  ctx.letterSpacing = '0px';
}

function setSerif(ctx, px, alpha, color, align, baseline) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = px + 'px ' + SERIF;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = baseline || 'top';
  ctx.letterSpacing = '0px';
}

// A 10px stencilled label: spaced caps, never the same weight as a value.
function label(ctx, str, x, y, color, align, alpha) {
  ctx.globalAlpha = alpha == null ? 0.55 : alpha;
  ctx.fillStyle = color || PALETTE.cyan;
  ctx.font = '10px ' + FONT;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'top';
  ctx.letterSpacing = '1.6px';
  ctx.fillText(String(str), x, y);
  ctx.letterSpacing = '0px';
}

function value(ctx, str, x, y, px, color, align, alpha) {
  ctx.globalAlpha = alpha == null ? 1 : alpha;
  ctx.fillStyle = color || PALETTE.cyan;
  ctx.font = px + 'px ' + FONT;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'top';
  ctx.letterSpacing = '0px';
  ctx.fillText(String(str), x, y);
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

function rectStroke(ctx, x, y, w, h, color, alpha, width) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width || 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.restore();
}

function fillRect(ctx, x, y, w, h, color, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

function circle(ctx, x, y, r, color, alpha, stroke, width) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (stroke) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
}

// Corner ticks turn a rectangle into a drafting plate without drawing a glowing card.
function plate(ctx, x, y, w, h, accent, accentAlpha) {
  fillRect(ctx, x, y, w, h, PALETTE.space, 0.5);
  rectStroke(ctx, x, y, w, h, PALETTE.cyan, 0.16, 1);
  const t = 9;
  ctx.save();
  ctx.globalAlpha = accentAlpha == null ? 0.55 : accentAlpha;
  ctx.strokeStyle = accent || PALETTE.gold;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y + t); ctx.lineTo(x, y); ctx.lineTo(x + t, y);
  ctx.moveTo(x + w - t, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + t);
  ctx.moveTo(x + w, y + h - t); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - t, y + h);
  ctx.moveTo(x + t, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - t);
  ctx.stroke();
  ctx.restore();
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text || '').split(' ');
  const lines = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const test = line ? line + ' ' + word : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

function bodyColor(kind) {
  if (kind === 'star') return PALETTE.gold;
  if (kind === 'planet') return PALETTE.cyan;
  return PALETTE.green;
}

function bodyRadius(kind) {
  if (kind === 'star') return 13;
  if (kind === 'planet') return 9;
  return 7;
}

function findBody(world, id) {
  const bodies = world && Array.isArray(world.bodies) ? world.bodies : [];
  for (let i = 0; i < bodies.length; i++) {
    if (bodies[i] && bodies[i].id === id) return bodies[i];
  }
  return null;
}

function surveyInfo(world) {
  const bodies = world && Array.isArray(world.bodies) ? world.bodies : [];
  const nonStar = bodies.filter((b) => b && b.kind !== 'star');
  const surveyed = nonStar.filter((b) => b.revealed === true || b.surveyed === true);
  const unsurveyed = nonStar.filter((b) => !(b.revealed === true || b.surveyed === true));
  return { total: nonStar.length, surveyed: surveyed.length, unsurveyed };
}

function phaseInfo(world) {
  const info = surveyInfo(world);
  const total = info.total || 8;
  const done = info.surveyed;
  const tier = total <= 0 ? 1 : Math.min(3, Math.floor((done / total) * 3) + 1);
  const names = ['INNER SURVEY', 'MID REACH', 'OUTER CHART'];
  const phaseName = tier >= 3 && done >= total ? 'FINAL CHART' : names[tier - 1];
  return { ...info, tier, phaseName };
}

function routeBodyId(world, legId) {
  const routes = world && world.routes ? world.routes : null;
  const r = routes && routes[legId] ? routes[legId] : null;
  return r ? r.bodyId : null;
}

function riskPercent(route) {
  const raw = route && route.risk != null ? String(route.risk) : '?';
  const num = parseFloat(raw);
  return { text: raw.indexOf('%') >= 0 ? raw : raw + '%', hot: Number.isFinite(num) && num >= 0.5 };
}

// One leg is a plaque: heading, then four measured cells. The cells are fixed-width, so a
// long number can never run past the plate and into its neighbour.
function drawLeg(ctx, world, id, x, y, selected) {
  const routes = world && world.routes ? world.routes : null;
  const route = routes && routes[id] ? routes[id] : null;
  const w = 320;
  const h = 82;
  const accent = selected ? PALETTE.gold : PALETTE.cyan;
  plate(ctx, x, y, w, h, accent, selected ? 0.9 : 0.28);
  if (selected) fillRect(ctx, x, y, w, 2, PALETTE.gold, 0.9);

  const target = route ? findBody(world, route.bodyId) : null;
  const bodyName = target ? String(target.name || target.id || 'UNKNOWN') : 'NO CONTACT';
  setSerif(ctx, 17, 1, selected ? PALETTE.cyan : PALETTE.cyan, 'left', 'alphabetic');
  ctx.fillText('LEG ' + id, x + 14, y + 26);
  value(ctx, bodyName, x + w - 14, y + 12, 11, PALETTE.cyan, 'right', 0.6);
  line(ctx, x + 14, y + 34, x + w - 14, y + 34, PALETTE.cyan, 0.14, 1);

  const risk = riskPercent(route);
  const cells = [
    { k: 'FUEL', v: route && route.fuel != null ? String(route.fuel) : '?' },
    { k: 'TIME', v: route && route.time != null ? String(route.time) + (String(route.time).indexOf('s') >= 0 ? '' : 's') : '?' },
    { k: 'CARGO', v: route && route.cargo != null ? String(route.cargo) : '?' },
    { k: 'RISK', v: risk.text },
  ];
  const cellW = (w - 28) / 4;
  for (let i = 0; i < cells.length; i++) {
    const cx = x + 14 + i * cellW;
    label(ctx, cells[i].k, cx, y + 44, PALETTE.cyan, 'left', 0.45);
    const hot = cells[i].k === 'RISK' && risk.hot;
    value(ctx, cells[i].v, cx, y + 58, 16, hot ? PALETTE.red : PALETTE.cyan, 'left', 1);
    if (i > 0) line(ctx, cx - 6, y + 44, cx - 6, y + 74, PALETTE.cyan, 0.1, 1);
  }
}

export function drawHangar(ctx, state) {
  if (!ctx || !state) return;
  const W = (CFG.DESIGN && CFG.DESIGN.width) || 1280;
  const H = (CFG.DESIGN && CFG.DESIGN.height) || 800;
  const world = state.world || null;
  const meta = state.meta || { credits: 0, runs: 0, best: 0, modules: {} };
  const modules = (meta && meta.modules) || {};

  // 1. Ground: one flat field, no grid. The chart frame does the work instead.
  fillRect(ctx, 0, 0, W, H, PALETTE.space, 1);

  // plotted chart frame with a tick scale along its foot
  const fx = 40;
  const fy = 112;
  const fw = 700;
  const fh = 452;
  line(ctx, fx, fy, fx + fw, fy, PALETTE.cyan, 0.14, 1);
  line(ctx, fx, fy, fx, fy + fh, PALETTE.cyan, 0.14, 1);
  for (let i = 0; i <= 10; i++) {
    const ty = fy + (fh / 10) * i;
    line(ctx, fx - 5, ty, fx, ty, PALETTE.cyan, 0.22, 1);
    if (i % 5 === 0) label(ctx, String((10 - i) * 400), fx - 10, ty - 5, PALETTE.cyan, 'right', 0.35);
  }
  for (let i = 0; i <= 10; i++) {
    const tx = fx + (fw / 10) * i;
    line(ctx, tx, fy + fh, tx, fy + fh + 5, PALETTE.cyan, 0.22, 1);
  }

  // 2. Header: a plaque, not a kicker above a heading.
  setSerif(ctx, 38, 1, PALETTE.cyan, 'left', 'alphabetic');
  ctx.fillText('HANGAR', 48, 74);
  label(ctx, 'DRY DOCK · RUN ' + ((Number(meta.runs) || 0) + 1), 50, 86, PALETTE.cyan, 'left', 0.5);

  const credits = Math.round(Number(meta.credits) || 0);
  const best = Math.round(Number(meta.best) || 0);
  value(ctx, credits + ' CR', 1232, 42, 24, PALETTE.gold, 'right', 1);
  label(ctx, 'CREDITS · BEST ' + best + ' CR', 1232, 72, PALETTE.gold, 'right', 0.6);
  line(ctx, 900, 96, 1232, 96, PALETTE.cyan, 0.14, 1);

  // Mission briefing / phase / survey progress
  const phase = phaseInfo(world);
  label(ctx, 'MISSION', 48, 108, PALETTE.gold, 'left', 0.7);
  value(ctx, 'CHART ALL ' + phase.total + ' BODIES & OPEN THE ORIN ROUTE', 104, 106, 14, PALETTE.cyan, 'left', 0.95);
  label(ctx, 'PHASE ' + phase.tier + ': ' + phase.phaseName, 48, 126, PALETTE.cyan, 'left', 0.55);
  value(ctx, 'SURVEYED ' + phase.surveyed + '/' + phase.total, 290, 124, 14, PALETTE.gold, 'left', 1);
  const uns = phase.unsurveyed.slice(0, 2).map((b) => String(b.name || b.id || 'UNK'));
  if (uns.length > 0) {
    label(ctx, 'UNSURVEYED', 48, 144, PALETTE.green, 'left', 0.7);
    value(ctx, uns.join(' · '), 132, 142, 14, PALETTE.green, 'left', 0.95);
    value(ctx, 'NEXT LEG: SURVEY ' + uns[0], 48, 160, 14, PALETTE.cyan, 'left', 0.85);
  } else {
    value(ctx, 'SECTOR CHARTED - SETTLE AT GATE TO BANK CREDITS', 48, 144, 14, PALETTE.green, 'left', 0.95);
  }

  // 3. Node map
  const gateX = 96;
  const gateY = 400;
  circle(ctx, gateX, gateY, 11, PALETTE.cyan, 0.9, true, 1.5);
  circle(ctx, gateX, gateY, 2.5, PALETTE.gold, 1, false, 1);
  label(ctx, 'GATE', gateX, gateY + 16, PALETTE.cyan, 'center', 0.6);

  const bodies = world && Array.isArray(world.bodies) ? world.bodies : [];
  const n = bodies.length;
  const selectedRoute = world && typeof world.route === 'string' ? world.route : 'A';
  const routeAId = routeBodyId(world, 'A');
  const routeBId = routeBodyId(world, 'B');
  const nodePos = (i) => ({
    x: 260 + (i / Math.max(1, n - 1)) * 400,
    y: 290 + Math.sin(i * 1.7) * 104,
  });

  // orbit arcs: the field the contacts sit in, drawn as measured arcs rather than a glow
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.strokeStyle = PALETTE.purple;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 5]);
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(gateX + 120, gateY - 10, 190 + i * 120, -0.9, 0.9);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();

  for (let i = 0; i < n; i++) {
    const p = nodePos(i);
    line(ctx, gateX, gateY, p.x, p.y, PALETTE.purple, 0.18, 1);
  }
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    if (!b) continue;
    const p = nodePos(i);
    if (routeAId != null && b.id === routeAId) line(ctx, gateX, gateY, p.x, p.y, selectedRoute === 'A' ? PALETTE.gold : PALETTE.cyan, 0.8, 2);
    if (routeBId != null && b.id === routeBId) line(ctx, gateX, gateY, p.x, p.y, selectedRoute === 'B' ? PALETTE.gold : PALETTE.cyan, 0.8, 2);
  }
  for (let i = 0; i < n; i++) {
    const b = bodies[i] || {};
    const p = nodePos(i);
    const kind = b.kind || 'planet';
    const r = bodyRadius(kind);
    const col = bodyColor(kind);
    circle(ctx, p.x, p.y, r, col, 0.95, false, 1);
    circle(ctx, p.x, p.y, r + 4, col, 0.2, true, 1);
    value(ctx, String(b.name || b.id || 'UNK'), p.x, p.y + r + 6, 11, PALETTE.cyan, 'center', 0.7);
  }

  // LEG panels
  const legY = 588;
  label(ctx, 'ROUTE LEGS', 48, legY - 18, PALETTE.cyan, 'left', 0.5);
  const routes = world && world.routes ? world.routes : null;
  if (!routes || (!routes.A && !routes.B)) {
    plate(ctx, 48, legY, 320, 82, PALETTE.gold, 0.5);
    setSerif(ctx, 17, 1, PALETTE.gold, 'left', 'alphabetic');
    ctx.fillText('ROUTE DATA OFFLINE', 62, legY + 46);
  } else {
    drawLeg(ctx, world, 'A', 48, legY, selectedRoute === 'A');
    drawLeg(ctx, world, 'B', 388, legY, selectedRoute === 'B');
  }

  // Hint under legs
  label(ctx, 'IN FLIGHT · 1 / 2 SELECT LEG · ENTER SETTLES AT THE GATE', 48, 690, PALETTE.cyan, 'left', 0.45);

  // 4. Module bay
  const shopX = 760;
  const shopY = 112;
  const shopW = 472;
  const shopH = 564;
  plate(ctx, shopX, shopY, shopW, shopH, PALETTE.gold, 0.45);
  setSerif(ctx, 22, 1, PALETTE.cyan, 'left', 'alphabetic');
  ctx.fillText('Module bay', shopX + 20, shopY + 40);
  label(ctx, 'DIGIT 1-4 TO FIT · COST IN CR', shopX + 20, shopY + 52, PALETTE.cyan, 'left', 0.5);
  line(ctx, shopX + 20, shopY + 66, shopX + shopW - 20, shopY + 66, PALETTE.cyan, 0.14, 1);

  const moduleList = Array.isArray(CFG.MODULES) ? CFG.MODULES : [];
  for (let i = 0; i < moduleList.length; i++) {
    const mod = moduleList[i] || {};
    const rowY = shopY + 82 + i * 118;
    const rowX = shopX + 20;
    const rowW = shopW - 40;
    const rowH = 98;
    const id = mod.id;
    const fittedCount = Math.max(0, Math.floor(Number(modules[id]) || 0));
    const cost = Math.max(0, Math.floor(Number(mod.cost) || 0));
    const maxCount = Math.max(1, Math.floor(Number(CFG.MODULE_DURABILITY) || 3));
    const canBuy = credits >= cost && fittedCount < maxCount;
    const blocked = !canBuy && fittedCount <= 0;
    const rowAlpha = blocked ? 0.35 : 0.9;
    const borderCol = canBuy ? PALETTE.gold : PALETTE.cyan;
    rectStroke(ctx, rowX, rowY, rowW, rowH, borderCol, canBuy ? 0.7 : 0.2, 1);
    if (blocked) fillRect(ctx, rowX, rowY, rowW, rowH, PALETTE.space, 0.25);

    label(ctx, '[' + (i + 1) + '] MODULE', rowX + 10, rowY + 10, canBuy ? PALETTE.gold : PALETTE.cyan, 'left', 0.6);
    setSerif(ctx, 20, rowAlpha, PALETTE.cyan, 'left', 'alphabetic');
    ctx.fillText(String(mod.name || id || 'MODULE'), rowX + 10, rowY + 40);
    value(ctx, cost + ' CR', rowX + rowW - 10, rowY + 24, 14, PALETTE.gold, 'right', rowAlpha);
    ctx.save();
    ctx.globalAlpha = rowAlpha;
    ctx.fillStyle = PALETTE.cyan;
    ctx.font = '14px ' + FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.letterSpacing = '0px';
    const noteLines = wrapText(ctx, String(mod.note || ''), rowW - 20);
    const note = noteLines.slice(0, 2);
    for (let n = 0; n < note.length; n++) ctx.fillText(note[n], rowX + 10, rowY + 52 + n * 16);
    ctx.restore();

    if (fittedCount > 0) {
      const badge = 'ACTIVE x' + fittedCount;
      ctx.save();
      ctx.font = '14px ' + FONT;
      const bw = ctx.measureText(badge).width + 14;
      const bx = rowX + rowW - bw - 10;
      const by = rowY + rowH - 26;
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = PALETTE.green;
      ctx.fillRect(bx, by, bw, 20);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = PALETTE.green;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, 19);
      ctx.fillStyle = PALETTE.green;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(badge, bx + 7, by + 3);
      ctx.restore();
    } else if (canBuy) {
      const badge = '[' + (i + 1) + '] READY';
      ctx.save();
      ctx.font = '14px ' + FONT;
      const bw = ctx.measureText(badge).width + 14;
      const bx = rowX + rowW - bw - 10;
      const by = rowY + rowH - 26;
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(bx, by, bw, 20);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, 19);
      ctx.fillStyle = PALETTE.gold;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(badge, bx + 7, by + 3);
      ctx.restore();
    } else {
      const need = 'NEED +' + Math.max(0, cost - credits) + ' CR';
      ctx.save();
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = PALETTE.red;
      ctx.font = '14px ' + FONT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(need, rowX + rowW - 10, rowY + rowH - 22);
      ctx.restore();
    }
  }

  // 5. Footer
  const blink = 0.7 + 0.3 * (0.5 + 0.5 * Math.sin((Number(state.time) || 0) * 4));
  setSerif(ctx, 18, blink, PALETTE.cyan, 'center', 'alphabetic');
  ctx.fillText('LAUNCH THE NEXT RUN', 640, 748);
  label(ctx, 'ENTER · F FUEL · R REPAIR IN FLIGHT', 640, 758, PALETTE.cyan, 'center', 0.5);
}

function filledColor(fitted) {
  return fitted > 0 ? PALETTE.green : PALETTE.cyan;
}
