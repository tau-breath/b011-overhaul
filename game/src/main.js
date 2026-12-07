// DRIFT SURVEY — bootstrap, input, camera, fixed 1/60 s loop and the screen machine.
// The loop reads input once per frame, advances the world in fixed steps (at most CFG.MAX_STEPS
// per frame), then draws space -> ship -> HUD -> screen. With ?shot=, the loop never starts:
// the requested scene is staged, painted twice and marked ready for the screenshot tool.

import { CFG, PALETTE } from './config.js';
import { SCREENS, createState, createShip, loadMeta, saveMeta } from './state.js';
import { createInput } from './input.js';
import { loadAssets, playBgm } from './assets.js';
import { buildSector, stepWorld, selectRoute } from './world.js';
import { stepFlight } from './flight.js';
import { fireScan, stepScan } from './scan.js';
import { stepMining } from './mining.js';
import { settle, bankHangar, buyModule } from './economy.js';
import { drawSpace } from './render/space.js';
import { drawShip } from './render/ship.js';
import { drawHUD } from './ui/hud.js';
import { drawScreen, getHoveredArea } from './ui/screens.js';
import { playEvent, setRcs, setCutWindow, setThrust, unlockAudio } from './audio.js';

const DEFAULT_SEED = 7;
let lowFuelWarned = false;
let introMusicUnlockBound = false;

function startIntroMusicOnce() {
  // Try on page load for title intro; browser may block until gesture.
  try { playBgm('bgm_hangar', 0.3); } catch (e) {}
}

function ensureIntroMusicOnUnlock() {
  // First gesture: unlockAudio() already called by caller; start bgm_hangar once through single slot.
  // playBgm() is idempotent (no restart if already playing) and owns the single bed slot.
  try { playBgm('bgm_hangar', 0.3); } catch (e) {}
}

const params = new URLSearchParams(window.location.search);
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const shot = params.get('shot');

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const meta = loadMeta();
const state = createState({
  seed: Number.isInteger(seedParam) ? seedParam : DEFAULT_SEED,
  meta,
  shot,
});
state.world = buildSector(state.seed);
// world.js reads the ship for storm hits and the gate; scan.js logs discoveries into world.log.
state.world.ship = state.ship;
state.world.log = state.log;
seedLog();

/** Each expedition moves the seed on, so a restart is a new sector. */
function nextSeed(current) {
  return (current * 1664525 + 1013904223) % 1000000007;
}

/** Start a fresh run in the same page: new sector, new ship, hangar fittings kept. */
function resetRun() {
  state.seed = nextSeed(state.seed);
  state.ship = createShip(state.meta);
  state.world = buildSector(state.seed);
  // world.js reads the ship for storm hits and the gate; scan.js logs discoveries into world.log.
  state.world.ship = state.ship;
  state.world.log = state.log;
  lowFuelWarned = false;
  state.cam = { x: state.ship.x, y: state.ship.y, zoom: CFG.ZOOM_MAX };
  state.log.length = 0;
  seedLog();
  state.popups.length = 0;
  state.guide = { active: false, step: 0, t: 0 };
  state.stats = { bodies: 0, contracts: 0, settled: false };
  state.settleRows = null;
  state.settleTotal = 0;
  state.runTime = 0;
  state.frame = 0;
}

/** Settlement fixes the score, then banks the hangar tenth beside it. */
function doSettle() {
  const result = settle(state.world, state.ship);
  state.settleRows = result.rows;
  state.settleTotal = result.total;
  state.stats.settled = true;
  bankHangar(state, result.total);
  state.meta.guideSeen = true;
  state.meta.runs += 1;
  state.meta.best = Math.max(state.meta.best ?? 0, result.total);
  saveMeta(state.meta);
  state.screen = SCREENS.debrief;
  playEvent('settle');
}

/** Camera eases toward the ship and zooms out with speed. */
function updateCamera(dt) {
  const speed = Math.hypot(state.ship.vx, state.ship.vy);
  const fast = Math.min(1, speed / CFG.ZOOM_SPEED);
  const targetZoom = CFG.ZOOM_MAX + (CFG.ZOOM_MIN - CFG.ZOOM_MAX) * fast;
  const k = Math.min(1, dt * CFG.CAM_LERP);
  state.cam.zoom += (targetZoom - state.cam.zoom) * k;
  state.cam.x += (state.ship.x - state.cam.x) * k;
  state.cam.y += (state.ship.y - state.cam.y) * k;
}

