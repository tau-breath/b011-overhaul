import { CFG } from './config.js';

/**
 * World generation and simulation for DRIFT SURVEY.
 * Owns sector layout, orbital motion, flare/storm hazards, routes and contracts.
 * Deterministic for a given seed; no randomness outside makeRandom.
 */

const LOCAL = {
  TAU: Math.PI * 2,
  NAMES: ['VELA', 'ORISON', 'KESTREL', 'ASH', 'NOVA', 'THALIA', 'MORROW', 'CYON', 'ELARA', 'RIFT', 'HALCYON', 'TALOS', 'PELAGO', 'VESPER', 'ORIN', 'CALDER', 'MERIDIAN', 'SABLE', 'IXION', 'LUMEN'],
  SUFFIXES: ['A', 'B', 'C', 'D', 'PRIME', 'MINOR'],
  RESOURCES: { planet: ['metal', 'silicate', 'gas'], comet: ['ice', 'crystal'], belt: ['silicate', 'metal'] },
  HOTSPOT_OFFSET_MIN: 44,
  HOTSPOT_OFFSET_MAX: 128,
  HOTSPOT_SPIN_MAX: 0.16,
  V_STAR_MIN: 165,
  V_STAR_MAX: 295,
  RICH_BODY_CHANCE: 0.22,
  RICH_SPOT_CHANCE: 0.18,
  CONTRACT_REWARD_MIN: 120,
  CONTRACT_REWARD_MAX: 220,
  STORM_CHANCE: 0.7,
  STORM_RADIUS_MIN: 180,
  STORM_RADIUS_MAX: 260,
  STORM_SPEED: 46,
  STORM_HIT_COOLDOWN: 1.0,
  FLARE_TIME_MIN: 16,
  FLARE_TIME_MAX: 42,
  EST_DT: 0.05,
  EST_MAX_T: 120,
  BRAKE_MARGIN: 1.15,
  COMET_RADIUS_MIN: 13,
  COMET_RADIUS_MAX: 20,
  GATE_IS_ORIGIN: true
};

