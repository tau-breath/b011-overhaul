// probe-core.mjs — WT1 (math/orbit/flight) acceptance probe, CONTRACTS.md §7.
// Run from the repo root: node probe-core.mjs   (exits 1 when any check fails)
import { CFG } from './game/src/config.js';
import { createShip } from './game/src/state.js';
import { clamp, lerp, damp, createRandom, valueNoise2, norm, angleDiff } from './game/src/math.js';
import { orbitPos, orbitPath, gravityAt, slingshotDeltaV } from './game/src/orbit.js';
import { stepFlight, applyDamage, tow } from './game/src/flight.js';

const results = [];
let idc = 1;
function check(name, fn) {
  try {
    fn();
    results.push({ ok: true, name });
    console.log(`PASS ${name}`);
  } catch (e) {
    const msg = (e && e.message) || String(e);
    results.push({ ok: false, name, msg });
    console.log(`FAIL ${name}: ${msg}`);
  }
}
function ok(c, msg) { if (!c) throw new Error(msg); }
function near(a, b, eps, what) { if (!(Math.abs(a - b) <= eps)) throw new Error(`${what}: ${a} vs ${b} (+-${eps})`); }
function body(o = {}) {
  return { id: o.id ?? `b${idc++}`, kind: o.kind ?? 'planet', name: 'B', x: o.x ?? 0, y: o.y ?? 0,
    r: o.r ?? 26, mu: o.mu ?? CFG.MU_PLANET, orbit: null, revealed: true, surveyed: false,
    resource: 'metal', rich: false };
}
function world(bodies = [], gate = { x: 0, y: 0, r: CFG.GATE_RANGE }, storm = null, flare = { state: 'idle', t: 0, radius: 0 }) {
  return { seed: 1, time: 0, gate, bodies, hotspots: [], contracts: [], route: 'A', routes: {},
    scan: { active: false, t: 0, radius: 0, revealed: [] }, dockReady: false, flare, storm, events: [] };
}
function ship(o = {}) {
  const s = createShip();
  for (const k of Object.keys(o)) s[k] = o[k];
  s.cargo = { units: (o.cargo && o.cargo.units) || 0, value: (o.cargo && o.cargo.value) || 0 };
  return s;
}
function run(s, w, input, sec, dt = CFG.STEP) {
  const ev = [];
  const n = Math.round(sec / dt);
  for (let i = 0; i < n; i++) {
    const r = stepFlight(s, input || {}, w, dt);
    if (r && r.events) for (const e of r.events) ev.push(e);
  }
  return ev;
}

check('math.core', () => {
  ok(clamp(5, 0, 3) === 3 && clamp(-1, 0, 3) === 0, 'clamp');
  ok(lerp(10, 20, 0.25) === 12.5, 'lerp');
  const d = damp(10, 0, 6, 1 / 60);
  ok(d > 9 && d < 10, `damp step ${d}`);
  const n = norm({ x: 3, y: 4 });
  near(n.x, 0.6, 1e-9, 'norm.x');
  near(n.y, 0.8, 1e-9, 'norm.y');
  ok(norm({ x: 0, y: 0 }).x === 0, 'norm zero');
  near(angleDiff(0.1, -0.1), -0.2, 1e-9, 'angleDiff');
  const a = [createRandom(11)(), createRandom(11)(), createRandom(11)()];
  const b = [createRandom(11)(), createRandom(11)(), createRandom(11)()];
  ok(a[0] === b[0] && a[1] === b[1] && a[2] === b[2], 'random repeatable');
  ok(createRandom(12)() !== a[0], 'random seed differ');
  const v1 = valueNoise2(5, 1.25, -3.5);
  ok(v1 >= -1 && v1 <= 1 && v1 === valueNoise2(5, 1.25, -3.5), 'noise range/repeat');
});

