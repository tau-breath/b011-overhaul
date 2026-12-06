// Ship motion and the fuel/hull economy for DRIFT SURVEY. Thrust is separate from facing, velocity
// damps into a drift, and every powered second is paid for out of the tank. The trip estimate
// integrates the very accel-and-brake flight the ship flies, so the return price on the HUD is the
// fuel the flight home will really spend.

import { BALANCE } from './config.js';

const {
  THRUST, TURN, DRAG, FUEL_MAX, HULL_MAX, STORM_DAMAGE, REFUEL_RATE, REFUEL_RANGE, RETURN_MARGIN,
  THRUST_BURN, DOCK_RANGE, HULL_REPAIR_RATE, HULL_REPAIR_COST, STATION_FUEL_COST, SCOOP_RATE,
  SCOOP_HEAT, SCOOP_RANGE, EMERGENCY_FUEL_FLOOR, GRAV_CAP, GRAV_WELL_STAR, GRAV_WELL_WORLD,
} = BALANCE;

const STORM_PULL = STORM_DAMAGE * 3;
/** The projection flies the real ship: the same thrust, drag and 2.6 rad/s turn rate it has to live with. */
const PROJ_DT = 1 / 60;
/** Far enough out that an honest estimate is the whole flight, not the first 24 seconds of it. */
const PROJ_LIMIT_SECONDS = 60;
/** The projection ends where docking begins, so the price and the arrival agree. */
const PROJ_ARRIVE_GAP = DOCK_RANGE;
/** The braking curve keeps this much run-up so the ship eases onto the mark instead of stalling short. */
const BRAKE_GAP = 4;
function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

function roundFuel(value) {
  return Math.round(value * 10) / 10;
}

/**
 * The pull of the sector's wells at (x, y), read from the coarse field world.js bakes once. The field
 * is smooth and faded at every rim, so the ship drifts into a star's grip instead of hitting a step.
 */
export function gravityAt(sector, x, y) {
  const field = sector === undefined || sector === null ? null : sector.grav;
  if (field === undefined || field === null) return { x: 0, y: 0 };
  const fx = clamp(x / field.cellW, 0, field.nx - 1.001);
  const fy = clamp(y / field.cellH, 0, field.ny - 1.001);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const row = y0 * field.nx + x0;
  const next = row + field.nx;
  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;
  return {
    x: field.ax[row] * w00 + field.ax[row + 1] * w10 + field.ax[next] * w01 + field.ax[next + 1] * w11,
    y: field.ay[row] * w00 + field.ay[row + 1] * w10 + field.ay[next] * w01 + field.ay[next + 1] * w11,
  };
}

/**
 * Bake the sector's gravity into a coarse grid: every step of a projection is then one bilinear read
 * instead of a loop over every body, which is what makes a curved estimate affordable per frame.
 */
export function buildGravityField(sector) {
  const nx = 96;
  const ny = 70;
  const cellW = sector.width / (nx - 1);
  const cellH = sector.height / (ny - 1);
  const ax = new Float32Array(nx * ny);
  const ay = new Float32Array(nx * ny);
  const wells = [];
  for (const system of sector.systems) {
    wells.push({ x: system.x, y: system.y, mu: system.mu, well: GRAV_WELL_STAR, r: system.starRadius });
  }
  for (const body of sector.bodies) {
    if (!(body.mu > 0)) continue;
    wells.push({ x: body.x, y: body.y, mu: body.mu, well: GRAV_WELL_WORLD, r: body.radius });
  }
  for (let iy = 0; iy < ny; iy += 1) {
    for (let ix = 0; ix < nx; ix += 1) {
      const px = ix * cellW;
      const py = iy * cellH;
      let gx = 0;
      let gy = 0;
      for (const w of wells) {
        const dx = w.x - px;
        const dy = w.y - py;
        const d = Math.hypot(dx, dy);
        if (d > w.well || !(w.mu > 0)) continue;
        const fade = 1 - smoothstep(w.well * 0.5, w.well, d);
        const reach = Math.max(d, (w.r || 20) * 1.15);
        const pull = Math.min(GRAV_CAP, w.mu / (reach * reach)) * fade;
        gx += (dx / (d || 1)) * pull;
        gy += (dy / (d || 1)) * pull;
      }
      ax[iy * nx + ix] = gx;
      ay[iy * nx + ix] = gy;
    }
  }
  sector.grav = { nx, ny, cellW, cellH, ax, ay };
}

/** Advance the ship one step: pay for the thrust, accelerate along its angle, damp the old velocity,
 * add the sector's pull and drift. The pull is kept on the ship so the HUD can name it. */