/** Mulberry32 PRNG. Returns a function yielding numbers in [0, 1). */
function makeRandom(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clamp a number to [lo, hi]. */
function clamp(v, lo, hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

/** Euclidean distance between two points. */
function dist(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Round to one decimal place, minimum minVal. */
function round1(v, minVal) {
  const n = Math.round(v * 10) / 10;
  return n < minVal ? minVal : n;
}

/** Pick a random element from an array. */
function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

/**
 * Kepler orbit position at time t (seconds).
 * Solves mean anomaly -> eccentric anomaly -> true anomaly.
 */
function keplerPos(orbit, t) {
  const e = orbit.e;
  const M = LOCAL.TAU * (orbit.phase + t / orbit.period);
  let E = M;
  if (e < 0.9) {
    for (let i = 0; i < 6; i++) {
      E = E - (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    }
  }
  const nu = 2 * Math.atan2(
    Math.sqrt(1 + e) * Math.sin(E / 2),
    Math.sqrt(1 - e) * Math.cos(E / 2)
  );
  const r = orbit.a * (1 - e * Math.cos(E));
  const inc = orbit.inclination || 0;
  return {
    x: orbit.cx + r * Math.cos(nu),
    y: orbit.cy + r * Math.sin(nu) * Math.cos(inc)
  };
}

/** Build a unique name from the name pool. */
function makeName(rng, used) {
  for (let tries = 0; tries < 200; tries++) {
    const base = pick(rng, LOCAL.NAMES);
    const name = rng() < 0.35 ? `${base}-${pick(rng, LOCAL.SUFFIXES)}` : base;
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
  // Fallback: guaranteed unique suffix
  let n = 1;
  while (used.has(`NODE-${n}`)) n++;
  const fallback = `NODE-${n}`;
  used.add(fallback);
  return fallback;
}

/** Choose a non-star body kind for extra bodies. */
function pickKind(rng) {
  const roll = rng();
  if (roll < 0.45) return 'planet';
  if (roll < 0.8) return 'belt';
  return 'comet';
}

/** Compute body radius by kind. */
function radiusFor(kind, rng) {
  if (kind === 'planet') return CFG.PLANET_RADIUS_MIN + rng() * (CFG.PLANET_RADIUS_MAX - CFG.PLANET_RADIUS_MIN);
  if (kind === 'comet') return LOCAL.COMET_RADIUS_MIN + rng() * (LOCAL.COMET_RADIUS_MAX - LOCAL.COMET_RADIUS_MIN);
  return CFG.ASTEROID_RADIUS_MIN + rng() * (CFG.ASTEROID_RADIUS_MAX - CFG.ASTEROID_RADIUS_MIN);
}

/** Compute mu by kind. */
function muFor(kind) {
  if (kind === 'planet') return CFG.MU_PLANET;
  if (kind === 'comet') return CFG.MU_COMET;
  return CFG.MU_COMET * 0.5;
}

/** Compute eccentricity by kind. */
function eccentricityFor(kind, rng) {
  if (kind === 'planet') return 0.04 + rng() * 0.36;
  if (kind === 'comet') return 0.35 + rng() * 0.33;
  return 0.05 + rng() * 0.23;
}

/** Ensure orbit radius is spaced away from existing non-star orbits. */
function spacedA(startA, bodies) {
  let a = startA;
  let guard = 0;
  while (guard < 200) {
    let clash = false;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b.orbit) continue;
      if (Math.abs(a - b.orbit.a) < 110) {
        clash = true;
        break;
      }
    }
    if (!clash) return a;
    a += 90;
    if (a > CFG.ORBIT_MAX + 360) a = CFG.ORBIT_MAX + 360;
    guard++;
  }
  return a;
}

/** Numeric integration estimate for a straight-line leg. */
function estimateLeg(distance) {
  const D = Math.max(0, distance);
  let p = 0;
  let v = 0;
  let fuel = 0;
  let t = 0;
  const dt = LOCAL.EST_DT;
  const maxT = LOCAL.EST_MAX_T;
  while (p < D && t < maxT) {
    const rem = D - p;
    const brakeDist = (v * v) / (2 * CFG.THRUST * LOCAL.BRAKE_MARGIN);
    const on = rem > brakeDist;
    v += ((on ? CFG.THRUST : -CFG.THRUST) - CFG.DRAG * v) * dt;
    if (v < 0) v = 0;
    p += v * dt;
    if (on) fuel += CFG.THRUST_BURN * dt;
    t += dt;
  }
  return { fuel: Math.max(0, fuel), time: t };
}

/** Expected cargo and range for a body's hotspots. */
function cargoForBody(world, bodyId) {
  let expected = 0;
  let lo = 0;
  let hi = 0;
  const list = world.hotspots;
  for (let i = 0; i < list.length; i++) {
    const h = list[i];
    if (h.bodyId !== bodyId) continue;
    const mult = h.rich ? CFG.RICH_MULT : 1;
    expected += (CFG.CARGO_BASE + CFG.CARGO_PRECISION / 2) * mult;
    lo += CFG.CARGO_BASE * mult;
    hi += (CFG.CARGO_BASE + CFG.CARGO_PRECISION) * mult;
  }
  return {
    cargo: Math.round(expected),
    cargoRange: [Math.round(lo * 10) / 10, Math.round(hi * 10) / 10]
  };
}

/** Find a body by id. */
function getBody(world, bodyId) {
  const bodies = world.bodies;
  for (let i = 0; i < bodies.length; i++) {
    if (bodies[i].id === bodyId) return bodies[i];
  }
  return null;
}

/** Sum hotspot count for a body. */
function hotspotCount(world, bodyId) {
  let n = 0;
  const hs = world.hotspots;
  for (let i = 0; i < hs.length; i++) {
    if (hs[i].bodyId === bodyId) n++;
  }
  return n;
}

/** Build a route estimate for a target body. */
function makeRoute(world, id, bodyId) {
  const gate = world.gate;
  const body = getBody(world, bodyId);
  const star = world.bodies[0];
  const storm = world.storm;
  const bx = body ? body.x : gate.x;
  const by = body ? body.y : gate.y;
  const dGate = dist(gate.x, gate.y, bx, by);
  const leg = estimateLeg(dGate);
  const cargoInfo = cargoForBody(world, bodyId);
  const dStar = body ? dist(star.x, star.y, bx, by) : Infinity;
  const dStorm = storm && body ? dist(storm.x, storm.y, bx, by) : Infinity;
  let risk = 0.10
    + 0.45 * Math.min(1, dGate / CFG.SECTOR_RADIUS)
    + (body && body.kind === 'comet' ? 0.10 : 0)
    + (dStar < CFG.WELL_STAR ? 0.15 : 0)
    + (dStorm < 600 ? 0.15 : 0);
  risk = clamp(risk, 0.05, 0.95);
  risk = Math.round(risk * 100) / 100;
  const riskLabel = risk < 0.4 ? 'LOW' : risk < 0.7 ? 'MODERATE' : 'HIGH';
  const known = body ? (body.revealed || body.surveyed) : false;
  return {
    id,
    bodyId,
    fuel: round1(leg.fuel, 0.1),
    time: round1(leg.time, 0.1),
    cargo: cargoInfo.cargo,
    risk,
    known,
    cargoRange: cargoInfo.cargoRange,
    riskLabel,
    name: body ? body.name : 'UNKNOWN'
  };
}

/** Choose default route A and B body ids. */
function pickRouteBodies(world) {
  const bodies = world.bodies;
  const nonStar = [];
  for (let i = 0; i < bodies.length; i++) {
    if (bodies[i].kind !== 'star') nonStar.push(bodies[i]);
  }
  // Route A: contract target if present, else most hotspots (stable tie-break: first).
  let aId = null;
  if (world.contracts && world.contracts.length > 0 && world.contracts[0].bodyId) {
    aId = world.contracts[0].bodyId;
  }
  if (!aId && nonStar.length > 0) {
    let best = nonStar[0];
    let bestCount = hotspotCount(world, best.id);
    for (let i = 1; i < nonStar.length; i++) {
      const c = hotspotCount(world, nonStar[i].id);
      if (c > bestCount) {
        best = nonStar[i];
        bestCount = c;
      }
    }
    aId = best.id;
  }

  // Route B: highest hotspot value different from A; tie-break smaller gate distance.
  let bId = null;
  let bestValue = -Infinity;
  let bestDist = Infinity;
  for (let i = 0; i < nonStar.length; i++) {
    const b = nonStar[i];
    if (b.id === aId) continue;
    const value = cargoForBody(world, b.id).cargo;
    const d = dist(world.gate.x, world.gate.y, b.x, b.y);
    if (value > bestValue || (value === bestValue && d < bestDist)) {
      bestValue = value;
      bestDist = d;
      bId = b.id;
    }
  }
  // Defensive fallback: if no different body, reuse A (should not happen with 6-8 bodies).
  if (!bId) bId = aId;
  return { aId, bId };
}

/** Rebuild both routes from current world state. */
function buildRoutes(world) {
  const ids = pickRouteBodies(world);
  world.routes = {
    A: makeRoute(world, 'A', ids.aId),
    B: makeRoute(world, 'B', ids.bId)
  };
}

/** Refresh soft route fields from current body state. */
function refreshRoute(world, route) {
  if (!route || !route.bodyId) return;
  const body = getBody(world, route.bodyId);
  if (!body) return;
  const info = cargoForBody(world, route.bodyId);
  route.known = !!(body.revealed || body.surveyed);
  route.cargo = info.cargo;
  route.cargoRange = info.cargoRange;
  route.name = body.name;
}

/**
 * Build a deterministic sector for a seed.
 * Returns a complete World object matching CONTRACTS section 3.
 */
export function buildSector(seed = 7) {
  const safeSeed = Number.isFinite(seed) ? Math.floor(seed) : 7;
  const rng = makeRandom(safeSeed);
  const usedNames = new Set();

  // Gate at origin; star offset left so gate orbits at GATE_ORBIT.
  const gate = { x: 0, y: 0, r: CFG.SETTLE_RANGE };
  const star = { x: -CFG.GATE_ORBIT, y: 0 };

  const world = {
    seed: safeSeed,
    time: 0,
    gate,
    bodies: [],
    hotspots: [],
    contracts: [],
    route: 'A',
    routes: { A: null, B: null },
    scan: { active: false, t: 0, radius: 0, revealed: [] },
    dockReady: true,
    flare: { state: 'idle', t: 0, radius: 0, at: Infinity, done: false },
    storm: null,
    events: [],
    settled: false,
    guideActive: true,
    leftGate: false,
    stormHitCd: 0
  };

  // Star body (b0).
  const starName = makeName(rng, usedNames);
  world.bodies.push({
    id: 'b0',
    kind: 'star',
    name: starName,
    x: star.x,
    y: star.y,
    r: CFG.STAR_RADIUS,
    mu: CFG.MU_STAR,
    orbit: null,
    revealed: true,
    surveyed: true,
    resource: 'plasma',
    rich: false
  });

  // Total body count includes star.
  const count = CFG.BODY_MIN + Math.floor(rng() * (CFG.BODY_MAX - CFG.BODY_MIN + 1));
  const nonStarCount = Math.max(0, count - 1);

  // Forced kinds for first three non-star bodies, then weighted.
  for (let i = 0; i < nonStarCount; i++) {
    let kind;
    if (i === 0) kind = 'planet';
    else if (i === 1) kind = 'comet';
    else if (i === 2) kind = 'belt';
    else kind = pickKind(rng);

    let a;
    let phase;
    if (i === 0) {
      a = 420 + rng() * 200;
      phase = 0;
    } else {
      a = CFG.ORBIT_MIN + rng() * (CFG.ORBIT_MAX - CFG.ORBIT_MIN);
      phase = rng();
    }
    a = spacedA(a, world.bodies);
    // Ensure the body cannot start inside the star.
    const r = radiusFor(kind, rng);
    if (a - r <= CFG.STAR_RADIUS) {
      a = CFG.STAR_RADIUS + r + 120;
      a = spacedA(a, world.bodies);
    }

    const e = eccentricityFor(kind, rng);
    const inclination = (rng() - 0.5) * 0.4;
    const period = Math.max(20, LOCAL.TAU * Math.sqrt((a * a * a) / CFG.MU_STAR));
    const orbit = { cx: star.x, cy: star.y, a, e, phase, period, inclination };
    let pos = keplerPos(orbit, 0);
    // Keep spawn point clear of the gate and the opening scan visible (phase nudged only).
    if (kind !== 'star') {
      let attempts = 0;
      while (dist(pos.x, pos.y, gate.x, gate.y) < 200 && attempts < 30) {
        orbit.phase += 0.12;
        pos = keplerPos(orbit, 0);
        attempts++;
      }
    }
    const resource = pick(rng, LOCAL.RESOURCES[kind]);
    const rich = rng() < LOCAL.RICH_BODY_CHANCE;
    const revealed = dist(pos.x, pos.y, gate.x, gate.y) <= 700;
    const id = `b${i + 1}`;
    const name = makeName(rng, usedNames);

    world.bodies.push({
      id,
      kind,
      name,
      x: pos.x,
      y: pos.y,
      r,
      mu: muFor(kind),
      orbit,
      revealed,
      surveyed: false,
      resource,
      rich
    });
  }

  // Hotspots: 2 per non-star body.
  let hotspotIndex = 1;
  for (let i = 0; i < world.bodies.length; i++) {
    const body = world.bodies[i];
    if (body.kind === 'star') continue;
    for (let k = 0; k < CFG.HOTSPOTS_PER_BODY; k++) {
      const ang = rng() * LOCAL.TAU;
      const distFromCenter = body.r + LOCAL.HOTSPOT_OFFSET_MIN + rng() * (LOCAL.HOTSPOT_OFFSET_MAX - LOCAL.HOTSPOT_OFFSET_MIN);
      const spin = (rng() < 0.5 ? -1 : 1) * rng() * LOCAL.HOTSPOT_SPIN_MAX;
      const vStar = LOCAL.V_STAR_MIN + rng() * (LOCAL.V_STAR_MAX - LOCAL.V_STAR_MIN);
      const rich = !!(body.rich || rng() < LOCAL.RICH_SPOT_CHANCE);
      world.hotspots.push({
        id: `h${hotspotIndex}`,
        bodyId: body.id,
        x: body.x + Math.cos(ang) * distFromCenter,
        y: body.y + Math.sin(ang) * distFromCenter,
        r: CFG.MINE_RADIUS,
        vStar,
        rich,
        cooldown: 0,
        ang,
        dist: distFromCenter,
        spin,
        revealed: body.revealed === true
      });
      hotspotIndex++;
    }
  }

  // Contracts: prefer unrevealed non-star bodies.
  const contractCount = Math.max(0, CFG.CONTRACTS_PER_RUN | 0);
  const nonStar = [];
  const unrevealed = [];
  for (let i = 0; i < world.bodies.length; i++) {
    const b = world.bodies[i];
    if (b.kind === 'star') continue;
    nonStar.push(b);
    if (!b.revealed) unrevealed.push(b);
  }
  for (let i = 0; i < contractCount; i++) {
    const pool = unrevealed.length > 0 ? unrevealed : nonStar;
    const target = pool.length > 0 ? pool[Math.floor(rng() * pool.length)] : null;
    const reward = Math.round(LOCAL.CONTRACT_REWARD_MIN + rng() * (LOCAL.CONTRACT_REWARD_MAX - LOCAL.CONTRACT_REWARD_MIN));
    world.contracts.push({
      id: `c${i + 1}`,
      bodyId: target ? target.id : null,
      reward,
      done: false
    });
  }

  // Flare: decide once per sector.
  const hasFlare = rng() < CFG.FLARE_CHANCE;
  world.flare = {
    state: 'idle',
    t: 0,
    radius: 0,
    at: hasFlare ? LOCAL.FLARE_TIME_MIN + rng() * (LOCAL.FLARE_TIME_MAX - LOCAL.FLARE_TIME_MIN) : Infinity,
    done: false
  };

  // Storm.
  if (rng() < LOCAL.STORM_CHANCE) {
    const ang = rng() * LOCAL.TAU;
    const orbitR = 900 + rng() * 1300;
    const sx = star.x + Math.cos(ang) * orbitR;
    const sy = star.y + Math.sin(ang) * orbitR;
    const sr = LOCAL.STORM_RADIUS_MIN + rng() * (LOCAL.STORM_RADIUS_MAX - LOCAL.STORM_RADIUS_MIN);
    // Perpendicular to radial direction; random sign.
    const sign = rng() < 0.5 ? -1 : 1;
    const vx = -Math.sin(ang) * LOCAL.STORM_SPEED * sign;
    const vy = Math.cos(ang) * LOCAL.STORM_SPEED * sign;
    world.storm = { x: sx, y: sy, r: sr, vx, vy };
  } else {
    world.storm = null;
  }

  // Ensure at least one non-star body is revealed at sector start.
  let anyRevealed = false;
  for (let i = 0; i < world.bodies.length; i++) {
    const b = world.bodies[i];
    if (b.kind !== 'star' && b.revealed) {
      anyRevealed = true;
      break;
    }
  }
  if (!anyRevealed) {
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < world.bodies.length; i++) {
      const b = world.bodies[i];
      if (b.kind === 'star') continue;
      const d = dist(world.gate.x, world.gate.y, b.x, b.y);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    if (best) {
      best.revealed = true;
      for (let i = 0; i < world.hotspots.length; i++) {
        const h = world.hotspots[i];
        if (h.bodyId === best.id) h.revealed = true;
      }
    }
  }

  // Routes.
  buildRoutes(world);

  return world;
}

/**
 * Advance world simulation by dt seconds.
 * Mutates world in place and appends event names to world.events.
 */
export function stepWorld(world, dt) {
  if (!world || !Array.isArray(world.bodies)) return;
  if (!Number.isFinite(dt)) return;
  const step = clamp(dt, 0, 0.25);
  if (!Array.isArray(world.events)) world.events = [];

  world.time += step;

  // 1) Orbiting bodies.
  const bodies = world.bodies;
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (!b || !b.orbit) continue;
    const p = keplerPos(b.orbit, world.time);
    b.x = p.x;
    b.y = p.y;
  }

  // 2) Hotspots follow their parent body.
  const hotspots = world.hotspots;
  for (let i = 0; i < hotspots.length; i++) {
    const h = hotspots[i];
    if (!h) continue;
    const body = getBody(world, h.bodyId);
    if (body) {
      const angle = h.ang + h.spin * world.time;
      const d = h.dist;
      h.x = body.x + Math.cos(angle) * d;
      h.y = body.y + Math.sin(angle) * d;
      if (h.cooldown > 0) {
        h.cooldown -= step;
        if (h.cooldown < 0) h.cooldown = 0;
        // mining.js sets cooldown; a cooldown indicates a survey/pass interaction.
        body.surveyed = true;
      }
    } else if (h.cooldown > 0) {
      h.cooldown -= step;
      if (h.cooldown < 0) h.cooldown = 0;
    }
  }

  // 3) Flare state machine.
  const flare = world.flare;
  if (flare && !flare.done) {
    if (flare.state === 'idle' && world.time >= flare.at) {
      flare.state = 'warn';
      flare.t = 0;
      flare.radius = 0;
      world.events.push('flare_warn');
    } else if (flare.state === 'warn') {
      flare.t += step;
      if (flare.t >= CFG.FLARE_WARN) {
        flare.state = 'burn';
        flare.t = 0;
        flare.radius = CFG.FLARE_RADIUS_START;
        world.events.push('flare_burn');
      }
    } else if (flare.state === 'burn') {
      flare.t += step;
      const p = clamp(flare.t / CFG.FLARE_TIME, 0, 1);
      flare.radius = CFG.FLARE_RADIUS_START + (CFG.FLARE_RADIUS_END - CFG.FLARE_RADIUS_START) * p;
      if (flare.t >= CFG.FLARE_TIME) {
        flare.state = 'idle';
        flare.t = 0;
        flare.radius = 0;
        flare.done = true;
        flare.at = Infinity;
        world.events.push('flare_end');
      }
    }
  } else if (flare && flare.state === 'burn') {
    // Defensive: ensure a done burn is cleaned up.
    flare.state = 'idle';
    flare.t = 0;
    flare.radius = 0;
    flare.done = true;
    flare.at = Infinity;
  }

  // 4) Storm movement and hit detection.
  const storm = world.storm;
  if (storm) {
    storm.x += storm.vx * step;
    storm.y += storm.vy * step;

    const star = bodies[0];
    const cx = star ? star.x : 0;
    const cy = star ? star.y : 0;
    const dx = storm.x - cx;
    const dy = storm.y - cy;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    if (d > CFG.SECTOR_RADIUS) {
      const nx = dx / d;
      const ny = dy / d;
      const vdotn = storm.vx * nx + storm.vy * ny;
      storm.vx = storm.vx - 2 * vdotn * nx;
      storm.vy = storm.vy - 2 * vdotn * ny;
      storm.x = cx + nx * CFG.SECTOR_RADIUS;
      storm.y = cy + ny * CFG.SECTOR_RADIUS;
    }

    if (world.ship && Number.isFinite(world.ship.x) && Number.isFinite(world.ship.y)) {
      const inStorm = dist(world.ship.x, world.ship.y, storm.x, storm.y) <= storm.r;
      world.stormHitCd -= step;
      if (inStorm && world.stormHitCd <= 0) {
        world.events.push('storm_hit');
        world.stormHitCd = LOCAL.STORM_HIT_COOLDOWN;
      }
      if (world.stormHitCd < 0) world.stormHitCd = 0;
    } else {
      // Keep cooldown decaying even without a ship attached.
      world.stormHitCd -= step;
      if (world.stormHitCd < 0) world.stormHitCd = 0;
    }
  } else {
    world.stormHitCd -= step;
    if (world.stormHitCd < 0) world.stormHitCd = 0;
  }

  // 5) Gate/dock/guide state (dormant without world.ship).
  const ship = world.ship;
  const gate = world.gate;
  if (ship && gate && Number.isFinite(ship.x) && Number.isFinite(ship.y)) {
    const dGate = dist(ship.x, ship.y, gate.x, gate.y);
    world.dockReady = dGate <= CFG.SETTLE_RANGE;
    if (!world.leftGate && dGate > CFG.GATE_RANGE) {
      world.leftGate = true;
      world.guideActive = false;
    }
  } else if (world.leftGate) {
    // Once left, keep guide inactive; do not force dockReady true without ship.
    world.guideActive = false;
  }

  // 6) Contracts: mark done when target body is surveyed.
  const contracts = world.contracts;
  if (Array.isArray(contracts)) {
    for (let i = 0; i < contracts.length; i++) {
      const c = contracts[i];
      if (!c || c.done || !c.bodyId) continue;
      const body = getBody(world, c.bodyId);
      if (body && body.surveyed) c.done = true;
    }
  }
}

/**
 * Return the two route options (A, B), refreshing soft fields.
 */
export function routeOptions(world) {
  if (!world) return [];
  if (!world.routes || !world.routes.A || !world.routes.B) {
    buildRoutes(world);
  }
  refreshRoute(world, world.routes.A);
  refreshRoute(world, world.routes.B);
  // Ensure ids are stable.
  world.routes.A.id = 'A';
  world.routes.B.id = 'B';
  return [world.routes.A, world.routes.B];
}

/**
 * Select route 'A' or 'B'. Returns false for invalid input.
 */
export function selectRoute(world, id) {
  if (!world || (id !== 'A' && id !== 'B')) return false;
  if (!world.routes || !world.routes[id]) return false;
  world.route = id;
  return true;
}
