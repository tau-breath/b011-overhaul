// probe-interact.mjs — WT3 acceptance (CONTRACTS.md §7) with no browser and no dependencies.
// Run: node probe-interact.mjs

import { CFG } from './game/src/config.js';
import { createShip } from './game/src/state.js';
import { fireScan, stepScan } from './game/src/scan.js';
import { stepMining } from './game/src/mining.js';

let checks = 0;

function check(ok, msg) {
  if (!ok) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  checks += 1;
}

function near(actual, expected, tol, msg) {
  check(Math.abs(actual - expected) <= tol, `${msg} — got ${actual}, want ${expected} ± ${tol}`);
}

// ---------------------------------------------------------------- world fixture
function fixture() {
  const gate = { x: 0, y: 0, r: 18 };
  const bodies = [
    { id: 'star', kind: 'star', name: 'VELA', x: 0, y: 0, r: 90, mu: CFG.MU_STAR, orbit: null, revealed: false, surveyed: false, resource: 'plasma', rich: false },
    { id: 'near', kind: 'planet', name: 'KEPLER B', x: 300, y: 0, r: 40, mu: CFG.MU_PLANET, orbit: null, revealed: false, surveyed: false, resource: 'metal', rich: false },
    { id: 'far', kind: 'comet', name: 'ASH', x: 2600, y: 0, r: 20, mu: CFG.MU_COMET, orbit: null, revealed: false, surveyed: false, resource: 'ice', rich: true },
    { id: 'edge', kind: 'belt', name: 'SHARD', x: 0, y: 810, r: 16, mu: 0, orbit: null, revealed: false, surveyed: false, resource: 'silicate', rich: false },
  ];
  const hotspots = [
    { id: 'h-near', bodyId: 'near', x: 300, y: 0, r: CFG.MINE_RADIUS, vStar: 200, rich: false, cooldown: 0, revealed: false },
    { id: 'h-far', bodyId: 'far', x: 2600, y: 0, r: CFG.MINE_RADIUS, vStar: 240, rich: true, cooldown: 0, revealed: false },
  ];
  return {
    seed: 7,
    time: 0,
    gate,
    bodies,
    hotspots,
    contracts: [{ id: 'c1', bodyId: 'near', reward: CFG.SCORE_CONTRACT, done: false }],
    route: 'A',
    routes: {
      A: { id: 'A', bodyId: 'near', fuel: [8, 14], time: [20, 30], cargo: [0, 8], risk: [0, 0.3] },
      B: { id: 'B', bodyId: 'far', fuel: [20, 40], time: [50, 70], cargo: [0, 13], risk: [0, 0.6] },
    },
    scan: { active: false, t: 0, radius: 0, revealed: [] },
    dockReady: false,
    flare: { state: 'idle', t: 0, radius: 0 },
    storm: null,
    events: [],
  };
}

/** Run one pulse to completion and count the reveal events it emitted. */
function runPulse(world) {
  let reveals = 0;
  for (let i = 0; i < Math.ceil(CFG.SCAN_TIME / CFG.STEP) + 3; i += 1) {
    world.events.length = 0;
    stepScan(world, CFG.STEP);
    reveals += world.events.filter((name) => name === 'reveal').length;
  }
  return reveals;
}