export function thrustDrift(ship, input, dt, sector) {
  const burn = Math.min(Math.max(0, ship.fuel), THRUST_BURN * dt);
  const powered = Boolean(input.thrust) && burn > 0;
  ship.thrusting = powered;
  if (powered) {
    ship.fuel = Math.max(0, ship.fuel - burn);
    ship.fuelBurned = (Number(ship.fuelBurned) || 0) + burn;
    ship.vx += Math.cos(ship.angle) * THRUST * dt;
    ship.vy += Math.sin(ship.angle) * THRUST * dt;
  }

  const gravity = gravityAt(sector, ship.x, ship.y);
  ship.gravPull = Math.hypot(gravity.x, gravity.y);
  ship.vx += gravity.x * dt;
  ship.vy += gravity.y * dt;

  const damping = Math.max(0, 1 - DRAG * dt);
  ship.vx *= damping;
  ship.vy *= damping;

  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  ship.distance += (Math.hypot(ship.vx, ship.vy) * dt) / 50;
}

/** Take `amount` fuel if the tank holds enough; false leaves the tank untouched. Every unit taken
 * here is added to the burn ledger the debrief prints, so a mid-run refill cannot hide it. */
export function burnFuel(ship, amount) {
  if (ship.fuel < amount) return false;
  ship.fuel -= amount;
  ship.fuelBurned = (Number(ship.fuelBurned) || 0) + amount;
  return true;
}

/** Subtract hull down to zero, reporting damage and the moment the hull is lost. */
export function damageHull(ship, amount, events) {
  const before = ship.hull;
  ship.hull = Math.max(0, ship.hull - amount);
  if (amount > 0) events.push('damage');
  if (before > 0 && ship.hull === 0) events.push('lost');
}

/**
 * Fuel a one-way flight of `dist` units burns, priced from rest with the nose on the mark. With
 * gravity in the model a pure distance table would lie, so this flies the projection with the world
 * around the ship and memoises the answer for the frame it was asked in.
 */
const fuelCache = new Map();

function fuelKey(x, y, vx, vy, angle, tx, ty) {
  return `${Math.round(x / 6)}|${Math.round(y / 6)}|${Math.round(vx / 3)}|${Math.round(vy / 3)}`
    + `|${Math.round((Number(angle) || 0) * 6)}|${Math.round(tx / 6)}|${Math.round(ty / 6)}`;
}

/** The fuel a flight from (x, y) at (vx, vy) on `angle` to (tx, ty) burns, and whether it arrives;
 * memoised per coarse position so the panels asking in the same frame share one integration. */
export function projectFuel(x, y, vx, vy, angle, tx, ty, sector) {
  const field = sector === undefined || sector === null ? null : sector.grav;
  const key = fuelKey(x, y, vx, vy, angle, tx, ty);
  const hit = fuelCache.get(key);
  if (hit !== undefined && hit.field === field) return { fuel: hit.fuel, reached: hit.reached };
  const trip = projectTrip(x, y, vx, vy, angle, tx, ty, sector);
  if (fuelCache.size > 320) fuelCache.clear();
  fuelCache.set(key, { field, fuel: trip.fuel, reached: trip.reached });
  return { fuel: trip.fuel, reached: trip.reached };
}

/** Fuel a one-way flight of `dist` units burns, read off the same flight model the HUD draws. */
export function tripFuelNeeded(dist, sector, fromX, fromY) {
  const d = Math.max(0, Number(dist) || 0);
  const x = Number(fromX) || 0;
  const y = Number(fromY) || 0;
  return projectFuel(x, y, 0, 0, 0, x + d, y, sector).fuel;
}

/**
 * The flight from (x, y) to (tx, ty) flown by this ship: turn the nose onto the braking curve at the
 * ship's own turn rate, burn only while it is lined up, and let the sector's gravity bend the line.
 * Returns the dotted path, the fuel it costs, and whether the ship gets inside arrival range. A
 * flight that does not arrive inside the limit reports reached = false so the HUD can say "34+".
 */
