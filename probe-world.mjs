import { CFG } from './game/src/config.js';
import { buildSector, stepWorld, routeOptions, selectRoute } from './game/src/world.js';
import { settle, bankHangar, buyModule } from './game/src/economy.js';
import { createMeta, createShip } from './game/src/state.js';

let pass = 0;
let fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) {
    pass++;
  } else {
    fail++;
    const msg = name + (detail ? ' :: ' + detail : '');
    failures.push(msg);
    console.log('FAIL ' + msg);
  }
}
function approx(a, b, rel) {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= Math.abs(b) * rel + 1e-9;
}
function finite(n) {
  return Number.isFinite(n);
}
function dist(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

console.log('\n== A. sector ==');
const seeds = [1, 5, 7, 42, 123456];
let flareSeed = null;
let noFlareSeed = null;
let stormSeed = null;
for (const seed of seeds) {
  let world;
  try {
    world = buildSector(seed);
  } catch (e) {
    check(`a0 seed ${seed} buildSector throws`, false, String(e && e.message || e));
    continue;
  }
  const bodies = Array.isArray(world && world.bodies) ? world.bodies : [];
  const nonStar = bodies.filter((b) => b && b.kind !== 'star');
  const hotspots = Array.isArray(world && world.hotspots) ? world.hotspots : [];
  const contracts = Array.isArray(world && world.contracts) ? world.contracts : [];
  const events = Array.isArray(world && world.events) ? world.events : [];

  check(`a1 seed ${seed} body count in range`, bodies.length >= CFG.BODY_MIN && bodies.length <= CFG.BODY_MAX, `len=${bodies.length} range=${CFG.BODY_MIN}..${CFG.BODY_MAX}`);
  const b0 = bodies[0];
  check(`a2 seed ${seed} star body`, !!b0 && b0.kind === 'star' && finite(b0.x) && finite(b0.y), b0 ? `kind=${b0.kind} x=${b0.x} y=${b0.y}` : 'missing');

  const ids = new Set();
  const names = new Set();
  const allowedKinds = new Set(['star', 'planet', 'comet', 'belt']);
  let idsUnique = true;
  let namesUnique = true;
  let kindsOk = true;
  for (const b of bodies) {
    if (!b || ids.has(b.id)) idsUnique = false;
    if (!b || names.has(b.name)) namesUnique = false;
    if (!b || !allowedKinds.has(b.kind)) kindsOk = false;
    if (b) { ids.add(b.id); names.add(b.name); }
  }
  check(`a3 seed ${seed} unique ids/names/kinds`, idsUnique && namesUnique && kindsOk && bodies.length === ids.size && bodies.length === names.size, `idsUnique=${idsUnique} namesUnique=${namesUnique} kindsOk=${kindsOk}`);

  let orbitsOk = true;
  let orbitDetail = '';
  for (const b of bodies) {
    if (!b || b.kind === 'star') continue;
    const o = b.orbit;
    const ok = !!o && finite(o.a) && o.a > 0 && finite(o.period) && o.period > 0 && finite(o.e) && o.e >= 0 && o.e < 0.9 && finite(b.x) && finite(b.y);
    if (!ok && !orbitDetail) orbitDetail = `id=${b && b.id} a=${o && o.a} period=${o && o.period} e=${o && o.e} x=${b && b.x} y=${b && b.y}`;
    if (!ok) orbitsOk = false;
  }
  check(`a4 seed ${seed} non-star orbits valid`, orbitsOk, orbitDetail);

  check(`a5 seed ${seed} gate at origin`, !!world.gate && world.gate.x === 0 && world.gate.y === 0 && world.gate.r === CFG.SETTLE_RANGE, world.gate ? `x=${world.gate.x} y=${world.gate.y} r=${world.gate.r}` : 'missing');

  const expectedHotspots = nonStar.length * CFG.HOTSPOTS_PER_BODY;
  let hotspotsOk = hotspots.length === expectedHotspots;
  let hotspotDetail = `count=${hotspots.length} expected=${expectedHotspots}`;
  for (const h of hotspots) {
    const bodyExists = bodies.some((b) => b && b.id === h.bodyId);
    const ok = !!h && h.r === CFG.MINE_RADIUS && finite(h.vStar) && h.vStar >= CFG.MINE_V_MIN && h.vStar <= CFG.MINE_V_MAX && h.cooldown === 0 && bodyExists && finite(h.x) && finite(h.y);
    if (!ok && hotspotsOk) hotspotDetail = `id=${h && h.id} r=${h && h.r} vStar=${h && h.vStar} cd=${h && h.cooldown} bodyExists=${bodyExists}`;
    if (!ok) hotspotsOk = false;
  }
  check(`a6 seed ${seed} hotspots`, hotspotsOk, hotspotDetail);

  const c0 = contracts[0];
  const cBody = c0 ? bodies.find((b) => b && b.id === c0.bodyId) : null;
  check(`a7 seed ${seed} contracts`, contracts.length === CFG.CONTRACTS_PER_RUN && !!c0 && !!cBody && cBody.kind !== 'star' && finite(c0.reward) && c0.reward > 0, `count=${contracts.length} c0=${c0 ? JSON.stringify({bodyId:c0.bodyId,reward:c0.reward,done:c0.done}) : 'none'}`);

  const flare = world && world.flare;
  const flareOk = flare && flare.state === 'idle' && finite(flare.t) && flare.t === 0 && finite(flare.radius) && flare.radius === 0 && flare.done === false && (finite(flare.at) || flare.at === Infinity);
  check(`a8 seed ${seed} world init`, Array.isArray(events) && world.route === 'A' && world.dockReady === true && !!flareOk, `events=${Array.isArray(events)} route=${world && world.route} dockReady=${world && world.dockReady} flare=${flare ? JSON.stringify({state:flare.state,t:flare.t,radius:flare.radius,at:flare.at,done:flare.done}) : 'missing'}`);

  let detA = null;
  let detB = null;
  try { detA = JSON.stringify(buildSector(seed)); detB = JSON.stringify(buildSector(seed)); } catch (e) { detA = 'err'; detB = String(e); }
  check(`a9 seed ${seed} deterministic`, detA === detB, detA === detB ? '' : 'mismatch');

  // record flare/storm seeds for later groups
  if (flareSeed === null && flare && finite(flare.at) && flare.at !== Infinity) flareSeed = seed;
  if (noFlareSeed === null && flare && flare.at === Infinity) noFlareSeed = seed;
  if (stormSeed === null && world.storm !== null) stormSeed = seed;

  const contractTarget = cBody ? cBody.name : (c0 && c0.bodyId) || 'none';
  const hasStorm = world.storm !== null;
  const hasFlare = flare && finite(flare.at) && flare.at !== Infinity;
  console.log(`  seed ${seed}: bodies=${bodies.length} hotspots=${hotspots.length} contract=${contractTarget} storm=${hasStorm} flare=${hasFlare ? `at=${flare.at}` : 'none'}`);
}

console.log('\n== A2. spawn and opening scan ==');
const seedsA2 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
for (const seed of seedsA2) {
  let world;
  try {
    world = buildSector(seed);
  } catch (e) {
    check(`a2-err seed ${seed} buildSector throws`, false, String(e && e.message || e));
    continue;
  }
  const nonStar = (world.bodies || []).filter((b) => b && b.kind !== 'star');
  const dists = nonStar.map((b) => dist(b.x, b.y, world.gate.x, world.gate.y));
  const minD = dists.length > 0 ? Math.min(...dists) : Infinity;
  const close = dists
    .map((d, i) => ({ d, b: nonStar[i] }))
    .filter((x) => x.d < 200)
    .map((x) => `${x.b.id}@${x.d.toFixed(1)}`);
  const minDetail = dists.length > 0 ? `min=${minD.toFixed(1)} dists=[${dists.map((d) => d.toFixed(1)).join(',')}]` : 'no non-star bodies';
  check(`a2-780 seed ${seed} at least one non-star within 780 of gate`, minD <= 780, minDetail);
  check(`a2-200 seed ${seed} no non-star within 200 of gate`, close.length === 0, close.length > 0 ? close.join(', ') : `min=${minD.toFixed(1)}`);
  const revealedCount = nonStar.filter((b) => b.revealed === true).length;
  check(`a2-revealed seed ${seed} revealed>=1`, revealedCount >= 1, `revealed=${revealedCount}`);
}

// a10: bad seeds should not throw and return 7..9 bodies
for (const bad of [undefined, 0, -5]) {
  let w = null;
  let threw = false;
  try { w = buildSector(bad); } catch (e) { threw = true; }
  const len = w && Array.isArray(w.bodies) ? w.bodies.length : -1;
  check(`a10 buildSector(${String(bad)}) safe`, !threw && len >= CFG.BODY_MIN && len <= CFG.BODY_MAX, `threw=${threw} len=${len}`);
}

console.log('\n== B. orbital motion ==');
{
  const world = buildSector(7);
  const bodies = Array.isArray(world.bodies) ? world.bodies : [];
  const nonStar = bodies.filter((b) => b && b.kind !== 'star');
  const starts = new Map();
  for (const b of nonStar) starts.set(b.id, { x: b.x, y: b.y });
  let moved = false;
  let finiteAll = true;
  let nearStar = false;
  let hotspotDriftOk = true;
  let hotspotDriftDetail = '';
  const star = bodies[0];
  const steps = 600;
  for (let i = 0; i < steps; i++) {
    try { stepWorld(world, CFG.STEP); } catch (e) { check('b0 stepWorld throws', false, String(e && e.message || e)); break; }
    // drain events
    if (Array.isArray(world.events)) world.events.length = 0;
    const checkStep = ((i + 1) % 30 === 0) || i === steps - 1;
    for (const b of nonStar) {
      if (!finite(b.x) || !finite(b.y)) finiteAll = false;
      const s = starts.get(b.id);
      if (s && dist(b.x, b.y, s.x, s.y) > 20) moved = true;
      if (checkStep && star && finite(star.x) && finite(star.y) && finite(b.x) && finite(b.y) && finite(b.r)) {
        const d = dist(b.x, b.y, star.x, star.y);
        if (!(d > CFG.STAR_RADIUS + b.r * 0.5)) nearStar = true;
      }
    }
    for (const h of (world.hotspots || [])) {
      if (!finite(h.x) || !finite(h.y)) finiteAll = false;
      const body = bodies.find((bb) => bb && bb.id === h.bodyId);
      if (body && finite(body.x) && finite(body.y) && finite(h.dist)) {
        const d = dist(h.x, h.y, body.x, body.y);
        if (Math.abs(d - h.dist) >= 0.5) {
          hotspotDriftOk = false;
          if (!hotspotDriftDetail) hotspotDriftDetail = `id=${h.id} body=${h.bodyId} d=${d} expected=${h.dist}`;
        }
      }
    }
  }
  check('b1 at least one non-star moved > 20u', moved);
  check('b2 hotspots stay at dist from body', hotspotDriftOk, hotspotDriftDetail);
  check('b3 all coords finite after 600 steps', finiteAll);
  check('b4 bodies never pass through star (sampled)', !nearStar);
  check('b5 world.time after 600 steps', approx(world.time, 10, 0.001) && Math.abs(world.time - 10) <= 0.01, `time=${world.time}`);
}

console.log('\n== C. routes ==');
{
  const world = buildSector(7);
  let opts = [];
  try { opts = routeOptions(world); } catch (e) { check('c0 routeOptions throws', false, String(e && e.message || e)); opts = []; }
  check('c1 routeOptions returns exactly 2 A,B', Array.isArray(opts) && opts.length === 2 && opts[0] && opts[0].id === 'A' && opts[1] && opts[1].id === 'B', `ids=${Array.isArray(opts) ? opts.map(o=>o&&o.id).join(',') : 'not-array'} len=${Array.isArray(opts)?opts.length:'na'}`);
  const [rA, rB] = opts;
  const bodyIds = new Set((world.bodies || []).map((b) => b && b.id));
  check('c2 different bodyIds and exist', !!rA && !!rB && rA.bodyId !== rB.bodyId && bodyIds.has(rA.bodyId) && bodyIds.has(rB.bodyId), `A=${rA&&rA.bodyId} B=${rB&&rB.bodyId}`);
  let rangesOk = true;
  let rangesDetail = '';
  for (const r of [rA, rB]) {
    if (!r) { rangesOk = false; rangesDetail = 'missing route'; break; }
    const ok = finite(r.fuel) && r.fuel > 0 && r.fuel <= CFG.FUEL_MAX && finite(r.time) && r.time > 0 && finite(r.cargo) && r.cargo >= 0 && finite(r.risk) && r.risk >= 0.05 && r.risk <= 0.95;
    if (!ok) { rangesOk = false; rangesDetail = `id=${r.id} fuel=${r.fuel} time=${r.time} cargo=${r.cargo} risk=${r.risk}`; break; }
  }
  check('c3 fuel/time/cargo/risk ranges', rangesOk, rangesDetail);

  let c4ok = true;
  let c4detail = '';
  for (const r of [rA, rB]) {
    if (!r) { c4ok = false; c4detail = 'missing route'; break; }
    const body = (world.bodies || []).find((b) => b && b.id === r.bodyId);
    const knownExpected = !!(body && (body.revealed || body.surveyed));
    const crOk = Array.isArray(r.cargoRange) && r.cargoRange.length === 2 && finite(r.cargoRange[0]) && finite(r.cargoRange[1]) && r.cargoRange[0] <= r.cargoRange[1];
    const nameOk = body && r.name === body.name;
    const ok = r.known === knownExpected && crOk && nameOk;
    if (!ok) { c4ok = false; c4detail = `id=${r.id} known=${r.known} expected=${knownExpected} cargoRange=${JSON.stringify(r.cargoRange)} name=${r.name} bodyName=${body&&body.name}`; break; }
  }
  check('c4 known/cargoRange/name', c4ok, c4detail);

  const selA = selectRoute(world, 'A');
  const routeAfterA = world.route;
  const selB = selectRoute(world, 'B');
  const routeAfterB = world.route;
  const selC = selectRoute(world, 'C');
  const selNull = selectRoute(world, null);
  const selNum = selectRoute(world, 5);
  const routeAfterInvalid = world.route;
  check('c5 selectRoute behavior', selA === true && routeAfterA === 'A' && selB === true && routeAfterB === 'B' && selC === false && selNull === false && selNum === false && routeAfterInvalid === 'B', `selA=${selA} afterA=${routeAfterA} selB=${selB} afterB=${routeAfterB} selC=${selC} selNull=${selNull} selNum=${selNum} afterInvalid=${routeAfterInvalid}`);

  // c6 fuel estimate accuracy
  function simulateLeg(distance) {
    const D = Math.max(0, distance);
    let p = 0;
    let v = 0;
    let fuel = 0;
    let t = 0;
    const dt = 1 / 120;
    while (p < D && t < 120) {
      const rem = D - p;
      const brakeDist = (v * v) / (2 * CFG.THRUST * 1.15);
      const on = rem > brakeDist;
      v += ((on ? CFG.THRUST : -CFG.THRUST) - CFG.DRAG * v) * dt;
      if (v < 0) v = 0;
      p += v * dt;
      if (on) fuel += CFG.THRUST_BURN * dt;
      t += dt;
    }
    return { fuel, time: t };
  }
  for (const r of [rA, rB]) {
    const body = (world.bodies || []).find((b) => b && b.id === r.bodyId);
    if (!body || !world.gate) { check(`c6 route ${r && r.id} has body/gate`, false); continue; }
    const D = dist(world.gate.x, world.gate.y, body.x, body.y);
    const sim = simulateLeg(D);
    const relErr = Math.abs(r.fuel - sim.fuel) / Math.max(sim.fuel, 1e-9);
    check(`c6 route ${r.id} fuel estimate <5%`, relErr <= 0.05, `routeFuel=${r.fuel} simFuel=${sim.fuel} relErr=${(relErr*100).toFixed(2)}% D=${D.toFixed(2)}`);
  }

  // c7 routes stable across 300 steps
  const world2 = buildSector(7);
  const before = routeOptions(world2).map((r) => ({ id: r.id, bodyId: r.bodyId, fuel: r.fuel, time: r.time, cargo: r.cargo, risk: r.risk }));
  for (let i = 0; i < 300; i++) { try { stepWorld(world2, CFG.STEP); } catch (e) { /* checked implicitly by no throw */ } if (Array.isArray(world2.events)) world2.events.length = 0; }
  const after = routeOptions(world2).map((r) => ({ id: r.id, bodyId: r.bodyId, fuel: r.fuel, time: r.time, cargo: r.cargo, risk: r.risk }));
  const stable = before.length === after.length && before.every((b, i) => {
    const a = after[i];
    return a && b.id === a.id && b.bodyId === a.bodyId && b.fuel === a.fuel && b.time === a.time;
  });
  check('c7 routes stable across 300 steps', stable, `before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
}

console.log('\n== D. flare ==');
{
  // Find seeds 1..40 as required
  let flareS = null;
  let noFlareS = null;
  for (let s = 1; s <= 40; s++) {
    const w = buildSector(s);
    const at = w && w.flare ? w.flare.at : undefined;
    if (flareS === null && Number.isFinite(at)) flareS = s;
    if (noFlareS === null && at === Infinity) noFlareS = s;
    if (flareS !== null && noFlareS !== null) break;
  }
  console.log(`  flare seed: ${flareS}, no-flare seed: ${noFlareS}`);
  check('d0 found flare seed in 1..40', flareS !== null, `flareS=${flareS}`);
  check('d0b found no-flare seed in 1..40', noFlareS !== null, `noFlareS=${noFlareS}`);

  if (flareS !== null) {
    const world = buildSector(flareS);
    const seen = [];
    const seenTimes = {};
    let burnRadii = [];
    let prevRadius = -1;
    let monotonic = true;
    let maxSteps = Math.ceil((world.flare.at + CFG.FLARE_WARN + CFG.FLARE_TIME + 5) / CFG.STEP) + 10;
    for (let i = 0; i < maxSteps; i++) {
      try { stepWorld(world, CFG.STEP); } catch (e) { check('d stepWorld throws', false, String(e && e.message || e)); break; }
      const evs = Array.isArray(world.events) ? world.events.slice() : [];
      for (const e of evs) {
        if (e === 'flare_warn' || e === 'flare_burn' || e === 'flare_end') {
          seen.push(e);
          if (!(e in seenTimes)) seenTimes[e] = world.time;
        }
      }
      if (world.flare && world.flare.state === 'burn') {
        const r = world.flare.radius;
        burnRadii.push(r);
        if (r < prevRadius - 1e-6) monotonic = false;
        prevRadius = r;
      }
      // drain
      if (Array.isArray(world.events)) world.events.length = 0;
      if (world.flare && world.flare.done && seen.includes('flare_end')) break;
    }
    const warnIdx = seen.indexOf('flare_warn');
    const burnIdx = seen.indexOf('flare_burn');
    const endIdx = seen.indexOf('flare_end');
    check('d1 warn before burn and warn present', warnIdx !== -1 && burnIdx !== -1 && warnIdx < burnIdx, `seen=${JSON.stringify(seen)}`);
    const burnDelay = (seenTimes['flare_burn'] ?? Infinity) - (seenTimes['flare_warn'] ?? -Infinity);
    check('d2 burn after warn within FLARE_WARN+0.1s and radius starts at start', burnIdx !== -1 && burnDelay <= CFG.FLARE_WARN + 0.1 && burnDelay >= 0, `burnDelay=${burnDelay} warnAt=${seenTimes['flare_warn']} burnAt=${seenTimes['flare_burn']}`);
    // check first burn radius observed was start (or very close)
    const firstBurnRadius = burnRadii.length > 0 ? burnRadii[0] : NaN;
    check('d2b flare radius starts at CFG.FLARE_RADIUS_START', approx(firstBurnRadius, CFG.FLARE_RADIUS_START, 0.05) || firstBurnRadius === CFG.FLARE_RADIUS_START || (firstBurnRadius > CFG.FLARE_RADIUS_START && firstBurnRadius < CFG.FLARE_RADIUS_START + (CFG.FLARE_RADIUS_END-CFG.FLARE_RADIUS_START)*0.25), `firstBurnRadius=${firstBurnRadius} start=${CFG.FLARE_RADIUS_START}`);

    const maxR = burnRadii.length ? Math.max(...burnRadii) : 0;
    const threshold = CFG.FLARE_RADIUS_START + (CFG.FLARE_RADIUS_END - CFG.FLARE_RADIUS_START) * 0.9;
    check('d3 radius grows monotonically and exceeds 90% range', monotonic && maxR > threshold, `monotonic=${monotonic} maxR=${maxR} threshold=${threshold}`);
    const burnDuration = (seenTimes['flare_end'] ?? Infinity) - (seenTimes['flare_burn'] ?? -Infinity);
    check('d4 flare_end after FLARE_TIME and state idle/done/radius0', endIdx !== -1 && Math.abs(burnDuration - CFG.FLARE_TIME) <= 0.1 && world.flare.state === 'idle' && world.flare.radius === 0 && world.flare.done === true, `burnDuration=${burnDuration} state=${world.flare && world.flare.state} radius=${world.flare && world.flare.radius} done=${world.flare && world.flare.done}`);
    const flareEvents = seen.filter((e) => e.startsWith('flare_'));
    check('d5 exact order once each', JSON.stringify(flareEvents) === JSON.stringify(['flare_warn','flare_burn','flare_end']), `flareEvents=${JSON.stringify(flareEvents)}`);
  }

  if (noFlareS !== null) {
    const world = buildSector(noFlareS);
    const seen = [];
    const maxSteps = Math.ceil(60 / CFG.STEP);
    for (let i = 0; i < maxSteps; i++) {
      try { stepWorld(world, CFG.STEP); } catch (e) { check('d6 stepWorld throws', false, String(e && e.message || e)); break; }
      const evs = Array.isArray(world.events) ? world.events : [];
      for (const e of evs) if (e === 'flare_warn' || e === 'flare_burn' || e === 'flare_end') seen.push(e);
      if (Array.isArray(world.events)) world.events.length = 0;
    }
    check('d6 no flare events for no-flare seed in 60s', seen.length === 0, `seen=${JSON.stringify(seen)}`);
  }
}

console.log('\n== E. storm, dock and guide ==');
{
  // pick storm seed 1..40
  let sSeed = null;
  for (let s = 1; s <= 40; s++) {
    const w = buildSector(s);
    if (w && w.storm) { sSeed = s; break; }
  }
  console.log(`  storm seed: ${sSeed}`);
  check('e0 found storm seed in 1..40', sSeed !== null, `sSeed=${sSeed}`);

  if (sSeed !== null) {
    // e1: without ship attached, 5s stepping no storm_hit and no throw
    const w1 = buildSector(sSeed);
    let threw = false;
    let stormHits = 0;
    try {
      for (let i = 0; i < Math.ceil(5 / CFG.STEP); i++) {
        stepWorld(w1, CFG.STEP);
        const evs = Array.isArray(w1.events) ? w1.events : [];
        for (const e of evs) if (e === 'storm_hit') stormHits++;
        if (Array.isArray(w1.events)) w1.events.length = 0;
      }
    } catch (e) { threw = true; }
    check('e1 no ship: no throw and no storm_hit in 5s', !threw && stormHits === 0, `threw=${threw} stormHits=${stormHits}`);

    // e2: ship at storm centre, one step pushes storm_hit
    const w2 = buildSector(sSeed);
    w2.ship = { x: w2.storm.x, y: w2.storm.y };
    let hitCount = 0;
    try {
      stepWorld(w2, CFG.STEP);
      for (const e of (w2.events || [])) if (e === 'storm_hit') hitCount++;
      w2.events.length = 0;
    } catch (e) { check('e2 stepWorld throws', false, String(e && e.message || e)); }
    check('e2 storm_hit when ship at storm centre', hitCount === 1, `hitCount=${hitCount}`);

    // e3: second immediate step no storm_hit, after 1.2s inside pushes another
    let hitCount2 = 0;
    try {
      stepWorld(w2, CFG.STEP);
      for (const e of (w2.events || [])) if (e === 'storm_hit') hitCount2++;
      w2.events.length = 0;
    } catch (e) { /* ignore */ }
    let hitAfterWait = 0;
    try {
      // ensure still inside storm (storm moves; reposition ship to storm center each step to stay inside)
      for (let i = 0; i < Math.ceil(1.2 / CFG.STEP); i++) {
        w2.ship.x = w2.storm.x;
        w2.ship.y = w2.storm.y;
        stepWorld(w2, CFG.STEP);
        for (const e of (w2.events || [])) if (e === 'storm_hit') hitAfterWait++;
        w2.events.length = 0;
      }
    } catch (e) { /* ignore */ }
    check('e3 second immediate no hit, after 1.2s hits again', hitCount2 === 0 && hitAfterWait >= 1, `secondStepHits=${hitCount2} hitsAfter1.2s=${hitAfterWait}`);

    // e4: storm moves >10 units in 2s and stays within SECTOR_RADIUS+1 of star
    const w4 = buildSector(sSeed);
    const sx0 = w4.storm.x, sy0 = w4.storm.y;
    const star = (w4.bodies || [])[0];
    let within = true;
    try {
      for (let i = 0; i < Math.ceil(2 / CFG.STEP); i++) {
        stepWorld(w4, CFG.STEP);
        if (Array.isArray(w4.events)) w4.events.length = 0;
        const d = dist(w4.storm.x, w4.storm.y, star.x, star.y);
        if (!(d <= CFG.SECTOR_RADIUS + 1)) within = false;
      }
    } catch (e) { check('e4 stepWorld throws', false, String(e && e.message || e)); }
    const moved = dist(w4.storm.x, w4.storm.y, sx0, sy0);
    check('e4 storm moves >10u and stays within sector radius+1', moved > 10 && within, `moved=${moved} within=${within} finalDistFromStar=${dist(w4.storm.x,w4.storm.y,star.x,star.y)}`);

    // e5: dockReady
    const w5 = buildSector(sSeed);
    w5.ship = { x: 0, y: 0 };
    try { stepWorld(w5, CFG.STEP); } catch (e) {}
    if (Array.isArray(w5.events)) w5.events.length = 0;
    const dockAtGate = w5.dockReady === true;
    w5.ship = { x: 0, y: 500 };
    try { stepWorld(w5, CFG.STEP); } catch (e) {}
    if (Array.isArray(w5.events)) w5.events.length = 0;
    const dockFar = w5.dockReady === false;
    check('e5 dockReady at gate true, far false', dockAtGate && dockFar, `atGate=${dockAtGate} far=${dockFar}`);

    // e6: guide finiteness
    const w6 = buildSector(sSeed);
    const guideStart = w6.guideActive === true;
    w6.ship = { x: CFG.GATE_RANGE + 200, y: 0 };
    try { stepWorld(w6, CFG.STEP); } catch (e) {}
    if (Array.isArray(w6.events)) w6.events.length = 0;
    const guideAfterLeave = w6.guideActive === false && w6.leftGate === true;
    // step more, keep ship far
    let guideReturned = false;
    for (let i = 0; i < 120; i++) {
      w6.ship.x = CFG.GATE_RANGE + 500;
      w6.ship.y = 0;
      try { stepWorld(w6, CFG.STEP); } catch (e) {}
      if (Array.isArray(w6.events)) w6.events.length = 0;
      if (w6.guideActive === true) guideReturned = true;
    }
    check('e6 guide starts true, becomes false after leaving gate, never returns', guideStart && guideAfterLeave && !guideReturned, `start=${guideStart} afterLeaveActive=${w6.guideActive} leftGate=${w6.leftGate} returned=${guideReturned}`);
  }

  // e7: world.events only ever contains allowed names
  {
    const w = buildSector(7);
    // simulate a bit with a ship inside storm if exists, else just run
    const allowed = new Set(['flare_warn','flare_burn','flare_end','storm_hit','reveal']);
    let bad = null;
    // attach ship near storm if any to maybe generate storm_hit
    if (w.storm) { w.ship = { x: w.storm.x, y: w.storm.y }; }
    for (let i = 0; i < 600; i++) {
      if (w.storm && w.ship) { w.ship.x = w.storm.x; w.ship.y = w.storm.y; }
      try { stepWorld(w, CFG.STEP); } catch (e) { break; }
      const evs = Array.isArray(w.events) ? w.events : [];
      for (const e of evs) { if (!allowed.has(e)) { bad = e; break; } }
      if (Array.isArray(w.events)) w.events.length = 0;
      if (bad) break;
    }
    check('e7 events only allowed names', bad === null, `bad=${bad}`);
  }
}

console.log('\n== F. settlement ==');
{
  const world = buildSector(7);
  // prepare a controlled settlement
  const ship = createShip(createMeta());
  ship.hull = 100;
  ship.cargo = { units: 5, value: 120 };
  // mark some non-star bodies as revealed and one contract done
  const nonStar = (world.bodies || []).filter((b) => b && b.kind !== 'star');
  for (const b of nonStar) { b.revealed = true; b.surveyed = false; }
  if (world.contracts && world.contracts[0]) world.contracts[0].done = true;
  // set a known run time
  world.time = 37.5;
  const T = world.time;
  const revealedCount = nonStar.length; // all revealed
  const contractsDone = 1;

  let res;
  try { res = settle(world, ship); } catch (e) { check('f0 settle throws', false, String(e && e.message || e)); res = { rows: [], total: 0 }; }
  const rows = Array.isArray(res.rows) ? res.rows : [];
  const total = res.total;
  const sum = rows.reduce((a, r) => a + (Number.isFinite(r.value) ? r.value : 0), 0);
  check('f1 rows sum exactly to total', sum === total, `sum=${sum} total=${total} rows=${JSON.stringify(rows)}`);

  const labels = rows.map((r) => r.label);
  const expectedLabels = ['CARGO', 'SURVEYED BODIES', 'CONTRACTS', 'STARTING CREDIT', 'HULL INTEGRITY', 'TIME PENALTY'];
  const allInts = rows.every((r) => Number.isInteger(r.value));
  check('f2 integer values and labels/order', allInts && JSON.stringify(labels) === JSON.stringify(expectedLabels), `allInts=${allInts} labels=${JSON.stringify(labels)}`);

  // f3 independent recomputation
  const expected = CFG.START_CREDIT + revealedCount * CFG.SCORE_BODY + contractsDone * CFG.SCORE_CONTRACT + 120 - Math.round(T * CFG.TIME_PENALTY);
  const timeRow = rows.find((r) => r.label === 'TIME PENALTY');
  check('f3 independent recomputation matches', total === expected && !!timeRow && timeRow.value === -Math.round(T * CFG.TIME_PENALTY), `total=${total} expected=${expected} timeRow=${timeRow && timeRow.value} expectedTime=${-Math.round(T*CFG.TIME_PENALTY)} revealedCount=${revealedCount}`);

  // f4 hull 50 half
  const world2 = buildSector(7);
  const ship2 = createShip(createMeta());
  ship2.hull = 50;
  ship2.cargo = { units: 5, value: 120 };
  const nonStar2 = (world2.bodies || []).filter((b) => b && b.kind !== 'star');
  for (const b of nonStar2) { b.revealed = true; }
  if (world2.contracts && world2.contracts[0]) world2.contracts[0].done = true;
  world2.time = T;
  let res2;
  try { res2 = settle(world2, ship2); } catch (e) { res2 = { rows: [], total: 0 }; }
  const rows2 = Array.isArray(res2.rows) ? res2.rows : [];
  const sum2 = rows2.reduce((a, r) => a + (Number.isFinite(r.value) ? r.value : 0), 0);
  const gross2 = CFG.START_CREDIT + nonStar2.length * CFG.SCORE_BODY + 1 * CFG.SCORE_CONTRACT + 120;
  const expected2 = Math.round(gross2 / 2) - Math.round(T * CFG.TIME_PENALTY);
  const allInts2 = rows2.every((r) => Number.isInteger(r.value));
  check('f4 hull 50 half gives expected total and integer rows summing', totalIsFinite(res2.total) && res2.total === expected2 && sum2 === res2.total && allInts2, `total=${res2.total} expected=${expected2} sum=${sum2} allInts=${allInts2}`);

  // f5 cargo row equals cargo value passed in; after settle cargo zeroed and settled true
  const cargoRow = rows.find((r) => r.label === 'CARGO');
  check('f5 cargo row and zeroing/settled flag', !!cargoRow && cargoRow.value === 120 && ship.cargo.value === 0 && ship.cargo.units === 0 && world.settled === true, `cargoRow=${cargoRow && cargoRow.value} shipCargo=${JSON.stringify(ship.cargo)} settled=${world.settled}`);

  // f6 settling same world again after re-adding cargo does not pay old cargo again
  ship.cargo = { units: 2, value: 30 };
  // keep world.time same and discoveries same; world already settled
  let res6;
  try { res6 = settle(world, ship); } catch (e) { res6 = { rows: [], total: 0 }; }
  const cargoRow6 = (res6.rows || []).find((r) => r.label === 'CARGO');
  check('f6 second settle uses only new cargo value', !!cargoRow6 && cargoRow6.value === 30, `cargoRow=${cargoRow6 && cargoRow6.value}`);

  // f7 longer run scores lower by exactly round(100*TIME_PENALTY)
  const wA = buildSector(7);
  const sA = createShip(createMeta());
  sA.hull = 100; sA.cargo = { units: 1, value: 50 };
  for (const b of (wA.bodies || [])) if (b && b.kind !== 'star') b.revealed = true;
  if (wA.contracts && wA.contracts[0]) wA.contracts[0].done = true;
  wA.time = T;
  const wB = buildSector(7);
  const sB = createShip(createMeta());
  sB.hull = 100; sB.cargo = { units: 1, value: 50 };
  for (const b of (wB.bodies || [])) if (b && b.kind !== 'star') b.revealed = true;
  if (wB.contracts && wB.contracts[0]) wB.contracts[0].done = true;
  wB.time = T + 100;
  let rA2, rB2;
  try { rA2 = settle(wA, sA); } catch (e) { rA2 = { total: NaN }; }
  try { rB2 = settle(wB, sB); } catch (e) { rB2 = { total: NaN }; }
  const diff = rA2.total - rB2.total;
  check('f7 longer run scores lower by exact time penalty delta', diff === Math.round(100 * CFG.TIME_PENALTY), `diff=${diff} expected=${Math.round(100 * CFG.TIME_PENALTY)} totalA=${rA2.total} totalB=${rB2.total}`);

  // f8 settle(world, undefined) and settle(null, null) do not throw and rows sum to total
  let f8aOk = false, f8bOk = false, f8aDetail='', f8bDetail='';
  try {
    const ra = settle(buildSector(7), undefined);
    const sa = (ra.rows || []).reduce((a,r)=>a+(Number.isFinite(r.value)?r.value:0),0);
    f8aOk = sa === ra.total && Array.isArray(ra.rows);
    f8aDetail = `sum=${sa} total=${ra.total}`;
  } catch (e) { f8aDetail = String(e && e.message || e); }
  try {
    const rb = settle(null, null);
    const sb = (rb.rows || []).reduce((a,r)=>a+(Number.isFinite(r.value)?r.value:0),0);
    f8bOk = sb === rb.total && Array.isArray(rb.rows);
    f8bDetail = `sum=${sb} total=${rb.total}`;
  } catch (e) { f8bDetail = String(e && e.message || e); }
  check('f8 settle(world, undefined) safe and sums', f8aOk, f8aDetail);
  check('f8b settle(null, null) safe and sums', f8bOk, f8bDetail);
}

function totalIsFinite(n) { return Number.isFinite(n); }

console.log('\n== G. hangar and modules ==');
{
  // g1: buy all four
  const meta = createMeta();
  meta.credits = 5000;
  const state = { meta, ship: null };
  const costs = CFG.MODULES.map((m) => m.cost);
  const sumCosts = costs.reduce((a,b)=>a+b,0);
  let allBought = true;
  for (const m of CFG.MODULES) {
    let ok = false;
    try { ok = buyModule(state, m.id); } catch (e) { ok = false; check(`g1 buy ${m.id} threw`, false, String(e && e.message || e)); }
    if (!ok) allBought = false;
  }
  const durOk = CFG.MODULES.every((m) => state.meta.modules[m.id] === CFG.MODULE_DURABILITY);
  check('g1 buy all four modules', allBought && state.meta.credits === 5000 - sumCosts && durOk, `allBought=${allBought} credits=${state.meta.credits} expected=${5000-sumCosts} modules=${JSON.stringify(state.meta.modules)}`);

  // g2: createShip reflects fitted modules
  const ship = createShip(state.meta);
  check('g2 createShip has modules true', ship.heatShield === true && ship.gravAnchor === true && ship.cargoClamp === true && ship.slingTuner === true, `hs=${ship.heatShield} ga=${ship.gravAnchor} cc=${ship.cargoClamp} st=${ship.slingTuner}`);

  // g3: buying same id again returns false and leaves credits/durability unchanged
  const creditsBefore = state.meta.credits;
  const durBefore = { ...state.meta.modules };
  let second = true;
  try { second = buyModule(state, 'heatShield'); } catch (e) { second = 'threw'; }
  check('g3 duplicate buy refused, unchanged', second === false && state.meta.credits === creditsBefore && JSON.stringify(state.meta.modules) === JSON.stringify(durBefore), `second=${second} creditsBefore=${creditsBefore} creditsAfter=${state.meta.credits}`);

  // g4: invalid buys
  const s4 = { meta: createMeta(), ship: null };
  s4.meta.credits = 100;
  let bad1=false,bad2=false,bad3=false,bad4=false, creditsAfterBad= s4.meta.credits;
  try { bad1 = buyModule(s4, 'nope'); } catch (e) { bad1 = 'threw'; }
  try { bad2 = buyModule(s4); } catch (e) { bad2 = 'threw'; }
  try { bad3 = buyModule(null, 'heatShield'); } catch (e) { bad3 = 'threw'; }
  // module with only 10 credits (all cost more than 10)
  const s4b = { meta: createMeta(), ship: null };
  s4b.meta.credits = 10;
  try { bad4 = buyModule(s4b, 'heatShield'); } catch (e) { bad4 = 'threw'; }
  creditsAfterBad = s4b.meta.credits;
  check('g4 invalid buys refused', bad1 === false && bad2 === false && bad3 === false && bad4 === false && creditsAfterBad === 10, `nope=${bad1} undef=${bad2} nullState=${bad3} poor=${bad4} creditsAfterPoor=${creditsAfterBad}`);

  // g5: buying while ship exists flags ship immediately
  const s5meta = createMeta();
  s5meta.credits = 5000;
  const s5ship = createShip(createMeta()); // no modules
  const s5 = { meta: s5meta, ship: s5ship };
  let boughtHS = false;
  try { boughtHS = buyModule(s5, 'heatShield'); } catch (e) { boughtHS = false; }
  check('g5 buyModule flags existing ship', boughtHS === true && s5.ship.heatShield === true, `bought=${boughtHS} ship.heatShield=${s5.ship && s5.ship.heatShield}`);

  // h1: bankHangar banks floor(total*HANGAR_SHARE) and adds to existing credits
  const h1meta = createMeta();
  h1meta.credits = 200;
  const h1 = { meta: h1meta };
  let banked = -1;
  try { banked = bankHangar(h1, 1000); } catch (e) { check('h1 bankHangar threw', false, String(e && e.message || e)); }
  const expectedBank = Math.floor(1000 * CFG.HANGAR_SHARE);
  check('h1 bankHangar banks 10% of 1000', banked === expectedBank && h1.meta.credits === 200 + expectedBank, `banked=${banked} expected=${expectedBank} credits=${h1.meta.credits}`);

  // h2: negative total banks 0 and never reduces credits
  const h2meta = createMeta();
  h2meta.credits = 200;
  const h2 = { meta: h2meta };
  let banked2 = -1;
  try { banked2 = bankHangar(h2, -500); } catch (e) { banked2 = -999; }
  check('h2 negative total banks 0', banked2 === 0 && h2.meta.credits === 200, `banked=${banked2} credits=${h2.meta.credits}`);

  // h3: module wear - 3 runs, stays within 0..DURABILITY, deterministic
  function wearSequence() {
    const metaW = createMeta();
    metaW.credits = 0;
    metaW.runs = 0;
    for (const m of CFG.MODULES) metaW.modules[m.id] = CFG.MODULE_DURABILITY;
    const st = { meta: metaW };
    const snapshots = [];
    for (let i = 0; i < 3; i++) {
      try { bankHangar(st, 0); } catch (e) { /* ignore */ }
      snapshots.push({ ...st.meta.modules });
    }
    return { snapshots, modules: { ...st.meta.modules }, runs: st.meta.runs, best: st.meta.best };
  }
  const w1 = wearSequence();
  const w2 = wearSequence();
  let inRange = true;
  for (const snap of w1.snapshots) {
    for (const m of CFG.MODULES) {
      const v = snap[m.id];
      if (!Number.isInteger(v) || v < 0 || v > CFG.MODULE_DURABILITY) inRange = false;
    }
  }
  check('h3 module wear stays within 0..DURABILITY over 3 runs', inRange, `snaps=${JSON.stringify(w1.snapshots)}`);
  check('h3b module wear deterministic for identical sequence', JSON.stringify(w1) === JSON.stringify(w2), `w1=${JSON.stringify(w1)} w2=${JSON.stringify(w2)}`);

  // h4: bankHangar never changes meta.runs or meta.best
  const h4meta = createMeta();
  h4meta.credits = 50;
  h4meta.runs = 7;
  h4meta.best = 999;
  h4meta.modules.heatShield = 2;
  const h4 = { meta: h4meta };
  try { bankHangar(h4, 1234); } catch (e) {}
  check('h4 bankHangar does not change runs/best', h4.meta.runs === 7 && h4.meta.best === 999, `runs=${h4.meta.runs} best=${h4.meta.best}`);
}

console.log(`\n${pass} checks passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
