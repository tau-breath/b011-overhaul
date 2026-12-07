import fs from 'node:fs';

// 1) minimal window
globalThis.window = {
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  performance: globalThis.performance,
};

// 2) fake WebAudio
class FakeParam {
  constructor(v = 0) { this.value = v; }
  setValueAtTime(v) { this.value = v; return this; }
  linearRampToValueAtTime(v) { this.value = v; return this; }
  exponentialRampToValueAtTime(v) { this.value = v; return this; }
  setTargetAtTime(v) { this.value = v; return this; }
  cancelScheduledValues() { return this; }
}
const fake = { created: 0, live: 0 };
class FakeNode {
  constructor(kind) {
    this.kind = kind;
    this.gain = new FakeParam(kind === 'gain' ? 1 : 0);
    this.frequency = new FakeParam(440);
    this.type = '';
    this.buffer = null;
    this.loop = false;
    this.volume = 1;
    this.currentTime = 0;
    this.started = false;
    this.stopped = false;
    this.onended = null;
    this._dead = false;
    fake.created++;
    fake.live++;
  }
  connect() { return this; }
  disconnect() {
    if (!this._dead) { this._dead = true; fake.live = Math.max(0, fake.live - 1); }
    return this;
  }
  start() { this.started = true; }
  stop(at) {
    if (this.stopped) return;
    this.stopped = true;
    queueMicrotask(() => { if (typeof this.onended === 'function') this.onended(); });
  }
}
class FakeAudioContext {
  constructor() {
    this.state = 'running';
    this.currentTime = 0;
    this.sampleRate = 44100;
    this.destination = { connect() {} };
  }
  resume() { return Promise.resolve(); }
  createGain() { return new FakeNode('gain'); }
  createOscillator() { return new FakeNode('osc'); }
  createBiquadFilter() { return new FakeNode('filter'); }
  createBufferSource() { return new FakeNode('buffer'); }
  createBuffer(ch, len, sr) { return { getChannelData: () => new Float32Array(len), length: len, sampleRate: sr, numberOfChannels: ch }; }
}
window.AudioContext = FakeAudioContext;
window.webkitAudioContext = FakeAudioContext;

// 3) fake 2D context
function makeCtx() {
  const log = { texts: [], colours: [] };
  const state = {
    canvas: { width: 1280, height: 800 },
    font: '', fillStyle: '', strokeStyle: '', globalAlpha: 1, lineWidth: 1,
    textAlign: 'left', textBaseline: 'alphabetic', shadowBlur: 0, shadowColor: '',
    globalCompositeOperation: 'source-over', lineCap: 'butt', lineJoin: 'miter',
    __log: log,
  };
  const noop = () => {};
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'measureText') return (s) => ({ width: String(s).length * 7 });
      if (prop === 'fillText') return (s, x, y) => {
        log.texts.push({ text: String(s), x, y, font: target.font, fill: target.fillStyle, align: target.textAlign, alpha: target.globalAlpha });
      };
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (prop === 'createPattern') return () => ({});
      if (prop === 'getContext') return () => ctx;
      return noop;
    },
    set(target, prop, value) {
      target[prop] = value;
      if ((prop === 'fillStyle' || prop === 'strokeStyle' || prop === 'shadowColor') && typeof value === 'string') {
        log.colours.push(value);
      }
      return true;
    },
  });
  return ctx;
}

// capture the audio ctx instance created by audio.js (patch before import)
let _probeAudioCtx = null;
const _OrigAC = window.AudioContext;
window.AudioContext = class extends _OrigAC {
  constructor() { super(); _probeAudioCtx = this; window.__fakeAudioCtx = this; }
};
window.webkitAudioContext = window.AudioContext;

const { CFG, PALETTE } = await import('./game/src/config.js');
const { createState } = await import('./game/src/state.js');
const { unlockAudio, setThrust, playEvent, setScene, audioStats } = await import('./game/src/audio.js');
const { drawHUD, HINT_LINES, HINT_TEXT } = await import('./game/src/ui/hud.js');
const { drawScreen } = await import('./game/src/ui/screens.js');
await import('./game/src/ui/hangar.js');

