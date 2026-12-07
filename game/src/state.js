// DRIFT SURVEY — runtime state tree and the one persisted meta record.
// state.js is the single source of truth for shape: every other module reads these fields and
// mutates only the ones CONTRACTS.md assigns to it. It depends on config.js only, so it can be
// imported by every worktree before any gameplay module exists.

import { CFG } from './config.js';

/** Screen names the state machine can be in (main.js owns the transitions). */
export const SCREENS = Object.freeze({
  title: 'title',
  guide: 'guide',
  play: 'play',
  paused: 'paused',
  tow: 'tow',
  debrief: 'debrief',
  hangar: 'hangar',
});

/** The persisted meta record: hangar credit, fittings and lifetime counters. */
export function createMeta() {
  return {
    credits: 0,
    runs: 0,
    best: 0,
    guideSeen: false,
    modules: { heatShield: 0, gravAnchor: 0, cargoClamp: 0, slingTuner: 0 },
  };
}

/** Merge a stored record over the defaults so an older or damaged save still loads. */
function normalizeMeta(raw) {
  const meta = createMeta();
  if (!raw || typeof raw !== 'object') return meta;
  const num = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  meta.credits = num(raw.credits);
  meta.runs = num(raw.runs);
  meta.best = num(raw.best);
  meta.guideSeen = raw.guideSeen === true;
  if (raw.modules && typeof raw.modules === 'object') {
    for (const id of Object.keys(meta.modules)) meta.modules[id] = num(raw.modules[id]);
  }
  return meta;
}

/** Read the persisted meta; a blocked or broken store yields a fresh record, never a throw. */
export function loadMeta() {
  try {
    const raw = window.localStorage.getItem(CFG.STORE_KEY);
    return normalizeMeta(raw ? JSON.parse(raw) : null);
  } catch {
    return createMeta();
  }
}

/** Write the meta record; quota or privacy-mode failures are ignored (the run still plays). */
export function saveMeta(meta) {
  try {
    window.localStorage.setItem(CFG.STORE_KEY, JSON.stringify(normalizeMeta(meta)));
    return true;
  } catch {
    return false;
  }
}

/** A fresh ship for one run. Fitted modules from meta become flat flags on the ship. */
export function createShip(meta = createMeta()) {
  const modules = meta.modules ?? {};
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: 0, // radians, 0 = +x
    fuel: CFG.FUEL_MAX,
    hull: CFG.HULL_MAX,
    credit: CFG.START_CREDIT,
    cargo: { units: 0, value: 0 }, // units of ore, credits they are worth at settle
    thrusting: false,
    invuln: 0, // seconds of damage immunity left (guide opening only)
    heatShield: (modules.heatShield ?? 0) > 0,
    heatShieldUsed: false,
    gravAnchor: (modules.gravAnchor ?? 0) > 0,
    cargoClamp: (modules.cargoClamp ?? 0) > 0,
    slingTuner: (modules.slingTuner ?? 0) > 0,
    grazes: 0,
    distance: 0, // odometer in u
  };
}

/** The whole run state. main.js assigns `state.world = buildSector(seed)` after this returns. */
export function createState({ seed = 7, meta = createMeta(), shot = null } = {}) {
  return {
    screen: SCREENS.title,
    seed,
    shot,
    time: 0, // seconds since the state was created
    runTime: 0, // seconds of this expedition (drives the time penalty)
    frame: 0,
    world: null, // world.buildSector(seed) result; owned by world.js
    ship: createShip(meta),
    cam: { x: 0, y: 0, zoom: CFG.ZOOM_MAX },
    log: [], // discovery entries, newest last, capped at CFG.LOG_MAX
    popups: [], // transient HUD lines: { text, x, y, t, life, colour }
    guide: { active: false, step: 0, t: 0 },
    stats: { bodies: 0, contracts: 0, settled: false },
    settleRows: null, // economy.settle() rows from the last settlement
    settleTotal: 0,
    meta, // persisted meta record (hangar credit, fittings); mutated by economy.js
    assets: { ready: false, total: 0, loaded: 0, missing: [], manifest: null, base: 'assets/' },
    // assets mirrors assets.js createAssetState(): the loader replaces this object as files land.
    // Every render/audio path must work while assets.ready is false and when a key is missing.
  };
}
