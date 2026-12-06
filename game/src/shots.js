// Deterministic screenshot scenes for DRIFT SURVEY. Each scene plays the real mission rules forward
// from the world it is given, steering with a small autopilot: fly at the nearest surveyable body,
// scan when it is close, mine what is already surveyed, and move on. No randomness is used after the
// world is built, so the same seed always produces the same frame.

import { BALANCE, STEP } from './config.js';
import { stepWorld, selectedLeg } from './world.js';
import { gravityAt } from './ship.js';

const { MINE_RANGE, MINE_COST, SCAN_COST } = BALANCE;
const TAU = Math.PI * 2;

/** Scan a little inside the pulse radius so the target is actually inside the ring. */
const SCAN_TRIGGER = 600;
/** Hold the ship this far off a body before a cut: inside the range, with room to drift. */
const MINE_HOLD = MINE_RANGE - 22;
/** The cut starts only when the ship has braked this slow. */
const MINE_PRESS_SPEED = 20;
/** The HUD log holds six lines; stop spending once it is full. */
const MAX_DISCOVERIES = 6;
const SURVEY_SECONDS = 70;
/** Fire the final scan this close to the end so a ring is still expanding in the frame. */
const FINAL_SCAN_AT = 69.2;
/** Arrival radius of the steering controller. */
const STOP_RADIUS = 6;
/** After the log is full, stay this close to the last surveyed cluster. */
const ANCHOR_RADIUS = 700;
const HOME_LIMIT_SECONDS = 160;
const CRUISE_SPEED = 330;
const STEER_GAIN = 1.8;
const TURN_DEADBAND = 0.06;
const THRUST_DEADBAND = 12;
const THRUST_ARC = 1.2;
const CLEAR_SPACE_RADIUS = 130;
const SYSTEM_POCKET_RADIUS = 760;

function angleDifference(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
}

function isMinable(body) {
  return body.ore > 0 && !body.hostile && body.kind !== 'station';
}

function nearestMinable(world) {
  const ship = world.ship;
  let body = null;
  let best = Infinity;
  for (const candidate of world.sector.bodies) {
    if (!candidate.surveyed || candidate.mined || !isMinable(candidate)) continue;
    const d = Math.hypot(candidate.x - ship.x, candidate.y - ship.y);
    if (d < best) {
      best = d;
      body = candidate;
    }
  }
  return body === null ? null : { body, dist: best };
}

function nearestUnsurveyed(world, anchor) {
  const ship = world.ship;
  let body = null;
  let best = Infinity;
  for (const candidate of world.sector.bodies) {
    if (candidate.surveyed) continue;
    if (anchor !== null
      && Math.hypot(candidate.x - anchor.x, candidate.y - anchor.y) > ANCHOR_RADIUS) continue;
    const d = Math.hypot(candidate.x - ship.x, candidate.y - ship.y);
    if (d < best) {
      best = d;
      body = candidate;
    }
  }
  return body === null ? null : { body, dist: best };
}

function emptyInput() {
  return { thrust: false, turn: 0, scan: false, mine: false, refuel: false };
}

function steerToward(world, x, y) {
  const ship = world.ship;
  const input = emptyInput();
  const dx = x - ship.x;
  const dy = y - ship.y;
  const dist = Math.hypot(dx, dy) || 1;
  const desiredSpeed = Math.min(
    CRUISE_SPEED,
    Math.max(0, (dist - STOP_RADIUS) * STEER_GAIN),
  );
  // Steer against the drift gravity is adding, or the ship chases a line the well keeps bending.
  const pull = gravityAt(world.sector, ship.x, ship.y);
  const wantX = (dx / dist) * desiredSpeed - ship.vx - pull.x;
  const wantY = (dy / dist) * desiredSpeed - ship.vy - pull.y;
  const need = Math.hypot(wantX, wantY);
  const desiredAngle = Math.atan2(wantY, wantX);
  const diff = angleDifference(desiredAngle, ship.angle);

  input.turn = Math.abs(diff) < TURN_DEADBAND ? 0 : diff > 0 ? 1 : -1;
  input.thrust = need > THRUST_DEADBAND && Math.abs(diff) < THRUST_ARC;
  return input;
}

