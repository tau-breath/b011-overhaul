// world.js — deterministic sector generation and the mission rules for DRIFT SURVEY.
// It builds nine systems, forty-five bodies, ion storms and the home station, then advances
// drift, scans, mining, docking and failure without knowing anything about drawing or input.

import { BALANCE } from './config.js';
import { thrustDrift, applyStormDamage, refuel, repairHull, projectTrip, projectFuel, buildGravityField, damageHull, nearFuelSource } from './ship.js';
import { fireScan, revealBodies, mineBody } from './scan.js';

const {
  TURN, SCAN_TIME, MINE_RANGE, MINE_SPEED, MINE_SPEED_GRACE, MINE_COST, MINE_TIME,
  DOCK_RANGE, FUEL_MAX, HULL_MAX, START_CREDIT, SURVEY_BONUS, CONTRACT_BONUS, TIME_PENALTY_PER_MIN,
  HOSTILE_HIT, HOSTILE_HIT_EVERY, HOSTILE_YIELD, LOST_SPEED, HULL_REPAIR_COST,
  HANGAR_TANK_BONUS, HANGAR_REPAIR_FACTOR, HANGAR_SCAN_BONUS, HANGAR_MINE_BONUS, SCAN_RADIUS,
} = BALANCE;

const SECTOR = { width: 3600, height: 2600 };
const SYSTEM_NAMES = [
  { name: 'KEPLER', code: 'KEPLER' },
  { name: 'VELA', code: 'VELA' },
  { name: 'ORISON', code: 'ORIS' },
  { name: 'TALOS', code: 'TALOS' },
  { name: 'CYGNUS', code: 'CYGN' },
  { name: 'MIRRA', code: 'MIRR' },
  { name: 'HELIOS', code: 'HELI' },
  { name: 'AVERN', code: 'AVER' },
  { name: 'NYX', code: 'NYX' },
  { name: 'CASSIOPE', code: 'CASS' },
  { name: 'LUMEN', code: 'LUMEN' },
  { name: 'ERIDU', code: 'ERIDU' },
];
const SYSTEM_SLOTS = [
  [960, 440], [1960, 440], [2960, 440],
  [960, 1270], [1960, 1270], [2960, 1270],
  [960, 2100], [1960, 2100], [2960, 2100],
];
const STORM_COUNT = 4;
const STORM_CLEAR_OF_HOME = 620;

/** Seeded ion fronts: each one sweeps a slow orbit and breathes, so the hazard is never parked. */
function makeStorms(rand) {
  const storms = [];
  let guard = 0;
  while (storms.length < STORM_COUNT && guard < 240) {
    guard += 1;
    const cx = 820 + rand() * 2300;
    const cy = 520 + rand() * 1650;
    if (distance(cx, cy, HOME.x, HOME.y) < STORM_CLEAR_OF_HOME) continue;
    const baseRadius = 190 + Math.round(rand() * 90);
    storms.push({
      cx,
      cy,
      orbitR: 120 + Math.round(rand() * 170),
      phase: rand() * Math.PI * 2,
      omega: (0.012 + rand() * 0.02) * (rand() < 0.5 ? -1 : 1),
      baseRadius,
      radius: baseRadius,
      drift: 0.03 + rand() * 0.03,
      x: cx,
      y: cy,
      vx: 0,
      vy: 0,
    });
  }
  return storms;
}

/** Advance every front along its seeded orbit; the renderer reads x/y/radius/vx/vy from here. */
function moveStorms(world) {
  const t = world.t;
  for (const storm of world.sector.storms) {
    const a = storm.phase + storm.omega * t;
    storm.x = storm.cx + Math.cos(a) * storm.orbitR;
    storm.y = storm.cy + Math.sin(a) * storm.orbitR * 0.62;
    storm.vx = -Math.sin(a) * storm.orbitR * storm.omega;
    storm.vy = Math.cos(a) * storm.orbitR * 0.62 * storm.omega;
    storm.radius = storm.baseRadius * (1 + 0.08 * Math.sin(t * 0.27 + storm.phase));
  }
}

const LETTERS = 'bcdefghijklmnopqrstuvwxyz';
const mission = new WeakMap();

export const HOME = { id: 'HOME', name: 'KEPLER GATE', x: 320, y: 1300, radius: 60 };

/** A route plan offers exactly two legs, so the pilot always has a real either/or. */
export const ROUTE_KEYS = ['A', 'B'];
const TRACK_INTERVAL = 0.5;
const TRACK_MAX = 480;
const LEG_FAR_GAP = 220;
/** What a fresh signal can pay before a scan identifies it: the seam's value band, premium excluded. */
const SIGNAL_MIN_STAKE = 135;
const SIGNAL_MAX_STAKE = 380;
/** What an unscanned body is worth on paper: the middle of the band the panel prints. */
const SIGNAL_MID_STAKE = (SIGNAL_MIN_STAKE + SIGNAL_MAX_STAKE) / 2;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function pickKind(rand) {
  const roll = rand();
  if (roll < 0.26) return 'rock';
  if (roll < 0.47) return 'ice';
  if (roll < 0.64) return 'gas';
  if (roll < 0.77) return 'desert';
  if (roll < 0.88) return 'ocean';
  if (roll < 0.96) return 'hostile';
  return 'station';
}

