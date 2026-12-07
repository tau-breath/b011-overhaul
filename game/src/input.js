// Keyboard and pointer input for DRIFT SURVEY. Held keys are exposed directly on `state`; the
// one-shot presses (scan, mine, pause, confirm) are getters that return true once and clear, so a
// press between two fixed steps is never lost and never fires twice. A left click on the canvas
// counts as confirm, which starts the game from the title screen.

import { CFG } from './config.js';

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const THRUST = new Set(['KeyW', 'ArrowUp']);
const SCAN = new Set(['Space']);
const MINE = new Set(['KeyE']);
const REFUEL = new Set(['KeyF']);
const REPAIR = new Set(['KeyR']);
const PAUSE = new Set(['KeyP', 'Escape']);
const CONFIRM = new Set(['Enter', 'Space']);
const SETTLE = new Set(['Enter', 'NumpadEnter']);
const ROUTE_CYCLE = new Set(['Tab']);
const ROUTE_A = new Set(['Digit1', 'Numpad1']);
const ROUTE_B = new Set(['Digit2', 'Numpad2']);
const ROUTE_C = new Set(['Digit3', 'Numpad3']);
const ROUTE_D = new Set(['Digit4', 'Numpad4']);

function toDesign(target, clientX, clientY) {
  const rect = target.getBoundingClientRect();
  const w = rect.width || 1;
  const h = rect.height || 1;
  const scale = Math.min(w / CFG.DESIGN.width, h / CFG.DESIGN.height);
  const ox = (w - CFG.DESIGN.width * scale) / 2;
  const oy = (h - CFG.DESIGN.height * scale) / 2;
  return {
    x: (clientX - rect.left - ox) / scale,
    y: (clientY - rect.top - oy) / scale,
  };
}

