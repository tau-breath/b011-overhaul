// The live instrument panel. updateHud reads the mission state and writes only the values and
// lines that changed into the DOM: eased fuel, hull and credit figures, the mission clock, the
// sector index, the last six discoveries and the proximity card for the nearest surveyed body.

import { BALANCE } from './config.js';
import { navFor, scoreBreakdown } from './world.js';

const { SCAN_RADIUS, MINE_SPEED, MINE_TIME, HOSTILE_HIT, HOSTILE_HIT_EVERY, HOSTILE_YIELD } = BALANCE;
const HOSTILE_RISK = HOSTILE_HIT * Math.round(MINE_TIME / HOSTILE_HIT_EVERY);
const EASE = 0.18;
const LOG_LIMIT = 5;

const KIND_LABEL = {
  rock: 'rock world',
  ice: 'ice world',
  gas: 'gas giant',
  desert: 'desert world',
  ocean: 'ocean world',
  hostile: 'hostile world',
  station: 'station',
};

const shown = { fuel: null, hull: null, credit: null, score: null };
let refs = null;
let logSignature = '';
let cardSignature = '';
let legSignature = '';

export function resetHud() {
  shown.fuel = null;
  shown.hull = null;
  shown.credit = null;
  shown.score = null;
  logSignature = '';
  cardSignature = '';
  legSignature = '';
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatClock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

function formatDistance(value) {
  return String(Math.max(0, Math.round(Number(value) || 0)));
}

function formatMass(value) {
  const mass = Number(value) || 0;
  return mass >= 10 ? String(Math.round(mass)) : mass.toFixed(1);
}

function kindLabel(kind) {
  const key = String(kind || '').toLowerCase();
  if (KIND_LABEL[key] !== undefined) return KIND_LABEL[key];
  if (key.endsWith(' world') || key === 'gas giant' || key === 'station') return key;
  return key === '' ? 'unknown body' : `${key} world`;
}

function eased(key, target) {
  const value = Number(target) || 0;
  if (shown[key] === null) {
    shown[key] = value;
    return value;
  }
  shown[key] += (value - shown[key]) * EASE;
  return shown[key];
}

function injectStyle() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('hud-dynamic-style') !== null) return;
  const style = document.createElement('style');
  style.id = 'hud-dynamic-style';
  style.textContent = [
    '#hud-return.warn { color: var(--warning); text-shadow: 0 0 18px rgba(255, 179, 71, .2); }',
    '#hud-return.alert { color: var(--danger); text-shadow: 0 0 18px rgba(255, 90, 110, .22); }',
  ].join('\n');
  if (document.head !== null) document.head.appendChild(style);
}

function makeGaugeRow(panel, label, id, unit) {
  const row = document.createElement('div');
  row.className = 'gauge-row';

  const labelEl = document.createElement('div');
  labelEl.className = 'label';
  labelEl.textContent = label;

  const figure = document.createElement('div');
  figure.className = 'figure';

  const value = document.createElement('span');
  value.id = id;
  value.textContent = unit === '%' ? '0.0' : '0';

  const unitEl = document.createElement('span');
  unitEl.className = 'unit';
  unitEl.textContent = unit;

  figure.appendChild(value);
  figure.appendChild(unitEl);
  row.appendChild(labelEl);
  row.appendChild(figure);
  panel.appendChild(row);
  return value;
}

