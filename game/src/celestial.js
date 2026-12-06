import { fbm2, fbm3, ridged3, worley3, hashString, seededRandom, hash3i } from './noise.js';

const TAU = Math.PI * 2;
const bodyCache = new Map();
const starCache = new Map();

const LIGHT = normalize3(1.0, 0.0, 0.58);
const LIGHT2 = normalize2(1.0, 0.0);

const PALETTES = {
  gas: {
    rim: [0.92, 0.72, 0.48],
    atmo: [0.95, 0.74, 0.52],
    halo: 0.45,
    hasAtmosphere: true,
    ramp: [
      [0x26 / 255, 0x1C / 255, 0x18 / 255],
      [0x6E / 255, 0x4E / 255, 0x3B / 255],
      [0xC4 / 255, 0x9A / 255, 0x74 / 255],
      [0xE8 / 255, 0xD6 / 255, 0xBE / 255],
    ],
  },
  rock: {
    rim: [0.78, 0.72, 0.64],
    atmo: [0.78, 0.72, 0.64],
    halo: 0.18,
    hasAtmosphere: false,
    ramp: [
      [0x1D / 255, 0x1C / 255, 0x1B / 255],
      [0x49 / 255, 0x45 / 255, 0x3F / 255],
      [0x7D / 255, 0x75 / 255, 0x6A / 255],
      [0xAD / 255, 0xA3 / 255, 0x95 / 255],
    ],
  },
  desert: {
    rim: [0.95, 0.74, 0.45],
    atmo: [0.95, 0.74, 0.45],
    halo: 0.25,
    hasAtmosphere: false,
    ramp: [
      [0x3A / 255, 0x24 / 255, 0x14 / 255],
      [0x7A / 255, 0x4E / 255, 0x2A / 255],
      [0xB0 / 255, 0x7A / 255, 0x45 / 255],
      [0xE2 / 255, 0xB8 / 255, 0x7C / 255],
    ],
  },
  ice: {
    rim: [0.72, 0.90, 1.0],
    atmo: [0.72, 0.90, 1.0],
    halo: 0.45,
    hasAtmosphere: true,
    ramp: [
      [0x7A / 255, 0xA8 / 255, 0xBE / 255],
      [0x9B / 255, 0xC2 / 255, 0xD6 / 255],
      [0xD5 / 255, 0xEC / 255, 0xF4 / 255],
      [0xF4 / 255, 0xFB / 255, 0xFF / 255],
    ],
  },
  ocean: {
    rim: [0.45, 0.78, 1.0],
    atmo: [0.45, 0.78, 1.0],
    halo: 0.45,
    hasAtmosphere: true,
    ramp: [
      [0x08 / 255, 0x1D / 255, 0x36 / 255],
      [0x0E / 255, 0x2E / 255, 0x4A / 255],
      [0x45 / 255, 0x54 / 255, 0x38 / 255],
      [0x8A / 255, 0x79 / 255, 0x5D / 255],
    ],
  },
  hostile: {
    rim: [1.0, 0.35, 0.45],
    atmo: [1.0, 0.35, 0.45],
    halo: 0.30,
    hasAtmosphere: true,
    ramp: [
      [0x0F / 255, 0x11 / 255, 0x17 / 255],
      [0x24 / 255, 0x28 / 255, 0x34 / 255],
      [0x38 / 255, 0x2A / 255, 0x34 / 255],
      [0x5A / 255, 0x2E / 255, 0x3A / 255],
    ],
  },
  station: {
    rim: [0.72, 0.88, 0.98],
    atmo: [0.72, 0.88, 0.98],
    halo: 0.12,
    hasAtmosphere: false,
    ramp: [
      [0x45 / 255, 0x56 / 255, 0x60 / 255],
      [0x6D / 255, 0x85 / 255, 0x93 / 255],
      [0x9B / 255, 0xB4 / 255, 0xC2 / 255],
      [0xCF / 255, 0xE9 / 255, 0xF5 / 255],
    ],
  },
};

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1));
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerp3(a, b, t, out) {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}

function sampleRamp(ramp, t) {
  const tt = clamp01(t);
  const n = ramp.length - 1;
  const f = tt * n;
  const i = Math.min(n - 1, Math.floor(f));
  const local = f - i;
  return [
    lerp(ramp[i][0], ramp[i + 1][0], local),
    lerp(ramp[i][1], ramp[i + 1][1], local),
    lerp(ramp[i][2], ramp[i + 1][2], local),
  ];
}

function normalize3(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

function normalize2(x, y) {
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
}

function dot3(ax, ay, az, bx, by, bz) {
  return ax * bx + ay * by + az * bz;
}

function rotateY(v, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c };
}

function rotateX(v, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x, y: v.y * c - v.z * s, z: v.y * s + v.z * c };
}

function rotateTilt(v, tilt) {
  // Two-axis rotation to avoid obvious pole alignment.
  return rotateX(rotateY(v, tilt), tilt * 0.53);
}

function dither(v, seed, px, py) {
  // Deterministic tiny dither in [-1.5,1.5] / 255.
  const n = hash3i(px, py, 0, seed);
  return v + (n - 0.5) * (3 / 255);
}

function getScale() {
  if (typeof window !== 'undefined' && window.devicePixelRatio) {
    return Math.min(2, Math.max(1, window.devicePixelRatio));
  }
  return 1;
}

function craterMask(p, center, radius) {
  // Chord distance on unit sphere.
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  const dz = p.z - center.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  return 1 - smoothstep(radius * 0.72, radius * 1.05, d);
}

function makeCraters(seed, count) {
  const rand = seededRandom(seed ^ 0xA53C9E1);
  const craters = [];
  for (let i = 0; i < count; i += 1) {
    // Uniform point on sphere.
    const u = rand() * 2 - 1;
    const t = rand() * TAU;
    const r = Math.sqrt(Math.max(0, 1 - u * u));
    const center = { x: r * Math.cos(t), y: u, z: r * Math.sin(t) };
    const radius = 0.05 + rand() * 0.12;
    craters.push({ center, radius });
  }
  return craters;
}