// ---------------------------------------------------------------- 1) scan
{
  const world = fixture();
  const ship = createShip();
  const routesBefore = JSON.stringify(world.routes);

  const first = fireScan(world);
  near(first.cost, CFG.SCAN_COST, 0, 'a scan charges CFG.SCAN_COST up front');
  check(world.scan.active === true, 'the pulse starts running at activation');
  ship.fuel -= first.cost;
  near(ship.fuel, CFG.FUEL_MAX - CFG.SCAN_COST, 0, 'the charge is taken in the firing step');

  const second = fireScan(world);
  check(second.cost === 0, 'a second call while the pulse runs charges nothing');
  near(ship.fuel, CFG.FUEL_MAX - CFG.SCAN_COST, 0, 'a held key cannot double-charge');

  const reveals = runPulse(world);
  check(world.scan.active === false, 'the pulse ends when the ring is out');
  near(world.scan.radius, CFG.SCAN_RADIUS, 0.001, 'the ring covers CFG.SCAN_RADIUS');
  check(reveals === 3, `one reveal event per new body — got ${reveals}`);
  check(world.bodies[0].revealed === true, 'a body at the pulse origin is revealed');
  check(world.bodies[1].revealed === true, 'a body inside 800 u is revealed');
  check(world.bodies[3].revealed === true, 'a body whose surface the ring touches is revealed');
  check(world.bodies[2].revealed === false, 'a body at 2600 u stays hidden');
  check(world.hotspots[0].revealed === true, 'a revealed body unveils its hotspot');
  check(world.hotspots[1].revealed === false, 'a hidden body keeps its hotspot hidden');
  check(world.contracts[0].revealed === true, 'a revealed body marks its contract');

  const logged = world.log.length;
  check(logged === 3, `one discovery line per revealed body — got ${logged}`);
  const names = world.log.map((entry) => entry.name);
  check(new Set(names).size === names.length, 'discovery names are unique');
  check(!names.includes('ASH'), 'an unrevealed body is never named in the log');
  for (const entry of world.log) {
    check(typeof entry.distance === 'number' && entry.distance >= 0, 'a log line carries its range');
    check(['star', 'planet', 'comet', 'belt'].includes(entry.kind), 'a log line carries its kind');
  }

  for (let n = 0; n < 2; n += 1) {
    const again = fireScan(world);
    near(again.cost, CFG.SCAN_COST, 0, 'a fresh pulse is charged again');
    ship.fuel -= again.cost;
    runPulse(world);
  }
  check(ship.fuel === CFG.FUEL_MAX - CFG.SCAN_COST * 3, 'three scans cost exactly 6 fuel');
  check(world.log.length === logged, 'three scans never repeat a discovery line');
  const ids = world.scan.revealed;
  check(new Set(ids).size === ids.length, 'revealed ids stay unique across pulses');
  check(JSON.stringify(world.routes) === routesBefore, 'a scan never rewrites the LEG A/B estimates');
}

// ---------------------------------------------------------------- 2) fly-by pass
/** Fly straight through a fresh hotspot at `speed` and accumulate the payout across the pass. */
function pass({ speed, vStar = 200, rich = false, x0 = 25, steps = 90, cooldown = 0 }) {
  const world = fixture();
  world.hotspots = [
    { id: 'h', bodyId: 'near', x: 0, y: 0, r: CFG.MINE_RADIUS, vStar, rich, cooldown, revealed: true },
  ];
  const ship = createShip();
  ship.x = x0;
  ship.y = 0;
  ship.vx = -speed;
  ship.vy = 0;
  let gain = 0;
  let hits = 0;
  let collisions = 0;
  for (let i = 0; i < steps; i += 1) {
    ship.x += ship.vx * CFG.STEP;
    ship.y += ship.vy * CFG.STEP;
    for (const spot of world.hotspots) {
      if (Number(spot.cooldown) > 0) spot.cooldown = Math.max(0, spot.cooldown - CFG.STEP);
    }
    const step = stepMining(ship, world, CFG.STEP);
    if (step.hit) {
      hits += 1;
      gain += step.cargoGain;
    }
    if (step.collision) collisions += 1;
    if (ship.x < -CFG.MINE_RADIUS * 2) break;
  }
  return { world, ship, spot: world.hotspots[0], gain, hits, collisions };
}

// 2a. v=220 at r=25 inside the window -> 6..8 cargo, one payout, no damage.
{
  const run = pass({ speed: 220, vStar: 200 });
  check(run.gain >= 6 && run.gain <= 8, `a 220 u/s pass pays 6..8 — got ${run.gain}`);
  check(run.hits === 1, `a pass pays exactly once — got ${run.hits}`);
  near(run.ship.cargo.units, run.gain, 0, 'the hold gains exactly the payout');
  check(run.ship.cargo.value === run.ship.cargo.units * 12, 'the hold value follows its units');
  near(run.ship.hull, CFG.HULL_MAX, 0, 'a clean pass costs no hull');
  check(run.collisions === 0, 'a clean pass is not a graze');
  check(run.spot.cooldown > CFG.HOTSPOT_COOLDOWN - 1, 'a paid pass sets the 6 s cooldown');
}