/** One fixed simulation step. Every module appends its own event names for audio and screens. */
function stepOnce(input) {
  const events = [];

  // The pulse starts at the ship, and its fuel is charged in the step it fires.
  if (input.scan) {
    if (state.ship.fuel >= CFG.SCAN_COST) {
      const scan = fireScan(state.world, { x: state.ship.x, y: state.ship.y });
      if (scan.cost > 0) {
        state.ship.fuel = Math.max(0, state.ship.fuel - scan.cost);
        events.push('scan');
      }
    } else {
      events.push('deny');
    }
  }

  state.world.events.length = 0;
  // The world sees the ship: storm hits and the gate's settle ring depend on it.
  state.world.ship = state.ship;
  state.world.dockReady =
    Math.hypot(state.ship.x - state.world.gate.x, state.ship.y - state.world.gate.y) <= CFG.SETTLE_RANGE;
  stepWorld(state.world, CFG.STEP);
  for (const name of state.world.events) events.push(name);

  const flight = stepFlight(
    state.ship,
    { thrust: input.thrust, turn: input.turn, fuel: input.fuel, repair: input.repair },
    state.world,
    CFG.STEP,
  );
  if (flight?.events) events.push(...flight.events);

  stepScan(state.world, CFG.STEP);
  if (Array.isArray(state.world.log)) state.log = state.world.log;

  const mined = stepMining(state.ship, state.world, CFG.STEP);
  if (mined?.hit) {
    events.push('mine');
    pushPopup('+' + mined.cargoGain + ' CARGO', state.ship.x, state.ship.y, PALETTE.green);
  }
  if (mined?.collision) {
    events.push('graze');
    pushPopup('GRAZE', state.ship.x, state.ship.y, PALETTE.red);
  }

  // One voice line when the tank first falls under a fifth, re-armed above 35 %.
  if (!lowFuelWarned && state.ship.fuel < CFG.FUEL_MAX * 0.2) {
    lowFuelWarned = true;
    events.push('low_fuel');
  } else if (lowFuelWarned && state.ship.fuel > CFG.FUEL_MAX * 0.35) {
    lowFuelWarned = false;
  }

  for (const name of events) playEvent(name);
  // Sound follows the same state the rules use: thrust power drops when the hold is heavy, the
  // attitude jets fire on A/D, and the cut window pings as the ship enters it.
  setThrust(state.ship.thrusting, state.ship.overloaded ? 0.7 : 1);
  setRcs(input.turn);
  setCutWindow(inCutWindow());

  stepPopups();
  updateStats();

  state.time += CFG.STEP;
  state.runTime += CFG.STEP;
  state.frame += 1;

  if (events.includes('tow')) state.screen = SCREENS.tow;
}

/** True while the ship sits inside a hotspot ring at a speed that hotspot's cut window accepts. */
function inCutWindow() {
  const ship = state.ship;
  const speed = Math.hypot(Number(ship.vx) || 0, Number(ship.vy) || 0);
  if (speed < CFG.MINE_V_MIN || speed > CFG.MINE_V_MAX) return false;
  for (const spot of state.world.hotspots || []) {
    if (!spot || spot.revealed === false) continue;
    const r = Number.isFinite(spot.r) ? spot.r : CFG.MINE_RADIUS;
    const dx = (Number(ship.x) || 0) - Number(spot.x);
    const dy = (Number(ship.y) || 0) - Number(spot.y);
    if (Math.hypot(dx, dy) > r) continue;
    const ideal = Number.isFinite(Number(spot.vStar))
      ? Number(spot.vStar)
      : (CFG.MINE_V_MIN + CFG.MINE_V_MAX) / 2;
    if (Math.abs(speed - ideal) <= CFG.MINE_WINDOW) return true;
  }
  return false;
}

/** A short HUD line above the ship; the HUD fades it out over its life. */
function pushPopup(text, x, y, colour) {
  state.popups.push({ text, x, y, t: 0, life: 1.2, colour });
  while (state.popups.length > 6) state.popups.shift();
}

/** Popups age with the fixed step; stale ones are dropped. */
function stepPopups() {
  for (let i = state.popups.length - 1; i >= 0; i -= 1) {
    const popup = state.popups[i];
    popup.t += CFG.STEP;
    if (popup.t >= (popup.life || 1.2)) state.popups.splice(i, 1);
  }
}

/** The HUD score line and the debrief read these two counters. */
function updateStats() {
  let bodies = 0;
  let contracts = 0;
  for (const body of state.world.bodies) {
    if (body && body.kind !== 'star' && (body.revealed === true || body.surveyed === true)) bodies += 1;
  }
  for (const contract of state.world.contracts) {
    if (contract && contract.done === true) contracts += 1;
  }
  state.stats.bodies = bodies;
  state.stats.contracts = contracts;
}

/** The contacts already known at run start, so the HUD and the debrief open with them. */
function seedLog() {
  state.log.length = 0;
  for (const body of state.world.bodies) {
    if (!body || body.kind === 'star' || body.revealed !== true) continue;
    const spots = state.world.hotspots.filter((spot) => spot && spot.bodyId === body.id).length;
    state.log.push({
      name: body.name ?? body.id ?? 'UNKNOWN',
      kind: body.kind ?? 'body',
      resource: body.resource ?? null,
      distance: Math.round(Math.hypot(body.x - state.ship.x, body.y - state.ship.y)),
      amount: spots,
    });
  }
  while (state.log.length > CFG.LOG_MAX) state.log.shift();
}