export function projectTrip(x, y, vx, vy, angle, tx, ty, sector) {
  let px = x;
  let py = y;
  let pvx = vx;
  let pvy = vy;
  let pa = Number.isFinite(angle) ? angle : 0;
  let fuel = 0;
  let seconds = 0;
  let reached = false;
  const points = [{ x: px, y: py }];
  const turnStep = TURN * PROJ_DT;
  const hasGravity = sector !== undefined && sector !== null && sector.grav !== undefined;

  while (seconds < PROJ_LIMIT_SECONDS) {
    const dx = tx - px;
    const dy = ty - py;
    const gap = Math.hypot(dx, dy);
    if (gap <= PROJ_ARRIVE_GAP) {
      reached = true;
      break;
    }
    const ux = dx / (gap || 1);
    const uy = dy / (gap || 1);
    const wanted = Math.min(THRUST / DRAG, Math.sqrt(2 * THRUST * Math.max(0, gap - BRAKE_GAP)));
    const dvx = ux * wanted - pvx;
    const dvy = uy * wanted - pvy;
    const off = Math.hypot(dvx, dvy);
    let diff = Math.atan2(dvy, dvx) - pa;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    pa += Math.abs(diff) < 0.05 ? 0 : Math.min(turnStep, Math.abs(diff)) * Math.sign(diff);
    if (off > 6 && Math.abs(diff) < 0.5) {
      pvx += Math.cos(pa) * THRUST * PROJ_DT;
      pvy += Math.sin(pa) * THRUST * PROJ_DT;
      fuel += THRUST_BURN * PROJ_DT;
    }
    if (hasGravity) {
      const g = gravityAt(sector, px, py);
      pvx += g.x * PROJ_DT;
      pvy += g.y * PROJ_DT;
    }
    const damping = Math.max(0, 1 - DRAG * PROJ_DT);
    pvx *= damping;
    pvy *= damping;
    px += pvx * PROJ_DT;
    py += pvy * PROJ_DT;
    seconds += PROJ_DT;
    points.push({ x: px, y: py });
  }

  return {
    points,
    fuel: roundFuel(fuel),
    seconds,
    reached,
    gap: Math.hypot(tx - px, ty - py),
  };
}

/** Fuel the return to Kepler Gate needs from where the ship drifts now, with the pilot's margin on top. */
export function returnQuote(world) {
  const home = world.sector.home;
  const ship = world.ship;
  const quote = projectFuel(ship.x, ship.y, ship.vx, ship.vy, ship.angle, home.x, home.y, world.sector);
  return { fuel: roundFuel(quote.fuel * RETURN_MARGIN), reached: quote.reached };
}

/** Fuel the return to Kepler Gate needs; callers that also need to say whether the projection
 * reaches the gate ask returnQuote instead, so the panel and the drawn curve quote one answer. */
export function returnFuelNeeded(world) {
  return returnQuote(world).fuel;
}

/** Inside a storm, damage the hull over time and pull the drifting ship toward the eye. */
export function applyStormDamage(world, dt, events) {
  const ship = world.ship;
  for (const storm of world.sector.storms) {
    const dx = storm.x - ship.x;
    const dy = storm.y - ship.y;
    const d = Math.hypot(dx, dy);
    if (d > storm.radius) continue;

    damageHull(ship, STORM_DAMAGE * dt, events);
    if (d > 1e-6) {
      const pull = STORM_PULL * dt;
      ship.vx += (dx / d) * pull;
      ship.vy += (dy / d) * pull;
    }
  }
}

/** What can service the ship right here: a star scoops, a station sells. */
function serviceSource(world) {
  const { ship, sector } = world;
  for (const system of sector.systems) {
    if (distance(ship.x, ship.y, system.x, system.y) <= SCOOP_RANGE) return { kind: 'star' };
  }
  for (const body of sector.bodies) {
    if (body.kind === 'station'
      && distance(ship.x, ship.y, body.x, body.y) <= REFUEL_RANGE) return { kind: 'station', gate: false };
  }
  const home = sector.home;
  if (home !== null && distance(ship.x, ship.y, home.x, home.y) <= REFUEL_RANGE) return { kind: 'station', gate: true };
  return null;
}

export function nearFuelSource(world) {
  return serviceSource(world) !== null;
}

/**
 * Service where the ship is: a station sells fuel at 2 CR a unit, so a fill is a purchase and not a
 * reset, while a star scoops at 12 a second and charges the heat to the hull. F spends on fuel
 * first and patches the hull at the ship's own price (2.5 CR a point, or 2.0 with the hangar
 * fitting) once the tank is full or the pump will not take the money, so one press can never pay
 * for both at once; R patches the hull alone, which is how a short purse chooses hull over fuel.
 * Only Kepler Gate keeps one emergency reserve a run: it lifts an
 * empty tank to 15% for free, once.
 */