check('orbit.circular', () => {
  const o = { cx: 0, cy: 0, a: 500, e: 0, phase: 0.2, period: 120 };
  const p = orbitPos(o, 60);
  const A = 2 * Math.PI * (60 / 120 + 0.2);
  const err = Math.hypot(p.x - 500 * Math.cos(A), p.y - 500 * Math.sin(A));
  ok(err <= 1, `60 s position error ${err} u`);
  const p0 = orbitPos(o, 0);
  const p1 = orbitPos(o, 120);
  ok(Math.hypot(p0.x - p1.x, p0.y - p1.y) <= 1e-6, 'one period returns to start');
  console.log(`(orbit.circular error ${err.toExponential(2)} u)`);
});

check('orbit.kepler.path', () => {
  const o = { cx: 0, cy: 0, a: 800, e: 0.6, phase: 0.1, period: 200 };
  for (let i = 0; i < 200; i++) {
    const p = orbitPos(o, i * 1.0);
    const d = Math.hypot(p.x - o.cx, p.y - o.cy);
    ok(d >= o.a * (1 - o.e) - 0.5 && d <= o.a * (1 + o.e) + 0.5, `radius ${d} at t=${i}`);
  }
  const path = orbitPath(o, 10, 5, 7);
  ok(path.length === 7, `path length ${path.length}`);
  const p10 = orbitPos(o, 10);
  const p15 = orbitPos(o, 15);
  near(path[0].x, p10.x, 1e-9, 'path first');
  near(path[6].y, p15.y, 1e-9, 'path last');
});

check('orbit.gravity', () => {
  const star = body({ kind: 'star', r: 90, mu: CFG.MU_STAR });
  const g1 = gravityAt([star], { x: 100, y: 0 });
  near(Math.hypot(g1.ax, g1.ay), CFG.GRAV_CAP, 1e-6, 'cap at 100 u');
  const g2 = gravityAt([star], { x: 2000, y: 0 });
  near(Math.hypot(g2.ax, g2.ay), CFG.MU_STAR / 4e6, 1e-6, 'inverse square at 2000 u');
  ok(g1.ax < 0, 'pull toward the star');
  ok(gravityAt([star], { x: 300, y: 0 }).inWell === true, 'inWell at 300 u');
  ok(gravityAt([star], { x: 700, y: 0 }).inWell === false, 'outside the well at 700 u');
});

check('orbit.sling', () => {
  const planet = body({ r: 26, mu: CFG.MU_PLANET });
  const s = { vx: 250, vy: 0 };
  const r60 = slingshotDeltaV(s, planet, 60, 0);
  ok(r60.dv >= 20 && r60.dv <= 80, `dv at rp 60 = ${r60.dv}`);
  ok(r60.banded === true, 'rp 60 is a banded slingshot');
  ok(slingshotDeltaV(s, planet, 30, 0).dv > 60, 'closer pass gives more');
  ok(slingshotDeltaV(s, planet, 400, 0).dv < r60.dv, 'far pass gives less');
  const inside = slingshotDeltaV(s, planet, 20, 0);
  ok(inside.dv === 0 && inside.banded === false, 'inside the body is no slingshot');
  ok(slingshotDeltaV({ ...s, slingTuner: true }, planet, 126, 0).banded === true, 'tuner widens the band');
  console.log(`(orbit.sling dv@60=${r60.dv.toFixed(2)})`);
});

check('flight.endurance', () => {
  const s = ship({ fuel: 100 });
  let sec = 0;
  while (s.fuel > 0 && sec < 70) { stepFlight(s, { thrust: true, turn: 0 }, world([]), CFG.STEP); sec += CFG.STEP; }
  near(sec, 62.5, 2, 'full-thrust seconds from 100 fuel');
  ok(s.x > 0, 'moved along +x');
  ok(Math.hypot(s.vx, s.vy) > 100, 'speed built up');
  console.log(`(flight.endurance ${sec.toFixed(2)} s)`);
});

