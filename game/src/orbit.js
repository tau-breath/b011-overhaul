// DRIFT SURVEY — orbit + gravity + slingshot (pure). Uses CFG and math helpers.
import { CFG } from './config.js';
import { clamp, len } from './math.js';

function wrapToTwoPi(m) {
  const twoPi = Math.PI * 2;
  let x = m % twoPi;
  if (x < 0) x += twoPi;
  return x;
}

// orbit = {cx, cy, a, e, phase, period, inclination?}
export function orbitPos(orbit, t) {
  const cx = Number(orbit && orbit.cx) || 0;
  const cy = Number(orbit && orbit.cy) || 0;
  const a = Number(orbit && orbit.a) || 0;
  let e = Number(orbit && orbit.e);
  if (!isFinite(e)) e = 0;
  e = clamp(e, 0, 0.95);
  let period = Number(orbit && orbit.period);
  if (!(period > 0)) period = 1;
  let phase = Number(orbit && orbit.phase);
  if (!isFinite(phase)) phase = 0;
  let incline = Number(orbit && orbit.inclination);
  if (!isFinite(incline)) incline = 0;

  // Mean anomaly M = 2*PI*(t/period + phase); keep phase part in [0,2PI) by wrapping
  const raw = (Number(t) || 0) / period + phase;
  const fracTurns = raw - Math.floor(raw);
  const M = wrapToTwoPi(Math.PI * 2 * fracTurns);

  // Solve Kepler: M = E - e*sin(E) by Newton, start E = M + e*sin(M)
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 8; i++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    const dE = f / fp;
    E -= dE;
    if (Math.abs(dE) < 1e-10) break;
  }

  // Orbital frame
  const px = a * (Math.cos(E) - e);
  const py = a * Math.sqrt(1 - e * e) * Math.sin(E);

  // Rotate by incline
  const cosI = Math.cos(incline);
  const sinI = Math.sin(incline);
  const rx = px * cosI - py * sinI;
  const ry = px * sinI + py * cosI;

  return { x: cx + rx, y: cy + ry };
}

export function orbitPath(orbit, t, seconds, samples) {
  const n = Math.max(2, Math.floor(Number(samples) || 2));
  const dur = Number(seconds) || 0;
  const t0 = Number(t) || 0;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const tt = t0 + (dur * i) / (n - 1);
    pts.push(orbitPos(orbit, tt));
  }
  return pts;
}

export function gravityAt(celestials, p) {
  let ax = 0;
  let ay = 0;
  if (!Array.isArray(celestials) || !p) {
    return { ax: 0, ay: 0, inWell: false, well: Infinity };
  }
  let bestWell = Infinity;
  let inWell = false;
  for (let i = 0; i < celestials.length; i++) {
    const body = celestials[i];
    if (!body) continue;
    const mu = Number(body.mu);
    if (!(isFinite(mu) && mu > 0)) continue;
    const dx = Number(body.x || 0) - Number(p.x || 0);
    const dy = Number(body.y || 0) - Number(p.y || 0);
    const r2 = dx * dx + dy * dy;
    const rMin = (Number(body.r) || 0) + 6;
    const r = Math.max(Math.sqrt(r2), rMin, 1);
    const magRaw = mu / (r * r);
    const m = Math.min(magRaw, CFG.GRAV_CAP);
    const invR = 1 / r;
    ax += dx * invR * m;
    ay += dy * invR * m;

    // well radius by kind
    const kind = body.kind;
    let wellR = 160;
    if (kind === 'star') wellR = CFG.WELL_STAR;
    else if (kind === 'planet') wellR = CFG.WELL_PLANET;
    else if (kind === 'comet') wellR = 200;
    else if (kind === 'belt') wellR = 140;
    const distP = Math.sqrt(r2); // actual distance (before clamp floor effect) is better for entering well? use unclamped r2 distance
    const dActual = Math.sqrt(r2);
    if (dActual <= wellR) {
      inWell = true;
      if (wellR < bestWell) bestWell = wellR;
    }
  }
  if (!inWell) bestWell = Infinity;
  return { ax, ay, inWell, well: bestWell };
}

// Game formula (not astrodynamics): returns dv (u/s) added along ship velocity, banded flag.
export function slingshotDeltaV(ship, body, rp, thetaIn) {
  const R = Math.max(1, Number(body && body.r) || 1);
  const rpN = Number(rp);
  if (!(rpN > R)) return { dv: 0, banded: false };

  const vx = Number(ship && ship.vx) || 0;
  const vy = Number(ship && ship.vy) || 0;
  const v = Math.hypot(vx, vy);
  const rIdeal = R + CFG.SLING_BAND * 0.5;
  const bandTol = CFG.SLING_BAND + (ship && ship.slingTuner ? CFG.SLING_TUNER_BONUS : 0);
  const banded = Math.abs(rpN - rIdeal) < bandTol;

  // Shape factors
  const rp2 = rpN * rpN;
  const R2 = R * R;
  const lateral = (2 * rpN * R) / (rp2 + R2); // 1.0 at rp==R, falls off
  const speed = clamp(v / 160, 0, 1);
  const cosT = Math.cos(Number(thetaIn) || 0);
  const angle = 0.25 + 0.75 * Math.max(0, cosT);
  const raw = CFG.SLING_MAX * lateral * speed * angle * (banded ? 1 : 0.45);
  const dv = clamp(raw, 0, CFG.SLING_MAX);
  return { dv, banded };
}