/** Read one-shot edges and move the screen machine; held keys are read by stepFlight. */
function handleEdges(input, ui) {
  if (input.pause) {
    if (state.screen === SCREENS.play) state.screen = SCREENS.paused;
    else if (state.screen === SCREENS.paused) state.screen = SCREENS.play;
  }

  // ENTER inside the settle ring ends the run here; that same press must not also advance the debrief.
  if (state.screen === SCREENS.play && input.settle && state.world.dockReady) {
    doSettle();
    input.reset();
    return;
  }

  // 1-4: flight picks a leg, the title/debrief/hangar buy a fitting.
  const digit = [input.routeA, input.routeB, input.routeC, input.routeD].findIndex(Boolean);
  if (digit >= 0) {
    if (state.screen === SCREENS.play) selectRoute(state.world, digit === 0 ? 'A' : digit === 1 ? 'B' : '');
    else if (state.screen === SCREENS.title || state.screen === SCREENS.debrief || state.screen === SCREENS.hangar) {
      const module = CFG.MODULES[digit];
      if (module) {
        const bought = buyModule(state, module.id);
        saveMeta(state.meta);
        playEvent(bought ? 'buy' : 'deny');
      }
    }
  }

  // Pointer click on menu hit areas triggers the same actions as keyboard.
  const click = !!input.click;
  const hovered = ui ? ui.hovered : null;
  if (click) {
    if (hovered && hovered.id === 'title_start' && state.screen === SCREENS.title) {
      input.confirm = true; // reuse confirm path below
    } else if (hovered && hovered.id === 'debrief_next' && (state.screen === SCREENS.debrief || state.screen === SCREENS.tow)) {
      input.confirm = true;
    } else if (hovered && hovered.id === 'hangar_launch' && state.screen === SCREENS.hangar) {
      input.confirm = true;
    } else if (hovered && hovered.id && hovered.id.startsWith('hangar_module_') && state.screen === SCREENS.hangar) {
      const module = CFG.MODULES[hovered.moduleIndex];
      if (module) {
        const bought = buyModule(state, module.id);
        saveMeta(state.meta);
        playEvent(bought ? 'buy' : 'deny');
      }
      return;
    } else if (hovered && hovered.leg && state.screen === SCREENS.hangar) {
      selectRoute(state.world, hovered.leg);
      playEvent('confirm');
      return;
    } else if (state.screen !== SCREENS.play) {
      // preserve legacy behavior: click anywhere on non-play screens confirms (guide/paused/tow/etc.)
      input.confirm = true;
    }
  }

  if (!input.confirm) return;
  if (state.screen === SCREENS.title) {
    if (state.meta.guideSeen) {
      state.screen = SCREENS.play;
    } else {
      state.screen = SCREENS.guide;
      state.guide = { active: true, step: 0, t: 0 };
    }
    playEvent('launch');
    input.reset();
  } else if (state.screen === SCREENS.guide) {
    state.guide.active = false;
    state.meta.guideSeen = true;
    saveMeta(state.meta);
    state.screen = SCREENS.play;
    playEvent('launch');
    input.reset();
  } else if (state.screen === SCREENS.debrief) {
    state.screen = SCREENS.hangar;
    input.reset();
  } else if (state.screen === SCREENS.hangar || state.screen === SCREENS.tow) {
    resetRun();
    state.screen = SCREENS.play;
    input.reset();
  } else if (state.screen === SCREENS.paused) {
    state.screen = SCREENS.play;
    input.reset();
  }
}

function draw(now) {
  drawSpace(ctx, state.world, state.cam, now / 1000);
  drawShip(ctx, state.ship, state.cam, now / 1000);
  const inFlight =
    state.screen === SCREENS.play || state.screen === SCREENS.guide || state.screen === SCREENS.paused;
  if (inFlight) drawHUD(ctx, state);
  drawScreen(ctx, state);
}