check('flight.fuel_only', () => {
  const w = world([], { x: 0, y: 0, r: CFG.GATE_RANGE });
  const a = ship({ fuel: 40, hull: 40, credit: 1000 });
  const ea = run(a, w, { fuel: true }, 1);
  ok(a.fuel > 60, `F refuels: ${a.fuel}`);
  ok(a.hull === 40, `F must not repair: ${a.hull}`);
  ok(ea.includes('fuel_buy'), 'fuel_buy event');
  const b = ship({ fuel: 40, hull: 40, credit: 1000 });
  const eb = run(b, w, { repair: true }, 1);
  ok(b.hull > 60, `R repairs: ${b.hull}`);
  ok(b.fuel === 40, `R must not refuel: ${b.fuel}`);
  ok(eb.includes('repair_buy'), 'repair_buy event');
  const c = ship({ fuel: 40, hull: 40, credit: 1000, x: 500 });
  const ec = run(c, w, { fuel: true, repair: true }, 1);
  ok(c.fuel === 40 && c.hull === 40, 'no purchase outside GATE_RANGE');
  ok(!ec.includes('fuel_buy') && !ec.includes('repair_buy'), 'no buy event outside the gate');
});

check('flight.heat', () => {
  const s = ship({ heatShield: true });
  applyDamage(s, 10, 'heat');
  ok(s.hull === 100 && s.heatShieldUsed === true, 'shield absorbs the first heat hit');
  applyDamage(s, 10, 'heat');
  ok(s.hull === 100, 'shield holds');
  run(s, world([]), {}, 6);
  applyDamage(s, 10, 'heat');
  ok(s.hull === 90, `shield spent after ${CFG.HEAT_SHIELD_TIME} s: ${s.hull}`);
  const inv = ship({ invuln: 1 });
  applyDamage(inv, 10);
  ok(inv.hull === 100, 'invuln absorbs impacts');
  const plain = ship();
  applyDamage(plain, 10);
  ok(plain.hull === 90, 'plain impact');
});

check('flight.damage', () => {
  const storm = { x: 0, y: 0, r: 100, vx: 0, vy: 0 };
  const s1 = ship();
  run(s1, world([], { x: 9999, y: 9999, r: 10 }, storm), {}, 0.5);
  near(s1.hull, 100 - CFG.STORM_DAMAGE * 0.5, 0.3, 'storm damage');
  const star = body({ kind: 'star', r: 90, mu: CFG.MU_STAR });
  const s2 = ship({ x: 110, y: 0, fuel: 50 });
  const e2 = run(s2, world([star], { x: 9999, y: 9999, r: 10 }), {}, 0.5);
  ok(s2.fuel > 50, `scoop fuel ${s2.fuel}`);
  ok(s2.hull < 100, `scoop heat ${s2.hull}`);
  ok(e2.includes('scoop'), 'scoop event');
  const s3 = ship({ x: 110, y: 0, fuel: 50 });
  run(s3, world([star], { x: 9999, y: 9999, r: 10 }, null, { state: 'burn', t: 0, radius: 200 }), {}, 0.5);
  ok(s3.hull <= s2.hull - 5, `flare adds heat: ${s3.hull} vs ${s2.hull}`);
  const s4 = ship({ x: 110, y: 0, fuel: 50, heatShield: true });
  run(s4, world([star], { x: 9999, y: 9999, r: 10 }), {}, 0.5);
  ok(s4.hull === 100, `heat shield holds near the star: ${s4.hull}`);
});

check('flight.tow', () => {
  const gate = { x: 10, y: -10, r: CFG.GATE_RANGE };
  const s = ship({ x: 300, y: 0, vx: 50, vy: -20, hull: 0, fuel: 50, cargo: { units: 20, value: 200 } });
  const w = world([], gate);
  const first = stepFlight(s, {}, w, CFG.STEP);
  ok(first.events.includes('tow'), 'hull 0 tows');
  ok(s.cargo.units === 10 && s.cargo.value === 100, `cargo halved: ${s.cargo.units}/${s.cargo.value}`);
  ok(s.hull >= 1, 'hull stays at least 1');
  near(s.x, gate.x, 1e-6, 'tow x');
  near(s.y, gate.y, 1e-6, 'tow y');
  near(Math.hypot(s.vx, s.vy), 0, 1e-6, 'tow speed');
  const next = run(s, w, {}, 10 * CFG.STEP);
  ok(!next.includes('tow'), 'tow does not repeat');
});

check('flight.fuel_dead', () => {
  const s = ship({ fuel: 0.05 });
  const ev = run(s, world([]), { thrust: true }, 3 * CFG.STEP);
  ok(ev.filter((e) => e === 'fuel_dead').length === 1, `fuel_dead count ${ev.filter((e) => e === 'fuel_dead').length}`);
  ok(s.thrusting === false, 'thrusting off once dry');
});

