// DRIFT SURVEY — WT3 active scan. One pulse, charged up front, expands from the gate to
// CFG.SCAN_RADIUS in CFG.SCAN_TIME and reveals every body it covers (with that body's mining
// hotspots and contract marker). A body lands in the discovery log exactly once, so a later pulse
// finds nothing new to name. Nothing here prices or names an unexplored LEG: the route estimates
// stay exactly as they were, and a body outside the ring is never written anywhere.

import { CFG } from './config.js';

/** Ring speed that covers CFG.SCAN_RADIUS in exactly CFG.SCAN_TIME (linear, monotonic). */
const PULSE_RATE = CFG.SCAN_RADIUS / CFG.SCAN_TIME;

/** Euclidean distance in world units. */
function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

/** The live pulse; created on first use so a bare world fixture can still scan. */
function pulseOf(world) {
  if (!world.scan || typeof world.scan !== 'object') {
    world.scan = { active: false, t: 0, radius: 0, revealed: [] };
  }
  const scan = world.scan;
  if (!Array.isArray(scan.revealed)) scan.revealed = [];
  if (!Number.isFinite(scan.t)) scan.t = 0;
  if (!Number.isFinite(scan.radius)) scan.radius = 0;
  return scan;
}

/** Discovery log lives on the world (scan gets no state object) and keeps CFG.LOG_MAX lines. */
function logOf(world) {
  if (!Array.isArray(world.log)) world.log = [];
  return world.log;
}

/** Append an event name for main.js to drain; unknown names are ignored by audio. */
function pushEvent(world, name) {
  if (!Array.isArray(world.events)) world.events = [];
  world.events.push(name);
}

/** Open a revealed body's hotspots and its contract marker so a pass can pay on them. */
function unveil(world, body) {
  const spots = Array.isArray(world.hotspots) ? world.hotspots : [];
  for (const spot of spots) {
    if (spot && spot.bodyId === body.id) spot.revealed = true;
  }
  const contracts = Array.isArray(world.contracts) ? world.contracts : [];
  for (const contract of contracts) {
    if (contract && contract.bodyId === body.id) contract.revealed = true;
  }
}

/** One discovery line: name, kind, resource, range from the pulse, ore sites still on the body. */
function logBody(world, body, origin) {
  const spots = Array.isArray(world.hotspots) ? world.hotspots : [];
  const log = logOf(world);
  const entry = {
    name: body.name ?? body.id ?? 'UNKNOWN',
    kind: body.kind ?? 'body',
    resource: body.resource ?? null,
    distance: Math.round(dist(origin.x, origin.y, body.x, body.y)),
    amount: spots.filter((spot) => spot && spot.bodyId === body.id).length,
  };
  log.push(entry);
  while (log.length > CFG.LOG_MAX) log.shift();
  return entry;
}

/** Reveal every body the ring already covers; the ring only grows, so this is monotonic. */
function sweep(world, scan) {
  const origin = {
    x: Number.isFinite(scan.x) ? scan.x : (world.gate?.x ?? 0),
    y: Number.isFinite(scan.y) ? scan.y : (world.gate?.y ?? 0),
  };
  const bodies = Array.isArray(world.bodies) ? world.bodies : [];
  for (let i = 0; i < bodies.length; i += 1) {
    const body = bodies[i];
    if (!body) continue;
    const key = body.id ?? body.name ?? `body-${i}`;
    if (scan.revealed.includes(key)) continue;
    // The ring reaches a body when it touches its surface, not only its centre.
    if (dist(origin.x, origin.y, body.x, body.y) - (body.r ?? 0) > scan.radius) continue;
    scan.revealed.push(key);
    if (body.revealed !== true) {
      body.revealed = true;
      logBody(world, body, origin);
      pushEvent(world, 'reveal');
    }
    unveil(world, body);
  }
}

/**
 * Fire one pulse and report the fuel to charge. main.js deducts `cost` from ship.fuel in the same
 * step; a pulse that is already running costs nothing, so a held key can never double-charge.
 * `origin` defaults to the gate: the signature is frozen without a ship, and a run starts there.
 */
export function fireScan(world, origin = null) {
  if (!world) return { revealed: [], cost: 0 };
  const scan = pulseOf(world);
  if (scan.active) return { revealed: [], cost: 0 };
  const from = origin ?? world.gate ?? { x: 0, y: 0 };
  scan.active = true;
  scan.t = 0;
  scan.radius = 0;
  scan.x = Number.isFinite(from.x) ? from.x : 0;
  scan.y = Number.isFinite(from.y) ? from.y : 0;
  return { revealed: [], cost: CFG.SCAN_COST };
}

/** Expand the ring one fixed step and reveal what it now touches. No-op when no pulse is running. */
export function stepScan(world, dt) {
  if (!world) return;
  const scan = pulseOf(world);
  if (!scan.active) return;
  const step = Number.isFinite(dt) && dt > 0 ? dt : CFG.STEP;
  scan.t += step;
  scan.radius = Math.min(CFG.SCAN_RADIUS, scan.radius + PULSE_RATE * step);
  sweep(world, scan);
  if (scan.radius >= CFG.SCAN_RADIUS || scan.t >= CFG.SCAN_TIME) {
    scan.radius = CFG.SCAN_RADIUS;
    scan.active = false;
  }
}