function getRefs() {
  if (typeof document === 'undefined') return null;
  if (refs !== null && refs.doc === document
    && refs.fuel === document.getElementById('hud-fuel')
    && refs.hull === document.getElementById('hud-hull')
    && refs.log === document.getElementById('hud-log')
    && refs.card === document.getElementById('hud-card')
    && refs.creditEl === document.getElementById('hud-credit')
    && refs.scoreEl === document.getElementById('hud-score')
    && refs.returnEl === document.getElementById('hud-return')
    && refs.legs.A.box === document.getElementById('hud-leg-A')) {
    return refs;
  }

  const panel = document.querySelector('.ship-status') || document.body;
  if (panel === null) return null;
  let creditEl = document.getElementById('hud-credit');
  if (creditEl === null) creditEl = makeGaugeRow(panel, 'Credit Balance', 'hud-credit', 'CR');
  let scoreEl = document.getElementById('hud-score');
  if (scoreEl === null) scoreEl = makeGaugeRow(panel, 'Mission Score', 'hud-score', 'PTS');

  injectStyle();

  refs = {
    doc: document,
    fuel: document.getElementById('hud-fuel'),
    hull: document.getElementById('hud-hull'),
    clock: document.getElementById('hud-clock'),
    coords: document.getElementById('hud-coords'),
    header: document.getElementById('hud-header'),
    log: document.getElementById('hud-log'),
    card: document.getElementById('hud-card'),
    creditEl,
    scoreEl,
    returnEl: document.getElementById('hud-return'),
    legs: {
      A: {
        box: document.getElementById('hud-leg-A'),
        name: document.getElementById('hud-leg-A-name'),
        dist: document.getElementById('hud-leg-A-dist'),
        burn: document.getElementById('hud-leg-A-burn'),
        res: document.getElementById('hud-leg-A-res'),
        stake: document.getElementById('hud-leg-A-stake'),
        risk: document.getElementById('hud-leg-A-risk'),
        contract: document.getElementById('hud-leg-A-contract'),
      },
      B: {
        box: document.getElementById('hud-leg-B'),
        name: document.getElementById('hud-leg-B-name'),
        dist: document.getElementById('hud-leg-B-dist'),
        burn: document.getElementById('hud-leg-B-burn'),
        res: document.getElementById('hud-leg-B-res'),
        stake: document.getElementById('hud-leg-B-stake'),
        risk: document.getElementById('hud-leg-B-risk'),
        contract: document.getElementById('hud-leg-B-contract'),
      },
    },
  };
  logSignature = '';
  cardSignature = '';
  legSignature = '';
  return refs;
}

function setText(element, text) {
  if (element !== null && element !== undefined && element.textContent !== text) {
    element.textContent = text;
  }
}

function setLevel(element, level) {
  if (element === null || element === undefined) return;
  element.classList.remove('warn', 'alert', 'warning', 'critical');
  if (level !== '') element.classList.add(level);
}

function renderLog(container, world) {
  const discoveries = Array.isArray(world.discoveries) ? world.discoveries : [];
  const count = discoveries.length;
  const recent = discoveries.slice(-LOG_LIMIT);
  const signature = recent.length === 0
    ? 'empty'
    : recent.map((entry) => `${entry.t}|${entry.name}|${entry.kind}|${entry.ore}|${entry.value}`).join('~');
  if (signature === logSignature) return;
  logSignature = signature;

  while (container.firstChild !== null) container.removeChild(container.firstChild);

  if (count === 0) {
    const line = document.createElement('div');
    line.className = 'log-line dim';
    line.textContent = '[--:--] NO DISCOVERIES YET';
    container.appendChild(line);
    return;
  }

  const start = Math.max(0, count - LOG_LIMIT);
  for (let index = count - 1; index >= start; index -= 1) {
    const discovery = world.discoveries[index];
    const line = document.createElement('div');
    line.className = 'log-line';
    line.textContent = `[${formatClock(discovery.t)}] ${discovery.name} · ${kindLabel(discovery.kind)} · +${Math.round(Number(discovery.value) || 0)} cr`;
    container.appendChild(line);
  }
}

function nearestSurveyed(world) {
  const ship = world.ship;
  const bodies = world.sector && Array.isArray(world.sector.bodies) ? world.sector.bodies : [];
  let body = null;
  let best = Infinity;

  for (const candidate of bodies) {
    if (!candidate.surveyed) continue;
    const distance = Math.hypot(candidate.x - ship.x, candidate.y - ship.y);
    if (distance < best) {
      best = distance;
      body = candidate;
    }
  }

  return body === null ? null : { body, distance: best };
}