const results = [];
function ok(name, detail) { results.push({ ok: true, name, detail }); console.log(`PASS ${name} ${detail}`); }
function bad(name, detail) { results.push({ ok: false, name, detail }); console.log(`FAIL ${name} ${detail}`); }
function check(name, cond, detail) { (cond ? ok : bad)(name, detail); }

function allTexts(ctx) { return ctx.__log.texts.map((t) => t.text); }
function hasText(ctx, needle) { return allTexts(ctx).some((t) => t.includes(needle)); }

function body(kind, name, x, y, r, rich) {
  return { id: 'b_' + name.toLowerCase(), kind, name, x, y, r, mu: kind === 'star' ? 6e5 : 1.8e4, orbit: { cx: 0, cy: 0, a: Math.max(400, Math.abs(x)), e: 0.1, phase: 0, period: 120 }, revealed: false, surveyed: false, resource: rich ? 'gold' : 'ore', rich };
}

function buildStubWorld() {
  const bodies = [
    body('star', 'SOL', 0, 0, 90, false),
    body('planet', 'AERIS', 500, 0, 40, true),
    body('planet', 'BORE', -600, 200, 52, false),
    body('planet', 'CIRR', 200, -700, 30, true),
    body('comet', 'DUST', -800, -400, 18, false),
    body('belt', 'RINGA', 900, 300, 16, true),
    body('belt', 'RINGB', -300, 800, 14, false),
  ];
  const hotspots = [];
  bodies.filter((b) => b.kind !== 'star').forEach((b, i) => {
    hotspots.push({ id: b.id + '_h1', bodyId: b.id, x: b.x + 60, y: b.y, r: CFG.MINE_RADIUS, vStar: 165 + i * 20, rich: i % 2 === 0, cooldown: 0 });
    hotspots.push({ id: b.id + '_h2', bodyId: b.id, x: b.x, y: b.y + 60, r: CFG.MINE_RADIUS, vStar: 175 + i * 20, rich: i % 2 !== 0, cooldown: 0 });
  });
  return {
    gate: { x: 0, y: 0, r: 70 },
    bodies,
    hotspots,
    contracts: [{ id: 'c1', bodyId: 'b2', reward: 180, done: false }],
    route: 'A',
    routes: {
      A: { id: 'A', bodyId: 'b2', fuel: 11, time: 38, cargo: '6-8', risk: '25%' },
      B: { id: 'B', bodyId: 'b3', fuel: 19, time: 26, cargo: '4-6', risk: '55%' },
    },
    scan: { active: false, t: 0, radius: 0, revealed: [] },
    flare: { state: 'idle', t: 0, radius: 0 },
    storm: null,
    dockReady: false,
    events: [],
  };
}

function hudState() {
  const s = createState({ seed: 7 });
  s.world = buildStubWorld();
  s.ship.x = 120; s.ship.y = -40; s.ship.vx = 228; s.ship.vy = 0; s.ship.angle = 0;
  s.ship.fuel = 74; s.ship.hull = 86;
  s.ship.cargo = { units: 18, value: 96 };
  s.stats = { bodies: 3, contracts: 1, settled: false };
  s.runTime = 41;
  s.log = [
    { name: 'AERIS', kind: 'planet', resource: 'gold', distance: 500, amount: 4 },
    { name: 'BORE', kind: 'planet', resource: 'ore', distance: 640, amount: 2 },
    { name: 'DUST', kind: 'comet', resource: 'ore', distance: 900, amount: 1 },
  ];
  s.popups = [{ text: '+2 SLINGSHOT', x: 0, y: 0, t: 0.2, life: 1.2, colour: PALETTE.cyan }];
  s.time = 3.5;
  s.cam = { x: 0, y: 0, zoom: 0.55 };
  return s;
}

function safeRun(fn) {
  try { fn(); return { threw: false }; } catch (e) { return { threw: true, err: e }; }
}

