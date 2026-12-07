import { CFG } from './config.js';

/** Clamp a number into [lo, hi]. */
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Deterministic 0..1 hash (no Math.random). Used for module loss rolls.
 * @param {number} n
 * @returns {number}
 */
function hash01(n) {
  let x = (n >>> 0);
  x = Math.imul(x ^ (x >>> 16), 2246822519) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 3266489917) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/**
 * Count surveyed/revealed non-star bodies. Defensive against bad input.
 * @param {any} world
 * @returns {number}
 */
function countBodies(world) {
  const list = world && Array.isArray(world.bodies) ? world.bodies : [];
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const body = list[i];
    if (!body) continue;
    if (body.kind !== 'star' && (body.revealed === true || body.surveyed === true)) n++;
  }
  return n;
}

/**
 * Count completed contracts. Defensive against bad input.
 * @param {any} world
 * @returns {number}
 */
function countContracts(world) {
  const list = world && Array.isArray(world.contracts) ? world.contracts : [];
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c && c.done === true) n++;
  }
  return n;
}

/**
 * Compute the run's score. Never throws; missing fields default safely.
 * Rows sum exactly to total because every row is an integer and the
 * hull-integrity row is (hullAdj - gross), which absorbs the rounding.
 * @param {any} world
 * @param {any} ship
 * @returns {{ rows: Array<{label: string, value: number, count?: number}>, total: number }}
 */
export function settle(world, ship) {
  const bodies = countBodies(world);
  const contracts = countContracts(world);
  const cargo = Math.max(0, Math.round(Number(ship?.cargo?.value) || 0));
  const gross = CFG.START_CREDIT + bodies * CFG.SCORE_BODY + contracts * CFG.SCORE_CONTRACT + cargo;
  const hull = clamp(Number(ship?.hull) || 0, 0, CFG.HULL_MAX);
  const hullPct = hull / CFG.HULL_MAX;
  const hullAdj = Math.round(gross * hullPct);
  const runTime = Math.max(0, Number(world?.time) || 0); // world.time is this run's flight clock
  const penalty = Math.round(runTime * CFG.TIME_PENALTY);
  const total = hullAdj - penalty;

  // Every row is an integer; hullAdj carries the rounding so the sum is exact.
  const rows = [
    { label: 'CARGO', value: cargo },
    { label: 'SURVEYED BODIES', value: bodies * CFG.SCORE_BODY, count: bodies },
    { label: 'CONTRACTS', value: contracts * CFG.SCORE_CONTRACT, count: contracts },
    { label: 'STARTING CREDIT', value: CFG.START_CREDIT },
    { label: 'HULL INTEGRITY', value: hullAdj - gross }, // negative when damaged
    { label: 'TIME PENALTY', value: -penalty }, // never positive
  ];

  // Zero cargo and mark settled so a second settle cannot pay the same cargo twice.
  if (ship && ship.cargo) {
    ship.cargo.units = 0;
    ship.cargo.value = 0;
  }
  if (world) world.settled = true;

  return { rows, total };
}

/** Module ids that can be fitted in the hangar. */
const MODULE_IDS = ['heatShield', 'gravAnchor', 'cargoClamp', 'slingTuner'];

/**
 * Bank the hangar share of a settled run and wear fitted modules by one run.
 * @param {any} state
 * @param {number} total
 * @returns {number} banked credits
 */
export function bankHangar(state, total) {
  if (!state || !state.meta) return 0;
  const meta = state.meta;
  const banked = Math.floor(Math.max(0, Number(total) || 0) * CFG.HANGAR_SHARE);
  meta.credits = Math.max(0, Math.floor(Number(meta.credits) || 0) + banked);

  if (!meta.modules || typeof meta.modules !== 'object') {
    meta.modules = { heatShield: 0, gravAnchor: 0, cargoClamp: 0, slingTuner: 0 };
  }

  for (let i = 0; i < MODULE_IDS.length; i++) {
    const id = MODULE_IDS[i];
    let n = Math.max(0, Math.floor(Number(meta.modules[id]) || 0));
    if (n <= 0) {
      meta.modules[id] = 0;
      continue;
    }
    n -= 1; // one run used
    if (n <= 0) {
      // Durability ended: deterministic roll decides loss vs refurbishment.
      const roll = hash01(
        (Math.floor(Number(meta.runs) || 0) + 1) * 977 +
          id.length * 31 +
          id.charCodeAt(0) * 7 +
          id.charCodeAt(id.length - 1),
      );
      n = roll < CFG.MODULE_LOSS_CHANCE ? 0 : CFG.MODULE_DURABILITY;
    }
    meta.modules[id] = n;
  }

  return banked;
}

/**
 * Buy and fit one active module from the hangar.
 * Returns false and changes nothing on invalid/unauthorized/stacked/poor input.
 * @param {any} state
 * @param {string} id
 * @returns {boolean}
 */
export function buyModule(state, id) {
  if (!state || !state.meta) return false;
  const meta = state.meta;
  const modules = Array.isArray(CFG.MODULES) ? CFG.MODULES : [];
  let module = null;
  for (let i = 0; i < modules.length; i++) {
    if (modules[i] && modules[i].id === id) {
      module = modules[i];
      break;
    }
  }
  if (!module) return false; // not exactly one of the CFG.MODULES ids

  if (!meta.modules || typeof meta.modules !== 'object') {
    meta.modules = { heatShield: 0, gravAnchor: 0, cargoClamp: 0, slingTuner: 0 };
  }

  const fitted = Math.max(0, Math.floor(Number(meta.modules[id]) || 0));
  if (fitted > 0) return false; // already fitted, no stacking

  const credits = Math.max(0, Math.floor(Number(meta.credits) || 0));
  const cost = Math.max(0, Math.floor(Number(module.cost) || 0));
  if (credits < cost) return false;

  meta.credits = credits - cost;
  meta.modules[id] = CFG.MODULE_DURABILITY;
  if (state.ship) state.ship[id] = true; // fit the current ship too
  return true;
}