function renderCard(container, world) {
  const contact = nearestSurveyed(world);
  // A SCAN RING fitting widens the card's reach, so the panel quotes the ring this ship flies.
  const scanRadius = Number(world.ship && world.ship.scanRadius) || SCAN_RADIUS;
  const inRange = contact !== null && contact.distance <= scanRadius;
  // The ring is part of the card, so fitting a wider one repaints the reach the card quotes.
  const signature = `${Math.round(scanRadius)}|${inRange
    ? `${contact.body.id}|${contact.body.name}|${contact.body.kind}|${contact.body.ore}|${contact.body.value}|${contact.body.hostile ? 1 : 0}|${Math.round(contact.distance)}|${contact.body.mined ? 1 : 0}`
    : 'none'}`;
  if (signature === cardSignature) return;
  cardSignature = signature;

  while (container.firstChild !== null) container.removeChild(container.firstChild);

  const name = document.createElement('div');
  name.className = 'card-name';

  const meta = document.createElement('div');
  meta.className = 'card-meta';

  if (!inRange) {
    name.textContent = 'NO CONTACT';
    meta.textContent = `SCAN RADIUS ${Math.round(scanRadius)} · COST ${BALANCE.SCAN_COST} FUEL`;
    container.appendChild(name);
    container.appendChild(meta);
    return;
  }

  const body = contact.body;
  const payout = body.hostile
    ? Math.round((Number(body.value) || 0) * HOSTILE_YIELD)
    : Math.round(Number(body.value) || 0);
  name.textContent = body.name;

  if (body.hostile) {
    meta.appendChild(document.createTextNode(
      body.mined ? `hostile world · SALVAGED +${payout} CR` : `hostile world · SALVAGE +${payout} CR`,
    ));
    if (!body.mined) {
      meta.appendChild(document.createElement('br'));
      const risk = document.createElement('span');
      risk.className = 'value';
      risk.textContent = `${HOSTILE_RISK} HULL RISK`;
      meta.appendChild(risk);
      meta.appendChild(document.createTextNode(' · hold to cut'));
    }
  } else if (Number(body.ore) <= 0) {
    meta.appendChild(document.createTextNode(
      `${kindLabel(body.kind)} · ${body.mined ? 'SITE LOGGED' : 'SEAM DEPLETED · 0 CR'}`,
    ));
  } else {
    meta.appendChild(document.createTextNode(
      `${kindLabel(body.kind)} · ore ${Number(body.ore) || 0}`,
    ));
    meta.appendChild(document.createElement('br'));
    const value = document.createElement('span');
    value.className = 'value';
    value.textContent = `${payout} cr`;
    meta.appendChild(document.createTextNode('value '));
    meta.appendChild(value);
    if (Number(body.mass) > 0) {
      meta.appendChild(document.createTextNode(` · ${formatMass(body.mass)} J`));
    }
  }
  meta.appendChild(document.createElement('br'));
  meta.appendChild(document.createTextNode(`dist ${formatDistance(contact.distance)} u`));

  container.appendChild(name);
  container.appendChild(meta);
}

