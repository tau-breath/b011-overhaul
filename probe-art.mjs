import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const ROOT = process.cwd();
const PW_PATH = process.env.ART_PROBE_PATCHRIGHT || '/data/home/makefun-tools/node_modules/patchright/index.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readText(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function fail(name, detail) { console.log(`FAIL ${name} ${detail}`); }
function pass(name, detail) { console.log(`PASS ${name} ${detail}`); }

// ---------- section 6: PNG helper ----------
function crc32(buf) {
  let c = ~0 >>> 0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (~c) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function makePng16() {
  const w = 16, h = 16;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // RGBA
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y += 1) {
    const row = y * (1 + w * 4);
    raw[row] = 0; // filter
    for (let x = 0; x < w; x += 1) {
      const t = (x + y) / ((w - 1) + (h - 1));
      const r = Math.round(90 * (1 - t));
      const g = Math.round(20 * (1 - t));
      const b = Math.round(140 * (1 - t) + 10);
      const a = Math.round(220 - t * 120);
      const off = row + 1 + x * 4;
      raw[off] = r; raw[off + 1] = g; raw[off + 2] = b; raw[off + 3] = a;
    }
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}
const PROBE_PNG = makePng16();
const PROBE_MANIFEST = Buffer.from('{"images":{"nebula_bg":"images/nebula_bg.png"}}');

// ---------- section 1: static source checks ----------
function runStaticChecks() {
  const results = [];
  const spaceSrc = readText('game/src/render/space.js');
  const shipSrc = readText('game/src/render/ship.js');
  const files = [['space.js', spaceSrc], ['ship.js', shipSrc]];

  // c1: source-space (no hex colour literal)
  const hexRe = /#[0-9a-fA-F]{3,8}\b/g;
  const hexOff = [];
  for (const [name, src] of files) {
    const m = src.match(hexRe);
    if (m) hexOff.push(`${name}:${m.join(',')}`);
  }
  results.push({ name: 'source-space', ok: hexOff.length === 0, detail: hexOff.length === 0 ? 'no hex literals' : hexOff.join(' | ') });

  // c2: source-purity (no Math.random, no setTimeout, no setInterval, no Date.now)
  const bad = [];
  for (const [name, src] of files) {
    if (/\bMath\.random\s*\(/.test(src)) bad.push(`${name}:Math.random`);
    if (/\bsetTimeout\s*\(/.test(src)) bad.push(`${name}:setTimeout`);
    if (/\bsetInterval\s*\(/.test(src)) bad.push(`${name}:setInterval`);
    if (/\bDate\.now\s*\(/.test(src)) bad.push(`${name}:Date.now`);
  }
  results.push({ name: 'source-purity', ok: bad.length === 0, detail: bad.length === 0 ? 'no random/timers/Date.now' : bad.join(' | ') });

  // c3: source-exports (+ imports only from ../config.js ../assets.js)
  const expOk = /export\s+function\s+drawSpace\b/.test(spaceSrc)
    && /export\s+const\s+artStats\b/.test(spaceSrc)
    && /export\s+function\s+drawShip\b/.test(shipSrc)
    && /export\s+const\s+shipStats\b/.test(shipSrc);
  const allowed = new Set(['../config.js', '../assets.js']);
  const impOff = [];
  for (const [name, src] of files) {
    const re = /from\s+'([^']+)'/g;
    let m;
    while ((m = re.exec(src))) { if (!allowed.has(m[1])) impOff.push(`${name}:${m[1]}`); }
  }
  const ok = expOk && impOff.length === 0;
  const detail = ok ? 'exports+imports ok' : `exports=${expOk} badImports=${impOff.join(',') || 'none'}`;
  results.push({ name: 'source-exports', ok, detail });
  return results;
}

// ---------- section 3: harness HTML ----------
const HARNESS = `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;background:#000;overflow:hidden}canvas{display:block;width:1280px;height:800px}</style>
</head><body><canvas id="c" width="1280" height="800"></canvas></body></html>`;

// Harness setup runs via page.evaluate (dynamic import) to avoid relying on page script execution.
async function setupHarness(page) {
  return page.evaluate(async () => {
    const { PALETTE } = await import('/game/src/config.js');
    const { drawSpace, artStats } = await import('/game/src/render/space.js');
    const { drawShip, shipStats } = await import('/game/src/render/ship.js');
    const { loadAssets, getImage } = await import('/game/src/assets.js');

    window.__artErrors = [];
    window.addEventListener('error', (e) => window.__artErrors.push(String(e.message || e.error || e)));
    window.addEventListener('unhandledrejection', (e) => window.__artErrors.push(String(e.reason || e)));

    const canvas = document.getElementById('c');
    const ctx = canvas.getContext('2d');
    const allowed = new Set(Object.values(PALETTE).map((v) => String(v).toUpperCase()));
    const offenders = new Set();
    let shadowSets = 0;

    function installProp(name, onSet) {
      const proto = CanvasRenderingContext2D.prototype;
      const orig = Object.getOwnPropertyDescriptor(proto, name);
      if (!orig || !orig.set || !orig.get) return;
      Object.defineProperty(proto, name, {
        get() { return orig.get.call(this); },
        set(v) { try { onSet(v); } catch (_) {} return orig.set.call(this, v); },
        configurable: true, enumerable: orig.enumerable,
      });
    }
    installProp('fillStyle', (v) => { if (typeof v === 'string') { if (!allowed.has(v.toUpperCase())) offenders.add(String(v)); } });
    installProp('strokeStyle', (v) => { if (typeof v === 'string') { if (!allowed.has(v.toUpperCase())) offenders.add(String(v)); } });
    installProp('shadowColor', (v) => { if (typeof v === 'string') { if (!allowed.has(v.toUpperCase())) offenders.add(String(v)); } });
    installProp('shadowBlur', (v) => { if (typeof v === 'number' && v > 0) shadowSets += 1; });

    const gate = { x: 0, y: 0, r: 70 };
    const bodies = [
      {id:'b0',kind:'star',name:'VELA',x:-900,y:0,r:90,mu:600000,orbit:null,revealed:true,surveyed:true,resource:'plasma',rich:false},
      {id:'b1',kind:'planet',name:'ASH BELT',x:-120,y:-380,r:52,mu:18000,orbit:{cx:-900,cy:0,a:620,e:0.22,phase:0.10,period:44,inclination:0.18},revealed:true,surveyed:true,resource:'metal',rich:true},
      {id:'b2',kind:'planet',name:'ORISON B',x:420,y:260,r:44,mu:18000,orbit:{cx:-900,cy:0,a:1180,e:0.12,phase:0.55,period:96,inclination:-0.10},revealed:true,surveyed:false,resource:'gas',rich:false},
      {id:'b3',kind:'comet',name:'KESTREL',x:-300,y:520,r:16,mu:2000,orbit:{cx:-900,cy:0,a:1520,e:0.62,phase:0.33,period:150,inclination:0.05},revealed:true,surveyed:false,resource:'ice',rich:false},
      {id:'b4',kind:'belt',name:'NOVA DRIFT',x:640,y:-520,r:22,mu:1000,orbit:{cx:-900,cy:0,a:1760,e:0.15,phase:0.72,period:190,inclination:0.0},revealed:true,surveyed:true,resource:'silicate',rich:false},
      {id:'b5',kind:'planet',name:'THALIA',x:900,y:640,r:60,mu:18000,orbit:{cx:-900,cy:0,a:2100,e:0.08,phase:0.9,period:230,inclination:0.0},revealed:false,surveyed:false,resource:'metal',rich:false},
      {id:'b6',kind:'belt',name:'MORROW',x:-1400,y:-700,r:18,mu:1000,orbit:{cx:-900,cy:0,a:2400,e:0.2,phase:0.2,period:260,inclination:0.1},revealed:false,surveyed:false,resource:'silicate',rich:false},
    ];
    const hotspots = [];
    let hi = 0;
    for (let bi = 0; bi < bodies.length; bi += 1) {
      const b = bodies[bi];
      if (b.kind === 'star') continue;
      for (let k = 0; k < 2; k += 1) {
        const a = (k / 2) * Math.PI * 2 + 0.4;
        hotspots.push({ id: 'h' + (hi++), bodyId: b.id, x: b.x + Math.cos(a) * 70, y: b.y + Math.sin(a) * 70, r: 34, vStar: 165 + ((hi * 37) % 131), rich: hi % 2 === 0, cooldown: hi === 1 ? 3.4 : hi === 2 ? 1.2 : 0 });
      }
    }
    const world = {
      seed: 7, time: 0, gate, bodies, hotspots,
      contracts: [{id:'c1',bodyId:'b2',reward:180,done:false}],
      route: 'A', routes: {A:{id:'A',bodyId:'b1'}, B:{id:'B',bodyId:'b2'}},
      scan: {active:true,t:0.2,radius:520,revealed:[]}, dockReady: true,
      flare: {state:'burn',t:1.1,radius:96}, storm: {x:820,y:-660,r:220,vx:8,vy:-4}, events: [],
    };
    const ship = { x:0,y:0,vx:228,vy:0,angle:0,fuel:74,hull:86,credit:24,cargo:{units:18,value:96}, thrusting:true,invuln:0,heatShield:false,heatShieldUsed:false,gravAnchor:false,cargoClamp:false,slingTuner:false,grazes:0,distance:0 };
    let cam = { x: 0, y: 0, zoom: 1 };

    function fnv1a(bytes) {
      let h = 0x811c9dc5;
      for (let i = 0; i < bytes.length; i += 1) { h ^= bytes[i]; h = Math.imul(h, 0x01000193) >>> 0; }
      return ('0000000' + h.toString(16)).slice(-8);
    }

    window.__art = {
      reset() { offenders.clear(); shadowSets = 0; },
      setCam(z) { cam = { x: 0, y: 0, zoom: z }; },
      paint(t) {
        shadowSets = 0;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        drawSpace(ctx, world, cam, t);
        drawShip(ctx, ship, cam, t);
        return { shadowSets, spaceBloom: artStats.bloom, shipBloom: shipStats.bloom, particles: shipStats.particles };
      },
      offendersArray() { return [...offenders]; },
      perf(frames) {
        for (let i = 0; i < 10; i += 1) this.paint(1 + i / 60);
        const t0 = performance.now();
        for (let i = 0; i < frames; i += 1) this.paint(2 + i / 60);
        return (performance.now() - t0) / frames;
      },
      serialize() {
        this.paint(3.0); this.paint(3.0);
        const data = ctx.getImageData(540, 300, 200, 200).data;
        const n = Math.min(20000, data.length);
        return { checksum: fnv1a(data.slice(0, n)), dpr: window.devicePixelRatio || 1 };
      },
      spaceOnly(t) { ctx.setTransform(1, 0, 0, 1, 0, 0); drawSpace(ctx, world, cam, t); },
      spaceChecksum() {
        this.spaceOnly(5.0);
        this.spaceOnly(5.0);
        const data = ctx.getImageData(540, 300, 200, 200).data;
        return fnv1a(data.slice(0, Math.min(20000, data.length)));
      },
      silhouette() {
        // Measured away from the gate so the hexagon cannot pollute the mask.
        const sx = 600, sy = 300;
        ship.x = sx; ship.y = sy; ship.angle = 0;
        cam = { x: sx, y: sy, zoom: 0.55 };
        this.paint(2.0);
        const off = document.createElement('canvas'); off.width = 768; off.height = 480;
        const octx = off.getContext('2d'); octx.drawImage(canvas, 0, 0, 768, 480);
        const img = octx.getImageData(384 - 24, 240 - 24, 48, 48).data;
        const colMin = new Array(48).fill(99);
        const colMax = new Array(48).fill(-1);
        let count = 0, minX = 99, maxX = -1, minY = 99, maxY = -1;
        for (let y = 0; y < 48; y += 1) {
          for (let x = 0; x < 48; x += 1) {
            const idx = (y * 48 + x) * 4; const r = img[idx], g = img[idx + 1], b = img[idx + 2];
            if (r < 90 && g > 170 && b > 170) {
              count += 1;
              if (y < colMin[x]) colMin[x] = y;
              if (y > colMax[x]) colMax[x] = y;
              if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
            }
          }
        }
        // Delta check: the wing band behind the centre is tall, the nose band ahead of it is a point.
        function span(from, to) {
          let sum = 0, n = 0;
          for (let x = from; x <= to; x += 1) {
            if (colMax[x] >= 0) { sum += colMax[x] - colMin[x] + 1; n += 1; }
          }
          return n > 0 ? sum / n : 0;
        }
        const rear = span(10, 18);
        const nose = span(32, 40);
        const bboxW = count > 0 ? (maxX - minX + 1) : 0;
        const maskHeight = count > 0 ? (maxY - minY + 1) : 0;
        ship.x = 0; ship.y = 0;
        return { count, bboxW, ratio: rear / Math.max(1, nose), maskHeight, rear, nose };
      },
      hasNebula() { return getImage('nebula_bg') !== null; },
    };

    window.__artReady = false;
    await loadAssets();
    window.__artReady = true;
    return true;
  });
}

// ---------- section 2: static server ----------
const mime = { '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
let useProbeManifest = false;

function startServer() {
  const server = http.createServer((req, res) => {
    try {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      const p = u.pathname;
      if (p === '/probe.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(HARNESS);
        return;
      }
      if ((p === '/game/assets/manifest.json' || p === '/assets/manifest.json') && useProbeManifest) {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(PROBE_MANIFEST);
        return;
      }
      if (p === '/game/assets/images/nebula_bg.png' || p === '/assets/images/nebula_bg.png') {
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
        res.end(PROBE_PNG);
        return;
      }
      if (p.startsWith('/game/') || p.startsWith('/assets/')) {
        const rel = p.startsWith('/game/') ? p.slice(1) : path.join('game', p.slice(1));
        const full = path.normalize(path.join(ROOT, rel));
        const gameRoot = path.join(ROOT, 'game');
        if (!full.startsWith(gameRoot)) { res.writeHead(403); res.end('forbidden'); return; }
        if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
        const ext = path.extname(full).toLowerCase();
        res.writeHead(200, { 'content-type': mime[ext] || 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(fs.readFileSync(full));
        return;
      }
      res.writeHead(404); res.end('not found');
    } catch (e) {
      res.writeHead(500); res.end(String(e && e.message || e));
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const addr = server.address();
    resolve({ server, base: `http://127.0.0.1:${addr.port}` });
  }));
}

// ---------- section 4 + 5: drive page and checks ----------
async function main() {
  const staticResults = runStaticChecks();
  for (const r of staticResults) (r.ok ? pass : fail)(r.name, r.detail);
  let failed = staticResults.filter((r) => !r.ok).length;
  let passed = staticResults.filter((r) => r.ok).length;

  let chromium;
  try {
    ({ chromium } = await import(PW_PATH));
  } catch (e) {
    fail('c-runtime', `cannot import patchright at ${PW_PATH}: ${e && e.message || e}`);
    console.log(`probe-art: ${passed} checks passed`);
    process.exit(1);
  }

  const { server, base } = await startServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const version = browser.version();
    console.log(`probe-art: headless (chromium ${version})`);

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(base + '/probe.html', { waitUntil: 'load' });
    await setupHarness(page);

    // c-palette: offenders after paints at both zooms (union)
    const paletteRes = await page.evaluate(() => {
      window.__art.reset();
      window.__art.setCam(0.55);
      for (let i = 0; i < 3; i += 1) window.__art.paint(1.0 + i * 0.1);
      window.__art.setCam(1.35);
      for (let i = 0; i < 3; i += 1) window.__art.paint(2.0 + i * 0.1);
      return { offenders: window.__art.offendersArray() };
    });
    const paletteOk = paletteRes.offenders.length === 0;
    (paletteOk ? pass : fail)('c-palette', paletteOk ? '0 offenders at zoom 0.55/1.35' : `offenders=${paletteRes.offenders.slice(0,5).join(',')}`);
    paletteOk ? passed++ : failed++;

    // c-bloom: max over both zooms
    const bloomRes = await page.evaluate(() => {
      function measure(z) {
        window.__art.setCam(z);
        const r = window.__art.paint(4.0);
        return { shadowSets: r.shadowSets, spaceBloom: r.spaceBloom, shipBloom: r.shipBloom, total: r.spaceBloom + r.shipBloom };
      }
      const a = measure(0.55);
      const b = measure(1.35);
      const maxShadow = Math.max(a.shadowSets, b.shadowSets);
      const maxTotal = Math.max(a.total, b.total);
      const maxSpace = Math.max(a.spaceBloom, b.spaceBloom);
      const maxShip = Math.max(a.shipBloom, b.shipBloom);
      return { maxShadow, maxTotal, maxSpace, maxShip, a, b };
    });
    const bloomOk = bloomRes.maxShadow <= 40 && bloomRes.maxTotal <= 40;
    (bloomOk ? pass : fail)('c-bloom', `shadowSets=${bloomRes.maxShadow} bloom=${bloomRes.maxTotal} (space=${bloomRes.maxSpace} ship=${bloomRes.maxShip})`);
    bloomOk ? passed++ : failed++;

    // c-silhouette (also produces the 1280 screenshot after this frame)
    const sil = await page.evaluate(() => window.__art.silhouette());
    const silOk = sil.count >= 60 && sil.bboxW >= 12 && sil.ratio >= 1.60;
    (silOk ? pass : fail)('c-silhouette', `count=${sil.count} bboxW=${sil.bboxW} taper=${sil.ratio.toFixed(2)} maskH=${sil.maskHeight} rearSpan=${sil.rear.toFixed(1)} noseSpan=${sil.nose.toFixed(1)}`);
    silOk ? passed++ : failed++;

    // save proof images (1280 after silhouette frame)
    await page.screenshot({ path: '/tmp/probe-art-1280.png', clip: { x: 0, y: 0, width: 1280, height: 800 } });
    const dataUrl = await page.evaluate(() => {
      const src = document.getElementById('c');
      const off = document.createElement('canvas');
      off.width = 768; off.height = 480;
      const o = off.getContext('2d');
      o.drawImage(src, 0, 0, 768, 480);
      return off.toDataURL('image/png');
    });
    const b64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    fs.writeFileSync('/tmp/probe-art-768.png', Buffer.from(b64, 'base64'));
    console.log('proof: /tmp/probe-art-1280.png /tmp/probe-art-768.png');

    // c-frame
    const perfMs = await page.evaluate(() => window.__art.perf(100));
    const frameOk = perfMs < 8.0;
    (frameOk ? pass : fail)('c-frame', `mean=${perfMs.toFixed(2)}ms over 100 frames`);
    frameOk ? passed++ : failed++;

    // c-determinism (spaceOnly to avoid ship trail state)
    const det = await page.evaluate(() => {
      const a = window.__art.spaceChecksum();
      const b = window.__art.spaceChecksum();
      return { a, b };
    });
    const detOk = det.a === det.b;
    (detOk ? pass : fail)('c-determinism', `a=${det.a} b=${det.b}`);
    detOk ? passed++ : failed++;

    // c-particles
    const part = await page.evaluate(() => {
      window.__art.setCam(1.0);
      const r = window.__art.paint(6.0);
      return { particles: r.particles };
    });
    const partOk = part.particles <= 48;
    (partOk ? pass : fail)('c-particles', `particles=${part.particles}`);
    partOk ? passed++ : failed++;

    // collect errors from first page
    const pageErrors1 = await page.evaluate(() => window.__artErrors.slice());

    // c-image: restart page with probe manifest enabled
    useProbeManifest = true;
    const page2 = await context.newPage();
    await page2.goto(base + '/probe.html', { waitUntil: 'load' });
    await setupHarness(page2);
    const imgRes = await page2.evaluate(() => {
      window.__art.reset();
      for (let i = 0; i < 3; i += 1) window.__art.paint(1.0 + i * 0.1);
      return { hasNebula: window.__art.hasNebula(), offenders: window.__art.offendersArray(), errors: window.__artErrors.slice() };
    });
    const imgOk = imgRes.hasNebula && imgRes.offenders.length === 0 && imgRes.errors.length === 0;
    const imgDetail = `hasNebula=${imgRes.hasNebula} offenders=${imgRes.offenders.length} errors=${imgRes.errors.length}`;
    (imgOk ? pass : fail)('c-image', imgDetail);
    imgOk ? passed++ : failed++;

    const pageErrors2 = imgRes.errors;
    await page2.close();
    await context.close();

    // c-errors (both pages)
    const allErrs = [...pageErrors1, ...pageErrors2];
    const errOk = allErrs.length === 0;
    (errOk ? pass : fail)('c-errors', errOk ? 'no page errors' : `errors=${allErrs.slice(0,3).join(' | ')}`);
    errOk ? passed++ : failed++;

  } finally {
    if (browser) try { await browser.close(); } catch (_) {}
    await new Promise((r) => server.close(() => r()));
  }

  const total = passed + failed;
  console.log(`probe-art: ${passed} checks passed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.log(`FAIL c-runtime ${e && e.stack || e}`);
  console.log('probe-art: 0 checks passed');
  process.exit(1);
});
