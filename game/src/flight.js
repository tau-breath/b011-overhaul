/**
 * Ship flight integrator (WT1/core). Deterministic fixed-step update.
 * Step order (stepFlight): 1) dt/bag/invuln 2) gate 3) F fuel / R repair (gate-only)
 * 4) turn 5) gravity sample 6) thrust/burn 7) forces+drag 8) integrate/upkeep
 * 9) publish world.dockReady 10) star scoop/heat 11) flare heat 12) storm damage
 * 13) body collisions 14) slingshot periapsis 15) failure recovery/tow -> {events}.
 * Private per-ship bookkeeping lives in a module WeakMap keyed by ship (no ship shape changes).
 */
import { CFG } from './config.js';
import { clamp } from './math.js';
import { gravityAt, slingshotDeltaV } from './orbit.js';

const SHIP_RADIUS = 12;
const MAX_SPEED = 1200;
const FUEL_RATE = 25;
const REPAIR_RATE = 20;
const ADRIFT_GRACE = 2.5;
const RESTITUTION = 0.35;
const EPS = 1e-6;

const bags = new WeakMap();

function finite(n, fallback = 0) {
  return Number.isFinite(n) ? n : fallback;
}

function getBag(ship) {
  let bag = bags.get(ship);
  if (!bag) {
    bag = {
      clock: 0,
      prevVr: new Map(),
      recentCollide: new Map(),
      fuelDead: false,
      fuelBuyHeld: false,
      repairBuyHeld: false,
      adrift: 0,
      heatShieldUntil: -Infinity,
      scoopInside: new Set(),
      contacts: new Set(),
    };
    bags.set(ship, bag);
  }
  return bag;
}

function resetBagAfterTow(bag) {
  bag.adrift = 0;
  bag.fuelDead = false;
  bag.fuelBuyHeld = false;
  bag.repairBuyHeld = false;
  bag.contacts.clear();
  bag.scoopInside.clear();
  bag.prevVr.clear();
  bag.recentCollide.clear();
  bag.heatShieldUntil = -Infinity;
}

function safePos(ship) {
  if (!Number.isFinite(ship.x)) ship.x = 0;
  if (!Number.isFinite(ship.y)) ship.y = 0;
  if (!Number.isFinite(ship.vx)) ship.vx = 0;
  if (!Number.isFinite(ship.vy)) ship.vy = 0;
  if (!Number.isFinite(ship.angle)) ship.angle = 0;
}

function bodyId(body, i) {
  if (body && (typeof body.id === 'string' || typeof body.id === 'number')) return body.id;
  return `body_${i}`;
}

export function applyDamage(ship, amount, kind = 'impact') {
  if (!ship || typeof ship !== 'object') return;
  const dmg = Number(amount);
  if (!Number.isFinite(dmg) || dmg <= 0) return;
  if (finite(ship.invuln, 0) > 0) return;
  if (kind === 'heat' && ship.heatShield) {
    const bag = getBag(ship);
    if (!ship.heatShieldUsed) {
      ship.heatShieldUsed = true;
      bag.heatShieldUntil = bag.clock + CFG.HEAT_SHIELD_TIME;
      return;
    }
    if (bag.clock < bag.heatShieldUntil) return;
    // shield spent, fall through to damage
  }
  ship.hull = Math.max(0, finite(ship.hull, 0) - dmg);
}

export function tow(ship, world) {
  if (!ship || typeof ship !== 'object') return;
  const bag = getBag(ship);
  const cargo = ship.cargo && typeof ship.cargo === 'object' ? ship.cargo : { units: 0, value: 0 };
  cargo.units = Math.floor(finite(cargo.units, 0) * 0.5);
  cargo.value = Math.floor(finite(cargo.value, 0) * 0.5);
  ship.cargo = cargo;
  ship.hull = Math.max(1, finite(ship.hull, 0));
  ship.fuel = Math.max(finite(ship.fuel, 0), 25);
  const gate = world && world.gate;
  if (gate && Number.isFinite(gate.x) && Number.isFinite(gate.y)) {
    ship.x = gate.x;
    ship.y = gate.y;
  }
  ship.vx = 0;
  ship.vy = 0;
  ship.thrusting = false;
  ship.angle = 0;
  resetBagAfterTow(bag);
}