/** Write the two offered legs, marking the one the pilot holds and any leg the tank cannot pay for. */
function renderLegs(world) {
  const legs = navFor(world).legs;
  const byKey = { A: null, B: null };
  for (const leg of legs) byKey[leg.key] = leg;
  const selected = world.route === 'B' ? 'B' : 'A';
  // The numbers move while you fly, so the legs are re-written whenever any of them changes.
  const legKey = (leg) => (leg === null
    ? '-'
    : `${leg.body.id}:${leg.dist}:${leg.burn}:${leg.reserve}:${leg.stake}:${leg.risk}:${leg.short ? 1 : 0}:${leg.surveyed ? 1 : 0}:${leg.body.contract ? 1 : 0}`);
  const signature = legs.length === 0 ? 'none' : `${legKey(byKey.A)}|${legKey(byKey.B)}|${selected}`;
  if (signature !== legSignature) {
    legSignature = signature;
    for (const key of ['A', 'B']) {
      const element = refs.legs[key];
      if (element.box === null) continue;
      const leg = byKey[key];
      element.box.classList.toggle('active', leg !== null && key === selected);
      element.box.classList.toggle('short', leg !== null && leg.short);
      element.box.classList.toggle('hostile', leg !== null && Boolean(leg.body.hostile));
      element.box.classList.toggle('contract', leg !== null && Boolean(leg.body.contract));
      setText(element.contract, leg !== null && leg.body.contract ? `+${BALANCE.CONTRACT_BONUS}` : '—');
      if (leg === null) {
        setText(element.name, 'NO CONTACT');
        setText(element.dist, '—');
        setText(element.burn, '—');
        setText(element.res, '—');
        setText(element.stake, '—');
        setText(element.risk, '—');
      } else if (!leg.surveyed) {
        // An unsurveyed signal keeps its identity until a scan pays for it: a rough value band and
        // a distance, never the name, the exact stake or the hazard only a scan would reveal.
        setText(element.name, 'SIGNAL');
        setText(element.dist, String(leg.dist));
        setText(element.burn, leg.burn.toFixed(1));
        setText(element.res, leg.reserve.toFixed(1));
        setText(element.stake, `~${leg.estLow}–${leg.estHigh}`);
        setText(element.risk, '?');
      } else {
        setText(element.name, leg.body.hostile ? `${leg.body.name} · HOSTILE` : leg.body.name);
        setText(element.dist, String(leg.dist));
        setText(element.burn, leg.burn.toFixed(1));
        setText(element.res, leg.reserve.toFixed(1));
        setText(element.stake, `+${leg.stake}`);
        setText(element.risk, leg.risk > 0 ? String(leg.risk) : '—');
      }
    }
  }
}

function getHudRoot() {
  if (typeof document === 'undefined') return null;
  return document.querySelector('.hud');
}

export function setHudMode(mode) {
  const root = getHudRoot();
  if (root === null) return;
  const logPanel = document.querySelector('.log-panel');
  const proximity = document.querySelector('.proximity');

  if (mode === 'title') {
    root.style.display = 'none';
    root.style.opacity = '1';
    if (logPanel) logPanel.style.display = '';
    if (proximity) proximity.style.display = '';
    return;
  }

  if (mode === 'play') {
    root.style.display = '';
    root.style.opacity = '1';
    if (logPanel) logPanel.style.display = '';
    if (proximity) proximity.style.display = '';
    return;
  }

  root.style.display = 'none';
  root.style.opacity = '1';
  if (logPanel) logPanel.style.display = '';
  if (proximity) proximity.style.display = '';
}

/**
 * The return line the panel prints: the price, a floor suffix when the projection cannot promise
 * arrival, and the shortfall when the tank cannot pay. One function, so the wording the panel shows
 * is the wording the checks read.
 */
export function returnText(quote, fuelNow) {
  const needed = Number(quote.fuel) || 0;
  const fuel = Number(fuelNow) || 0;
  const floor = quote.reached ? '' : '+';
  if (needed > fuel) return `RETURN ${needed.toFixed(1)}${floor} · SHORT ${(needed - fuel).toFixed(1)}`;
  if (!quote.reached) return `RETURN ${needed.toFixed(1)}+ · RANGE LIMIT`;
  return `RETURN ${needed.toFixed(1)} · OK`;
}