function albedoForBody(body, n, tilt) {
  const kind = body.kind;
  const seed = hashString(body.id);
  const p = rotateTilt(n, tilt);
  const out = [0, 0, 0];

  if (kind === 'gas') {
    const warp = (fbm3(p.x * 2.4, p.y * 2.4, p.z * 2.4, seed, 4) - 0.5) * 0.55;
    const py = p.y + warp;
    const band = 0.5 + 0.5 * Math.sin(py * 13.0);
    const zonal = fbm2(Math.atan2(p.x, p.z) * 2.0, py * 11.0, seed + 7, 3) * 0.35;
    let v = clamp01(band * 0.72 + zonal * 0.55);
    v = clamp01((v - 0.5) * 1.25 + 0.5); // raise band contrast
    const base = sampleRamp(PALETTES.gas.ramp, v);
    out[0] = base[0]; out[1] = base[1]; out[2] = base[2];
    // Storms: one main + one smaller oval
    const storms = [
      { lon: (seed % 6283) / 1000, lat: 0.25 + ((seed >>> 8) % 1000) / 5000, sx: 1.0, sy: 1.7, r0: 0.10, r1: 0.26, strength: 1.0 },
      { lon: ((seed + 1999) % 6283) / 1000, lat: -0.22 - ((seed >>> 14) % 1000) / 7000, sx: 1.2, sy: 1.5, r0: 0.06, r1: 0.14, strength: 0.75 },
    ];
    for (const st of storms) {
      const sc = { x: Math.cos(st.lat) * Math.cos(st.lon), y: Math.sin(st.lat), z: Math.cos(st.lat) * Math.sin(st.lon) };
      const sdx = (p.x - sc.x) * st.sx;
      const sdy = (p.y - sc.y) * st.sy;
      const sdz = (p.z - sc.z) * st.sx;
      const sd = Math.sqrt(sdx * sdx + sdy * sdy + sdz * sdz);
      const storm = 1 - smoothstep(st.r0, st.r1, sd);
      const rim = smoothstep(st.r1 * 0.6, st.r1 * 0.9, sd) * (1 - smoothstep(st.r1 * 0.9, st.r1 * 1.1, sd));
      const swirl = 0.5 + 0.5 * Math.sin(Math.atan2(sdy, sdx + sdz * 0.4) * 4.0 + sd * 18.0);
      if (storm > 0) {
        const k = st.strength;
        out[0] = lerp(out[0], 0.82, storm * 0.45 * k);
        out[1] = lerp(out[1], 0.62, storm * 0.45 * k);
        out[2] = lerp(out[2], 0.50, storm * 0.45 * k);
        out[0] = lerp(out[0], 0.95, rim * 0.55 * k);
        out[1] = lerp(out[1], 0.88, rim * 0.55 * k);
        out[2] = lerp(out[2], 0.76, rim * 0.55 * k);
        out[0] += swirl * storm * 0.05 * k;
        out[1] += swirl * storm * 0.04 * k;
        out[2] += swirl * storm * 0.03 * k;
      }
    }
    return out;
  }

  if (kind === 'rock' || kind === 'desert') {
    const pal = PALETTES[kind].ramp;
    const n1 = fbm3(p.x * 3.0, p.y * 3.0, p.z * 3.0, seed, 5);
    const n2 = ridged3(p.x * 9.0, p.y * 9.0, p.z * 9.0, seed + 2, 3);
    const n3 = fbm3(p.x * 9.0, p.y * 9.0, p.z * 9.0, seed + 19, 2); // higher-frequency albedo
    let v = clamp01(n1 * 0.50 + n2 * 0.35 + n3 * 0.15);
    // raise mid-tone contrast by 15%
    v = clamp01((v - 0.5) * 1.15 + 0.5);
    const base = sampleRamp(pal, v);
    out[0] = base[0]; out[1] = base[1]; out[2] = base[2];
    const craterCount = 18 + (seed % 9); // 18-26
    const rand = seededRandom(seed ^ 0xA53C9E1);
    for (let i = 0; i < craterCount; i += 1) {
      const u = rand() * 2 - 1;
      const t = rand() * TAU;
      const rr = Math.sqrt(Math.max(0, 1 - u * u));
      const center = { x: rr * Math.cos(t), y: u, z: rr * Math.sin(t) };
      const radius = 0.03 + rand() * 0.13; // 0.03-0.16
      const dx = p.x - center.x;
      const dy = p.y - center.y;
      const dz = p.z - center.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > radius * 1.2) continue;
      const floor = 1 - smoothstep(0.0, radius * 0.78, d);
      const rim = smoothstep(radius * 0.72, radius * 0.9, d) * (1 - smoothstep(radius * 0.9, radius * 1.05, d));
      const radial = { x: dx / (d || 1), y: dy / (d || 1), z: dz / (d || 1) };
      const wall = dot3(radial.x, radial.y, radial.z, LIGHT.x, LIGHT.y, LIGHT.z);
      const shadow = smoothstep(0.15, -0.35, wall) * floor;
      const highlight = smoothstep(-0.05, 0.45, wall) * rim;
      out[0] = lerp(out[0], out[0] * 0.58, floor * 0.75);
      out[1] = lerp(out[1], out[1] * 0.58, floor * 0.75);
      out[2] = lerp(out[2], out[2] * 0.58, floor * 0.75);
      out[0] = lerp(out[0], out[0] * 0.72, shadow * 0.35);
      out[1] = lerp(out[1], out[1] * 0.72, shadow * 0.35);
      out[2] = lerp(out[2], out[2] * 0.72, shadow * 0.35);
      out[0] += highlight * 0.12;
      out[1] += highlight * 0.11;
      out[2] += highlight * 0.10;
    }
    if (kind === 'desert') {
      // 6-8 dark canyon streaks following a noise ridge
      for (let i = 0; i < 7; i += 1) {
        const a = (seed % 1000) / 1000 * 3.0 + i * 0.45;
        const dir = { x: Math.cos(a), y: 0.25 + (i % 3) * 0.1, z: Math.sin(a) };
        // project onto tangent-ish space by measuring distance to a great-circle-like band
        const dotv = p.x * dir.x + p.y * dir.y + p.z * dir.z;
        const cxp = p.x - dotv * dir.x;
        const cyp = p.y - dotv * dir.y;
        const czp = p.z - dotv * dir.z;
        const dline = Math.sqrt(cxp * cxp + cyp * cyp + czp * czp);
        const wobble = fbm3(p.x * 4 + i, p.y * 4, p.z * 4 + i, seed + 77 + i, 2) * 0.06;
        const canyon = 1 - smoothstep(0.02 + wobble, 0.07 + wobble, dline);
        const ridgeGate = smoothstep(0.45, 0.7, ridged3(p.x * 2.5 + i, p.y * 2.5, p.z * 2.5, seed + 33 + i, 2));
        const m = canyon * ridgeGate * 0.35;
        out[0] = lerp(out[0], out[0] * 0.45, m);
        out[1] = lerp(out[1], out[1] * 0.42, m);
        out[2] = lerp(out[2], out[2] * 0.40, m);
      }
    }
    return out;
  }

  if (kind === 'ice') {
    const base = fbm3(p.x * 2.0, p.y * 2.0, p.z * 2.0, seed, 4);
    const c = sampleRamp(PALETTES.ice.ramp, clamp01(0.35 + base * 0.75));
    out[0] = c[0]; out[1] = c[1]; out[2] = c[2];
    const crack = ridged3(p.x * 6.5, p.y * 6.5, p.z * 6.5, seed, 3);
    if (crack > 0.72) {
      const t = smoothstep(0.72, 0.92, crack);
      out[0] = lerp(out[0], 0.96, t);
      out[1] = lerp(out[1], 0.98, t);
      out[2] = lerp(out[2], 1.0, t);
    } else if (crack > 0.62) {
      const t = smoothstep(0.62, 0.72, crack);
      out[0] = lerp(out[0], 0.24, t * 0.55);
      out[1] = lerp(out[1], 0.38, t * 0.55);
      out[2] = lerp(out[2], 0.50, t * 0.55);
    }
    // Second thinner crack network
    const crack2 = ridged3(p.x * 11.0, p.y * 11.0, p.z * 11.0, seed + 41, 3);
    if (crack2 > 0.78) {
      const t = smoothstep(0.78, 0.92, crack2);
      out[0] = lerp(out[0], 0.98, t * 0.9);
      out[1] = lerp(out[1], 0.99, t * 0.9);
      out[2] = lerp(out[2], 1.0, t * 0.9);
    } else if (crack2 > 0.70) {
      const t = smoothstep(0.70, 0.78, crack2);
      out[0] = lerp(out[0], 0.42, t * 0.35);
      out[1] = lerp(out[1], 0.60, t * 0.35);
      out[2] = lerp(out[2], 0.74, t * 0.35);
    }
    // light-blue mottling
    const mott = fbm3(p.x * 5.5, p.y * 5.5, p.z * 5.5, seed + 23, 3);
    out[0] = lerp(out[0], 0.74, (mott - 0.5) * 0.10);
    out[1] = lerp(out[1], 0.86, (mott - 0.5) * 0.12);
    out[2] = lerp(out[2], 0.96, (mott - 0.5) * 0.16);
    // subtle patching
    const patch = fbm3(p.x * 1.4, p.y * 1.4, p.z * 1.4, seed + 9, 2);
    out[0] *= 0.92 + patch * 0.16;
    out[1] *= 0.92 + patch * 0.16;
    out[2] *= 0.94 + patch * 0.14;
    return out;
  }

  if (kind === 'ocean') {
    const base = fbm3(p.x * 2.2, p.y * 2.2, p.z * 2.2, seed, 4) + 0.25 * fbm3(p.x * 6.0, p.y * 6.0, p.z * 6.0, seed + 1, 3);
    const warp = fbm3(p.x * 9.0, p.y * 9.0, p.z * 9.0, seed + 17, 3);
    const h = base + (warp - 0.5) * 0.050;

    if (h > 0.636) {
      // Land: warm olive rising to dry highland, broken by humid moss and arid sand.
      const t = clamp01((h - 0.636) / 0.22);
      const land = sampleRamp([
        [0x3F / 255, 0x4B / 255, 0x33 / 255],
        [0x6C / 255, 0x66 / 255, 0x4C / 255],
        [0x91 / 255, 0x81 / 255, 0x63 / 255],
      ], t);
      out[0] = land[0]; out[1] = land[1]; out[2] = land[2];
      const humid = fbm3(p.x * 4.4, p.y * 4.4, p.z * 4.4, seed + 31, 3);
      const k = (humid - 0.5) * 0.55;
      if (k > 0) lerp3(out, [0.27, 0.37, 0.25], k, out);
      else lerp3(out, [0.63, 0.55, 0.37], -k, out);
      // Beach: a pale sandy band just inside the shore.
      if (h - 0.636 < 0.008) lerp3(out, [0.60, 0.56, 0.44], (1 - (h - 0.636) / 0.008) * 0.30, out);
    } else if (h > 0.596) {
      // Shelf: narrow and muted, darkening toward the shore instead of glowing.
      const t = smoothstep(0.596, 0.636, h);
      out[0] = lerp(0.045, 0.105, t);
      out[1] = lerp(0.155, 0.250, t);
      out[2] = lerp(0.240, 0.330, t);
      // Surf: a thin pale line right at the waterline.
      if (0.636 - h < 0.005) lerp3(out, [0.66, 0.72, 0.70], (1 - (0.636 - h) / 0.005) * 0.42, out);
    } else {
      const t = clamp01(h / 0.596);
      out[0] = lerp(0x0C / 255, 0x16 / 255, t);
      out[1] = lerp(0x2E / 255, 0x49 / 255, t);
      out[2] = lerp(0x5E / 255, 0x88 / 255, t);
      const deep = fbm3(p.x * 5.0, p.y * 5.0, p.z * 5.0, seed + 5, 2);
      out[2] += (deep - 0.5) * 0.05;
      const rib = fbm3(p.x * 1.6, p.y * 1.6, p.z * 1.6, seed + 7, 2);
      out[2] += (rib - 0.5) * 0.018;
    }

    // Ice caps: a tight polar crown with a slightly ragged edge, kept clear of the weather bands.
    const capEdge = fbm3(p.x * 8.0, p.y * 8.0, p.z * 8.0, seed + 71, 2);
    const cap = smoothstep(0.872, 0.950, Math.abs(p.y) + (capEdge - 0.5) * 0.052);
    if (cap > 0) {
      out[0] = lerp(out[0], 0.93, cap);
      out[1] = lerp(out[1], 0.96, cap);
      out[2] = lerp(out[2], 0.98, cap);
    }

    // Clouds: a faint milky veil of high cirrus with small bright cumulus clumps on top,
    // both casting a soft shadow, so they read as weather over the ground rather than snow on it.
    const veil = smoothstep(0.500, 0.780, fbm3(p.x * 3.3, p.y * 3.3, p.z * 3.3, seed + 9, 3));
    const clump = smoothstep(0.616, 0.748, fbm3(p.x * 6.6, p.y * 6.6, p.z * 6.6, seed + 61, 3));
    const wisp = smoothstep(0.664, 0.804, fbm3(p.x * 7.4, p.y * 7.4, p.z * 7.4, seed + 19, 3)) * 0.22
      + smoothstep(0.700, 0.830, fbm3(p.x * 11.6, p.y * 11.6, p.z * 11.6, seed + 23, 2)) * 0.10;
    const polar = smoothstep(0.792, 0.906, Math.abs(p.y));
    const c = clamp01((veil * 0.34 + clump * 0.72 + wisp) * (1 - polar * 0.55));
    if (c > 0.01) {
      const sh = smoothstep(0.500, 0.780, fbm3((p.x - LIGHT.x * 0.045) * 3.3, (p.y - LIGHT.y * 0.045) * 3.3, (p.z - LIGHT.z * 0.045) * 3.3, seed + 9, 3));
      const shadow = clamp01(sh - veil * 0.55) * 0.34;
      const rim = smoothstep(0.35, 0.62, clump) * (1 - smoothstep(0.62, 0.92, clump));
      const cr = Math.min(1, 0.955 + rim * 0.045);
      const cg = Math.min(1, 0.968 + rim * 0.032);
      const cb2 = Math.min(1, 0.990 + rim * 0.010);
      out[0] = lerp(out[0], cr, c) * (1 - shadow);
      out[1] = lerp(out[1], cg, c) * (1 - shadow);
      out[2] = lerp(out[2], cb2, c) * (1 - shadow);
    }
    return out;
  }

  if (kind === 'hostile') {
    const base = sampleRamp(PALETTES.hostile.ramp, fbm3(p.x * 4.0, p.y * 4.0, p.z * 4.0, seed, 4));
    out[0] = base[0]; out[1] = base[1]; out[2] = base[2];
    // volcanic mottling
    const ash = fbm3(p.x * 10.0, p.y * 10.0, p.z * 10.0, seed + 3, 2);
    out[0] *= 0.85 + ash * 0.3;
    out[1] *= 0.85 + ash * 0.3;
    out[2] *= 0.85 + ash * 0.3;
    return out;
  }

  if (kind === 'station') {
    const base = sampleRamp(PALETTES.station.ramp, fbm3(p.x * 2.0, p.y * 2.0, p.z * 2.0, seed, 2));
    out[0] = base[0]; out[1] = base[1]; out[2] = base[2];
    // panel grid
    const grid = Math.abs(Math.sin(p.x * 18.0) * Math.sin(p.y * 18.0) * Math.sin(p.z * 18.0));
    const panel = smoothstep(0.0, 0.08, grid);
    out[0] *= 0.85 + panel * 0.2;
    out[1] *= 0.85 + panel * 0.2;
    out[2] *= 0.85 + panel * 0.2;
    return out;
  }

  // unknown fallback
  out[0] = 0.45; out[1] = 0.45; out[2] = 0.48;
  return out;
}