check('flight.sling', () => {
  const planet = body({ r: 26, mu: CFG.MU_PLANET });
  const a = ship({ x: -250, y: 60, vx: 250, vy: 0 });
  const b = ship({ x: -250, y: 60, vx: 250, vy: 0 });
  const wa = world([planet], { x: 9999, y: 9999, r: 10 });
  const wb = world([], { x: 9999, y: 9999, r: 10 });
  let speedA = 0;
  let speedB = 0;
  let slung = false;
  for (let i = 0; i < Math.round(2 / CFG.STEP); i++) {
    const ra = stepFlight(a, {}, wa, CFG.STEP);
    stepFlight(b, {}, wb, CFG.STEP);
    if (!slung && ra.events.includes('sling')) {
      slung = true;
      speedA = Math.hypot(a.vx, a.vy);
      speedB = Math.hypot(b.vx, b.vy);
    }
  }
  ok(slung, 'fly-by pushes sling');
  ok(speedA - speedB >= 20, `assist ${speedA.toFixed(1)} vs ${speedB.toFixed(1)}`);
  console.log(`(flight.sling A=${speedA.toFixed(1)} B=${speedB.toFixed(1)})`);
});

check('flight.dt', () => {
  const sim = (dt) => {
    const s = ship({ x: 700, y: 0, vx: 0, vy: 200, angle: 0.3, fuel: 100 });
    const w = world([body({ r: 26, mu: CFG.MU_PLANET })], { x: 9999, y: 9999, r: 10 });
    for (let i = 0; i < Math.round(12 / dt); i++) stepFlight(s, { thrust: true }, w, dt);
    return s;
  };
  const a = sim(1 / 30);
  const b = sim(1 / 120);
  const ra = Math.hypot(a.x, a.y);
  const rb = Math.hypot(b.x, b.y);
  const sa = Math.hypot(a.vx, a.vy);
  const sb = Math.hypot(b.vx, b.vy);
  const dp = (Math.abs(ra - rb) / ((ra + rb) / 2)) * 100;
  const ds = (Math.abs(sa - sb) / ((sa + sb) / 2)) * 100;
  ok(dp < 2, `position difference ${dp.toFixed(3)}%`);
  ok(ds < 2, `speed difference ${ds.toFixed(3)}%`);
  console.log(`(flight.dt pos=${dp.toFixed(2)}% speed=${ds.toFixed(2)}%)`);
});

check('flight.collide', () => {
  const planet = body({ r: 26, mu: CFG.MU_PLANET, x: 300, y: 0 });
  const s = ship({ x: 240, y: 0, vx: 300, vy: 0 });
  const ev = run(s, world([planet], { x: 9999, y: 9999, r: 10 }), {}, 1);
  ok(ev.filter((e) => e === 'collide').length === 1, `collide count ${ev.filter((e) => e === 'collide').length}`);
  const drop = 100 - s.hull;
  ok(drop >= 1 && drop <= 30, `hull drop ${drop}`);
  ok(Math.hypot(s.x - 300, s.y) >= 37.5 - 1e-6, 'pushed outside the hull radius');
  ok(!ev.includes('sling'), 'a crash is not a slingshot');
});

check('flight.robust', () => {
  const mk = () => ({ s: ship({ x: 10, y: 20, vx: 3, vy: -2, fuel: 50, hull: 80, credit: 12, distance: 99 }),
    w: world([body({ x: 200, y: 0 })]) });
  const a = mk();
  const b = mk();
  for (let i = 0; i < 300; i++) {
    stepFlight(a.s, { thrust: true, turn: 1 }, a.w, CFG.STEP);
    stepFlight(b.s, { thrust: true, turn: 1 }, b.w, CFG.STEP);
  }
  ok(JSON.stringify(a.s) === JSON.stringify(b.s), 'same input, same state');
  const s = ship({ x: 1, y: 2, vx: 3, vy: 4, fuel: 10, hull: 50, credit: 7, distance: 5 });
  const r1 = stepFlight(s, {}, null, CFG.STEP);
  const r2 = stepFlight(s, {}, {}, CFG.STEP);
  ok(Array.isArray(r1.events) && Array.isArray(r2.events), 'events arrays without a world');
  for (const v of [s.x, s.y, s.vx, s.vy, s.fuel, s.hull, s.credit, s.distance]) ok(Number.isFinite(v), `non-finite ${v}`);
  ok(s.hull >= 0 && s.hull <= CFG.HULL_MAX, 'hull range');
  const dead = ship({ hull: 0 });
  tow(dead, null);
  ok(dead.hull >= 1, 'tow works without a world');
});

