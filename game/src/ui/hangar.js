import { CFG, PALETTE } from '../config.js';

const FONT = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';

function setFont(ctx, px, alpha, color, align, baseline) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = px + 'px ' + FONT;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = baseline || 'top';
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
  if (kind === 'star') return 14;
  if (kind === 'planet') return 10;
  return 8;
}

function findBody(world, id) {
  const bodies = world && Array.isArray(world.bodies) ? world.bodies : [];
  for (let i = 0; i < bodies.length; i++) {
    if (bodies[i] && bodies[i].id === id) return bodies[i];
  }
  return null;
}

function routeBodyId(world, legId) {
  const routes = world && world.routes ? world.routes : null;
  const r = routes && routes[legId] ? routes[legId] : null;
  return r ? r.bodyId : null;
}

export function drawHangar(ctx, state) {
  if (!ctx || !state) return;
  const W = (CFG.DESIGN && CFG.DESIGN.width) || 1280;
  const H = (CFG.DESIGN && CFG.DESIGN.height) || 800;
  const world = state.world || null;
  const meta = state.meta || { credits: 0, runs: 0, best: 0, modules: {} };
  const modules = (meta && meta.modules) || {};

  // 1. Background
  fillRect(ctx, 0, 0, W, H, PALETTE.space, 1);

  // faint grid every 80px
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = PALETTE.purple;
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 80) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
    ctx.stroke();
  }
  ctx.restore();

  // soft radial glow behind node map (3 concentric circles)
  const gx = 380;
  const gy = 410;
  circle(ctx, gx, gy, 260, PALETTE.purple, 0.05, false, 1);
  circle(ctx, gx, gy, 170, PALETTE.purple, 0.08, false, 1);
  circle(ctx, gx, gy, 90, PALETTE.purple, 0.12, false, 1);

  // 2. Header
  setFont(ctx, 34, 1, PALETTE.cyan, 'left', 'alphabetic');
  ctx.fillText('HANGAR', 48, 64);
  const runNum = (Number(meta.runs) || 0) + 1;
  setFont(ctx, 14, 0.7, PALETTE.cyan, 'left', 'alphabetic');
  ctx.fillText('DRY DOCK · RUN ' + runNum, 48, 86);

  const credits = Math.round(Number(meta.credits) || 0);
  const best = Math.round(Number(meta.best) || 0);
  setFont(ctx, 22, 1, PALETTE.gold, 'right', 'alphabetic');
  ctx.fillText('CREDITS ' + credits + ' CR', 1232, 58);
  setFont(ctx, 14, 0.8, PALETTE.gold, 'right', 'alphabetic');
  ctx.fillText('BEST ' + best + ' CR', 1232, 80);

  // 3. Node map
  const gateX = 96;
  const gateY = 410;
  circle(ctx, gateX, gateY, 12, PALETTE.cyan, 1, true, 2);
  circle(ctx, gateX, gateY, 3, PALETTE.cyan, 0.8, false, 1);
  setFont(ctx, 14, 0.9, PALETTE.cyan, 'center', 'top');
  ctx.fillText('GATE', gateX, gateY + 16);

  const bodies = world && Array.isArray(world.bodies) ? world.bodies : [];
  const n = bodies.length;
  const selectedRoute = world && typeof world.route === 'string' ? world.route : 'A';
  const routeAId = routeBodyId(world, 'A');
  const routeBId = routeBodyId(world, 'B');

  // Draw thin lines from gate to each node first
  for (let i = 0; i < n; i++) {
    const bx = 300 + (i / Math.max(1, n - 1)) * 360;
    const by = 410 + Math.sin(i * 1.7) * 160;
    line(ctx, gateX, gateY, bx, by, PALETTE.purple, 0.2, 1);
  }

  // Thicker route links
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    if (!b) continue;
    const bx = 300 + (i / Math.max(1, n - 1)) * 360;
    const by = 410 + Math.sin(i * 1.7) * 160;
    if (routeAId != null && b.id === routeAId) {
      line(ctx, gateX, gateY, bx, by, PALETTE.cyan, 0.85, 2.5);
    }
    if (routeBId != null && b.id === routeBId) {
      line(ctx, gateX, gateY, bx, by, PALETTE.purple, 0.85, 2.5);
    }
  }

  // Nodes
  for (let i = 0; i < n; i++) {
    const b = bodies[i] || {};
    const bx = 300 + (i / Math.max(1, n - 1)) * 360;
    const by = 410 + Math.sin(i * 1.7) * 160;
    const kind = b.kind || 'planet';
    const r = bodyRadius(kind);
    const col = bodyColor(kind);
    circle(ctx, bx, by, r, col, 0.95, false, 1);
    circle(ctx, bx, by, r + 4, col, 0.25, true, 1);
    const name = String(b.name || b.id || 'UNK');
    setFont(ctx, 14, 0.9, PALETTE.cyan, 'center', 'top');
    ctx.fillText(name, bx, by + r + 6);
  }

  // LEG panel
  const legY = 560;
  setFont(ctx, 14, 0.75, PALETTE.cyan, 'left', 'alphabetic');
  ctx.fillText('ROUTE LEGS', 48, legY - 10);

  const routes = world && world.routes ? world.routes : null;
  if (!routes || (!routes.A && !routes.B)) {
    setFont(ctx, 14, 1, PALETTE.gold, 'left', 'top');
    ctx.fillText('ROUTE DATA OFFLINE', 48, legY + 10);
  } else {
    const legs = ['A', 'B'];
    for (let i = 0; i < legs.length; i++) {
      const id = legs[i];
      const route = routes[id] || null;
      const bx = 48 + i * 340;
      const by = legY;
      const bw = 320;
      const bh = 64;
      const selected = selectedRoute === id;
      const borderCol = selected ? PALETTE.cyan : (id === 'A' ? PALETTE.cyan : PALETTE.purple);
      const borderAlpha = selected ? 0.95 : 0.4;
      fillRect(ctx, bx, by, bw, bh, PALETTE.space, 0.45);
      rectStroke(ctx, bx, by, bw, bh, borderCol, borderAlpha, selected ? 2 : 1);

      const targetBody = route ? findBody(world, route.bodyId) : null;
      const bodyName = targetBody ? String(targetBody.name || targetBody.id || 'UNKNOWN') : 'UNKNOWN';
      setFont(ctx, 16, 1, selected ? PALETTE.cyan : PALETTE.purple, 'left', 'top');
      ctx.fillText('LEG ' + id + ' -> ' + bodyName, bx + 10, by + 8);

      const fuel = route && route.fuel != null ? String(route.fuel) : '?';
      const time = route && route.time != null ? String(route.time) : '?';
      const cargo = route && route.cargo != null ? String(route.cargo) : '?';
      const risk = route && route.risk != null ? String(route.risk) : '?';
      const riskStr = String(risk).indexOf('%') >= 0 ? risk : risk + '%';
      const timeStr = String(time).indexOf('s') >= 0 ? time : time + 's';
      const stats = 'FUEL ' + fuel + '  TIME ' + timeStr + '  CARGO ' + cargo + '  RISK ' + riskStr;
      setFont(ctx, 14, 0.85, PALETTE.cyan, 'left', 'top');
      ctx.fillText(stats, bx + 10, by + 36);
    }
  }

  // Hint under legs
  setFont(ctx, 14, 0.7, PALETTE.cyan, 'left', 'top');
  ctx.fillText('IN FLIGHT · 1 / 2 SELECT LEG · ENTER SETTLE AT GATE', 48, 640);

  // 4. Module shop
  const shopX = 760;
  const shopY = 130;
  const shopW = 472;
  const shopH = 560;
  fillRect(ctx, shopX, shopY, shopW, shopH, PALETTE.space, 0.35);
  rectStroke(ctx, shopX, shopY, shopW, shopH, PALETTE.cyan, 0.3, 1);
  setFont(ctx, 20, 1, PALETTE.cyan, 'left', 'top');
  ctx.fillText('MODULE BAY', shopX + 18, shopY + 16);
  setFont(ctx, 14, 0.7, PALETTE.cyan, 'left', 'top');
  ctx.fillText('DIGIT 1-4 TO FIT · COST IN CR', shopX + 18, shopY + 42);

  const moduleList = Array.isArray(CFG.MODULES) ? CFG.MODULES : [];
  for (let i = 0; i < moduleList.length; i++) {
    const mod = moduleList[i] || {};
    const rowY = 210 + i * 86;
    const rowX = shopX + 18;
    const rowW = shopW - 36;
    const fitted = Math.max(0, Math.floor(Number(modules[mod.id]) || 0));
    const cost = Number(mod.cost) || 0;
    const affordable = credits >= cost;
    const nameColor = affordable ? PALETTE.cyan : PALETTE.gold;

    // key badge
    rectStroke(ctx, rowX, rowY, 26, 26, PALETTE.cyan, 0.8, 1);
    setFont(ctx, 16, 1, PALETTE.cyan, 'center', 'middle');
    ctx.fillText(String(i + 1), rowX + 13, rowY + 14);

    // name and cost
    setFont(ctx, 16, 1, nameColor, 'left', 'top');
    ctx.fillText(String(mod.name || mod.id || 'MODULE'), rowX + 38, rowY);
    setFont(ctx, 14, 0.9, PALETTE.gold, 'right', 'top');
    ctx.fillText(String(cost) + ' CR', rowX + rowW, rowY + 1);

    // fitted count
    if (fitted > 0) {
      setFont(ctx, 14, 0.85, PALETTE.green, 'left', 'top');
      ctx.fillText('FITTED x' + fitted, rowX + 38, rowY + 20);
    } else {
      setFont(ctx, 14, 0.5, PALETTE.cyan, 'left', 'top');
      ctx.fillText('FITTED x0', rowX + 38, rowY + 20);
    }

    // note (wrapped)
    setFont(ctx, 14, 0.65, PALETTE.cyan, 'left', 'top');
    const noteLines = wrapText(ctx, String(mod.note || ''), rowW - 40);
    const noteLine = noteLines.slice(0, 2).join(' ');
    ctx.fillText(noteLine, rowX + 38, rowY + 38);

    // durability pips
    const pips = Math.max(1, Math.floor(Number(CFG.MODULE_DURABILITY) || 3));
    const pipY = rowY + 60;
    for (let p = 0; p < pips; p++) {
      const px = rowX + 38 + p * 14;
      const filled = p < fitted;
      fillRect(ctx, px, pipY, 9, 9, filled ? PALETTE.green : PALETTE.purple, filled ? 0.9 : 0.25);
      rectStroke(ctx, px, pipY, 9, 9, PALETTE.cyan, 0.35, 1);
    }

    // row divider
    line(ctx, rowX, rowY + 80, rowX + rowW, rowY + 80, PALETTE.cyan, 0.12, 1);
  }

  // 5. Footer
  const blink = 0.75 + 0.25 * (0.5 + 0.5 * Math.sin((Number(state.time) || 0) * 4));
  setFont(ctx, 18, blink, PALETTE.cyan, 'center', 'alphabetic');
  ctx.fillText('PRESS ENTER · LAUNCH NEXT RUN', 640, 748);
  setFont(ctx, 14, 0.6, PALETTE.cyan, 'center', 'alphabetic');
  ctx.fillText('F FUEL · R REPAIR IN FLIGHT', 640, 776);
}