function placeBodyOnOrbit(system, index, count, body, rand) {
  const spread = count > 1 ? index / (count - 1) : 0;
  const a = 170 + spread * 100 + rand() * 30;
  const b = a * (0.62 + rand() * 0.22);
  const rotation = rand() * Math.PI * 2;
  const phase = rand() * Math.PI * 2;
  const localX = Math.cos(rotation) * a * Math.cos(phase) - Math.sin(rotation) * b * Math.sin(phase);
  const localY = Math.sin(rotation) * a * Math.cos(phase) + Math.cos(rotation) * b * Math.sin(phase);
  body.x = clamp(system.x + localX, body.radius + 8, SECTOR.width - body.radius - 8);
  body.y = clamp(system.y + localY, body.radius + 8, SECTOR.height - body.radius - 8);
  system.orbits.push({
    radius: Math.round((a + b) / 2),
    bodyId: body.id,
    a,
    b,
    rotation,
    phase,
  });
}

function makeHomeStation() {
  return {
    id: HOME.id,
    name: HOME.name,
    x: HOME.x,
    y: HOME.y,
    radius: HOME.radius,
    kind: 'station',
    ore: 0,
    value: 120,
    surveyed: true,
    mined: false,
    hostile: false,
    ringed: false,
    mu: 0,
    mass: 0,
  };
}

/** Pick one system body and ease it into a 430-unit approach so the first frame has a contact. */
function placeFirstContact(sector) {
  let nearestSystem = null;
  let nearestDistance = Infinity;
  for (const system of sector.systems) {
    const d = distance(HOME.x, HOME.y, system.x, system.y);
    if (d < nearestDistance) {
      nearestDistance = d;
      nearestSystem = system;
    }
  }
  if (nearestSystem === null || nearestSystem.bodies.length === 0) return;

  let body = nearestSystem.bodies.find((candidate) => candidate.kind !== 'hostile');
  if (body === undefined) body = nearestSystem.bodies[0];

  const approach = 430;
  const starDistance = Math.max(nearestDistance, approach + 1);
  const clearOfStar = nearestSystem.starRadius + body.radius + 18;
  const orbitRadius = clamp(
    Math.abs(starDistance - approach) + 50,
    Math.max(160, clearOfStar),
    starDistance + approach - 1,
  );
  const cosAngle = clamp(
    (starDistance * starDistance + approach * approach - orbitRadius * orbitRadius)
      / (2 * starDistance * approach),
    -1,
    1,
  );
  const offset = Math.acos(cosAngle);
  const towardSystem = Math.atan2(nearestSystem.y - HOME.y, nearestSystem.x - HOME.x);
  let angle = towardSystem + offset;
  let x = HOME.x + Math.cos(angle) * approach;
  let y = HOME.y + Math.sin(angle) * approach;
  if (x < body.radius + 8 || x > SECTOR.width - body.radius - 8
    || y < body.radius + 8 || y > SECTOR.height - body.radius - 8) {
    angle = towardSystem - offset;
    x = HOME.x + Math.cos(angle) * approach;
    y = HOME.y + Math.sin(angle) * approach;
  }
  body.x = clamp(x, body.radius + 8, SECTOR.width - body.radius - 8);
  body.y = clamp(y, body.radius + 8, SECTOR.height - body.radius - 8);
  body.surveyed = true;

  const actual = distance(body.x, body.y, nearestSystem.x, nearestSystem.y);
  const rotation = Math.atan2(body.y - nearestSystem.y, body.x - nearestSystem.x);
  const orbit = nearestSystem.orbits.find((entry) => entry.bodyId === body.id);
  if (orbit !== undefined) {
    orbit.a = actual;
    orbit.b = actual * 0.72;
    orbit.rotation = rotation;
    orbit.phase = 0;
    orbit.radius = Math.round((orbit.a + orbit.b) / 2);
  }
}

/** The guided start's practice moon: one small surveyed rock a short hop from the gate, placed
 * toward the nearest system so the flight out already points at the real sector. It carries no
 * gravity well and no orbit ring: it exists to be flown to, cut once, and left behind. */
function placeGuideMoon(sector) {
  const home = sector.home;
  let nearestSystem = null;
  let nearestDistance = Infinity;
  for (const system of sector.systems) {
    const d = distance(home.x, home.y, system.x, system.y);
    if (d < nearestDistance) {
      nearestDistance = d;
      nearestSystem = system;
    }
  }
  const toward = nearestSystem === null
    ? 0
    : Math.atan2(nearestSystem.y - home.y, nearestSystem.x - home.x);
  const angle = toward + 0.5;
  const moon = {
    id: 'GUIDE-MOON',
    name: 'TRAINING MOON',
    x: clamp(home.x + Math.cos(angle) * 300, 60, sector.width - 60),
    y: clamp(home.y + Math.sin(angle) * 300, 60, sector.height - 60),
    radius: 16,
    kind: 'rock',
    ore: 3,
    value: 140,
    mu: 0,
    mass: 0,
    surveyed: true,
    mined: false,
    hostile: false,
    ringed: false,
    guideMoon: true,
  };
  if (nearestSystem !== null) nearestSystem.bodies.push(moon);
  sector.bodies.push(moon);
}

/** One priority contract a run: a single charted site pays a flat bonus when it is cut and brought
 * home. It is chosen away from the gate so the marked body is a route decision, not a neighbour,
 * and it is surveyed from the start so the panel can name the job. A ringed gas giant is preferred
 * so the mark sits in the same frame the beauty shots frame. */
