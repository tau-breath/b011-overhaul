// probe-freeze.mjs — verifies the frozen contract of this repo (no browser, no deps).
// Run: node probe-freeze.mjs

// 1) Minimal window/localStorage before importing state.js (state.js reads window.localStorage).
const store = new Map();
globalThis.window = {
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  },
};

const { PALETTE, PALETTE_LIST, CFG } = await import('./game/src/config.js');
const { SCREENS, createState, createShip, createMeta, loadMeta, saveMeta } =
  await import('./game/src/state.js');

let checks = 0;
function check(ok, msg) {
  if (!ok) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  checks++;
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  if (typeof a === 'object') {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (ka.length !== kb.length || !ka.every((k, i) => k === kb[i])) return false;
    return ka.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

// 3a. PALETTE shape
const paletteKeys = Object.keys(PALETTE);
check(paletteKeys.length === 6, `PALETTE must have exactly 6 keys, got ${paletteKeys.length}`);
check(PALETTE_LIST.length === 6, `PALETTE_LIST must have 6 entries, got ${PALETTE_LIST.length}`);
const hex = /^#[0-9A-F]{6}$/;
for (const [k, v] of Object.entries(PALETTE)) {
  check(hex.test(v), `PALETTE.${k} must match /^#[0-9A-F]{6}$/, got ${v}`);
}
for (let i = 0; i < PALETTE_LIST.length; i++) {
  check(hex.test(PALETTE_LIST[i]), `PALETTE_LIST[${i}] must match /^#[0-9A-F]{6}$/, got ${PALETTE_LIST[i]}`);
}

// 3b. CFG frozen values
check(CFG.STEP === 1 / 60, `CFG.STEP must be 1/60, got ${CFG.STEP}`);
check(CFG.DESIGN && CFG.DESIGN.width === 1280 && CFG.DESIGN.height === 800,
  `CFG.DESIGN must be 1280x800, got ${JSON.stringify(CFG.DESIGN)}`);
check(CFG.MINE_RADIUS === 34, `CFG.MINE_RADIUS must be 34, got ${CFG.MINE_RADIUS}`);
check(CFG.MINE_V_MIN === 120, `CFG.MINE_V_MIN must be 120, got ${CFG.MINE_V_MIN}`);
check(CFG.MINE_V_MAX === 320, `CFG.MINE_V_MAX must be 320, got ${CFG.MINE_V_MAX}`);
check(CFG.HOTSPOT_COOLDOWN === 6, `CFG.HOTSPOT_COOLDOWN must be 6, got ${CFG.HOTSPOT_COOLDOWN}`);
check(CFG.CARGO_BASE === 4, `CFG.CARGO_BASE must be 4, got ${CFG.CARGO_BASE}`);
check(CFG.CARGO_PRECISION === 4, `CFG.CARGO_PRECISION must be 4, got ${CFG.CARGO_PRECISION}`);
check(CFG.FUEL_PRICE === 2, `CFG.FUEL_PRICE must be 2, got ${CFG.FUEL_PRICE}`);
check(CFG.REPAIR_PRICE === 2.5, `CFG.REPAIR_PRICE must be 2.5, got ${CFG.REPAIR_PRICE}`);
check(CFG.GATE_RANGE === 140, `CFG.GATE_RANGE must be 140, got ${CFG.GATE_RANGE}`);
check(CFG.SLING_MAX === 80, `CFG.SLING_MAX must be 80, got ${CFG.SLING_MAX}`);
check(Array.isArray(CFG.MODULES) && CFG.MODULES.length === 4,
  `CFG.MODULES must have 4 entries, got ${Array.isArray(CFG.MODULES) ? CFG.MODULES.length : 'not-array'}`);

// 3c. createState({ seed: 11 }) shape
const s = createState({ seed: 11 });
check(s.screen === 'title' && s.screen === SCREENS.title,
  `createState screen must be 'title'/SCREENS.title, got ${s.screen}`);
check(s.ship.fuel === 100, `ship.fuel must be 100, got ${s.ship.fuel}`);
check(s.ship.hull === 100, `ship.hull must be 100, got ${s.ship.hull}`);
check(s.ship.credit === 24, `ship.credit must be 24, got ${s.ship.credit}`);
check(deepEqual(s.ship.cargo, { units: 0, value: 0 }),
  `ship.cargo must be {units:0,value:0}, got ${JSON.stringify(s.ship.cargo)}`);
check(s.cam.zoom === CFG.ZOOM_MAX, `cam.zoom must be CFG.ZOOM_MAX (${CFG.ZOOM_MAX}), got ${s.cam.zoom}`);
check(s.assets.ready === false, `assets.ready must be false, got ${s.assets.ready}`);
check(s.world === null, `world must be null, got ${JSON.stringify(s.world)}`);
check(Array.isArray(s.log) && s.log.length === 0, `log must be empty array, got ${JSON.stringify(s.log)}`);
check(Array.isArray(s.popups) && s.popups.length === 0, `popups must be empty array, got ${JSON.stringify(s.popups)}`);
check(deepEqual(s.meta, createMeta()), `meta must deep-equal createMeta(), got ${JSON.stringify(s.meta)}`);

// 3d. Independence
const stateA = createState({ seed: 1 });
const stateB = createState({ seed: 1 });
stateA.ship.fuel = 7;
check(stateB.ship.fuel === 100, `mutating stateA.ship.fuel must not change stateB.ship.fuel, got ${stateB.ship.fuel}`);
check(stateA.meta !== stateB.meta, 'stateA.meta and stateB.meta must not be the same reference');

// 3e. createShip module flags
const shipShield = createShip({ modules: { heatShield: 2 } });
check(shipShield.heatShield === true, `heatShield:2 must set ship.heatShield true, got ${shipShield.heatShield}`);
check(shipShield.heatShieldUsed === false, `heatShield:2 must set ship.heatShieldUsed false, got ${shipShield.heatShieldUsed}`);
const shipZero = createShip({ modules: { heatShield: 0, gravAnchor: 0, cargoClamp: 0, slingTuner: 0 } });
check(shipZero.heatShield === false, `all-zero modules must set heatShield false, got ${shipZero.heatShield}`);
check(shipZero.gravAnchor === false, `all-zero modules must set gravAnchor false, got ${shipZero.gravAnchor}`);
check(shipZero.cargoClamp === false, `all-zero modules must set cargoClamp false, got ${shipZero.cargoClamp}`);
check(shipZero.slingTuner === false, `all-zero modules must set slingTuner false, got ${shipZero.slingTuner}`);
check(shipZero.heatShieldUsed === false, `all-zero modules must set heatShieldUsed false, got ${shipZero.heatShieldUsed}`);

// 3f. loadMeta/saveMeta
store.clear();
const loadedDefault = loadMeta();
check(deepEqual(loadedDefault, createMeta()),
  `loadMeta() on empty localStorage must return defaults, got ${JSON.stringify(loadedDefault)}`);

const saveResult = saveMeta(createMeta());
check(typeof saveResult === 'boolean', `saveMeta(meta) must return a boolean, got ${typeof saveResult}`);

// saveMeta must never throw when setItem throws
globalThis.window.localStorage = {
  getItem: () => null,
  setItem: () => { throw new Error('quota exceeded'); },
  removeItem: () => {},
};
let threw = false;
let throwResult;
try {
  throwResult = saveMeta(createMeta());
} catch (e) {
  threw = true;
}
check(threw === false, 'saveMeta must never throw when setItem throws');
check(typeof throwResult === 'boolean', `saveMeta must return a boolean even when setItem throws, got ${typeof throwResult}`);

// Also confirm loadMeta never throws on broken getItem
globalThis.window.localStorage = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
  removeItem: () => {},
};
let loadThrew = false;
let brokenLoad;
try {
  brokenLoad = loadMeta();
} catch (e) {
  loadThrew = true;
}
check(loadThrew === false, 'loadMeta must never throw when localStorage throws');
check(deepEqual(brokenLoad, createMeta()),
  `loadMeta() on broken localStorage must return defaults, got ${JSON.stringify(brokenLoad)}`);

// 3g. createState keeps shot
const sShot = createState({ seed: 7, shot: 'play' });
check(sShot.shot === 'play', `createState({seed:7, shot:'play'}) must keep shot 'play', got ${JSON.stringify(sShot.shot)}`);

console.log(`probe-freeze: ${checks} checks OK`);
process.exit(0);