// ---------------------------------------------------------------- shot mode
// Deterministic scenes for the three screenshots. The world is real; only the clock and the
// ship's placement are set, so a capture is the same frame every run.
function stageShot(name) {
  state.shot = name;
  if (name === 'title') {
    state.screen = SCREENS.title;
    return;
  }
  if (name === 'hangar') {
    state.screen = SCREENS.hangar;
    state.meta.credits = 900;
    return;
  }
  if (name === 'debrief') {
    state.settleRows = [
      { label: 'SURVEYED BODIES', value: CFG.SCORE_BODY * 4 },
      { label: 'CONTRACT', value: CFG.SCORE_CONTRACT },
      { label: 'CARGO', value: 168 },
      { label: 'TIME PENALTY', value: -Math.round(state.runTime * CFG.TIME_PENALTY) },
    ];
    state.settleTotal = 642;
    state.screen = SCREENS.debrief;
    return;
  }
  // 'play' and 'cover': fly a couple of seconds of real world, then place the ship on a hotspot.
  for (let i = 0; i < 120; i += 1) {
    state.world.events.length = 0;
    stepWorld(state.world, CFG.STEP);
    state.time += CFG.STEP;
  }
  const spot = state.world.hotspots?.[0];
  if (spot) {
    state.ship.x = spot.x;
    state.ship.y = spot.y;
    state.ship.angle = 0.55;
    state.ship.vx = 228 * Math.cos(0.55);
    state.ship.vy = 228 * Math.sin(0.55);
  }
  state.ship.fuel = 74;
  state.ship.hull = 86;
  state.ship.cargo = { units: 18, value: 96 };
  state.ship.thrusting = true;
  state.cam = { x: state.ship.x, y: state.ship.y, zoom: CFG.ZOOM_MIN };
  state.log = [
    { name: 'KEPLER GATE', kind: 'gate', resource: 'fuel', distance: 0, amount: 0 },
    { name: 'VELA B', kind: 'planet', resource: 'metal', distance: 120, amount: 6 },
    { name: 'ASH BELT', kind: 'belt', resource: 'silicate', distance: 64, amount: 3 },
  ];
  state.screen = SCREENS.play;
}

function runShot(name) {
  stageShot(name);
  // Two paints: the first may build lazily caches, the second is the frame captured.
  draw(performance.now());
  draw(performance.now());
  document.getElementById('boot')?.classList.add('hidden');
  window.__shotReady = true;
}
// ------------------------------------------------------------------- game
function runGame() {
  const input = createInput(canvas);

  const unlockAndStartIntro = () => {
    try { unlockAudio(); } catch (e) {}
    ensureIntroMusicOnUnlock();
  };
  window.addEventListener('keydown', unlockAndStartIntro, { once: true });
  window.addEventListener('pointerdown', unlockAndStartIntro, { once: true });
  window.addEventListener('click', unlockAndStartIntro, { once: true });
  window.addEventListener('mousemove', unlockAndStartIntro, { once: true });

  // Try on page load for title intro; browser may block until gesture.
  try { startIntroMusicOnce(); } catch (e) {}

  let accumulator = 0;
  let last = performance.now();
  document.getElementById('boot')?.classList.add('hidden');

  function frame(now) {
    requestAnimationFrame(frame);
    const delta = Math.min((now - last) / 1000, CFG.STEP * CFG.MAX_STEPS);
    last = now;

    // Keep pointer position on state for screen hit testing (design space).
    state.mouseX = input.state.mouseX;
    state.mouseY = input.state.mouseY;

    const snapshot = {
      thrust: input.state.thrust,
      turn: input.state.turn,
      scan: input.state.scanPressed,
      fuel: input.state.refuel,
      repair: input.state.repair,
      settle: input.state.settle,
      pause: input.state.pause,
      confirm: input.state.confirm,
      routeA: input.state.routeA,
      routeB: input.state.routeB,
      routeC: input.state.routeC,
      routeD: input.state.routeD,
      click: input.state.click,
      mouseX: input.state.mouseX,
      mouseY: input.state.mouseY,
      reset: () => input.reset(),
    };

    const hovered = getHoveredArea(state);
    input.setCursor(!!hovered && (state.screen === SCREENS.title || state.screen === SCREENS.hangar || state.screen === SCREENS.debrief || state.screen === SCREENS.tow));
    handleEdges(snapshot, { hovered });

    if (state.screen === SCREENS.play || state.screen === SCREENS.guide) {
      accumulator = Math.min(accumulator + delta, CFG.STEP * CFG.MAX_STEPS);
      let steps = 0;
      while (
        accumulator >= CFG.STEP &&
        steps < CFG.MAX_STEPS &&
        (state.screen === SCREENS.play || state.screen === SCREENS.guide)
      ) {
        stepOnce(snapshot);
        accumulator -= CFG.STEP;
        steps += 1;
      }
      updateCamera(delta);
    } else {
      accumulator = 0;
    }

    draw(now);
  }

  requestAnimationFrame(frame);
}

// Media streams in behind the first frame; procedural fallbacks play until it lands.
const assetsReady = loadAssets((assets) => {
  state.assets = assets;
});

if (shot) assetsReady.then(() => runShot(shot));
else {
  // Try intro music on load (may be blocked); unlock handlers retry on first gesture.
  assetsReady.then(() => { try { startIntroMusicOnce(); } catch (e) {} });
  runGame();
}
