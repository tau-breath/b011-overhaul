// The hangar between runs for DRIFT SURVEY. A settled mission banks a tenth of its closing credit
// balance here, after the score has been fixed, so buying growth never costs a point. The balance
// and the fitted modules live in one localStorage key; a browser that refuses storage simply
// forgets between runs instead of failing.

import { BALANCE } from './config.js';

export const HANGAR_KEY = 'drift-survey-hangar';

/** The four fittings the office sells, priced in hangar credit and never in mission credit. */
export const HANGAR_MODULES = [
  {
    id: 'fuelTank',
    key: '1',
    name: 'FUEL TANK +20',
    cost: BALANCE.HANGAR_COST_TANK,
    detail: 'TANK 100 - 120, STARTS FULL',
  },
  {
    id: 'repair',
    key: '2',
    name: 'REPAIR -20%',
    cost: BALANCE.HANGAR_COST_REPAIR,
    detail: 'PATCH 2.5 - 2.0 CR/PT',
  },
  {
    id: 'scanRadius',
    key: '3',
    name: 'SCAN RING +25%',
    cost: BALANCE.HANGAR_COST_SCAN,
    detail: 'REACH 620 - 775 u',
  },
  {
    id: 'mineSpeed',
    key: '4',
    name: 'CUT SPEED +35%',
    cost: BALANCE.HANGAR_COST_MINE,
    detail: 'HOLD 60 - 81 u/s',
  },
];

function emptyHangar() {
  return { credits: 0, modules: {} };
}

function storage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage;
  } catch (error) {
    return null;
  }
  return null;
}

/** Read the office ledger, ignoring anything a hand-edited key may have broken. */
export function readHangar() {
  const store = storage();
  if (store === null) return emptyHangar();
  try {
    const raw = store.getItem(HANGAR_KEY);
    if (!raw) return emptyHangar();
    const data = JSON.parse(raw);
    const credits = Math.max(0, Math.floor(Number(data && data.credits) || 0));
    const modules = {};
    if (data && data.modules && typeof data.modules === 'object') {
      for (const module of HANGAR_MODULES) {
        if (data.modules[module.id] === true) modules[module.id] = true;
      }
    }
    return { credits, modules };
  } catch (error) {
    return emptyHangar();
  }
}

/** Write the ledger; a refused write leaves the run playable with in-memory progress only. */
export function writeHangar(hangar) {
  const store = storage();
  if (store === null) return false;
  try {
    store.setItem(HANGAR_KEY, JSON.stringify({
      credits: Math.max(0, Math.floor(Number(hangar.credits) || 0)),
      modules: hangar.modules || {},
    }));
    return true;
  } catch (error) {
    return false;
  }
}

/** The office's tenth of a settled balance. The score is already fixed when this runs. */
export function hangarEarn(credit) {
  return Math.max(0, Math.floor((Number(credit) || 0) * BALANCE.HANGAR_SHARE));
}

/** Bank the tenth of a settled run and report what the debrief prints. */
export function bankHangar(hangar, credit) {
  const earn = hangarEarn(credit);
  hangar.credits = Math.max(0, Math.floor(Number(hangar.credits) || 0)) + earn;
  writeHangar(hangar);
  return { earn, balance: hangar.credits };
}

/** Fit a module with hangar credit. Returns why it was refused when it was. */
export function buyModule(hangar, id) {
  const module = HANGAR_MODULES.find((entry) => entry.id === id);
  if (module === undefined) return { ok: false, reason: 'UNKNOWN MODULE' };
  if (hangar.modules[id] === true) return { ok: false, reason: 'ALREADY FITTED' };
  if (hangar.credits < module.cost) {
    return { ok: false, reason: `NEED ${module.cost - hangar.credits} CR` };
  }
  hangar.credits -= module.cost;
  hangar.modules[id] = true;
  writeHangar(hangar);
  return { ok: true, reason: `${module.name} FITTED` };
}