function emissiveForBody(body, n, tilt) {
  const kind = body.kind;
  const seed = hashString(body.id);
  const p = rotateTilt(n, tilt);
  if (kind === 'hostile') {
    const fissure = Math.pow(clamp01(1 - Math.abs(fbm3(p.x * 5.0, p.y * 5.0, p.z * 5.0, seed, 4))), 6.5);
    const glow = fissure * 0.85 + smoothstep(0.45, 0.9, fissure) * 0.35;
    return [1.0 * glow, 0.23 * glow, 0.42 * glow];
  }
  if (kind === 'station') {
    // sparse window dots
    const wx = Math.floor((p.x * 9 + 10) * 2);
    const wy = Math.floor((p.y * 9 + 10) * 2);
    const wz = Math.floor((p.z * 9 + 10) * 2);
    const h = hash3i(wx, wy, wz, seed + 77);
    if (h > 0.965) {
      const tw = 0.5 + 0.5 * Math.sin((seed % 100) + wx * 1.7 + wy * 2.3);
      return [0.5 * tw, 0.85 * tw, 1.0 * tw];
    }
  }
  return [0, 0, 0];
}

function oceanSpecMask(body, n, tilt) {
  if (body.kind !== 'ocean' && body.kind !== 'ice') return 0;
  if (body.kind === 'ice') {
    // ice gets a little specular
    return 0.25;
  }
  const seed = hashString(body.id);
  const p = rotateTilt(n, tilt);
  const h = fbm3(p.x * 2.2, p.y * 2.2, p.z * 2.2, seed, 4) + 0.25 * fbm3(p.x * 6.0, p.y * 6.0, p.z * 6.0, seed + 1, 3);
  // water only
  if (h > 0.62) return 0;
  return 0.85;
}