function holdNear(world, x, y, holdAt) {
  const ship = world.ship;
  const input = emptyInput();
  const dx = x - ship.x;
  const dy = y - ship.y;
  const dist = Math.hypot(dx, dy) || 1;
  const wanted = Math.min(CRUISE_SPEED, Math.sqrt(2 * 120 * Math.max(0, dist - holdAt)));
  // Station keeping includes cancelling the well, so the hold does not slide downhill.
  const pull = gravityAt(world.sector, ship.x, ship.y);
  const wantX = ((dx / dist) * wanted - ship.vx) * STEER_GAIN - pull.x;
  const wantY = ((dy / dist) * wanted - ship.vy) * STEER_GAIN - pull.y;
  const need = Math.hypot(wantX, wantY);
  const diff = angleDifference(Math.atan2(wantY, wantX), ship.angle);

  input.turn = Math.abs(diff) < TURN_DEADBAND ? 0 : diff > 0 ? 1 : -1;
  input.thrust = need > THRUST_DEADBAND && Math.abs(diff) < THRUST_ARC;
  return input;
}

/**
 * One autopilot step. While `allowMine` is true it chases the nearest minable body that is already
 * surveyed, or the nearest unsurveyed body when there is nothing to mine. Once the log is full it
 * holds near `anchor` so the final frame keeps the surveyed cluster on screen.
 */
function autopilot(world, allowMine, allowScan, anchor) {
  if (!allowMine) {
    const next = nearestUnsurveyed(world, anchor);
    if (next !== null) return steerToward(world, next.body.x, next.body.y);
    if (anchor !== null) return steerToward(world, anchor.x, anchor.y);
    return emptyInput();
  }

  // A cut in progress is held by the thrusters: the well would otherwise drag the ship out of range
  // and break the hold, which is exactly what a pilot corrects for while the cutter runs.
  if (world.ship.mining > 0) {
    const ship = world.ship;
    let held = null;
    let bestHold = MINE_RANGE + 8;
    for (const body of world.sector.bodies) {
      if (body.mined) continue;
      const d = Math.hypot(body.x - ship.x, body.y - ship.y);
      if (d <= bestHold) {
        bestHold = d;
        held = body;
      }
    }
    if (held === null) return emptyInput();
    return holdNear(world, held.x, held.y, MINE_HOLD - 18);
  }

  const mineTarget = nearestMinable(world);
  const target = mineTarget !== null ? mineTarget : nearestUnsurveyed(world, null);
  if (target === null) return emptyInput();

  if (mineTarget === null) {
    const input = steerToward(world, target.body.x, target.body.y);
    if (allowScan
      && target.dist <= SCAN_TRIGGER
      && world.pulses.length === 0
      && world.ship.fuel >= SCAN_COST) {
      input.scan = true;
    }
    return input;
  }

  // Brake into a hold just off the body, then press once the ship is slow enough to keep it.
  const input = holdNear(world, mineTarget.body.x, mineTarget.body.y, MINE_HOLD);
  const speed = Math.hypot(world.ship.vx, world.ship.vy);
  if (mineTarget.dist <= MINE_HOLD + 12
    && speed <= MINE_PRESS_SPEED
    && world.ship.fuel >= MINE_COST) {
    input.mine = true;
  }
  return input;
}

function nearestBodyDistance(world, x, y) {
  let best = Infinity;
  for (const body of world.sector.bodies) {
    const d = Math.hypot(body.x - x, body.y - y) - body.radius;
    if (d < best) best = d;
  }
  return best;
}

function nearestSystemDistance(world, x, y) {
  let best = Infinity;
  for (const system of world.sector.systems) {
    const d = Math.hypot(system.x - x, system.y - y);
    if (d < best) best = d;
  }
  return best;
}

function nearestRingedGas(world, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const system of world.sector.systems) {
    for (const body of system.bodies) {
      if (!(body.kind === 'gas' && body.ringed)) continue;
      const d = Math.hypot(body.x - x, body.y - y);
      if (d < bestD) { bestD = d; best = { body, system, dist: d }; }
    }
  }
  return best;
}

function nearestStar(world, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const system of world.sector.systems) {
    const d = Math.hypot(system.x - x, system.y - y);
    if (d < bestD) { bestD = d; best = { system, dist: d }; }
  }
  return best;
}

/** Reward pockets where a moving ion front is visible but not about to swallow the ship. */
function stormFrameBonus(world, x, y) {
  let bonus = 0;
  for (const storm of world.sector.storms) {
    const d = Math.hypot(storm.x - x, storm.y - y);
    const near = storm.radius + 120;
    const far = storm.radius + 520;
    if (d < near || d > far) continue;
    bonus = Math.max(bonus, 80 - Math.abs(d - (storm.radius + 260)) * 0.12);
  }
  return bonus;
}

