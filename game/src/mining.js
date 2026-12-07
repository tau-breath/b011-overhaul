// DRIFT SURVEY — WT3 fly-by mining. The ship never stops: a pass through a hotspot's CFG.MINE_RADIUS
// ring pays CFG.CARGO_BASE + CFG.CARGO_PRECISION x precision (x CFG.RICH_MULT when the hotspot is
// rich) exactly once, and only while the speed sits inside CFG.MINE_V_MIN..CFG.MINE_V_MAX and within
// CFG.MINE_WINDOW of that hotspot's ideal speed. The pass must last CFG.MINE_DWELL inside the ring;
// a faster pass (over CFG.MINE_GRAZE_V) or a rim clip too short to cut is a graze: hull damage, no
// ore. Fuel for an interaction is charged when it is fired (scan), never after the fact. This module
// only writes ship.cargo / ship.hull / ship.grazes / ship.overloaded and the hotspot's pass state and
// cooldown; world.js owns ticking hotspot.cooldown down.

import { CFG } from './config.js';

/** Credits one cargo unit is worth when the hold is added up at settlement (LOCAL, WT3). */
const ORE_PRICE = 12;

/** Add ore to the hold; value is kept in step with units so a settle reads one number. */
function credit(ship, gain) {
  if (!ship.cargo || typeof ship.cargo !== 'object') ship.cargo = { units: 0, value: 0 };
  const units = Number(ship.cargo.units) || 0;
  ship.cargo.units = units + gain;
  ship.cargo.value = Math.round(ship.cargo.units * ORE_PRICE);
}

/** A graze costs hull, once per pass, and never lands on the guide's immunity window. */
function graze(ship) {
  if ((Number(ship.invuln) || 0) > 0) return;
  const hull = Number(ship.hull);
  ship.hull = Math.max(0, (Number.isFinite(hull) ? hull : CFG.HULL_MAX) - CFG.GRAZE_DAMAGE);
  ship.grazes = (Number(ship.grazes) || 0) + 1;
}

/** Ring radius of a hotspot: its own r when present, the frozen CFG.MINE_RADIUS otherwise. */
function ringOf(spot) {
  return Number.isFinite(spot.r) ? spot.r : CFG.MINE_RADIUS;
}

/**
 * Judge one fixed step of the ship against every reachable hotspot. Returns the summary main.js
 * needs: `hit` when a pass paid, `cargoGain` the units added, `collision` when a pass grazed.
 */
export function stepMining(ship, world, dt) {
  const result = { hit: false, cargoGain: 0, collision: false };
  if (!ship || !world) return result;
  const step = Number.isFinite(dt) && dt > 0 ? dt : CFG.STEP;
  const speed = Math.hypot(Number(ship.vx) || 0, Number(ship.vy) || 0);
  const spots = Array.isArray(world.hotspots) ? world.hotspots : [];

  for (const spot of spots) {
    // A hotspot world.js has explicitly hidden is not active until a scan reaches it.
    if (!spot || spot.revealed === false) continue;
    const sxp = Number(spot.x);
    const syp = Number(spot.y);
    const inside =
      Number.isFinite(sxp) &&
      Number.isFinite(syp) &&
      Math.hypot((Number(ship.x) || 0) - sxp, (Number(ship.y) || 0) - syp) <= ringOf(spot);

    if (!inside) {
      // Leaving the ring closes the pass. A fast rim clip that never got CFG.MINE_DWELL is a graze.
      if (
        spot.wasInside === true &&
        spot.passPaid !== true &&
        spot.passGrazed !== true &&
        spot.dwell > 0 &&
        spot.dwell < CFG.MINE_DWELL &&
        speed >= CFG.MINE_V_MIN
      ) {
        spot.passGrazed = true;
        graze(ship);
        result.collision = true;
      }
      spot.wasInside = false;
      spot.dwell = 0;
      spot.passPaid = false;
      spot.passGrazed = false;
      continue;
    }

    spot.wasInside = true;
    const cooldown = Number(spot.cooldown) || 0;
    spot.dwell = (Number(spot.dwell) || 0) + step;
    if (spot.passPaid === true || cooldown > 0) continue;

    if (speed > CFG.MINE_GRAZE_V) {
      if (spot.passGrazed !== true) {
        spot.passGrazed = true;
        graze(ship);
        result.collision = true;
      }
      continue;
    }
    if (spot.dwell < CFG.MINE_DWELL) continue;
    if (speed < CFG.MINE_V_MIN || speed > CFG.MINE_V_MAX) continue;

    // The hotspot's ideal speed; a hotspot without one sits in the middle of the window.
    const ideal = Number.isFinite(Number(spot.vStar))
      ? Number(spot.vStar)
      : (CFG.MINE_V_MIN + CFG.MINE_V_MAX) / 2;
    const offset = Math.abs(speed - ideal);
    if (offset > CFG.MINE_WINDOW) continue;

    const precision = 1 - offset / CFG.MINE_WINDOW;
    let gain = CFG.CARGO_BASE + CFG.CARGO_PRECISION * precision;
    if (spot.rich) gain *= CFG.RICH_MULT;
    gain = Math.max(1, Math.round(gain));

    spot.passPaid = true;
    spot.cooldown = CFG.HOTSPOT_COOLDOWN;
    credit(ship, gain);
    result.hit = true;
    result.cargoGain += gain;
  }

  const units = Number(ship.cargo?.units) || 0;
  ship.overloaded = units > CFG.CARGO_OVERLOAD && ship.cargoClamp !== true;
  return result;
}
