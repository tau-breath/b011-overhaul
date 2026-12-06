// Scanning, surveying and mining for DRIFT SURVEY. A scan spends fuel and grows a ring that makes
// the bodies inside it true on the map; mining spends fuel, logs a site and pays the survey fee.

import { BALANCE } from './config.js';
import { burnFuel } from './ship.js';

const { SCAN_COST, SCAN_RADIUS, MINE_COST, SURVEY_BONUS, HOSTILE_YIELD, CONTRACT_BONUS } = BALANCE;
const CHATTER_SECONDS = 3.4;

function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** Mission chatter: world.js leaves the message line alone until this TTL runs out. */
function announce(world, text) {
  world.message = text;
  world.messageTtl = CHATTER_SECONDS;
}

/** Spend scan fuel, start a pulse at the ship and reveal the home station. */
export function fireScan(world, events) {
  const ship = world.ship;
  if (!burnFuel(ship, SCAN_COST)) return false;

  world.pulses.push({
    x: ship.x,
    y: ship.y,
    r: 0,
    max: Number(ship.scanRadius) || SCAN_RADIUS,
    age: 0,
  });
  events.push('scan');

  const home = world.sector.home;
  if (home !== null) home.surveyed = true;
  return true;
}

/** Mark every body the pulse has reached; recomputing the count keeps it idempotent. */
export function revealBodies(world, pulse) {
  for (const body of world.sector.bodies) {
    if (body.surveyed) continue;
    if (distance(pulse.x, pulse.y, body.x, body.y) <= pulse.r) body.surveyed = true;
  }

  const home = world.sector.home;
  if (home !== null && !home.surveyed
    && distance(pulse.x, pulse.y, home.x, home.y) <= pulse.r) {
    home.surveyed = true;
  }

  let scanned = 0;
  for (const body of world.sector.bodies) if (body.surveyed) scanned += 1;
  world.stats.scanned = scanned;
}

/** Log a site, credit the cut, and say both numbers on the message line so the rule is visible. */
export function recordDiscovery(world, body) {
  world.discoveries.push({
    t: Math.round(world.t),
    name: body.name,
    kind: body.kind,
    ore: body.ore,
    value: body.value,
  });
  world.ship.credit += body.value;
  announce(world, `SURVEYED ${body.name} · +${body.value} CR · +${SURVEY_BONUS} FEE`);
}

/**
 * Mine a surveyed body: fuel is spent for the cut. A hostile world pays a hazard premium for the
 * salvage, an empty seam pays nothing, and the hull damage under fire is charged in world.js while
 * the hold is kept.
 */
export function mineBody(world, body, events) {
  const ship = world.ship;
  if (!burnFuel(ship, MINE_COST)) {
    announce(world, 'INSUFFICIENT FUEL TO CUT');
    return false;
  }

  if (body.hostile) {
    body.mined = true;
    const payout = Math.round((Number(body.value) || 0) * HOSTILE_YIELD);
    world.discoveries.push({
      t: Math.round(world.t),
      name: body.name,
      kind: 'hostile',
      ore: body.ore,
      value: payout,
    });
    ship.credit += payout;
    announce(world, `HOSTILE SALVAGE ${body.name} · +${payout} CR · +${SURVEY_BONUS} FEE`);
    if (body.contract) {
      announce(world, `PRIORITY CONTRACT · ${body.name} · DOCK TO CLAIM +${CONTRACT_BONUS}`);
    }
    events.push('mine_hostile');
    return true;
  }

  if (body.mined || Number(body.ore) <= 0 || body.kind === 'station') {
    announce(world, `${body.name} · NOTHING LEFT TO CUT`);
    events.push('mine_empty');
    return false;
  }

  body.mined = true;
  recordDiscovery(world, body);
  if (body.contract) {
    announce(world, `PRIORITY CONTRACT · ${body.name} · DOCK TO CLAIM +${CONTRACT_BONUS}`);
  }
  events.push('mine_success');
  return true;
}