export function updateHud(world) {
  const elements = getRefs();
  if (elements === null || world === null || world === undefined) return;

  const ship = world.ship;
  if (ship === null || ship === undefined) return;

  const fuelMax = Number(ship.fuelMax) || BALANCE.FUEL_MAX;
  const hullMax = Number(ship.hullMax) || BALANCE.HULL_MAX;

  // The tank and the hull are honest immediately: an eased figure would disagree with the bar and
  // with the RETURN line it is being compared to. Only credit and score settle softly.
  const fuel = clamp(Number(ship.fuel) || 0, 0, fuelMax);
  const hull = clamp(Number(ship.hull) || 0, 0, hullMax);
  const credit = eased('credit', Number(ship.credit) || 0);
  const score = scoreBreakdown(world);
  const points = eased('score', score.total);

  if (elements.fuel) setText(elements.fuel, fuel.toFixed(1));
  setText(elements.hull, hull.toFixed(1));
  setText(elements.creditEl, String(Math.round(credit)));
  setText(elements.scoreEl, String(Math.round(points)));
  // The mission clock starts when the guide ends: tutored minutes are never charged.
  setText(elements.clock, formatClock(world.t - (Number(world.tutTime) || 0)));
  const speed = Math.hypot(Number(ship.vx) || 0, Number(ship.vy) || 0);
  // The pull the ship feels right now, so a pilot can see why the drift is bending.
  const pull = Number(ship.gravPull) || 0;
  const speedText = pull >= 3 ? `SPD ${speed.toFixed(0)} u/s · G ${Math.round(pull)}` : `SPD ${speed.toFixed(0)} u/s`;
  setText(elements.coords, speedText);
  if (elements.coords !== null) {
    // The class follows the hold this ship may use, so a CUT SPEED fitting reads on the HUD too.
    const mineSpeed = Number(ship.mineSpeed) || MINE_SPEED;
    elements.coords.classList.toggle('fast', speed > mineSpeed);
    elements.coords.classList.toggle('safe', speed <= mineSpeed);
  }

  const stats = world.stats || {};
  let surveyed = Number(stats.scanned);
  if (!Number.isFinite(surveyed)) {
    const bodies = world.sector && Array.isArray(world.sector.bodies) ? world.sector.bodies : [];
    surveyed = bodies.reduce((total, body) => total + (body.surveyed ? 1 : 0), 0);
  }
  const systems = Number.isFinite(Number(stats.systems))
    ? Number(stats.systems)
    : (world.sector && Array.isArray(world.sector.systems) ? world.sector.systems.length : 0);
  const bodies = Number.isFinite(Number(stats.bodies))
    ? Number(stats.bodies)
    : (world.sector && Array.isArray(world.sector.bodies) ? world.sector.bodies.length : 0);

  setText(elements.header, `${systems} SYSTEMS · ${bodies} BODIES · ${surveyed} SURVEYED`);

  const fuelLevel = fuel <= fuelMax * 0.12 ? 'critical' : fuel <= fuelMax * 0.3 ? 'warning' : '';
  const hullLevel = hull <= hullMax * 0.12 ? 'critical' : hull <= hullMax * 0.3 ? 'warning' : '';
  if (elements.fuel) setLevel(elements.fuel, fuelLevel);
  setLevel(elements.hull, hullLevel);

  // The return price sits under the tank it has to come out of, so the tank reads as a budget. The
  // quote also says whether the flight arrives inside the projection limit; when it does not, the
  // panel prints the same floor suffix the drawn curve prints, so OK never sits over a 34.0+ line.
  const quote = navFor(world).return;
  const fuelNow = Number(ship.fuel) || 0;
  if (elements.returnEl !== null) {
    setText(elements.returnEl, returnText(quote, fuelNow));
    const needed = Number(quote.fuel) || 0;
    setLevel(elements.returnEl,
      needed > fuelNow ? 'alert' : (!quote.reached || needed > fuelNow * 0.7) ? 'warn' : '');
  }

  if (elements.log !== null) renderLog(elements.log, world);
  if (elements.card !== null) renderCard(elements.card, world);
  if (elements.legs !== undefined && elements.legs.A.box !== null) renderLegs(world);
}