function makeBodySprite(body, scale) {
  const R = Math.max(8, Math.round(body.radius * scale));
  const pad = Math.max(8, Math.ceil(R * 0.36));
  const size = R * 2 + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const seed = hashString(body.id);
  const tilt = (seed % 10000) / 10000 * 2.7;
  const palette = PALETTES[body.kind] || PALETTES.rock;
  const surveyed = !!body.surveyed;
  const hasAtmosphere = surveyed ? !!palette.hasAtmosphere : false;
  const haloStrength = surveyed ? (palette.halo || 0.2) : 0.08;
  const atmoStrength = hasAtmosphere ? 0.85 : 0.08;
  const rimColor = surveyed ? palette.rim : [0.55, 0.70, 0.85];
  const ambientTint = [0.04 * 0.6, 0.07 * 0.72, 0.14 * 1.0]; // #0A1224 scaled
  const cx = size / 2;
  const cy = size / 2;

  for (let py = 0; py < size; py += 1) {
    const y = (py + 0.5 - cy) / R;
    for (let px = 0; px < size; px += 1) {
      const x = (px + 0.5 - cx) / R;
      const r2 = x * x + y * y;
      const idx = (py * size + px) * 4;
      if (r2 > 1.30) {
        data[idx + 3] = 0;
        continue;
      }

      if (r2 <= 1.0) {
        const z = Math.sqrt(Math.max(0, 1 - r2));
        const nx = x;
        const ny = y;
        const nz = z;
        const ndl = dot3(nx, ny, nz, LIGHT.x, LIGHT.y, LIGHT.z);
        const wrap = hasAtmosphere ? 0.18 : 0.05;
        const diff = Math.max(0, (ndl + wrap) / (1 + wrap));
        const term = smoothstep(-0.06, 0.30, ndl);
        const direct = diff * term;
        const limbExp = body.kind === 'gas' ? 0.45
          : (body.kind === 'ice' || body.kind === 'ocean') ? 0.30
          : body.kind === 'station' ? 0.55
          : 0.22;
        const limb = Math.pow(z, limbExp);
        // Camera fill from viewer; gated to lit side so terminator stays dark.
        const fill = 0.05 * Math.pow(Math.max(0, nz), 2) * smoothstep(-0.10, 0.35, ndl);
        const lit = direct * limb * 1.25 + fill;

        let albedo;
        let emissive = [0, 0, 0];
        if (surveyed) {
          albedo = albedoForBody(body, { x: nx, y: ny, z: nz }, tilt);
          emissive = emissiveForBody(body, { x: nx, y: ny, z: nz }, tilt);
          // Day-side brightness lift for warm bodies so they read tan/gold.
          if (body.kind === 'gas' || body.kind === 'desert') {
            const dayLift = smoothstep(-0.05, 0.45, ndl) * 0.12;
            albedo = [albedo[0] * (1 + dayLift), albedo[1] * (1 + dayLift), albedo[2] * (1 + dayLift)];
          }
        } else {
          // Unsurveyed: dark unknown body with thin lit limb
          albedo = [0.10, 0.12, 0.16];
        }

        // Night-side readability: per-kind floor keeps albedo/banding visible but darker than day.
        const ambientFloor = body.kind === 'gas' ? 0.115
          : body.kind === 'desert' ? 0.09
          : (body.kind === 'ocean' || body.kind === 'ice') ? 0.075
          : 0.06;
        const nightMask = 1 - smoothstep(-0.20, 0.12, ndl);
        const ambientBase = ambientFloor * (0.55 + 0.45 * nightMask);
        const nightAmbient = nightMask * 0.006;

        // Ambient shows body colour faintly with a cool-neutral tint.
        let rr = albedo[0] * lit + albedo[0] * ambientBase * 0.85 + nightAmbient * 0.35;
        let gg = albedo[1] * lit + albedo[1] * ambientBase * 0.92 + nightAmbient * 0.50;
        let bb = albedo[2] * lit + albedo[2] * ambientBase * 1.10 + nightAmbient * 0.85;

        // Atmosphere rim / fresnel: soft limb, no hard stroke.
        const fresnel = Math.pow(1 - z, 2.4);
        const rimMask = 0.15 + 0.85 * smoothstep(-0.30, 0.40, ndl);
        const rimStr = 0.55 * atmoStrength * (surveyed ? 1 : 0.4);
        rr += rimColor[0] * fresnel * rimMask * rimStr;
        gg += rimColor[1] * fresnel * rimMask * rimStr;
        bb += rimColor[2] * fresnel * rimMask * rimStr;

        // Warm terminator haze on lit side near terminator (atmosphere bodies)
        if (hasAtmosphere && surveyed) {
          const termBand = Math.exp(-Math.pow(ndl / 0.08, 2.0)) * smoothstep(-0.05, 0.18, ndl);
          const haze = termBand * 0.10;
          // tint by star color (warm orange)
          rr += 1.0 * haze;
          gg += 0.62 * haze;
          bb += 0.32 * haze;
        }

        // Specular for ocean/ice
        if (surveyed) {
          const specMask = oceanSpecMask(body, { x: nx, y: ny, z: nz }, tilt);
          if (specMask > 0) {
            const hv = normalize3(LIGHT.x, LIGHT.y, LIGHT.z + 1);
            const spec = Math.pow(Math.max(0, dot3(nx, ny, nz, hv.x, hv.y, hv.z)), 28) * 0.45 * specMask * term;
            rr += spec;
            gg += spec;
            bb += spec * 0.95;
          }
        }

        // Emissive (hostile fissures, station windows)
        rr += emissive[0];
        gg += emissive[1];
        bb += emissive[2];

        // Edge antialias
        const edge = clamp01((1 - Math.sqrt(r2)) * R);
        const alpha = edge;

        // Dither to stop banding
        rr = clamp01(dither(rr, seed + 11, px, py));
        gg = clamp01(dither(gg, seed + 29, px, py));
        bb = clamp01(dither(bb, seed + 47, px, py));

        data[idx] = Math.round(rr * 255);
        data[idx + 1] = Math.round(gg * 255);
        data[idx + 2] = Math.round(bb * 255);
        data[idx + 3] = Math.round(alpha * 255);
      } else {
        // Atmosphere halo outside disc: soft 2px-ish outward glow, no stroke.
        const d = Math.sqrt(r2);
        const ux = x / d;
        const uy = y / d;
        const limbLight = Math.max(0, ux * LIGHT2.x + uy * LIGHT2.y);
        const pxDist = (d - 1) * R;
        const soft = Math.exp(-pxDist * 0.55);
        const radial = Math.pow(smoothstep(1.28, 1.0, d), 1.2);
        const alpha = soft * radial * (0.08 + 0.92 * limbLight) * haloStrength * 0.75;
        let a = clamp01(alpha);
        // dither alpha to avoid banding/polygonal edge
        a = clamp01(a + (hash3i(px, py, 99, seed) - 0.5) * (2 / 255));
        data[idx] = Math.round(clamp01(rimColor[0]) * 255);
        data[idx + 1] = Math.round(clamp01(rimColor[1]) * 255);
        data[idx + 2] = Math.round(clamp01(rimColor[2]) * 255);
        data[idx + 3] = Math.round(a * 255);
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return { canvas, size, R, scale, pad };
}

function getBodySprite(body, scale) {
  const key = `${body.id}|${body.surveyed ? 'lit' : 'dark'}|${Math.round(scale * 100)}|${body.kind}|${body.radius}`;
  let sprite = bodyCache.get(key);
  if (!sprite) {
    sprite = makeBodySprite(body, scale);
    bodyCache.set(key, sprite);
  }
  return sprite;
}

export function clearCelestialCache() {
  bodyCache.clear();
  starCache.clear();
}

function hslToRgb(h, s, l) {
  // h 0..360
  const hh = ((h % 360) + 360) % 360 / 360;
  const ss = clamp01(s);
  const ll = clamp01(l);
  if (ss === 0) return [ll, ll, ll];
  const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
  const p = 2 * ll - q;
  const hue2rgb = (t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [hue2rgb(hh + 1 / 3), hue2rgb(hh), hue2rgb(hh - 1 / 3)];
}

function starPalette() {
  // Brighter solar ramp: deep edge to hot white core.
  return {
    deep: [0x7A / 255, 0x1F / 255, 0x00 / 255],
    mid: [0xC2 / 255, 0x41 / 255, 0x0A / 255],
    bright: [0xFF / 255, 0x8A / 255, 0x2A / 255],
    hot: [0xFF / 255, 0xD2 / 255, 0x7A / 255],
    core: [0xFF / 255, 0xF8 / 255, 0xE2 / 255],
    spot: [0x4A / 255, 0x10 / 255, 0x00 / 255],
    edge: [0x7A / 255, 0x1F / 255, 0x00 / 255],
  };
}

function makeStarSprite(system, scale) {
  const R = Math.max(16, Math.round(system.starRadius * scale));
  const size = Math.round(R * 2 * 1.12);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const cx = size / 2;
  const cy = size / 2;
  const seed = hashString(system.id || system.name || 'star');
  const pal = starPalette();
  const rand = seededRandom(seed ^ 0x55AA1234);

  // sunspots (kept subtle)
  const spots = [];
  const spotCount = 2 + Math.floor(rand() * 2);
  for (let i = 0; i < spotCount; i += 1) {
    const a = rand() * TAU;
    const d = rand() * 0.55;
    spots.push({
      x: Math.cos(a) * d,
      y: Math.sin(a) * d * 0.7,
      r: 0.06 + rand() * 0.08,
    });
  }

  for (let py = 0; py < size; py += 1) {
    const y = (py + 0.5 - cy) / R;
    for (let px = 0; px < size; px += 1) {
      const x = (px + 0.5 - cx) / R;
      const r2 = x * x + y * y;
      const idx = (py * size + px) * 4;
      if (r2 > 1.0) {
        data[idx + 3] = 0;
        continue;
      }
      const z = Math.sqrt(Math.max(0, 1 - r2));
      // Granulation: two scales, lower contrast, brighter top end.
      const g1 = worley3(x * 34, y * 34, z * 34, seed);
      const g2 = fbm3(x * 15, y * 15, z * 15, seed + 3, 3);
      const g3 = worley3(x * 52, y * 52, z * 52, seed + 17);
      const gran = 0.41 * g1 + 0.34 * g2 + 0.25 * g3;
      const v = clamp01(0.58 + (gran - 0.5) * 0.45);

      // Color ramp: #7A1F00 -> #C2410A -> #FF8A2A -> #FFD27A -> #FFF8E2 (top 35%)
      let col;
      if (v < 0.18) col = sampleRamp([pal.deep, pal.mid], v / 0.18);
      else if (v < 0.42) col = sampleRamp([pal.mid, pal.bright], (v - 0.18) / 0.24);
      else if (v < 0.65) col = sampleRamp([pal.bright, pal.hot], (v - 0.42) / 0.23);
      else col = sampleRamp([pal.hot, pal.core], (v - 0.65) / 0.35);

      // Limb darkening: darker overall, deep red-orange at very edge.
      const limb = Math.pow(z, 0.42);
      let rr = col[0] * limb;
      let gg = col[1] * limb;
      let bb = col[2] * limb;
      const edgeRed = 1 - smoothstep(0.0, 0.30, z);
      if (edgeRed > 0) {
        rr = lerp(rr, pal.edge[0] * (0.35 + 0.45 * limb), edgeRed * 0.85);
        gg = lerp(gg, pal.edge[1] * (0.35 + 0.45 * limb), edgeRed * 0.85);
        bb = lerp(bb, pal.edge[2] * (0.35 + 0.45 * limb), edgeRed * 0.85);
      }

      // Sunspots
      for (let i = 0; i < spots.length; i += 1) {
        const s = spots[i];
        const dx = x - s.x;
        const dy = y - s.y;
        const sd = Math.sqrt(dx * dx + dy * dy);
        const umbra = 1 - smoothstep(s.r * 0.45, s.r * 0.75, sd);
        const penumbra = (1 - smoothstep(s.r * 0.75, s.r * 1.2, sd)) - umbra;
        if (umbra > 0) {
          rr = lerp(rr, pal.spot[0] * limb, umbra * 0.75);
          gg = lerp(gg, pal.spot[1] * limb, umbra * 0.75);
          bb = lerp(bb, pal.spot[2] * limb, umbra * 0.75);
        }
        if (penumbra > 0) {
          rr = lerp(rr, pal.deep[0] * limb * 1.2, penumbra * 0.35);
          gg = lerp(gg, pal.deep[1] * limb * 1.2, penumbra * 0.35);
          bb = lerp(bb, pal.deep[2] * limb * 1.2, penumbra * 0.35);
        }
      }

      const edge = clamp01((1 - Math.sqrt(r2)) * R * 0.9);
      rr = clamp01(dither(rr, seed + 3, px, py));
      gg = clamp01(dither(gg, seed + 5, px, py));
      bb = clamp01(dither(bb, seed + 7, px, py));
      data[idx] = Math.round(rr * 255);
      data[idx + 1] = Math.round(gg * 255);
      data[idx + 2] = Math.round(bb * 255);
      data[idx + 3] = Math.round(edge * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  return { canvas, size, R, scale };
}

function getStarSprite(system, scale) {
  const key = `${system.id || system.name}|${Math.round(scale * 100)}|${system.starRadius}|${system.hue}`;
  let sprite = starCache.get(key);
  if (!sprite) {
    sprite = makeStarSprite(system, scale);
    starCache.set(key, sprite);
  }
  return sprite;
}

export function drawStar(ctx, system, t) {
  const baseScale = getScale();
  const scale = (system.starRadius < 55) ? baseScale * 0.75 : baseScale;
  const sprite = getStarSprite(system, scale);
  const R = system.starRadius;
  const size = sprite.size / scale;
  const x = system.x;
  const y = system.y;
  const seed = hashString(system.id || system.name || 'star');

  ctx.save();

  // Animated corona / glow (per frame, additive)
  ctx.globalCompositeOperation = 'lighter';

  // Wide system light falloff to 6R (raised near star)
  let g = ctx.createRadialGradient(x, y, R * 0.2, x, y, R * 6.0);
  g.addColorStop(0, 'rgba(255,170,90,0.16)');
  g.addColorStop(0.18, 'rgba(255,135,60,0.10)');
  g.addColorStop(0.42, 'rgba(255,110,40,0.05)');
  g.addColorStop(1, 'rgba(255,90,30,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, R * 6.0, 0, TAU);
  ctx.fill();

  // Broad soft additive glow (1.0-2.6R) - stronger at limb
  g = ctx.createRadialGradient(x, y, R * 0.90, x, y, R * 2.6);
  g.addColorStop(0.0, 'rgba(255,210,130,0.32)');
  g.addColorStop(0.30, 'rgba(255,160,80,0.22)');
  g.addColorStop(0.7, 'rgba(255,120,50,0.10)');
  g.addColorStop(1.0, 'rgba(255,90,30,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, R * 2.6, 0, TAU);
  ctx.fill();

  // Chromosphere ring 1.00-1.10R: low alpha, angle-varied (no uniform pale ring)
  const ringSteps = 72;
  for (let i = 0; i < ringSteps; i += 1) {
    const a0 = (i / ringSteps) * TAU;
    const a1 = ((i + 1) / ringSteps) * TAU;
    const am = (a0 + a1) * 0.5;
    const n = fbm2(Math.cos(am) * 2.2 + t * 0.03, Math.sin(am) * 2.2, seed + 40, 2);
    const vary = 0.55 + 0.45 * n;
    const alpha = 0.20 * vary;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a0) * R * 0.98, y + Math.sin(a0) * R * 0.98);
    ctx.arc(x, y, R * 1.10, a0, a1);
    ctx.arc(x, y, R * 1.0, a1, a0, true);
    ctx.closePath();
    ctx.fillStyle = `rgba(255,140,60,${alpha.toFixed(4)})`;
    ctx.fill();
  }

  // Broad additive corona gradient 1.0-3.0R
  g = ctx.createRadialGradient(x, y, R * 0.9, x, y, R * 3.0);
  g.addColorStop(0, 'rgba(255,185,100,0.28)');
  g.addColorStop(0.35, 'rgba(255,150,70,0.18)');
  g.addColorStop(0.7, 'rgba(255,120,50,0.08)');
  g.addColorStop(1.0, 'rgba(255,90,30,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, R * 3.0, 0, TAU);
  ctx.fill();

  // Continuous base limb (no petal gaps)
  g = ctx.createRadialGradient(x, y, R * 0.95, x, y, R * 1.35);
  g.addColorStop(0, 'rgba(255,220,150,0.35)');
  g.addColorStop(0.55, 'rgba(255,160,80,0.16)');
  g.addColorStop(1, 'rgba(255,120,50,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, R * 1.35, 0, TAU);
  ctx.fill();

  // Radial corona: 48 thin wedges, noise-driven (no fixed petals)
  const rot = t * 0.012;
  for (let i = 0; i < 48; i += 1) {
    const a = (i / 48) * TAU + rot;
    const n = fbm2(Math.cos(a) * 2.6, Math.sin(a) * 2.6, seed + 77, 3);
    const len = R * (1.08 + n * 1.82 + (i % 7) * 0.06); // 1.08R .. ~3.26R
    const alpha = 0.04 + n * 0.12; // 0.04..0.16
    const width = 0.055 + n * 0.035; // thin
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    const rg = ctx.createLinearGradient(R * 0.96, 0, len, 0);
    rg.addColorStop(0, `rgba(255,210,130,${alpha.toFixed(4)})`);
    rg.addColorStop(0.35, `rgba(255,160,80,${(alpha * 0.55).toFixed(4)})`);
    rg.addColorStop(1, 'rgba(255,100,30,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(R * 0.96, -R * width * 0.5);
    ctx.quadraticCurveTo((R + len) * 0.52, -R * width, len, 0);
    ctx.quadraticCurveTo((R + len) * 0.52, R * width, R * 0.96, R * width * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 3 long, very faint asymmetric streamers
  for (let i = 0; i < 3; i += 1) {
    const a = rot + ((seed + i * 1319) % 6283) / 1000;
    const n = fbm2(Math.cos(a) * 1.8 + i, Math.sin(a) * 1.8 - i, seed + 500 + i * 31, 3);
    const len = R * (2.8 + n * 0.8); // 2.8..3.6R
    const alpha = 0.06;
    const width = 0.10 + n * 0.05;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    const rg = ctx.createLinearGradient(R * 1.0, 0, len, 0);
    rg.addColorStop(0, `rgba(255,200,120,${alpha.toFixed(4)})`);
    rg.addColorStop(0.5, `rgba(255,150,70,${(alpha * 0.4).toFixed(4)})`);
    rg.addColorStop(1, 'rgba(255,100,30,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(R * 1.0, -R * width * 0.4);
    ctx.quadraticCurveTo((R + len) * 0.55, -R * width, len, 0);
    ctx.quadraticCurveTo((R + len) * 0.55, R * width, R * 1.0, R * width * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Hot core: white-hot center to 0.45R, drawn additively before sprite so photosphere reads bright
  g = ctx.createRadialGradient(x, y, 0, x, y, R * 0.55);
  g.addColorStop(0, 'rgba(255,252,235,0.35)');
  g.addColorStop(0.55, 'rgba(255,235,180,0.18)');
  g.addColorStop(1, 'rgba(255,190,100,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, R * 0.55, 0, TAU);
  ctx.fill();

  ctx.globalCompositeOperation = 'source-over';

  // Draw star sprite on top
  ctx.drawImage(sprite.canvas, x - size / 2, y - size / 2, size, size);

  // No stroked rim; edge is defined by sprite limb darkening/chromosphere.

  // Name label on a small plate
  const label = String(system.name || '');
  const font = `600 12px ui-monospace, "SFMono-Regular", "Cascadia Mono", "Roboto Mono", Menlo, Consolas, "Liberation Mono", monospace`;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const spacing = 1.4;
  let textW = 0;
  for (let i = 0; i < label.length; i += 1) {
    textW += ctx.measureText(label[i]).width;
    if (i < label.length - 1) textW += spacing;
  }
  const padX = 7;
  const padY = 4;
  const plateW = textW + padX * 2;
  const plateH = 12 + padY * 2;
  const plateX = x - plateW / 2;
  const plateY = y - R - 22 - plateH;
  ctx.fillStyle = 'rgba(5,9,16,0.72)';
  ctx.beginPath();
  const rr = 2;
  ctx.moveTo(plateX + rr, plateY);
  ctx.arcTo(plateX + plateW, plateY, plateX + plateW, plateY + plateH, rr);
  ctx.arcTo(plateX + plateW, plateY + plateH, plateX, plateY + plateH, rr);
  ctx.arcTo(plateX, plateY + plateH, plateX, plateY, rr);
  ctx.arcTo(plateX, plateY, plateX + plateW, plateY, rr);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,150,0.30)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const textY = plateY + padY + 10;
  let cursor = x - textW / 2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(4,7,12,0.9)';
  for (let i = 0; i < label.length; i += 1) {
    const ch = label[i];
    ctx.strokeText(ch, cursor, textY);
    cursor += ctx.measureText(ch).width + spacing;
  }
  cursor = x - textW / 2;
  ctx.fillStyle = 'rgba(255,239,216,0.95)';
  for (let i = 0; i < label.length; i += 1) {
    const ch = label[i];
    ctx.fillText(ch, cursor, textY);
    cursor += ctx.measureText(ch).width + spacing;
  }

  ctx.restore();
}


function ringTilt(body) {
  const n = hash3i(17, 53, 91, hashString(body.id));
  return -0.55 + n * 0.35; // -0.55 .. -0.2
}
function ringScaleY(body) {
  const n = hash3i(23, 41, 7, hashString(body.id));
  return 0.26 + n * 0.08; // 0.26..0.34
}

function buildRingBands(body) {
  const seed = hashString(body.id);
  const bands = [];
  const samples = 160;
  // pick 2-3 gap centers and 2 dense bright bands
  const gapCount = 2 + (Math.floor(hash3i(1, 2, 3, seed) * 2));
  const gaps = [];
  for (let i = 0; i < gapCount; i += 1) {
    gaps.push(0.18 + hash3i(i + 9, 3, 5, seed) * 0.68);
  }
  const bright = [0.28 + hash3i(4, 1, 1, seed) * 0.12, 0.68 + hash3i(5, 1, 1, seed) * 0.12];
  for (let i = 0; i < samples; i += 1) {
    const t = i / (samples - 1); // 0 inner -> 1 outer
    let alpha = 0.21 + 0.16 * fbm2(t * 6.5, 0.7, seed + 11, 3);
    // gaps
    for (const g of gaps) {
      const d = Math.abs(t - g);
      if (d < 0.035) alpha = 0;
      else if (d < 0.055) alpha *= smoothstep(0.035, 0.055, d);
    }
    // dense bright bands
    for (const b of bright) {
      const d = Math.abs(t - b);
      if (d < 0.05) alpha = Math.max(alpha, (0.55 + 0.25 * (1 - d / 0.05)) * 0.65);
    }
    // fade edges
    alpha *= smoothstep(0.0, 0.06, t) * (1 - smoothstep(0.88, 1.0, t));
    // slight blue tint on outer edge
    const blueTint = smoothstep(0.65, 1.0, t) * 0.12;
    const base = [0.78, 0.72, 0.62];
    const col = [clamp01(base[0] - blueTint * 0.15), clamp01(base[1] - blueTint * 0.05), clamp01(base[2] + blueTint)];
    // micro noise
    alpha *= 0.75 + 0.25 * fbm2(t * 22.0, 1.3, seed + 29, 2);
    alpha = clamp01(alpha * 0.65);
    bands.push({ t, alpha, col });
  }
  return { bands, samples, seed };
}

const ringBandCache = new Map();
function getRingBands(body) {
  const key = body.id;
  let v = ringBandCache.get(key);
  if (!v) { v = buildRingBands(body); ringBandCache.set(key, v); }
  return v;
}

function drawRingHalf(ctx, body, system, front) {
  if (body.kind !== 'gas' || !body.ringed) return;
  const R = body.radius;
  const inner = R * 1.35;
  const outer = R * 2.15;
  const tilt = ringTilt(body);
  const sy = ringScaleY(body);
  const { bands, samples } = getRingBands(body);
  const angleToStar = system ? Math.atan2(system.y - body.y, system.x - body.x) : -2.35;
  // light direction in world relative to body
  const lx = Math.cos(angleToStar);
  const ly = Math.sin(angleToStar);

  ctx.save();
  ctx.translate(body.x, body.y);
  ctx.rotate(tilt);
  ctx.scale(1, sy);

  // clip to half plane in ring space (y<0 far, y>0 near)
  ctx.beginPath();
  if (front) {
    ctx.rect(-outer - 4, 0, (outer + 4) * 2, outer + 4);
  } else {
    ctx.rect(-outer - 4, -(outer + 4), (outer + 4) * 2, outer + 4);
  }
  ctx.clip();

  // clip to annulus
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, outer, 0, TAU);
  ctx.arc(0, 0, inner, 0, TAU, true);
  ctx.clip('evenodd');

  // draw concentric annuli (48 strips) sampling the band table
  const strips = 48;
  for (let i = 0; i < strips; i += 1) {
    const t0 = i / strips;
    const t1 = (i + 1) / strips;
    const tm = (t0 + t1) * 0.5;
    const idx = Math.min(samples - 1, Math.max(0, Math.floor(tm * (samples - 1))));
    const b = bands[idx];
    if (!b || b.alpha < 0.015) continue;
    const r0 = inner + (outer - inner) * t0;
    const r1 = inner + (outer - inner) * t1 + 0.6;
    ctx.beginPath();
    ctx.arc(0, 0, r1, 0, TAU);
    ctx.arc(0, 0, r0, 0, TAU, true);
    ctx.fillStyle = `rgba(${Math.round(b.col[0] * 255)},${Math.round(b.col[1] * 255)},${Math.round(b.col[2] * 255)},${b.alpha.toFixed(3)})`;
    ctx.fill('evenodd');
  }

  // Planet shadow across far half of the ring: away from star, soft ellipse.
  if (!front) {
    const cosT = Math.cos(-tilt);
    const sinT = Math.sin(-tilt);
    const lxLocal = (lx * cosT - ly * sinT);
    const lyLocal = (lx * sinT + ly * cosT) / sy;
    const llen = Math.hypot(lxLocal, lyLocal) || 1;
    const slx = lxLocal / llen;
    const sly = lyLocal / llen;
    // shadow center is opposite the star, offset from planet center
    const shx = -slx * R * 1.3;
    const shy = -sly * R * 1.3;
    const shadow = ctx.createRadialGradient(shx, shy, R * 0.1, shx, shy, R * 1.3);
    shadow.addColorStop(0, 'rgba(0,0,0,0.80)');
    shadow.addColorStop(0.45, 'rgba(0,0,0,0.45)');
    shadow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = shadow;
    ctx.fillRect(-outer - 2, -outer - 2, (outer + 2) * 2, (outer + 2) * 2);
  }

  ctx.restore(); // annulus clip
  ctx.restore(); // tilt/scale/half clip
}

export function drawPlanetRing(ctx, body, system, front) {
  drawRingHalf(ctx, body, system, front);
}

function drawRingShadowOnPlanet(ctx, body, system) {
  if (body.kind !== 'gas' || !body.ringed) return;
  const R = body.radius;
  const tilt = ringTilt(body);
  const sy = ringScaleY(body);
  const angleToStar = system ? Math.atan2(system.y - body.y, system.x - body.x) : -2.35;
  // sunlit side normal in world coords is (cos(angleToStar), sin(angleToStar)) pointing toward star
  const lx = Math.cos(angleToStar);
  const ly = Math.sin(angleToStar);

  ctx.save();
  ctx.translate(body.x, body.y);
  // clip to planet disc
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.5, 0, TAU);
  ctx.clip();

  // clip to sunlit half-plane: point p is sunlit if p.x*lx + p.y*ly > 0
  ctx.save();
  ctx.beginPath();
  const big = R * 3;
  const pxn = -ly; // perpendicular
  const pyn = lx;
  ctx.moveTo(lx * 0 + pxn * big, ly * 0 + pyn * big);
  ctx.lineTo(lx * big + pxn * big, ly * big + pyn * big);
  ctx.lineTo(lx * big - pxn * big, ly * big - pyn * big);
  ctx.lineTo(lx * 0 - pxn * big, ly * 0 - pyn * big);
  ctx.closePath();
  ctx.clip();

  // shadow band parallel to ring plane; slight offset to far side for depth.
  ctx.rotate(tilt);
  const bandH = R * (0.085 + sy * 0.04);
  const offset = R * 0.06;
  const grad = ctx.createLinearGradient(0, offset - bandH, 0, offset + bandH);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.28, 'rgba(0,0,0,0.24)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.35)');
  grad.addColorStop(0.72, 'rgba(0,0,0,0.24)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(-R * 2, offset - bandH, R * 4, bandH * 2);
  ctx.restore();

  ctx.restore();
}

export function drawBody(ctx, body, system, t) {
  const scale = getScale();
  const sprite = getBodySprite(body, scale);
  const size = sprite.size / scale;
  const angle = system ? Math.atan2(system.y - body.y, system.x - body.x) : -2.35;

  ctx.save();
  ctx.globalAlpha = body.mined ? 0.65 : 1;

  // back half of rings (behind planet)
  drawPlanetRing(ctx, body, system, false);

  // Body sprite is baked with light from +x; rotate so +x points at star.
  ctx.save();
  ctx.translate(body.x, body.y);
  ctx.rotate(angle);
  ctx.drawImage(sprite.canvas, -size / 2, -size / 2, size, size);
  ctx.restore();

  // ring shadow cast on planet surface (before front ring)
  drawRingShadowOnPlanet(ctx, body, system);

  // front half of rings
  drawPlanetRing(ctx, body, system, true);

  // Subtle pulsing halo marker for hostile bodies (soft glow only).
  if (body.kind === 'hostile') {
    const pulse = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2.2 + body.x * 0.01));
    const r = body.radius;
    const halo = ctx.createRadialGradient(body.x, body.y, r * 0.9, body.x, body.y, r + 18);
    halo.addColorStop(0, `rgba(255,70,100,${0.10 * pulse})`);
    halo.addColorStop(0.6, `rgba(255,50,80,${0.06 * pulse})`);
    halo.addColorStop(1, 'rgba(255,50,80,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(body.x, body.y, r + 18, 0, TAU);
    ctx.fill();
  }

  ctx.restore();
}

