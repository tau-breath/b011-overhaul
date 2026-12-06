// Boot and the one loop. The URL picks a seed and, for screenshots, a scene. The world advances in
// fixed 1/60 s steps (a slow frame catches up at most five), input is read every frame, and the
// screen machine follows the mission: title -> play, dock -> report, lost -> lost, pause -> paused.
// With ?shot= the real loop never starts: shots.js is imported on demand, plays the scene forward,
// and the renderer paints it twice and sets window.__shotReady so a screenshot can be taken.

import { STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, stepWorld, cycleRoute, setRoute, completeGuide } from './world.js';
import { createInput } from './input.js';
import { resetHud } from './hud.js';
import { readHangar, bankHangar, buyModule, HANGAR_MODULES } from './hangar.js';
import { playEvent, setThrust, unlockAudio } from './audio.js';
import {
  createRenderer,
  SCREEN_LOST,
  SCREEN_PAUSED,
  SCREEN_PLAY,
  SCREEN_REPORT,
  SCREEN_TITLE,
} from './render.js';
// The capture autopilot is loaded on demand below, so the playable bundle never carries it.

/** Catch up at most five fixed steps in one frame; older time is dropped, not replayed. */
const MAX_STEPS = 5;
const DEFAULT_SEED = 7;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
let seed = Number.isInteger(seedParam) ? seedParam : DEFAULT_SEED;

const canvas = document.getElementById('game');
// The hangar ledger outlives every run: the office's tenth of each settled balance, and the
// fittings bought with it.
let hangar = readHangar();
let world = createWorld(createRandom(seed), hangar);
world.seed = seed;
world.hangar = hangar;
const renderer = createRenderer(canvas);

window.__drift = { world, renderer, hangar };

/** Each new expedition moves the seed on, so a restart is a different sector and not the same one. */
function nextSeed(current) {
  return (current * 1664525 + 1013904223) % 1000000007;
}

function resetWorld() {
  seed = nextSeed(seed);
  // A new sector, with whatever the hangar has fitted by now.
  world = createWorld(createRandom(seed), hangar);
  world.seed = seed;
  world.hangar = hangar;
  resetHud();
  window.__drift.world = world;
}

async function runShot(name) {
  // Capture-only code: a plain play session never downloads this module.
  const { stageShot } = await import('./shots.js');
  const screen = stageShot(name, world);
  renderer.draw(world, screen, performance.now());
  renderer.draw(world, screen, performance.now());
  window.__shotReady = true;
}

function runGame() {
  const input = createInput(canvas);

  // Browsers only allow sound after a gesture; the first key press wakes the context.
  window.addEventListener('keydown', () => unlockAudio(), { once: true });
  window.addEventListener('pointerdown', () => unlockAudio(), { once: true });

  let screen = SCREEN_TITLE;
  let accumulator = 0;
  let last = performance.now();
  const events = [];

  function stepOnce() {
    events.length = 0;
    stepWorld(world, STEP, input.state, events);
    // The sound reads the same events the rules publish: one source, so sound and rule cannot drift.
    for (const name of events) playEvent(name);
    setThrust(world.ship.thrusting);
    if (events.includes('lost')) {
      screen = SCREEN_LOST;
      accumulator = 0;
    }
  }

  function handleEdges() {
    // 1-4 are the hangar keys. In flight 1 and 2 pick a leg and 3 and 4 do nothing; on the title
    // and the debrief the same four buy the fittings, so the tenth a settled run banks can be spent
    // on the next. All four are read here every frame, so no press lingers into another screen.
    const digit = [
      input.state.routeA,
      input.state.routeB,
      input.state.routeC,
      input.state.routeD,
    ].findIndex(Boolean);
    if (screen === SCREEN_PLAY) {
      if (input.state.routeCycle) cycleRoute(world);
      if (digit === 0) setRoute(world, 'A');
      if (digit === 1) setRoute(world, 'B');
    } else if (screen === SCREEN_TITLE || screen === SCREEN_REPORT) {
      if (digit >= 0 && digit < HANGAR_MODULES.length) {
        const result = buyModule(hangar, HANGAR_MODULES[digit].id);
        world.hangarNote = result.reason;
        world.hangar = hangar;
        // The debrief prints the balance it holds, so a fitting bought on the debrief shows at once.
        world.hangarBalance = hangar.credits;
      }
    }

    // Docked at the gate with a log to settle: ENTER banks the mission, F services and W flies on.
    if (input.state.settle && screen === SCREEN_PLAY && world.dockReady) {
      // The score is fixed at this instant, so the office's tenth is banked beside it, never inside
      // it: the run that ends here loses no point to the fitting it buys next.
      // STEP 4 of the guided opening names ENTER as its finish, so the settle is where it ends.
      completeGuide(world);
      const bank = bankHangar(hangar, Number(world.ship.credit) || 0);
      world.hangarEarn = bank.earn;
      world.hangarBalance = bank.balance;
      world.hangarNote = '';
      world.hangar = hangar;
      screen = SCREEN_REPORT;
      accumulator = 0;
      input.reset();
      return;
    }

    if (input.state.pause) {
      if (screen === SCREEN_PLAY) {
        screen = SCREEN_PAUSED;
        accumulator = 0;
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        accumulator = 0;
      }
    }

    if (input.state.confirm) {
      if (screen === SCREEN_TITLE) {
        // Fit the hangar's modules on a fresh world of the same sector before the first burn.
        world = createWorld(createRandom(seed), hangar);
        world.seed = seed;
        world.hangar = hangar;
        resetHud();
        window.__drift.world = world;
        screen = SCREEN_PLAY;
        accumulator = 0;
        input.reset();
      } else if (screen === SCREEN_REPORT || screen === SCREEN_LOST) {
        resetWorld();
        screen = SCREEN_PLAY;
        accumulator = 0;
        input.reset();
      }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const delta = Math.min((now - last) / 1000, STEP * MAX_STEPS);
    last = now;

    handleEdges();

    if (screen === SCREEN_PLAY) {
      accumulator = Math.min(accumulator + delta, STEP * MAX_STEPS);
      let steps = 0;
      while (accumulator >= STEP && steps < MAX_STEPS && screen === SCREEN_PLAY) {
        stepOnce();
        accumulator -= STEP;
        steps += 1;
      }
    } else {
      accumulator = 0;
    }

    renderer.draw(world, screen, now);
  }

  requestAnimationFrame(frame);
}

if (shot) runShot(shot).catch((error) => console.error('shot failed', error));
else runGame();