const bad = results.filter((r) => !r.ok);
console.log(`probe-core: ${results.length} checks, ${bad.length} failed`);
for (const f of bad) console.log(`  failed: ${f.name} — ${f.msg}`);
process.exit(bad.length ? 1 : 0);
// ------------------ orbit ------------------
check('orbit.circular', () => {
  const orbit = { cx: 0, cy: 0, a: 500, e: 0, phase: 0.2, period: 120 };
  const t = 60;
  const p = orbitPos(orbit, t);
  const r = Math.hypot(p.x - orbit.cx, p.y - orbit.cy);
  if (Math.abs(r - 500) > 0.5) throw new Error(`radius ${r} not ~500`);
  const A = 2 * Math.PI * (t / 120 + 0.2);
  const ax = 500 * Math.cos(A);
  const ay = 500 * Math.sin(A);
  const err = Math.hypot(p.x - ax, p.y - ay);
  console.log(`  (orbit.circular pos error = ${err.toFixed(6)} u)`);
  if (err > 1) throw new Error(`pos err ${err} > 1`);
  const p0 = orbitPos(orbit, 0);
  const p120 = orbitPos(orbit, 120);
  if (Math.hypot(p120.x - p0.x, p120.y - p0.y) > 1e-6) throw new Error('periodicity fail');
});

check('orbit.kepler', () => {
  const orbit = { cx: 0, cy: 0, a: 800, e: 0.6, phase: 0, period: 200 };
  const samples = 400;
  const a = orbit.a;
  const e = orbit.e;
  const period = orbit.period;
  let maxRes = 0;
  for (let i = 0; i < samples; i++) {
    const t = (period * i) / samples;
    const p = orbitPos(orbit, t);
    const r = Math.hypot(p.x - orbit.cx, p.y - orbit.cy);
    const rMin = a * (1 - e) - 0.5;
    const rMax = a * (1 + e) + 0.5;
    if (r < rMin || r > rMax) throw new Error(`r ${r} out of [${rMin},${rMax}] at t=${t}`);
    const raw = (t / period) + orbit.phase;
    const fracTurns = raw - Math.floor(raw);
    let M = (Math.PI * 2 * fracTurns) % (Math.PI * 2);
    if (M < 0) M += Math.PI * 2;
    let E = M + e * Math.sin(M);
    for (let k = 0; k < 20; k++) {
      const f = E - e * Math.sin(E) - M;
      const fp = 1 - e * Math.cos(E);
      const dE = f / fp;
      E -= dE;
      if (Math.abs(dE) < 1e-12) break;
    }
    const rE = a * (1 - e * Math.cos(E));
    const res = Math.abs(rE - r);
    if (res > maxRes) maxRes = res;
    if (res > 1e-3) throw new Error(`kepler res ${res} > 1e-3 at t=${t}`);
  }
  console.log(`  (orbit.kepler maxKeplerResidual=${maxRes.toExponential(3)})`);
  if (maxRes >= 1e-6) throw new Error(`maxKeplerRes ${maxRes} >= 1e-6`);
});

check('orbit.path', () => {
  const orbit = { cx: 0, cy: 0, a: 300, e: 0, phase: 0, period: 100 };
  const pts = orbitPath(orbit, 10, 5, 7);
  if (pts.length !== 7) throw new Error(`len ${pts.length}`);
  const p0 = orbitPos(orbit, 10);
  const plast = orbitPos(orbit, 15);
  if (Math.hypot(pts[0].x - p0.x, pts[0].y - p0.y) > 1e-9) throw new Error('first != orbitPos(t)');
  if (Math.hypot(pts[6].x - plast.x, pts[6].y - plast.y) > 1e-9) throw new Error('last != orbitPos(t+sec)');
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (!(d > 0)) throw new Error(`consecutive same at ${i}`);
  }
});