export function refuel(world, dt, events = []) {
  const ship = world.ship;
  const source = serviceSource(world);
  if (source === null) return false;
  // The tank belongs to the ship, so a hangar fitting changes the service maths without a second
  // constant in the rules.
  const capacity = Number(ship.fuelMax) || FUEL_MAX;
  // F spends on fuel first, but only while the pump will take this tick's money. A tank that cannot
  // be topped up must not keep the gate's patch out: a 20-fuel, 10-credit ship used to sit at the
  // gate with neither service, because "fuel first" could never become false.
  const fuelNeed = source.kind === 'station' && ship.fuel < capacity - 1e-6;
  const fuelTick = fuelNeed ? Math.min(REFUEL_RATE * dt, capacity - ship.fuel) * STATION_FUEL_COST : 0;
  const fuelFirst = fuelNeed && ship.credit + 1e-9 >= fuelTick;
  let serviced = false;

  if (source.kind === 'station') {
    if (ship.fuel < capacity) {
      const want = Math.min(REFUEL_RATE * dt, capacity - ship.fuel);
      const price = want * STATION_FUEL_COST;
      if (ship.credit + 1e-9 >= price) {
        ship.fuel = Math.min(capacity, ship.fuel + want);
        ship.credit = Math.max(0, Math.round((ship.credit - price) * 100) / 100);
        serviced = true;
      } else if (source.gate && Number(ship.emergencyLeft) > 0) {
        // One reserve a run and only at the gate: it lifts the tank to the floor and then is spent,
        // so the gate can never be farmed for a free full tank.
        const floor = capacity * EMERGENCY_FUEL_FLOOR;
        if (ship.fuel < floor) {
          const trickle = Math.min(REFUEL_RATE * dt, floor - ship.fuel);
          if (trickle > 0) {
            ship.fuel = Math.min(capacity, ship.fuel + trickle);
            serviced = true;
            if (ship.fuel >= floor - 1e-6) ship.emergencyLeft = 0;
            const emergency = `EMERGENCY FUEL · FREE TO ${Math.round(EMERGENCY_FUEL_FLOOR * 100)}% · ONCE`;
            if (world.message !== emergency) {
              world.message = emergency;
              world.messageTtl = 1.8;
            }
          }
        } else if (world.message !== 'NO CREDIT FOR FUEL') {
          world.message = 'NO CREDIT FOR FUEL';
          world.messageTtl = 1.4;
          events.push('warning');
        }
      } else if (world.message !== 'NO CREDIT FOR FUEL') {
        world.message = 'NO CREDIT FOR FUEL';
        world.messageTtl = 1.4;
        events.push('warning');
      }
    }
  } else {
    if (ship.fuel < capacity) {
      ship.fuel = Math.min(capacity, ship.fuel + SCOOP_RATE * dt);
      serviced = true;
    }
    ship.scoopClock = (Number(ship.scoopClock) || 0) + dt;
    if (ship.scoopClock >= 0.25 && ship.hull > 0) {
      const tick = ship.scoopClock;
      ship.scoopClock = 0;
      const local = [];
      damageHull(ship, SCOOP_HEAT * tick, local);
      if (local.includes('lost')) events.push('lost');
    }
    const scoopNote = `FUEL SCOOP · HULL -${SCOOP_HEAT}/s`;
    if (world.message !== scoopNote) {
      world.message = scoopNote;
      world.messageTtl = 1.4;
    }
  }

  if (!fuelFirst && patchHull(world, dt, events)) serviced = true;

  return serviced;
}

/**
 * Patch the hull at Kepler Gate at this ship's own price. R calls this directly, so a pilot short of
 * credit can choose hull over fuel instead of watching F spend the last of it on the tank. The gate
 * serves both at REFUEL_RANGE: the pump and the patch reach the same 140 u ring, and only inside
 * DOCK_RANGE does the same ring also settle the run.
 */
export function repairHull(world, dt, events = []) {
  return patchHull(world, dt, events);
}

/** One hull patch step at the gate; false when the ship is elsewhere, whole, or out of credit. */
function patchHull(world, dt, events) {
  const ship = world.ship;
  const patchCost = Number(ship.repairCost) || HULL_REPAIR_COST;
  const home = world.sector.home;
  const atGate = home !== null && distance(ship.x, ship.y, home.x, home.y) <= REFUEL_RANGE;
  if (!atGate || ship.hull >= HULL_MAX) return false;
  const want = Math.min(HULL_REPAIR_RATE * dt, HULL_MAX - ship.hull);
  const affordable = Math.min(want, ship.credit / patchCost);
  if (affordable > 1e-6) {
    const price = affordable * patchCost;
    ship.hull = Math.min(HULL_MAX, ship.hull + affordable);
    ship.credit = Math.max(0, Math.round((ship.credit - price) * 100) / 100);
    const patch = `HULL PATCH · ${patchCost.toFixed(1)} CR/PT`;
    if (world.message !== patch) {
      world.message = patch;
      world.messageTtl = 1.4;
    }
    return true;
  }
  if (world.message !== 'NO CREDIT FOR HULL') {
    world.message = 'NO CREDIT FOR HULL';
    world.messageTtl = 1.4;
    events.push('warning');
  }
  return false;
}