// 2b. v=400 -> graze: hull -2.5, no cargo.
{
  const run = pass({ speed: 400 });
  near(run.ship.hull, CFG.HULL_MAX - CFG.GRAZE_DAMAGE, 0, 'a 400 u/s pass grazes for 2.5 hull');
  check(run.gain === 0, 'a graze pays no cargo');
  check(run.collisions === 1, `a graze is reported once — got ${run.collisions}`);
  check(run.ship.grazes === 1, 'the graze counter rises by one');
}

// 2c. v=60 -> outside the window: no cargo, no damage.
{
  const run = pass({ speed: 60 });
  check(run.gain === 0, 'a 60 u/s pass pays nothing');
  near(run.ship.hull, CFG.HULL_MAX, 0, 'a slow pass costs no hull');
  check(run.collisions === 0, 'a slow pass is not a graze');
}

// 2d. inside the window but away from the hotspot's ideal speed -> nothing.
{
  const run = pass({ speed: 300, vStar: 200 });
  check(run.gain === 0, '|v - v*| > CFG.MINE_WINDOW pays nothing');
  near(run.ship.hull, CFG.HULL_MAX, 0, 'missing the window costs no hull');
}

// 2e. cooldown: a second pass inside 6 s pays nothing, one after it pays again.
{
  const world = fixture();
  const spot = {
    id: 'h', bodyId: 'near', x: 0, y: 0, r: CFG.MINE_RADIUS, vStar: 200, rich: false, cooldown: 0,
    revealed: true,
  };
  world.hotspots = [spot];
  const ship = createShip();
  const cross = () => {
    ship.x = 60;
    ship.y = 0;
    ship.vx = -220;
    ship.vy = 0;
    let gain = 0;
    for (let i = 0; i < 60; i += 1) {
      ship.x += ship.vx * CFG.STEP;
      if (spot.cooldown > 0) spot.cooldown = Math.max(0, spot.cooldown - CFG.STEP);
      const step = stepMining(ship, world, CFG.STEP);
      if (step.hit) gain += step.cargoGain;
      if (ship.x < -CFG.MINE_RADIUS * 2) break;
    }
    return gain;
  };
  const first = cross();
  check(first >= 6, `the first pass pays — got ${first}`);
  check(spot.cooldown > 0, 'the hotspot is cooling after a paid pass');
  const second = cross();
  check(second === 0, 'no payout inside the 6 s cooldown');
  while (spot.cooldown > 0) spot.cooldown = Math.max(0, spot.cooldown - CFG.STEP);
  const third = cross();
  check(third >= 6, `a pass after the cooldown pays again — got ${third}`);
}

// 2f. rich hotspot pays CFG.RICH_MULT on a perfect pass.
{
  const run = pass({ speed: 220, vStar: 220, rich: true });
  near(run.gain, Math.round((CFG.CARGO_BASE + CFG.CARGO_PRECISION) * CFG.RICH_MULT), 0,
    'a rich hotspot pays the multiplied cut');
}

// 2g. overload flag follows the hold and the clamp fitting.
{
  const world = fixture();
  world.hotspots = [];
  const ship = createShip();
  ship.cargo.units = CFG.CARGO_OVERLOAD + 1;
  stepMining(ship, world, CFG.STEP);
  check(ship.overloaded === true, 'a hold above CFG.CARGO_OVERLOAD sets ship.overloaded');
  ship.cargoClamp = true;
  stepMining(ship, world, CFG.STEP);
  check(ship.overloaded === false, 'the cargo clamp clears the overload flag');
}

// 2h. a hidden hotspot never pays until a scan unveils it.
{
  const world = fixture();
  world.hotspots = [
    { id: 'h', bodyId: 'near', x: 0, y: 0, r: CFG.MINE_RADIUS, vStar: 200, rich: false, cooldown: 0, revealed: false },
  ];
  const ship = createShip();
  ship.x = 0;
  ship.y = 0;
  ship.vx = -220;
  let gain = 0;
  for (let i = 0; i < 30; i += 1) {
    ship.x += ship.vx * CFG.STEP;
    const step = stepMining(ship, world, CFG.STEP);
    if (step.hit) gain += step.cargoGain;
  }
  check(gain === 0, 'a hidden hotspot pays nothing');
}

console.log(`probe-interact: ${checks} checks passed`);