check('orbit.gravity', () => {
  const star = { x: 0, y: 0, r: 90, mu: CFG.MU_STAR, kind: 'star' };
  {
    const g = gravityAt([star], { x: 100, y: 0 });
    if (!(g.ax < 0)) throw new Error(`ax >= 0: ${g.ax}`);
    const aMag = Math.hypot(g.ax, g.ay);
    if (Math.abs(aMag - CFG.GRAV_CAP) > 1e-9) throw new Error(`|a| ${aMag} != GRAV_CAP ${CFG.GRAV_CAP}`);
  }
  {
    const g = gravityAt([star], { x: 2000, y: 0 });
    const aMag = Math.hypot(g.ax, g.ay);
    const expected = CFG.MU_STAR / (2000 * 2000);
    if (Math.abs(aMag - expected) > 1e-6) throw new Error(`|a| ${aMag} != ${expected}`);
  }
  {
    const g1 = gravityAt([star], { x: 300, y: 0 });
    if (!g1.inWell) throw new Error('inWell false at (300,0)');
    const g2 = gravityAt([star], { x: 700, y: 0 });
    if (g2.inWell) throw new Error('inWell true at (700,0)');
  }
  {
    const p1 = { x: -500, y: 0, r: 26, mu: CFG.MU_PLANET, kind: 'planet' };
    const p2 = { x: 500, y: 0, r: 26, mu: CFG.MU_PLANET, kind: 'planet' };
    const g = gravityAt([p1, p2], { x: 0, y: 0 });
    if (Math.abs(g.ax) >= 1e-9) throw new Error(`ax ${g.ax} not ~0`);
    if (Math.abs(g.ay) >= 1e-9) throw new Error(`ay ${g.ay} not ~0`);
  }
});

check('orbit.sling', () => {
  const body = { r: 26, mu: CFG.MU_PLANET, kind: 'planet' };
  const shipBase = { vx: 250, vy: 0 };
  {
    const { dv, banded } = slingshotDeltaV(shipBase, body, 60, 0);
    console.log(`  (orbit.sling dv@rp60=${dv.toFixed(3)}, banded=${banded})`);
    if (!(dv >= 20 && dv <= 80)) throw new Error(`dv@60 ${dv} not in [20,80]`);
    if (banded !== true) throw new Error('banded not true at rp60');
  }
  {
    const { dv } = slingshotDeltaV(shipBase, body, 30, 0);
    if (!(dv > 60)) throw new Error(`dv@30 ${dv} not >60`);
  }
  {
    const { dv: dv60 } = slingshotDeltaV(shipBase, body, 60, 0);
    const { dv: dv400 } = slingshotDeltaV(shipBase, body, 400, 0);
    if (!(dv400 < dv60)) throw new Error(`dv400 ${dv400} not < dv60 ${dv60}`);
  }
  {
    const { dv, banded } = slingshotDeltaV(shipBase, body, 20, 0);
    if (dv !== 0) throw new Error(`dv@20 ${dv} != 0`);
    if (banded !== false) throw new Error('banded true at rp20');
  }
  {
    const rpT = (26 + CFG.SLING_BAND * 0.5) + 70;
    const { banded: bOn } = slingshotDeltaV({ ...shipBase, slingTuner: true }, body, rpT, 0);
    const { banded: bOff } = slingshotDeltaV({ ...shipBase, slingTuner: false }, body, rpT, 0);
    if (!bOn) throw new Error('tuner on should be banded');
    if (bOff) throw new Error('tuner off should not be banded');
  }
  for (const rp of [30, 60, 100, 200, 400]) {
    const { dv } = slingshotDeltaV(shipBase, body, rp, 0);
    if (!(dv >= 0 && dv <= CFG.SLING_MAX)) throw new Error(`dv ${dv} out of range at rp${rp}`);
  }
});