function assignContract(sector) {
  let body = null;
  let best = Infinity;
  for (const candidate of sector.bodies) {
    if (candidate.kind === 'station' || candidate.guideMoon) continue;
    if (Number(candidate.ore) <= 0) continue;
    const d = distance(candidate.x, candidate.y, HOME.x, HOME.y);
    if (d < 900) continue;
    // Nearest to the 1,400-unit ring: far enough to plan for, close enough to fly in one run. The
    // ringed giant bonus only breaks ties, so the trip stays the first consideration.
    let score = Math.abs(d - 1400);
    if (candidate.kind === 'gas' && candidate.ringed) score -= 260;
    if (score < best) {
      best = score;
      body = candidate;
    }
  }
  if (body === null) return null;
  body.contract = true;
  // A contract is a job the house hands out, not a mystery: its site is charted from the first
  // frame, so the route panel can name it and a pilot can plan the trip before spending a scan.
  body.surveyed = true;
  return { bodyId: body.id, bonus: CONTRACT_BONUS };
}

function buildSector(rand) {
  const names = SYSTEM_NAMES.slice();
  for (let index = names.length - 1; index > 0; index -= 1) {
    const other = Math.floor(rand() * (index + 1));
    const swap = names[index];
    names[index] = names[other];
    names[other] = swap;
  }

  const counts = new Array(9).fill(4);
  let extraBodies = 45 - 36;
  while (extraBodies > 0) {
    const systemIndex = Math.floor(rand() * 9);
    if (counts[systemIndex] < 6) {
      counts[systemIndex] += 1;
      extraBodies -= 1;
    }
  }

  const systems = [];
  const sector = {
    width: SECTOR.width,
    height: SECTOR.height,
    systems,
    bodies: [],
    storms: makeStorms(rand),
    home: null,
  };

  let bodyNumber = 0;
  for (let systemIndex = 0; systemIndex < 9; systemIndex += 1) {
    const slot = SYSTEM_SLOTS[systemIndex];
    let x = slot[0];
    let y = slot[1];
    for (let attempt = 0; attempt < 24; attempt += 1) {
      x = clamp(slot[0] + (rand() * 2 - 1) * 200, 700, 3300);
      y = clamp(slot[1] + (rand() * 2 - 1) * 100, 300, 2300);
      const tooClose = systems.some((system) => distance(system.x, system.y, x, y) < 430);
      if (!tooClose) break;
    }

    const entry = names[systemIndex];
    const starRadius = 70 + Math.floor(rand() * 41);
    const system = {
      id: `S${systemIndex + 1}`,
      name: entry.name,
      x,
      y,
      starRadius,
      // A star's mass sets how hard it pulls: bigger stars hold a wider, stronger well.
      mu: BALANCE.GRAV_STAR * (starRadius / 100) * (starRadius / 100),
      mass: Math.round((starRadius / 100) * 10) / 10,
      hue: Math.floor(rand() * 360),
      bodies: [],
      orbits: [],
    };

    for (let bodyIndex = 0; bodyIndex < counts[systemIndex]; bodyIndex += 1) {
      const kind = pickKind(rand);
      const radius = 18 + Math.floor(rand() * 35);
      const ore = 1 + Math.floor(rand() * 4);
      const value = Math.round(90 + ore * 45 + rand() * 110);
      const bodyMass = (radius / 30) * (radius / 30);
      const body = {
        id: `B${bodyNumber + 1}`,
        name: `${entry.code}-${systemIndex + 1}${LETTERS[bodyIndex % LETTERS.length]}`,
        x: system.x,
        y: system.y,
        radius,
        kind,
        ore,
        value,
        // A world's pull, and the same number a pilot reads as its mass in Jupiters.
        mu: BALANCE.GRAV_WORLD * bodyMass,
        mass: Math.round(bodyMass * 10) / 10,
        surveyed: false,
        mined: false,
        hostile: kind === 'hostile',
        ringed: kind === 'gas' ? rand() < 0.55 : false,
      };
      bodyNumber += 1;
      placeBodyOnOrbit(system, bodyIndex, counts[systemIndex], body, rand);
      system.bodies.push(body);
      sector.bodies.push(body);
    }
    systems.push(system);
  }

  sector.home = makeHomeStation();
  separateBodies(sector);
  placeFirstContact(sector);
  // placeFirstContact may move a body; ensure it still clears neighbors
  separateBodies(sector);
  placeGuideMoon(sector);
  sector.contract = assignContract(sector);
  // Bake the finished layout's gravity once: every flight estimate and the ship itself reads it.
  buildGravityField(sector);
  return sector;
}

function orbitPosition(system, orbit) {
  const a = orbit.a;
  const b = orbit.b;
  const rot = orbit.rotation || 0;
  const phase = orbit.phase || 0;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const cp = Math.cos(phase);
  const sp = Math.sin(phase);
  return {
    x: system.x + cosR * a * cp - sinR * b * sp,
    y: system.y + sinR * a * cp + cosR * b * sp,
  };
}