export function stepFlight(ship, input, world, dt) {
  const events = [];
  if (!ship || typeof ship !== 'object') return { events };

  // 1. dt, bag, invuln clock.
  const step = Number(dt) > 0 ? Number(dt) : CFG.STEP;
  const bag = getBag(ship);
  safePos(ship);
  bag.clock += step;
  ship.invuln = Math.max(0, finite(ship.invuln, 0) - step);

  const bodies = Array.isArray(world?.bodies) ? world.bodies : [];
  const gate = world && world.gate && Number.isFinite(world.gate.x) && Number.isFinite(world.gate.y)
    ? world.gate : null;

  // 2. Gate proximity.
  const inGate = !!gate && Math.hypot(ship.x - gate.x, ship.y - gate.y) <= CFG.GATE_RANGE;

  // 3. Purchases (gate only). F = fuel only, R = repair only, never fallback.
  const wantFuel = !!(input && input.fuel);
  if (wantFuel && inGate && finite(ship.fuel, 0) < CFG.FUEL_MAX && finite(ship.credit, 0) >= CFG.FUEL_PRICE) {
    const units = Math.min(
      FUEL_RATE * step,
      CFG.FUEL_MAX - finite(ship.fuel, 0),
      finite(ship.credit, 0) / CFG.FUEL_PRICE,
    );
    if (units > EPS) {
      ship.fuel = Math.min(CFG.FUEL_MAX, finite(ship.fuel, 0) + units);
      ship.credit = Math.max(0, finite(ship.credit, 0) - units * CFG.FUEL_PRICE);
      if (!bag.fuelBuyHeld) {
        events.push('fuel_buy');
        bag.fuelBuyHeld = true;
      }
      // A successful purchase clears the fuel-dead latch for this run.
      bag.fuelDead = false;
    } else {
      bag.fuelBuyHeld = false;
    }
  } else {
    bag.fuelBuyHeld = false;
  }

  const wantRepair = !!(input && input.repair);
  if (wantRepair && inGate && finite(ship.hull, 0) < CFG.HULL_MAX && finite(ship.credit, 0) >= CFG.REPAIR_PRICE) {
    const units = Math.min(
      REPAIR_RATE * step,
      CFG.HULL_MAX - finite(ship.hull, 0),
      finite(ship.credit, 0) / CFG.REPAIR_PRICE,
    );
    if (units > EPS) {
      ship.hull = Math.min(CFG.HULL_MAX, finite(ship.hull, 0) + units);
      ship.credit = Math.max(0, finite(ship.credit, 0) - units * CFG.REPAIR_PRICE);
      if (!bag.repairBuyHeld) {
        events.push('repair_buy');
        bag.repairBuyHeld = true;
      }
    } else {
      bag.repairBuyHeld = false;
    }
  } else {
    bag.repairBuyHeld = false;
  }

  // 4. Turn.
  const turnDir = input && input.turn === 1 ? 1 : input && input.turn === -1 ? -1 : 0;
  ship.angle = finite(ship.angle, 0) + turnDir * CFG.TURN * step;

  // 5. Gravity sample at current position.
  const g = gravityAt(bodies, { x: ship.x, y: ship.y });
  const inWell = !!(g && g.inWell);

  // 6. Thrust.
  let thrustApplied = false;
  if (input && input.thrust && finite(ship.fuel, 0) > 0) {
    const cargoUnits = finite(ship.cargo?.units, 0);
    const overloaded = !ship.cargoClamp && cargoUnits > CFG.CARGO_OVERLOAD;
    const accel = CFG.THRUST * (overloaded ? CFG.CARGO_OVERLOAD_THRUST : 1);
    ship.vx = finite(ship.vx, 0) + Math.cos(ship.angle) * accel * step;
    ship.vy = finite(ship.vy, 0) + Math.sin(ship.angle) * accel * step;
    ship.fuel = Math.max(0, finite(ship.fuel, 0) - CFG.THRUST_BURN * step);
    thrustApplied = true;
    if (ship.fuel <= 0 && !bag.fuelDead) {
      bag.fuelDead = true;
      events.push('fuel_dead');
    }
  }
  ship.thrusting = thrustApplied;

  // 7. Forces: gravity then exponential drag (never 0). Grav anchor doubles in-well drag.
  ship.vx = finite(ship.vx, 0) + finite(g?.ax, 0) * step;
  ship.vy = finite(ship.vy, 0) + finite(g?.ay, 0) * step;
  let dragRate = inWell ? CFG.DRAG_IN_WELL : CFG.DRAG;
  if (inWell && ship.gravAnchor) dragRate *= 2;
  const dragK = Math.exp(-dragRate * step);
  ship.vx *= dragK;
  ship.vy *= dragK;

  // 8. Integrate, distance, speed cap, upkeep.
  let speed = Math.hypot(ship.vx, ship.vy);
  ship.x = finite(ship.x, 0) + ship.vx * step;
  ship.y = finite(ship.y, 0) + ship.vy * step;
  ship.distance = finite(ship.distance, 0) + speed * step;
  if (speed > MAX_SPEED) {
    const s = MAX_SPEED / speed;
    ship.vx *= s;
    ship.vy *= s;
    speed = MAX_SPEED;
  }
  ship.credit = Math.max(0, finite(ship.credit, 0) - CFG.UPKEEP * step);

  // 9. Publish docking flag for frozen main.js (main never sets dockReady before stepWorld).
  if (world && typeof world === 'object') {
    world.dockReady = !!gate && Math.hypot(ship.x - gate.x, ship.y - gate.y) <= CFG.SETTLE_RANGE;
  }

  // 10. Star link (scoop): positional, regardless of F.
  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i];
    if (!body || body.kind !== 'star') continue;
    const id = bodyId(body, i);
    const bx = finite(body.x, 0);
    const by = finite(body.y, 0);
    const d = Math.hypot(ship.x - bx, ship.y - by);
    const inside = d <= CFG.SCOOP_RANGE;
    if (inside) {
      ship.fuel = Math.min(CFG.FUEL_MAX, finite(ship.fuel, 0) + CFG.SCOOP_RATE * step);
      applyDamage(ship, CFG.SCOOP_HEAT * step, 'heat');
      if (!bag.scoopInside.has(id)) {
        bag.scoopInside.add(id);
        events.push('scoop');
      }
    } else {
      bag.scoopInside.delete(id);
    }
  }

  // 11. Flare heat.
  const flare = world && world.flare;
  if (flare && flare.state === 'burn') {
    const star = bodies.find((b) => b && b.kind === 'star');
    if (star) {
      const fr = Number.isFinite(flare.radius) ? flare.radius : CFG.FLARE_RADIUS_END;
      const d = Math.hypot(ship.x - finite(star.x, 0), ship.y - finite(star.y, 0));
      if (d <= fr) applyDamage(ship, CFG.FLARE_DAMAGE * step, 'heat');
    }
  }

  // 12. Storm impact damage.
  const storm = world && world.storm;
  if (storm && Number.isFinite(storm.x) && Number.isFinite(storm.y) && Number.isFinite(storm.r)) {
    const d = Math.hypot(ship.x - storm.x, ship.y - storm.y);
    if (d <= storm.r) applyDamage(ship, CFG.STORM_DAMAGE * step, 'impact');
  }

  // 13. Body collisions (all bodies).
  const collidedIds = new Set();
  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i];
    if (!body) continue;
    const id = bodyId(body, i);
    const bx = finite(body.x, 0);
    const by = finite(body.y, 0);
    const br = Math.max(0, finite(body.r, 0));
    let dx = ship.x - bx;
    let dy = ship.y - by;
    let dist = Math.hypot(dx, dy);
    const minDist = br + SHIP_RADIUS;
    if (dist < minDist) {
      collidedIds.add(id);
      bag.recentCollide.set(id, bag.clock);
      bag.prevVr.delete(id);
      if (dist < EPS) {
        // Degenerate center overlap: push along ship heading.
        dx = Math.cos(ship.angle) || 1;
        dy = Math.sin(ship.angle);
        dist = Math.hypot(dx, dy) || 1;
      }
      const nx = dx / dist;
      const ny = dy / dist;
      ship.x = bx + nx * minDist;
      ship.y = by + ny * minDist;
      const vn = ship.vx * nx + ship.vy * ny;
      const inwardSpeed = Math.max(0, -vn);
      if (vn < 0) {
        ship.vx = ship.vx - (1 + RESTITUTION) * vn * nx;
        ship.vy = ship.vy - (1 + RESTITUTION) * vn * ny;
      }
      const invulnerable = finite(ship.invuln, 0) > 0;
      if (!invulnerable) {
        applyDamage(ship, clamp(inwardSpeed * 0.08, 1, 30), 'impact');
        if (!bag.contacts.has(id)) {
          bag.contacts.add(id);
          events.push('collide');
        }
      }
      // Invulnerable: bounce only, no damage and no collide event/re-arm.
    } else {
      bag.contacts.delete(id);
    }
  }

  // 14. Slingshot periapsis pass (mu > 0 bodies, not just-collided or just-touched).
  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i];
    if (!body) continue;
    const mu = Number(body.mu);
    if (!(Number.isFinite(mu) && mu > 0)) continue;
    const id = bodyId(body, i);
    if (collidedIds.has(id)) continue;
    if (bag.clock - (bag.recentCollide.get(id) ?? -Infinity) < 1.5) continue;
    const bx = finite(body.x, 0);
    const by = finite(body.y, 0);
    const rx = ship.x - bx;
    const ry = ship.y - by;
    const r = Math.hypot(rx, ry);
    if (r < EPS) continue;
    const vr = (ship.vx * rx + ship.vy * ry) / r;
    const prevVr = bag.prevVr.has(id) ? bag.prevVr.get(id) : vr;
    bag.prevVr.set(id, vr);
    const bodyR = Math.max(0, finite(body.r, 0));
    if (prevVr < 0 && vr >= 0 && r > bodyR + SHIP_RADIUS) {
      // thetaIn: angle between velocity and tangential direction.
      // tangential direction is perpendicular to rel: (-ry, rx)/r.
      const vmag = Math.hypot(ship.vx, ship.vy);
      let thetaIn = Math.PI / 2;
      if (vmag > EPS) {
        const tx = -ry / r;
        const ty = rx / r;
        const cosTangential = clamp(Math.abs((ship.vx * tx + ship.vy * ty) / vmag), 0, 1);
        thetaIn = Math.acos(cosTangential);
      }
      const { dv, banded } = slingshotDeltaV(ship, body, r, thetaIn);
      if (dv > 0.5) {
        const vmag2 = Math.hypot(ship.vx, ship.vy);
        let dirX;
        let dirY;
        if (vmag2 > EPS) {
          dirX = ship.vx / vmag2;
          dirY = ship.vy / vmag2;
        } else {
          // fallback: tangential direction
          dirX = -ry / r;
          dirY = rx / r;
        }
        ship.vx += dirX * dv;
        ship.vy += dirY * dv;
        if (banded) {
          ship.fuel = Math.min(CFG.FUEL_MAX, finite(ship.fuel, 0) + CFG.SLING_FUEL_REFUND);
          bag.fuelDead = false;
        }
        if (dv >= 5) events.push('sling');
      }
    }
  }

  // 15. Failure recovery (never game over).
  const finalSpeed = Math.hypot(ship.vx, ship.vy);
  if (finite(ship.hull, 0) <= 0) {
    tow(ship, world);
    events.push('tow');
    return { events };
  }
  if (finite(ship.fuel, 0) <= 0 && finalSpeed < CFG.COAST_MIN_SPEED) {
    bag.adrift += step;
    if (bag.adrift >= ADRIFT_GRACE) {
      tow(ship, world);
      events.push('tow');
      return { events };
    }
  } else {
    bag.adrift = 0;
  }

  // 16. Final safety: no NaNs.
  safePos(ship);
  if (!Number.isFinite(ship.fuel)) ship.fuel = 0;
  if (!Number.isFinite(ship.hull)) ship.hull = 0;
  if (!Number.isFinite(ship.credit)) ship.credit = 0;
  if (!Number.isFinite(ship.distance)) ship.distance = 0;
  ship.fuel = clamp(ship.fuel, 0, CFG.FUEL_MAX);
  ship.hull = clamp(ship.hull, 0, CFG.HULL_MAX);
  ship.credit = Math.max(0, ship.credit);

  return { events };
}