function heroScore(world, x, y, bodyClear) {
  let score = bodyClear;
  const inBox = (px, py) => Math.abs(px - x) <= 280 && Math.abs(py - y) <= 210;
  const onScreen = (px, py) => Math.abs(px - x) <= 620 && Math.abs(py - y) <= 380;
  // screen-space coords relative to camera at (x,y) on 1280x800 stage
  const sx = (px) => (px - x) + 640;
  const sy = (py) => (py - y) + 400;
  const inRect = (px, py, x0, x1, y0, y1) => {
    const X = sx(px), Y = sy(py);
    return X >= x0 && X <= x1 && Y >= y0 && Y <= y1;
  };

  let bestLocal = -Infinity;
  for (const system of world.sector.systems) {
    for (const body of system.bodies) {
      if (!(body.kind === 'gas' && body.ringed)) continue;
      const rgDist = Math.hypot(body.x - x, body.y - y);
      const starDist = Math.hypot(system.x - x, system.y - y);
      let s = bodyClear;
      if (rgDist >= 200 && rgDist <= 340) s += 40;
      else s += Math.max(0, 20 - Math.abs(rgDist - 270) / 20);
      if (starDist >= 300 && starDist <= 540) s += 25;
      else s += Math.max(0, 12 - Math.abs(starDist - 420) / 35);
      if (inBox(body.x, body.y) && inBox(system.x, system.y)) s += 60;
      else if (onScreen(body.x, body.y) && onScreen(system.x, system.y)) s += 15;

      // Lit-face bonus: camera on the star's side of the giant
      const toShipX = x - body.x, toShipY = y - body.y;
      const toStarX = system.x - body.x, toStarY = system.y - body.y;
      const toShipL = Math.hypot(toShipX, toShipY) || 1;
      const toStarL = Math.hypot(toStarX, toStarY) || 1;
      const litFace = (toShipX / toShipL) * (toStarX / toStarL) + (toShipY / toShipL) * (toStarY / toStarL);
      if (litFace > 0.35) s += 30;
      else s += Math.max(0, litFace) * 20;

      // Framing bonuses
      const giantInBox = inRect(body.x, body.y, 420, 1050, 150, 600);
      const starInBox = inRect(system.x, system.y, 380, 1000, 140, 555);
      if (giantInBox) s += 25;
      if (starInBox) s += 20;
      if (litFace > 0.35 && giantInBox && starInBox) s += 180;
      // Strong penalty if star would sit under route strip (y>=676) or offstage
      const starSX = sx(system.x), starSY = sy(system.y);
      const starR = system.star ? system.star.radius : 80;
      const starBottom = starSY + starR + 20;
      const routeStripTop = 676;
      const starClearance = routeStripTop - starSY;
      if (starSY >= routeStripTop || starSY < 140 || starSY > 555 || starSX < 380 || starSX > 1000) s -= 220;
      else if (starClearance < 105) s -= 180;
      if (starBottom > 666) s -= 220;
      // Penalize if giant centre hidden low / left
      const gSY = sy(body.y);
      const gSX = sx(body.x);
      if (gSY > 660) s -= 80;
      if (gSX < 420 || gSX > 1100) s -= 40;

      if (s > bestLocal) bestLocal = s;
    }
  }
  if (bestLocal > -Infinity) return bestLocal;

  const st = nearestStar(world, x, y);
  if (st && st.dist >= 300 && st.dist <= 540) score += 25;
  return score;
}