function separateBodies(sector) {
  for (const system of sector.systems) {
    for (let iter = 0; iter < 6; iter += 1) {
      let moved = false;
      for (let i = 0; i < system.bodies.length; i += 1) {
        for (let j = i + 1; j < system.bodies.length; j += 1) {
          const a = system.bodies[i];
          const b = system.bodies[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          const minDist = (a.radius || 20) + (b.radius || 20) + 22;
          if (dist >= minDist) continue;
          const orbit = system.orbits.find((o) => o.bodyId === b.id);
          if (!orbit) continue;
          let fixed = false;
          for (let step = 1; step <= 24; step += 1) {
            const delta = 0.26 * step;
            for (const sign of [1, -1]) {
              const phase = (orbit.phase || 0) + delta * sign;
              const pos = orbitPosition(system, { ...orbit, phase });
              let ok = true;
              // check against all other bodies in system
              for (let k = 0; k < system.bodies.length; k += 1) {
                if (k === j) continue;
                const o = system.bodies[k];
                const d = Math.hypot(pos.x - o.x, pos.y - o.y);
                const need = (b.radius || 20) + (o.radius || 20) + 22;
                if (d < need) { ok = false; break; }
              }
              // also keep in sector bounds a bit
              if (pos.x < b.radius + 8 || pos.x > sector.width - b.radius - 8 || pos.y < b.radius + 8 || pos.y > sector.height - b.radius - 8) ok = false;
              if (ok) {
                orbit.phase = phase;
                b.x = pos.x;
                b.y = pos.y;
                fixed = true;
                moved = true;
                break;
              }
            }
            if (fixed) break;
          }
          // if couldn't fix by phase, nudge radius slightly outward as last resort
          if (!fixed) {
            orbit.a += 12;
            orbit.b += 8;
            const pos = orbitPosition(system, orbit);
            b.x = pos.x;
            b.y = pos.y;
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
  }
}

function missionState(world) {
  let state = mission.get(world);
  if (state === undefined) {
    state = {
      scanDown: false,
      mineDown: false,
      miningBody: null,
      lostSent: false,
      speedSmooth: 0,
      mineFast: 0,
      dockState: world.ship.docked && world.discoveries.length === 0 ? 'home-empty' : 'away',
    };
    mission.set(world, state);
  }
  return state;
}

function nearestSurveyedBody(world, x, y, maxDist) {
  let nearest = null;
  let nearestDistance = maxDist;
  for (const body of world.sector.bodies) {
    if (!body.surveyed) continue;
    const d = distance(x, y, body.x, body.y);
    if (d <= nearestDistance) {
      nearest = body;
      nearestDistance = d;
    }
  }
  return nearest;
}

/** The body a mine press here would pay for: surveyed, in reach, and still worth cutting. A hostile
 * world is a valid target: it pays a hazard premium and bites the hull while the hold lasts. */
function nearestMineTarget(world, x, y, maxDist) {
  let nearest = null;
  let best = maxDist;
  const guideOnly = world.guide !== undefined && world.guide !== null && world.guide.active;
  for (const body of world.sector.bodies) {
    if (!body.surveyed || body.mined || body.kind === 'station') continue;
    if (!body.hostile && Number(body.ore) <= 0) continue;
    // During the guided opening the only cut on offer is the practice moon.
    if (guideOnly && !body.guideMoon) continue;
    const d = distance(x, y, body.x, body.y);
    if (d <= best) {
      best = d;
      nearest = body;
    }
  }
  return nearest;
}

function insideStorm(sector, x, y) {
  for (const storm of sector.storms) {
    if (distance(x, y, storm.x, storm.y) <= storm.radius) return true;
  }
  return false;
}

/** Distance from a point to the nearest front's edge; negative inside a front. */
function nearestStormGap(sector, x, y) {
  let best = Infinity;
  for (const storm of sector.storms) {
    const gap = distance(x, y, storm.x, storm.y) - storm.radius;
    if (gap < best) best = gap;
  }
  return best;
}

/**
 * Fuel the hop from a body home costs, which never changes inside a sector: the body stays put and
 * the gravity field is baked once. Cached per body, so a plan re-flies only the outbound legs.
 */
function reserveFor(body, sector, home, margin) {
  let cache = sector.reserveCache;
  if (cache === undefined) {
    cache = new Map();
    sector.reserveCache = cache;
  }
  const hit = cache.get(body.id);
  if (hit !== undefined) return hit;
  const quote = projectFuel(body.x, body.y, 0, 0,
    Math.atan2(home.y - body.y, home.x - body.x), home.x, home.y, sector);
  const value = Math.round(quote.fuel * margin * 10) / 10;
  cache.set(body.id, value);
  return value;
}

/**
 * The two legs worth flying, side by side. LEG A is the nearest working site the tank can still
 * reach and come home from. LEG B is the richer bet: a site at least LEG_FAR_GAP farther out,
 * scored by what it pays after the chance it takes, so a hostile salvage can win the far leg —
 * marked with its hull risk — while the near leg stays the safe one. An unscanned body is scored
 * on the printed signal band alone, so the far leg never spoils what a scan would reveal. Every
 * number is priced on the ship's own curve, so the station the HUD calls SHORT really is short.
 */
export function routeOptions(world) {
  const ship = world.ship;
  const home = world.sector.home;
  const margin = BALANCE.RETURN_MARGIN;
  const legs = [];
  for (const body of world.sector.bodies) {
    // Fresh signal, already-charted ore and a hostile salvage are all worth a leg; a worked-out
    // body and the station you are standing on are not.
    if (body.mined || body.kind === 'station') continue;
    if (!body.hostile && Number(body.ore) <= 0) continue;
    const out = distance(ship.x, ship.y, body.x, body.y);
    const back = distance(body.x, body.y, home.x, home.y);
    // Priced on the real flight with the sector's gravity: where the wells bend the line, the tank
    // pays for the bend.
    const burn = projectFuel(ship.x, ship.y, ship.vx, ship.vy, ship.angle, body.x, body.y, world.sector).fuel;
    const reserve = reserveFor(body, world.sector, home, margin);
    // The stake is exactly what the ledger will pay, hazard premium included.
    const stake = body.hostile
      ? Math.round((Number(body.value) || 0) * HOSTILE_YIELD)
      : Math.round(Number(body.value) || 0);
    const risk = body.hostile ? HOSTILE_HIT * Math.round(MINE_TIME / HOSTILE_HIT_EVERY) : 0;
    legs.push({
      key: '',
      body,
      dist: Math.round(out),
      burn,
      reserve,
      stake,
      risk,
      estLow: SIGNAL_MIN_STAKE,
      estHigh: SIGNAL_MAX_STAKE,
      surveyed: body.surveyed,
      short: burn + reserve > ship.fuel,
    });
  }
  if (legs.length === 0) return [];

  // What a leg is worth per unit of fuel. A body nobody has scanned is a signal, not a survey: it
  // is scored on the posted band and no hull risk, so following the far leg can never reveal the
  // stake or the guns a scan would show. Once surveyed, it is priced on what the panel prints.
  const worth = (leg) => {
    if (!leg.surveyed) return SIGNAL_MID_STAKE / Math.max(1, leg.burn + leg.reserve);
    return (leg.stake + (leg.body.contract ? CONTRACT_BONUS : 0) - leg.risk * 4)
      / Math.max(1, leg.burn + leg.reserve);
  };

  // The near leg is the closest affordable site that is not a hazard, so the auto-plan never walks
  // a new pilot into gunfire; a hostile world has to be chosen deliberately as the far leg.
  const calm = legs.filter((leg) => !leg.body.hostile).sort((a, b) => a.dist - b.dist);
  const affordableCalm = calm.filter((leg) => !leg.short);
  const affordable = legs.filter((leg) => !leg.short).sort((a, b) => a.dist - b.dist);
  let near = affordableCalm.length > 0
    ? affordableCalm[0]
    : (affordable.length > 0 ? affordable[0] : (calm.length > 0 ? calm[0] : legs[0]));

  let far = null;
  let best = -Infinity;
  for (const leg of legs) {
    if (leg === near) continue;
    if (leg.dist < near.dist + LEG_FAR_GAP) continue;
    const score = worth(leg);
    if (score > best) {
      best = score;
      far = leg;
    }
  }
  if (far === null) {
    for (const leg of legs) {
      if (leg === near) continue;
      const score = worth(leg);
      if (score > best) {
        best = score;
        far = leg;
      }
    }
  }
  if (far === null) far = near;
  near.key = 'A';
  far.key = 'B';

  // A leg the pilot picked with TAB keeps its body: a 0.15 s re-plan may rewrite its numbers but
  // never swaps the target out from under the choice. The lock clears itself once the site is
  // worked out or offers no leg any more.
  const lock = world.lockedLeg;
  if (lock !== null && lock !== undefined) {
    const held = legs.find((leg) => leg.body.id === lock.bodyId);
    if (held === undefined) {
      world.lockedLeg = null;
    } else {
      if (held !== near && held !== far) {
        if (lock.key === 'B') far = held;
        else near = held;
      } else if ((lock.key === 'B' && held === near) || (lock.key === 'A' && held === far)) {
        const other = held === near ? far : near;
        if (lock.key === 'B') {
          near = other;
          far = held;
        } else {
          far = other;
          near = held;
        }
      }
      near.key = 'A';
      far.key = 'B';
    }
  }
  return [near, far];
}


/** How often the sector plan is re-flown: a leg estimate does not change inside a frame. */
const NAV_INTERVAL = 0.15;

/**
 * The plan for this instant: both legs, the return quote and the flown return path. It is computed
 * at most once every NAV_INTERVAL seconds, and the HUD, the map pins and the return curve all read
 * this one object, so a frame never flies ninety projections and no two panels can disagree.
 */
export function navFor(world) {
  const ship = world.ship;
  const home = world.sector.home;
  const nav = world.nav;
  if (nav !== undefined && nav !== null
    && nav.sector === world.sector
    && world.t - nav.t >= 0
    && world.t - nav.t < NAV_INTERVAL) {
    return nav;
  }
  const trip = projectTrip(ship.x, ship.y, ship.vx, ship.vy, ship.angle, home.x, home.y, world.sector);
  const margin = BALANCE.RETURN_MARGIN;
  const next = {
    t: world.t,
    sector: world.sector,
    legs: routeOptions(world),
    return: { fuel: Math.round(trip.fuel * margin * 10) / 10, reached: trip.reached },
    trip,
  };
  world.nav = next;
  return next;
}

/** The leg the pilot has selected; null when the sector has nothing left to survey. */
export function selectedLeg(world) {
  const legs = navFor(world).legs;
  if (legs.length === 0) return null;
  const wanted = world.route === 'B' ? 'B' : 'A';
  const chosen = legs.find((leg) => leg.key === wanted);
  return chosen === undefined ? legs[0] : chosen;
}

/** Hold one leg as the plan; the renderer draws its line and the HUD marks it NAV. */
export function setRoute(world, key) {
  world.route = key === 'B' ? 'B' : 'A';
  // Remember the body, not the letter: the plan may offer different bodies a moment later.
  const leg = navFor(world).legs.find((option) => option.key === world.route);
  if (leg !== undefined) world.lockedLeg = { key: world.route, bodyId: leg.body.id };
  return world.route;
}

/** Swap between the two offered legs, which is what TAB does in play. */
export function cycleRoute(world) {
  return setRoute(world, world.route === 'B' ? 'A' : 'B');
}

export function createWorld(rand, hangar = null) {
  const sector = buildSector(rand);
  const home = sector.home;
  // Fittings bought in the hangar between runs: a bigger tank starts full, a better patch bill
  // lowers the gate's repair price, a wider ring scans further and a faster hold cuts at speed.
  // None of them adds or removes a point from any score.
  const modules = hangar !== null && hangar !== undefined && hangar.modules ? hangar.modules : {};
  const fuelMax = FUEL_MAX + (modules.fuelTank === true ? HANGAR_TANK_BONUS : 0);
  const repairCost = HULL_REPAIR_COST * (modules.repair === true ? HANGAR_REPAIR_FACTOR : 1);
  const scanRadius = SCAN_RADIUS * (modules.scanRadius === true ? 1 + HANGAR_SCAN_BONUS : 1);
  const mineSpeed = MINE_SPEED * (modules.mineSpeed === true ? 1 + HANGAR_MINE_BONUS : 1);
  const ship = {
    x: home.x,
    y: home.y,
    vx: 0,
    vy: 0,
    angle: 0,
    fuel: fuelMax,
    fuelMax,
    hull: HULL_MAX,
    hullMax: HULL_MAX,
    thrusting: false,
    mining: 0,
    docked: true,
    credit: START_CREDIT,
    distance: 0,
    fuelBurned: 0,
    // One free emergency tank a run: refuel spends it at the gate only.
    emergencyLeft: 1,
    // What a gate patch costs this ship, how far its ring reaches, how fast it may hold, and the
    // fittings it carries. None of these can move a settled score.
    repairCost,
    scanRadius,
    mineSpeed,
    upgrades: {
      fuelTank: fuelMax > FUEL_MAX,
      repair: repairCost < HULL_REPAIR_COST,
      scanRadius: scanRadius > SCAN_RADIUS,
      mineSpeed: mineSpeed > MINE_SPEED,
    },
  };

  let scanned = 0;
  for (const body of sector.bodies) if (body.surveyed) scanned += 1;

  const world = {
    t: 0,
    seed: 7,
    sector,
    ship,
    discoveries: [],
    pulses: [],
    message: '',
    messageTtl: 0,
    route: 'A',
    lockedLeg: null,
    dockReady: false,
    // The guided opening: one verb at a time with a beacon on the current target. While it runs
    // there is no clock penalty, no front damage and no drifting off lost; it ends when the first
    // cut comes home, and free flight takes over.
    guide: { active: true, step: 'undock', moonId: 'GUIDE-MOON', t: 0 },
    tutTime: 0,
    track: [],
    stats: { scanned, bodies: sector.bodies.length, systems: sector.systems.length },
  };
  missionState(world);
  moveStorms(world);
  return world;
}

export function stepWorld(world, dt, input = {}, events = []) {
  const ship = world.ship;
  const sector = world.sector;
  const state = missionState(world);
  const scanDown = Boolean(input.scan || input.scanPressed);
  const mineDown = Boolean(input.mine || input.minePressed);
  // A CUT SPEED fitting raises the speed a cut tolerates; the base rule is the fallback.
  const mineSpeed = Number(ship.mineSpeed) || MINE_SPEED;

  world.t += dt;
  if (world.guide !== undefined && world.guide !== null && world.guide.active) {
    world.tutTime = (Number(world.tutTime) || 0) + dt;
  }
  moveStorms(world);
  ship.angle += (input.turn || 0) * TURN * dt;

  if (scanDown && !state.scanDown) fireScan(world, events);
  state.scanDown = scanDown;

  thrustDrift(ship, input, dt, sector);

  // The guided opening is a safe room: fronts pass over the trainee without biting.
  if (world.guide === undefined || world.guide === null || !world.guide.active) {
    applyStormDamage(world, dt, events);
  }
  // F has the tick: it fills the tank, or patches the hull once the pump will not take the money.
  // R patches the hull alone, so the two can never bill in the same tick.
  if (input.refuel) refuel(world, dt, events);
  else if (input.repair) repairHull(world, dt, events);

  for (let index = world.pulses.length - 1; index >= 0; index -= 1) {
    const pulse = world.pulses[index];
    pulse.age += dt;
    pulse.r = Math.min(pulse.max, pulse.r + (pulse.max / SCAN_TIME) * dt);
    if (pulse.r > 0) revealBodies(world, pulse);
    if (pulse.r >= pulse.max || pulse.age >= SCAN_TIME) world.pulses.splice(index, 1);
  }

  const speed = Math.hypot(ship.vx, ship.vy);
  // The hold reads speed through a short window, and a well may nudge a parked ship past the limit
  // for a heartbeat: that nudge is forgiveable for MINE_SPEED_GRACE seconds while the cut runs.
  state.speedSmooth = (Number(state.speedSmooth) || 0) * 0.82 + speed * 0.18;
  const holdSpeed = state.speedSmooth;
  ship.holdSpeed = holdSpeed;
  if (ship.mining > 0) {
    const body = state.miningBody;
    const inRange = body !== null
      && distance(ship.x, ship.y, body.x, body.y) <= MINE_RANGE;
    state.mineFast = holdSpeed > mineSpeed ? (Number(state.mineFast) || 0) + dt : 0;
    const holding = inRange && state.mineFast <= MINE_SPEED_GRACE;
    if (!holding) {
      ship.mining = 0;
      state.miningBody = null;
      state.hostileClock = 0;
      state.mineFast = 0;
      setMessage(world, 'MINING ABORTED · HOLD STATION', 2.6);
      events.push('mine_abort');
    } else {
      ship.mining -= dt;
      // A hostile world fires while you cut: every half second of the hold costs hull.
      if (body !== null && body.hostile) {
        state.hostileClock = (Number(state.hostileClock) || 0) + dt;
        while (state.hostileClock >= HOSTILE_HIT_EVERY) {
          state.hostileClock -= HOSTILE_HIT_EVERY;
          if (ship.hull > 0) {
            damageHull(ship, HOSTILE_HIT, events);
            setMessage(world, `HOSTILE FIRE · HULL -${HOSTILE_HIT}`, 1.1);
          }
        }
      }
      if (ship.mining <= 0) {
        ship.mining = 0;
        state.miningBody = null;
        state.hostileClock = 0;
        state.mineFast = 0;
        mineBody(world, body, events);
      }
    }
  } else if (mineDown && !state.mineDown && ship.fuel >= MINE_COST) {
    const body = nearestMineTarget(world, ship.x, ship.y, MINE_RANGE);
    if (body !== null && holdSpeed <= mineSpeed) {
      ship.mining = MINE_TIME;
      state.miningBody = body;
      state.hostileClock = 0;
      if (body.hostile) {
        const risk = HOSTILE_HIT * Math.round(MINE_TIME / HOSTILE_HIT_EVERY);
        setMessage(world, `HOSTILE WORLD · ${risk} HULL RISK`, 2.4);
      }
    } else if (body !== null) {
      setMessage(world, 'TOO FAST TO CUT · SLOW DOWN', 2.2);
    } else if (holdSpeed <= mineSpeed) {
      setMessage(world, 'NOTHING TO CUT IN RANGE', 2.2);
    }
  }
  state.mineDown = mineDown;
  tickGuide(world, dt);

  const homeDistance = distance(ship.x, ship.y, sector.home.x, sector.home.y);
  const docked = homeDistance <= DOCK_RANGE;
  ship.docked = docked;
  world.dockReady = docked && world.discoveries.length > 0;
  if (docked) {
    if (world.discoveries.length > 0) {
      if (state.dockState !== 'dock') {
        events.push('dock');
        state.dockState = 'dock';
        setMessage(world, 'DOCKED · ENTER SETTLE · F FUEL · R PATCH · W CONTINUE', 6);
      }
    } else if (state.dockState !== 'home-empty') {
      events.push('dock_empty');
      state.dockState = 'home-empty';
    }
  } else {
    state.dockState = 'away';
  }

  // An empty tank is not the end by itself: the ship still coasts. It is lost only once it has
  // stopped somewhere no star, station or gate can reach.
  if (ship.fuel <= 0 && !ship.docked && speed <= LOST_SPEED && !nearFuelSource(world) && !state.lostSent
    && !(world.guide !== undefined && world.guide !== null && world.guide.active)) {
    events.push('lost');
    state.lostSent = true;
  }

  let scanned = 0;
  for (const body of sector.bodies) if (body.surveyed) scanned += 1;
  world.stats.scanned = scanned;
  world.stats.bodies = sector.bodies.length;
  world.stats.systems = sector.systems.length;
  state.trackClock = (Number(state.trackClock) || 0) + dt;
  if (state.trackClock >= TRACK_INTERVAL) {
    state.trackClock = 0;
    world.track.push({ x: ship.x, y: ship.y });
    if (world.track.length > TRACK_MAX) world.track.shift();
  }

  // One plan per instant, computed after the ship has moved: the panels and the renderer read it.
  const nav = navFor(world);

  // Mission chatter owns the line for a few seconds; the ambient warning speaks only when it is free.
  world.messageTtl = Math.max(0, (Number(world.messageTtl) || 0) - dt);
  if (world.messageTtl <= 0) {
    const needed = nav.return.fuel;
    // The guided opening is a safe room (fronts cannot bite there), so the front
    // warnings stay silent until free flight: alarming the trainee over no real
    // danger would teach them to ignore the banner when it starts to matter.
    const guideActive = world.guide !== undefined && world.guide !== null && world.guide.active;
    if (needed > ship.fuel) {
      world.message = `LOW RETURN MARGIN · DEFICIT ${(needed - ship.fuel).toFixed(1)}`;
    } else if (!guideActive && insideStorm(sector, ship.x, ship.y)) {
      world.message = 'ION FRONT · HULL -6/s';
    } else if (!guideActive && nearestStormGap(sector, ship.x, ship.y) <= 620) {
      world.message = 'ION FRONT NEARBY · HULL RISK';
    } else if (ship.fuel <= 0) {
      world.message = 'OUT OF FUEL · COASTING';
    } else if (ship.docked) {
      world.message = 'DOCKED';
    } else {
      world.message = '';
    }
  }
}



/**
 * The guided opening's script: one verb at a time, each step cleared by doing the thing. While it
 * runs, stepWorld charges no clock, fronts cannot bite and the ship cannot be lost; the renderer
 * draws the beacon and the panel from guideTarget below.
 */
const GUIDE_COPY = {
  undock: {
    title: 'STEP 1 / 4 · UNDOCK',
    text: 'THRUST WITH W TO CLEAR KEPLER GATE. A / D TURNS THE NOSE.',
  },
  approach: {
    title: 'STEP 2 / 4 · APPROACH',
    text: 'FOLLOW THE BEACON TO THE PRACTICE MOON.',
  },
  mine: {
    title: 'STEP 3 / 4 · CUT',
    text: `CLOSE ON THE MOON, HOLD BELOW ${MINE_SPEED} u/s AND PRESS E TO CUT THE SEAM.`,
  },
  return: {
    title: 'STEP 4 / 4 · RETURN',
    text: 'FOLLOW THE BEACON BACK TO KEPLER GATE. INSIDE 70 u, PRESS ENTER TO SETTLE — THAT ENDS THE GUIDE. F FUELS, R PATCHES.',
  },
};

function tickGuide(world, dt) {
  const guide = world.guide;
  if (guide === undefined || guide === null || !guide.active) return;
  // Screenshot staging flies its own script; the guide steps aside silently there.
  if (world.shot) {
    guide.active = false;
    guide.step = 'done';
    return;
  }
  guide.t += dt;
  const ship = world.ship;
  const home = world.sector.home;
  const moon = world.sector.bodies.find((body) => body.id === guide.moonId) || null;
  if (guide.step === 'undock') {
    if (distance(ship.x, ship.y, home.x, home.y) > 130) guide.step = 'approach';
  } else if (guide.step === 'approach') {
    if (moon !== null
      && distance(ship.x, ship.y, moon.x, moon.y) <= BALANCE.MINE_RANGE) {
      guide.step = 'mine';
    }
  } else if (guide.step === 'mine') {
    if (world.discoveries.length > 0) guide.step = 'return';
  }
  // 'return' is the one step that does not clear itself: STEP 4 names ENTER as the finish, so the
  // gate ring only puts the pilot in settle range. The clock and the fronts stay quiet until the run
  // is banked, and completeGuide() below is called at that settle.
}

/**
 * The settle ends the guided opening. main.js calls this at the instant ENTER banks the run, so the
 * copy's promise ("PRESS ENTER TO SETTLE") and the rule agree, and the completion line is written
 * before the debrief takes the screen: no docking message can overwrite it.
 */
export function completeGuide(world) {
  const guide = world.guide;
  if (guide === undefined || guide === null || !guide.active) return false;
  guide.active = false;
  guide.step = 'done';
  world.guideDone = true;
  setMessage(world, 'GUIDE COMPLETE · FREE FLIGHT — CLOCK AND FRONTS LIVE', 5);
  return true;
}

/** Where the guide is pointing right now, with the words for the panel; null once free flight begins. */
export function guideTarget(world) {
  const guide = world.guide;
  if (guide === undefined || guide === null || !guide.active) return null;
  const ship = world.ship;
  const home = world.sector.home;
  let target = home;
  if (guide.step === 'approach' || guide.step === 'mine') {
    target = world.sector.bodies.find((body) => body.id === guide.moonId) || home;
  }
  const copy = GUIDE_COPY[guide.step] || GUIDE_COPY.undock;
  return {
    x: target.x,
    y: target.y,
    name: target.name,
    step: guide.step,
    title: copy.title,
    text: copy.text,
    dist: Math.round(distance(ship.x, ship.y, target.x, target.y)),
  };
}

/** Put a mission line on the HUD for `ttl` seconds; stepWorld writes its own line only after it lapses. */
export function setMessage(world, text, ttl = 3) {
  world.message = text;
  world.messageTtl = Math.max(0.1, Number(ttl) || 3);
}

/** The debrief arithmetic in one place: credits cut, survey fees, time lost, and the total. */
export function scoreBreakdown(world) {
  const ship = world.ship || {};
  const discoveries = Array.isArray(world.discoveries) ? world.discoveries.length : 0;
  const credits = Math.round(Number(ship.credit) || 0);
  const seconds = Math.max(0, (Number(world.t) || 0) - (Number(world.tutTime) || 0));
  const minutes = Math.floor(seconds / 60);
  const surveyBonus = discoveries * SURVEY_BONUS;
  // The clock is charged by the second at half a credit, so the loss is visible while it happens
  // instead of arriving in a step once a minute.
  const timePenalty = Math.round(seconds * (TIME_PENALTY_PER_MIN / 60));
  // The priority contract is settled only at the gate: the marked site is cut out in the field, but
  // the bonus is paid on docking and stays paid for the rest of the run.
  const sector = world.sector || {};
  const contract = sector.contract || null;
  const contractBody = contract !== null && Array.isArray(sector.bodies)
    ? sector.bodies.find((body) => body.id === contract.bodyId) || null
    : null;
  const contractDone = contractBody !== null && contractBody.mined === true;
  if (contractDone && ship.docked === true) world.contractSettled = true;
  const contractBonus = contractDone && world.contractSettled === true ? CONTRACT_BONUS : 0;
  return {
    credits,
    discoveries,
    minutes,
    surveyBonus,
    timePenalty,
    contract: {
      bodyId: contract === null ? '' : contract.bodyId,
      name: contractBody === null ? '' : contractBody.name,
      done: contractDone,
      settled: contractBonus > 0,
      bonus: contractBonus,
    },
    total: credits + surveyBonus + contractBonus - timePenalty,
  };
}

/** The mission's final score: what the debrief prints and what the rank is read from. */
export function finalScore(world) {
  return scoreBreakdown(world).total;
}

export function nearestBody(world, x, y, maxDist) {
  const limit = maxDist === undefined || maxDist === null ? Infinity : maxDist;
  let body = null;
  let best = limit;
  for (const candidate of world.sector.bodies) {
    const d = distance(x, y, candidate.x, candidate.y);
    if (d <= best) {
      best = d;
      body = candidate;
    }
  }
  return body === null ? null : { body, dist: best };
}

export function nearestDock(world) {
  const home = world.sector.home;
  return { x: home.x, y: home.y, name: home.name };
}

export function distanceHome(world) {
  const home = world.sector.home;
  return distance(world.ship.x, world.ship.y, home.x, home.y);
}