export function createInput(target) {
  let left = false;
  let right = false;
  let thrust = false;
  let scan = false;
  let mine = false;
  let refuel = false;
  let repair = false;

  let scanPressed = false;
  let minePressed = false;
  let pausePressed = false;
  let confirmPressed = false;
  let routeCyclePressed = false;
  let routeAPressed = false;
  let routeBPressed = false;
  let routeCPressed = false;
  let routeDPressed = false;
  let settlePressed = false;
  let mouseX = 0;
  let mouseY = 0;
  let pointerDown = false;
  let clickPressed = false;

  const state = {
    get thrust() {
      return thrust;
    },
    /** -1 for left, 1 for right, 0 for neither or both. */
    get turn() {
      return (right ? 1 : 0) - (left ? 1 : 0);
    },
    get scan() {
      return scan;
    },
    get mine() {
      return mine;
    },
    get refuel() {
      return refuel;
    },
    get repair() {
      return repair;
    },
    get scanPressed() {
      const pressed = scanPressed;
      scanPressed = false;
      return pressed;
    },
    get minePressed() {
      const pressed = minePressed;
      minePressed = false;
      return pressed;
    },
    get pause() {
      const pressed = pausePressed;
      pausePressed = false;
      return pressed;
    },
    get confirm() {
      const pressed = confirmPressed;
      confirmPressed = false;
      return pressed;
    },
    get settle() {
      const pressed = settlePressed;
      settlePressed = false;
      return pressed;
    },
    get routeCycle() {
      const pressed = routeCyclePressed;
      routeCyclePressed = false;
      return pressed;
    },
    get routeA() {
      const pressed = routeAPressed;
      routeAPressed = false;
      return pressed;
    },
    get routeB() {
      const pressed = routeBPressed;
      routeBPressed = false;
      return pressed;
    },
    get routeC() {
      const pressed = routeCPressed;
      routeCPressed = false;
      return pressed;
    },
    get routeD() {
      const pressed = routeDPressed;
      routeDPressed = false;
      return pressed;
    },
    get mouseX() {
      return mouseX;
    },
    get mouseY() {
      return mouseY;
    },
    get pointerDown() {
      return pointerDown;
    },
    get click() {
      const pressed = clickPressed;
      clickPressed = false;
      return pressed;
    },
  };

  function onKeyDown(event) {
    const code = event.code;
    if (THRUST.has(code)) {
      thrust = true;
      event.preventDefault();
    } else if (LEFT.has(code)) {
      left = true;
      event.preventDefault();
    } else if (RIGHT.has(code)) {
      right = true;
      event.preventDefault();
    } else if (CONFIRM.has(code)) {
      // SPACE is both the scan key and, on the title and debrief screens, the way on: the same press
      // arms a scan and confirms, so the caption and the key it names finally agree.
      if (!event.repeat) confirmPressed = true;
      if (SETTLE.has(code) && !event.repeat) settlePressed = true;
      if (SCAN.has(code)) {
        scan = true;
        if (!event.repeat) scanPressed = true;
        event.preventDefault();
      }
    } else if (MINE.has(code)) {
      mine = true;
      if (!event.repeat) minePressed = true;
    } else if (REFUEL.has(code)) {
      refuel = true;
    } else if (REPAIR.has(code)) {
      repair = true;
    } else if (PAUSE.has(code)) {
      if (!event.repeat) pausePressed = true;
      event.preventDefault();
    } else if (ROUTE_CYCLE.has(code)) {
      if (!event.repeat) routeCyclePressed = true;
      event.preventDefault();
    } else if (ROUTE_A.has(code)) {
      if (!event.repeat) routeAPressed = true;
    } else if (ROUTE_B.has(code)) {
      if (!event.repeat) routeBPressed = true;
    } else if (ROUTE_C.has(code)) {
      if (!event.repeat) routeCPressed = true;
    } else if (ROUTE_D.has(code)) {
      if (!event.repeat) routeDPressed = true;
    }
  }

  function onKeyUp(event) {
    const code = event.code;
    if (THRUST.has(code)) thrust = false;
    else if (LEFT.has(code)) left = false;
    else if (RIGHT.has(code)) right = false;
    else if (SCAN.has(code)) scan = false;
    else if (MINE.has(code)) mine = false;
    else if (REFUEL.has(code)) refuel = false;
    else if (REPAIR.has(code)) repair = false;
  }

  function onBlur() {
    left = false;
    right = false;
    thrust = false;
    scan = false;
    mine = false;
    refuel = false;
    repair = false;
  }

  function updatePointer(event) {
    const p = toDesign(target, event.clientX, event.clientY);
    mouseX = p.x;
    mouseY = p.y;
  }

  function onPointerMove(event) {
    updatePointer(event);
  }

  function onPointerDown(event) {
    updatePointer(event);
    if (event.button === 0) {
      pointerDown = true;
      clickPressed = true;
    }
  }

  function onPointerUp(event) {
    updatePointer(event);
    if (event.button === 0) pointerDown = false;
  }

  function onPointerLeave() {
    pointerDown = false;
  }

  function onClick(event) {
    updatePointer(event);
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  target.addEventListener('pointermove', onPointerMove);
  target.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);
  target.addEventListener('pointerleave', onPointerLeave);
  target.addEventListener('click', onClick);

  return {
    state,
    /** Drop every held key and queued edge: called when a screen hands over to play. */
    reset() {
      left = false;
      right = false;
      thrust = false;
      scan = false;
      mine = false;
      refuel = false;
      repair = false;
      scanPressed = false;
      minePressed = false;
      pausePressed = false;
      confirmPressed = false;
      routeCyclePressed = false;
      routeAPressed = false;
      routeBPressed = false;
      routeCPressed = false;
      routeDPressed = false;
      settlePressed = false;
      pointerDown = false;
    },
    setCursor(hovered) {
      try { target.style.cursor = hovered ? 'pointer' : ''; } catch (e) {}
    },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      target.removeEventListener('pointermove', onPointerMove);
      target.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      target.removeEventListener('pointerleave', onPointerLeave);
      target.removeEventListener('click', onClick);
    },
  };
}