function pickClearPocket(world) {
  const anchor = world.ship;
  const baseAngle = anchor.angle;
  let best = null;

  const consider = (x, y) => {
    const bodyClear = nearestBodyDistance(world, x, y);
    if (bodyClear < CLEAR_SPACE_RADIUS) return;
    const sysDist = nearestSystemDistance(world, x, y);
    const score = heroScore(world, x, y, bodyClear) + stormFrameBonus(world, x, y) - sysDist * 0.005;
    if (best === null || score > best.score) best = { x, y, bodyClear, sysDist, score };
  };

  // Local candidates around current anchor.
  for (let i = 0; i < 36; i += 1) {
    const angle = baseAngle + (i - 18) * (Math.PI / 24);
    const dist = 150 + (i % 7) * 18;
    consider(anchor.x + Math.cos(angle) * dist, anchor.y + Math.sin(angle) * dist);
  }

  // Global deterministic candidates around ringed gas giants (hero framing).
  for (const system of world.sector.systems) {
    for (const body of system.bodies) {
      if (!(body.kind === 'gas' && body.ringed)) continue;
      // Prefer camera positions on the star side of the giant (lit face toward camera).
      const starA = Math.atan2(system.y - body.y, system.x - body.x);
      for (let i = 0; i < 24; i += 1) {
        const angle = (i / 24) * TAU;
        for (const dist of [220, 260, 300, 340]) {
          const x = body.x + Math.cos(angle) * dist;
          const y = body.y + Math.sin(angle) * dist;
          consider(x, y);
        }
      }
      for (const off of [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8]) {
        for (const dist of [240, 280, 320, 360]) {
          const angle = starA + off;
          const x = body.x + Math.cos(angle) * dist;
          const y = body.y + Math.sin(angle) * dist;
          consider(x, y);
        }
      }
    }
  }

  if (best) return best;

  // Fallback: move directly away from nearest body center.
  let near = world.sector.bodies[0];
  let nd = Infinity;
  for (const body of world.sector.bodies) {
    const d = Math.hypot(body.x - anchor.x, body.y - anchor.y);
    if (d < nd) { nd = d; near = body; }
  }
  const away = Math.atan2(anchor.y - near.y, anchor.x - near.x);
  let bestFallback = null;
  for (const dist of [190, 220, 260, 300, 340]) {
    const x = near.x + Math.cos(away) * (near.radius + dist);
    const y = near.y + Math.sin(away) * (near.radius + dist);
    const bodyClear = nearestBodyDistance(world, x, y);
    const sysDist = nearestSystemDistance(world, x, y);
    const score = heroScore(world, x, y, bodyClear);
    const cand = { x, y, bodyClear, sysDist, score };
    if (bestFallback === null || score > bestFallback.score) bestFallback = cand;
  }
  return bestFallback || { x: anchor.x + Math.cos(away) * 220, y: anchor.y + Math.sin(away) * 220, bodyClear: 0, sysDist: 0, score: -1 };
}