async function main() {
  // 1. static-palette
  {
    const files = ['game/src/audio.js', 'game/src/ui/hud.js', 'game/src/ui/screens.js', 'game/src/ui/hangar.js'];
    const hexRe = /#[0-9a-fA-F]{3,8}\b/;
    const offenders = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      if (hexRe.test(src)) offenders.push(f + ':hex');
      if (f.endsWith('audio.js') && /Math\.random\s*\(/.test(src)) offenders.push(f + ':Math.random');
    }
    check('static-palette', offenders.length === 0, `files=${files.length} offenders=${offenders.length ? offenders.join('|') : 'none'}`);
  }

  // 2. title
  {
    const s = createState({ seed: 7 }); s.screen = 'title';
    const ctx = makeCtx();
    const r = safeRun(() => drawScreen(ctx, s));
    const t = allTexts(ctx);
    check('title', !r.threw && hasText(ctx, 'DRIFT SURVEY') && hasText(ctx, 'PRESS ENTER'),
      `threw=${r.threw} hasDRIFT=${hasText(ctx,'DRIFT SURVEY')} hasPRESS=${hasText(ctx,'PRESS ENTER')} texts=${t.length}`);
  }

  // 3. guide
  {
    const s = createState({ seed: 7 }); s.screen = 'guide'; s.guide = { active: true, step: 0, t: 0 };
    const ctx = makeCtx();
    const r = safeRun(() => drawScreen(ctx, s));
    check('guide', !r.threw && hasText(ctx, 'FLIGHT SCHOOL'), `threw=${r.threw} hasFLIGHTSCHOOL=${hasText(ctx,'FLIGHT SCHOOL')} texts=${allTexts(ctx).length}`);
  }

  // 4. play
  {
    const s = createState({ seed: 7 }); s.screen = 'play'; s.world = buildStubWorld();
    const ctx = makeCtx();
    const r = safeRun(() => drawScreen(ctx, s));
    check('play', !r.threw && ctx.__log.texts.length === 0, `threw=${r.threw} textCount=${ctx.__log.texts.length}`);
  }

  // 5. paused/tow/debrief/hangar
  {
    const errs = [];
    const s1 = createState({ seed: 7 }); s1.screen = 'paused';
    let c = makeCtx(); let r = safeRun(() => drawScreen(c, s1));
    if (r.threw || !hasText(c, 'PAUSED')) errs.push(`paused threw=${r.threw} has=${hasText(c,'PAUSED')}`);
    const s2 = createState({ seed: 7 }); s2.screen = 'tow';
    c = makeCtx(); r = safeRun(() => drawScreen(c, s2));
    if (r.threw || !hasText(c, 'EMERGENCY TOW')) errs.push(`tow threw=${r.threw} has=${hasText(c,'EMERGENCY TOW')}`);
    const s3 = createState({ seed: 7 }); s3.screen = 'debrief';
    s3.settleRows = [{ label: 'SURVEYED BODIES', value: 240 }, { label: 'TIME PENALTY', value: -12 }];
    s3.settleTotal = 597;
    c = makeCtx(); r = safeRun(() => drawScreen(c, s3));
    const debriefHas = allTexts(c).some((t) => t === 'PRESS ENTER · NEXT RUN');
    if (r.threw || !debriefHas) errs.push(`debrief threw=${r.threw} exactNextRun=${debriefHas}`);
    const s4 = createState({ seed: 7 }); s4.screen = 'hangar'; s4.world = buildStubWorld();
    c = makeCtx(); r = safeRun(() => drawScreen(c, s4));
    if (r.threw || !hasText(c, 'HANGAR')) errs.push(`hangar threw=${r.threw} has=${hasText(c,'HANGAR')}`);
    check('screen-states', errs.length === 0, errs.length === 0 ? 'paused/tow/debrief/hangar all ok' : errs.join(' | '));
  }

  // 6. transitions
  {
    const s = createState({ seed: 7 }); s.screen = 'title'; s.meta.guideSeen = false;
    const seq = [];
    const press = () => {
      if (s.screen === 'title') { if (s.meta.guideSeen) s.screen = 'play'; else { s.screen = 'guide'; s.guide = { active: true, step: 0, t: 0 }; } }
      else if (s.screen === 'guide') { s.guide.active = false; s.meta.guideSeen = true; s.screen = 'play'; }
      else if (s.screen === 'debrief') { s.screen = 'hangar'; }
      else if (s.screen === 'hangar' || s.screen === 'tow') { s.screen = 'play'; }
      else if (s.screen === 'paused') { s.screen = 'play'; }
    };
    const settle = () => { s.settleRows = [{ label: 'SURVEYED BODIES', value: 240 }]; s.settleTotal = 240; s.screen = 'debrief'; };
    const step = (name) => { const c = makeCtx(); const r = safeRun(() => drawScreen(c, s)); seq.push(s.screen + (r.threw ? '!' : '')); return !r.threw; };
    let allOk = true;
    allOk = step('start') && allOk; // title
    press(); allOk = step('afterTitle') && allOk; // guide
    press(); allOk = step('afterGuide') && allOk; // play
    settle(); allOk = step('afterSettle') && allOk; // debrief
    press(); allOk = step('afterDebrief') && allOk; // hangar
    const expected = ['title', 'guide', 'play', 'debrief', 'hangar'];
    const got = [seq[0], seq[1], seq[2], seq[3], seq[4]];
    check('transitions', allOk && JSON.stringify(got) === JSON.stringify(expected), `seq=${got.join('>')} expected=${expected.join('>')} allOk=${allOk}`);
  }

  // 7. hud
  {
    const s = hudState();
    const ctx = makeCtx();
    const r = safeRun(() => drawHUD(ctx, s));
    const texts = allTexts(ctx);
    const need = ['FUEL', 'HULL', 'CARGO', 'SCORE', 'SPEED', 'V-WINDOW', 'SECTOR'];
    const missing = need.filter((n) => !texts.some((t) => t.includes(n)));
    // control hint: HUD draws HINT_LINES as individual segments; require the F/R hint lines present
    const hintTargets = HINT_LINES.filter((l) => l.includes('F FUEL') || l.includes('R REPAIR'));
    const hasHint = hintTargets.every((t) => texts.some((x) => x.includes(t)));
    let minPx = Infinity; let fontCount = 0;
    for (const t of ctx.__log.texts) {
      const m = String(t.font || '').match(/([0-9.]+)px/);
      if (m) { fontCount++; const v = parseFloat(m[1]); if (v < minPx) minPx = v; }
    }
    const minOk = fontCount > 0 && minPx >= CFG.HUD_MIN_PX;
    check('hud', !r.threw && missing.length === 0 && hasHint && minOk,
      `threw=${r.threw} missing=${missing.join('|')||'none'} hintFR=${hasHint} minPx=${isFinite(minPx)?minPx:'na'} fontCount=${fontCount} minReq=${CFG.HUD_MIN_PX}`);
  }

  // 8. hud-guard
  {
    const errs = [];
    const c1 = makeCtx();
    let r = safeRun(() => drawHUD(c1, { ship: {}, cam: { x: 0, y: 0, zoom: 1 }, log: [], popups: [], stats: {}, time: 0, runTime: 0 }));
    if (r.threw) errs.push('hud-undefined-world:' + (r.err && r.err.message));
    const screens = ['title', 'guide', 'play', 'paused', 'tow', 'debrief', 'hangar'];
    for (const sc of screens) {
      const st = createState({ seed: 7 }); st.screen = sc; st.world = null;
      const c = makeCtx();
      r = safeRun(() => drawScreen(c, st));
      if (r.threw) errs.push(sc + ':' + (r.err && r.err.message));
    }
    check('hud-guard', errs.length === 0, errs.length === 0 ? `hud+${screens.length}screens ok` : errs.join(' | '));
  }

  // 9. hud-hints
  {
    const s = hudState();
    const hudCtx = makeCtx();
    drawHUD(hudCtx, s);
    const hudTexts = allTexts(hudCtx);
    const sTitle = createState({ seed: 7 }); sTitle.screen = 'title';
    const titleCtx = makeCtx();
    drawScreen(titleCtx, sTitle);
    const titleTexts = allTexts(titleCtx);
    const targets = HINT_LINES.filter((l) => l.includes('F FUEL') || l.includes('R REPAIR'));
    const misses = [];
    for (const t of targets) {
      const inHud = hudTexts.includes(t) || hudTexts.some((x) => x.includes(t));
      const inTitle = titleTexts.includes(t) || titleTexts.some((x) => x.includes(t));
      if (!inHud || !inTitle) misses.push(`${t} hud=${inHud} title=${inTitle}`);
    }
    check('hud-hints', misses.length === 0 && targets.length >= 2, `targets=${targets.length} misses=${misses.length ? misses.join(' ;; ') : 'none'}`);
  }

  // 10. audio-nodes
  {
    const drain = () => new Promise((r) => setTimeout(r, 0));
    unlockAudio();
    setThrust(true);
    await drain();
    await drain();
    const baseline = audioStats().live; // master + the persistent engine bed; no one-shot survives
    setThrust(false);
    setThrust(true);
    await drain();
    // Re-igniting must reuse the one engine, not build a second one.
    const baselineOk = baseline >= 4 && audioStats().live === baseline;
    const events = ['scan','mine','graze','settle','buy','deny','collide','sling','scoop','fuel_dead','tow','fuel_buy','repair_buy','flare_warn','flare_burn','flare_end','storm_hit','reveal','low_fuel','launch'];
    const ctx = window.__fakeAudioCtx;
    for (const name of events) {
      playEvent(name);
      await drain();
      if (ctx) ctx.currentTime += 0.6;
    }
    const after = audioStats();
    const settledOk = after.live === baseline && after.created > baseline;
    // stress: 120 scans
    for (let i = 0; i < 120; i++) { playEvent('scan'); if (ctx) ctx.currentTime += 0.02; }
    await drain();
    await drain();
    const afterStress = audioStats();
    console.log(`baseline=${baseline} created=${after.created} live=${after.live} stressLive=${afterStress.live}`);
    check('audio-nodes', baselineOk && settledOk && afterStress.live === baseline,
      `baseline=${baseline} created=${after.created} live=${after.live} stressLive=${afterStress.live} events=${events.length}`);
  }

  // 11. audio-unknown
  {
    const before = audioStats().live;
    let threw = false;
    try { playEvent('not_a_real_event'); playEvent(undefined); playEvent(null); } catch (e) { threw = true; }
    const after = audioStats().live;
    check('audio-unknown', !threw && after === before, `threw=${threw} before=${before} after=${after}`);
  }

  // 12. audio-scene
  {
    // We may already be unlocked from check 10; still verify setScene behavior.
    setScene('play');
    const a = audioStats().bgm;
    const p1 = audioStats().bedPlays;
    setScene('play');
    const a2 = audioStats().bgm;
    const p2 = audioStats().bedPlays;
    setScene('hangar');
    const b = audioStats().bgm;
    const p3 = audioStats().bedPlays;
    setScene('hangar');
    const b2 = audioStats().bgm;
    const p4 = audioStats().bedPlays;
    // The same scene never re-triggers the bed; only a real bed change asks for a new start.
    const stable = p2 === p1 && p4 === p3;
    const single = audioStats().beds.length <= 1;
    check('audio-scene',
      a === 'bgm_explore' && a2 === 'bgm_explore' && b === 'bgm_hangar' && b2 === 'bgm_hangar' && stable && single,
      `play=${a}/${a2} hangar=${b}/${b2} plays=${p1}/${p2}/${p3}/${p4} beds=${audioStats().beds.length}`);
  }

  // 13. colour-palette
  {
    const allowed = new Set(Object.values(PALETTE).map((c) => String(c).toLowerCase()));
    // gather colours from drawing representative screens and hud
    const ctxs = [];
    const pushDraw = (fn) => { const c = makeCtx(); fn(c); ctxs.push(c); };
    const sHud = hudState();
    pushDraw((c) => drawHUD(c, sHud));
    for (const sc of ['title','guide','paused','tow','debrief','hangar']) {
      const st = createState({ seed: 7 }); st.screen = sc; st.world = buildStubWorld();
      if (sc === 'debrief') { st.settleRows = [{ label:'SURVEYED BODIES', value:240 }, { label:'TIME PENALTY', value:-12 }]; st.settleTotal = 597; }
      pushDraw((c) => drawScreen(c, st));
    }
    const seen = new Set();
    const offenders = [];
    for (const c of ctxs) {
      for (const col of c.__log.colours) {
        const lc = String(col).toLowerCase();
        seen.add(lc);
        if (!allowed.has(lc)) offenders.push(lc);
      }
    }
    const uniqOff = [...new Set(offenders)];
    check('colour-palette', uniqOff.length === 0, `distinct=${seen.size} offenders=${uniqOff.length} sample=${uniqOff.slice(0,5).join('|') || 'none'}`);
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log(`probe-ui: ${results.length} checks, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error('probe-ui: fatal', e && e.stack || e); process.exit(1); });