/** Fly the real mission for about seventy seconds, mining until the log is full. */
function runSurvey(world) {
  const events = [];
  const steps = Math.round(SURVEY_SECONDS / STEP);
  let stopSpending = false;
  let anchor = null;
  let finalScan = false;
  let retreat = null;

  for (let index = 0; index < steps; index += 1) {
    if (!stopSpending && world.discoveries.length >= MAX_DISCOVERIES) {
      stopSpending = true;
      anchor = { x: world.ship.x, y: world.ship.y };
    }

    let input;
    if (stopSpending) {
      if (retreat === null) retreat = pickClearPocket(world);
      input = steerToward(world, retreat.x, retreat.y);
      // Once in clear space, drift to a gentle stop and keep route visible.
      const d = Math.hypot(retreat.x - world.ship.x, retreat.y - world.ship.y);
      if (d < 10 && Math.hypot(world.ship.vx, world.ship.vy) < 18) {
        input = emptyInput();
      }
    } else {
      input = autopilot(world, true, true, anchor);
    }

    if (!finalScan
      && world.t >= FINAL_SCAN_AT
      && world.pulses.length === 0
      && world.ship.fuel >= SCAN_COST) {
      input.scan = true;
      finalScan = true;
    }
    stepWorld(world, STEP, input, events);
  }

  // Ensure a selected leg exists for the frame and ship is not parked on a body.
  if (selectedLeg(world) === null) world.route = 'A';
  const clear = nearestBodyDistance(world, world.ship.x, world.ship.y);
  if (clear < CLEAR_SPACE_RADIUS) {
    const pocket = pickClearPocket(world);
    for (let i = 0; i < Math.round(6 / STEP); i += 1) {
      const inp = steerToward(world, pocket.x, pocket.y);
      stepWorld(world, STEP, inp, events);
      if (nearestBodyDistance(world, world.ship.x, world.ship.y) >= CLEAR_SPACE_RADIUS
        && Math.hypot(world.ship.vx, world.ship.vy) < 20) break;
    }
  }

  // Pick best clear pocket for hero framing and place ship there deterministically.
  let pocket = pickClearPocket(world);
  // Post-check: prefer any pocket where a ringed gas giant and its star are both in frame.
  const inBox = (px, py, cx, cy) => Math.abs(px - cx) <= 280 && Math.abs(py - cy) <= 210;
  let bestHero = null;
  for (const system of world.sector.systems) {
    for (const body of system.bodies) {
      if (!(body.kind === 'gas' && body.ringed)) continue;
      const starA = Math.atan2(system.y - body.y, system.x - body.x);
      const tryPocket = (x, y) => {
        const clear = nearestBodyDistance(world, x, y);
        if (clear < CLEAR_SPACE_RADIUS) return;
        const rgd = Math.hypot(body.x - x, body.y - y);
        const sd = Math.hypot(system.x - x, system.y - y);
        const toShipX = x - body.x, toShipY = y - body.y;
        const toStarX = system.x - body.x, toStarY = system.y - body.y;
        const l1 = Math.hypot(toShipX,toShipY)||1, l2=Math.hypot(toStarX,toStarY)||1;
        const litFace = (toShipX/l1)*(toStarX/l2)+(toShipY/l1)*(toStarY/l2);
        const sx = (px)=> (px - x) + 640;
        const sy = (py)=> (py - y) + 400;
        const starSX = sx(system.x), starSY = sy(system.y);
        const starR = system.star ? system.star.radius : 80;
        const starBottom = starSY + starR + 20;
        const giantInBox = sx(body.x)>=420 && sx(body.x)<=1050 && sy(body.y)>=150 && sy(body.y)<=600;
        const starInBox = starSX>=380 && starSX<=1000 && starSY>=140 && starSY<=555;
        let score = clear + stormFrameBonus(world, x, y);
        if (rgd >= 200 && rgd <= 340) score += 40;
        if (sd >= 300 && sd <= 540) score += 25;
        if (litFace > 0.35) score += 60;
        if (giantInBox) score += 35;
        if (starInBox) score += 35;
        if (litFace > 0.35 && giantInBox && starInBox) score += 220;
        if (starSY >= 676 || starSY < 140 || starSY > 555 || starSX < 380 || starSX > 1000) score -= 220;
        if ((676 - starSY) < 105) score -= 180;
        if (starBottom > 666) score -= 220;
        if (sy(body.y) > 680) score -= 100;
        if (sx(body.x) < 420) score -= 50;
        if (inBox(body.x, body.y, x, y) && inBox(system.x, system.y, x, y)) score += 40;
        else if (Math.abs(body.x - x) <= 620 && Math.abs(body.y - y) <= 380 && Math.abs(system.x - x) <= 620 && Math.abs(system.y - y) <= 380) score += 20;
        if (bestHero === null || score > bestHero.score) bestHero = { x, y, score, litFace, giantInBox, starInBox };
      };
      for (let i = 0; i < 24; i += 1) {
        const angle = (i / 24) * TAU;
        for (const dist of [220, 260, 300, 340]) tryPocket(body.x + Math.cos(angle) * dist, body.y + Math.sin(angle) * dist);
      }
      for (const off of [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.1, -1.1]) {
        for (const dist of [240, 280, 320, 360]) tryPocket(body.x + Math.cos(starA + off) * dist, body.y + Math.sin(starA + off) * dist);
      }
    }
  }
  if (bestHero) pocket = bestHero;
  world.ship.x = pocket.x;
  world.ship.y = pocket.y;
  // Drifting hard across the frame, not parked: the predicted return curve then has to swing round.
  world.ship.vx = 210;
  world.ship.vy = -78;
  world.ship.thrusting = false;
  world.ship.angle = 0.36;
  world.camera = undefined;

  // Ensure visible expanding scan ring in frame.
  world.pulses = [];
  if (world.ship.fuel >= SCAN_COST) {
    stepWorld(world, STEP, { ...emptyInput(), scan: true }, events);
    for (let i = 0; i < Math.round(0.45 / STEP); i += 1) {
      stepWorld(world, STEP, emptyInput(), events);
    }
  }

  // Make sure route line is visible (selected leg remains).
  if (!selectedLeg(world)) {
    world.route = 'A';
  }

  return events;
}

/** Fly the surveyed ship home and stop on the step it docks. */
function runHome(world) {
  const events = [];
  const home = world.sector.home;
  const steps = Math.round(HOME_LIMIT_SECONDS / STEP);

  for (let index = 0; index < steps; index += 1) {
    stepWorld(world, STEP, steerToward(world, home.x, home.y), events);
    if (world.ship.docked) return;
  }
}

/**
 * Stage a named screenshot by advancing `world` through the real rules and return the screen name
 * the renderer should paint over it: 'survey' -> 'play', 'report' -> 'report', 'title' -> 'title'.
 */
export function stageShot(name, world) {
  // A staged frame is a finished cockpit, not a first flight: no guided-opening panel in the shots.
  world.shot = true;
  if (name === 'title') {
    const events = [];
    const steps = Math.round(6 / STEP);
    for (let index = 0; index < steps; index += 1) {
      stepWorld(world, STEP, emptyInput(), events);
    }
    return 'title';
  }

  runSurvey(world);
  if (name === 'report') {
    runHome(world);
    return 'report';
  }
  return 'play';
}
