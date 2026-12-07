// DRIFT SURVEY — single source of truth for balance, physics and palette.
// Every tunable number an expedition depends on lives here (frozen at freeze/v1).
// Conventions: distances in world units (u), time in seconds, speed u/s, acceleration u/s^2,
// angles in radians, credits in CR. Nothing below depends on the display resolution.

/** The six-colour palette of a survey console: warm black, bone, sodium amber, oxidised
 *  slate, rust and sage. No other hex value may be drawn (WT4 probe checks this), and no
 *  neon: the accent earns its force by being rare, not by glowing. */
export const PALETTE = {
  space: '#0B0D0B', // canvas: warm near-black, the dark of an unlit cabin
  gold: '#E3A046', // sodium lamp amber: stars, credits, heat, the chosen route
  cyan: '#E5DDC9', // bone: hull outline, thrust trail, primary text and rules
  purple: '#5F7F8C', // oxidised slate: gravity wells, orbits, secondary data
  red: '#C2563E', // rust: damage, hull loss, critical UI
  green: '#8FAE8B', // sage: cargo, hotspots, fitted modules
};

/** Palette as an ordered list (probe/serialisation help; solid fills must use PALETTE keys). */
export const PALETTE_LIST = Object.values(PALETTE);

export const CFG = {
  // ---- time & stage -------------------------------------------------------
  STEP: 1 / 60, // fixed simulation step
  MAX_STEPS: 5, // catch-up cap per rendered frame
  DESIGN: { width: 1280, height: 800 }, // design resolution; CSS scales the canvas

  // ---- ship reserves ------------------------------------------------------
  FUEL_MAX: 100,
  HULL_MAX: 100,
  START_CREDIT: 24, // enough for one tank, so the first purchase is a choice

  // ---- flight model -------------------------------------------------------
  THRUST: 190, // u/s^2 at full input
  TURN: 2.6, // rad/s
  DRAG: 0.42, // 1/s velocity damping in open space
  DRAG_IN_WELL: 0.1, // 1/s inside a gravity well (never 0: control must stay possible)
  THRUST_BURN: 1.6, // fuel units per second of powered flight (100 -> ~62 s)
  COAST_MIN_SPEED: 2, // below this with no fuel the ship is adrift -> tow

  // ---- gravity ------------------------------------------------------------
  MU_STAR: 6.0e5,
  MU_PLANET: 1.8e4,
  MU_COMET: 2.0e3,
  GRAV_CAP: 60, // u/s^2 cap on the pull of one body
  WELL_STAR: 620, // well radius (u)
  WELL_PLANET: 260,

  // ---- slingshot ----------------------------------------------------------
  SLING_MAX: 80, // u/s cap on the assist
  SLING_BAND: 60, // |rp - r_ideal| < 60 u counts as a banded slingshot
  SLING_FUEL_REFUND: 1, // fuel refunded on a banded slingshot

  // ---- active scan --------------------------------------------------------
  SCAN_COST: 2, // fuel, charged at activation (never after)
  SCAN_RADIUS: 800, // u
  SCAN_TIME: 0.5, // s for the ring to expand 0 -> SCAN_RADIUS
  SCAN_PREDICT: 5, // s of future orbit drawn

  // ---- fly-by mining (no stopping, ever) ----------------------------------
  MINE_RADIUS: 34, // hotspot radius (u)
  MINE_V_MIN: 120, // u/s lower edge of the velocity window
  MINE_V_MAX: 320, // u/s upper edge of the velocity window
  MINE_WINDOW: 80, // |v - v*| <= 80 u/s for the hotspot's ideal speed v*
  MINE_GRAZE_V: 380, // above this a pass is a graze, not a cut
  MINE_DWELL: 0.1, // passing through the ring faster than this never counts as a pass
  CARGO_BASE: 4, // cargo units of a pass with precision 0
  CARGO_PRECISION: 4, // extra units at precision 1 -> 4..8
  RICH_MULT: 1.6, // high-value hotspot multiplier
  HOTSPOT_COOLDOWN: 6, // s before the same hotspot can pay again
  GRAZE_DAMAGE: 2.5, // hull per graze
  CARGO_OVERLOAD: 150, // cargo units above this slow the ship
  CARGO_OVERLOAD_THRUST: 0.85, // thrust multiplier while overloaded

  // ---- fuel, repair, upkeep (F is fuel, R is repair, no fallback) ---------
  FUEL_PRICE: 2, // CR per unit at the gate
  REPAIR_PRICE: 2.5, // CR per hull point at the gate
  GATE_RANGE: 140, // u: F/R only inside this
  SETTLE_RANGE: 70, // u: ENTER settles only inside this
  UPKEEP: 0.5, // CR per second while flying
  SCOOP_RANGE: 120, // u from a star
  SCOOP_RATE: 12, // fuel per second
  SCOOP_HEAT: 5.8, // hull per second while scooping

  // ---- hazards ------------------------------------------------------------
  FLARE_CHANCE: 0.15, // per run
  FLARE_WARN: 1.5, // s of warning before the heat ring expands
  FLARE_TIME: 3, // s the flare holds
  FLARE_RADIUS_START: 50,
  FLARE_RADIUS_END: 120,
  FLARE_DAMAGE: 18, // hull per second inside the flare ring
  STORM_DAMAGE: 6, // hull per second inside a storm

  // ---- scoring & settlement ----------------------------------------------
  SCORE_BODY: 60, // per surveyed body
  SCORE_CONTRACT: 150, // per completed contract
  TIME_PENALTY: 0.5, // CR per second of flight time, applied after hull%

  // ---- hangar (meta, never touches a settled score) -----------------------
  HANGAR_SHARE: 0.1, // tenth of the settled balance banked
  MODULE_DURABILITY: 3, // runs a fitted module lasts
  MODULE_LOSS_CHANCE: 0.1, // chance a module is lost when its durability ends
  MODULES: [
    { id: 'heatShield', name: 'HEAT SHIELD', cost: 300, note: '5 s of heat immunity, once a run' },
    { id: 'gravAnchor', name: 'GRAV ANCHOR', cost: 350, note: 'brakes twice as hard inside a well' },
    { id: 'cargoClamp', name: 'CARGO CLAMP', cost: 250, note: 'no overload penalty' },
    { id: 'slingTuner', name: 'SLING TUNER', cost: 400, note: 'slingshot band +40 u' },
  ],
  HEAT_SHIELD_TIME: 5,
  SLING_TUNER_BONUS: 40,

  // ---- camera -------------------------------------------------------------
  ZOOM_MIN: 0.55, // at full cruise speed
  ZOOM_MAX: 1.35, // at rest
  ZOOM_SPEED: 700, // u/s at which the camera reaches ZOOM_MIN
  CAM_LERP: 6, // 1/s easing for camera position and zoom

  // ---- sector generation --------------------------------------------------
  BODY_MIN: 7,
  BODY_MAX: 9,
  STAR_RADIUS: 90,
  PLANET_RADIUS_MIN: 26,
  PLANET_RADIUS_MAX: 62,
  ASTEROID_RADIUS_MIN: 12,
  ASTEROID_RADIUS_MAX: 26,
  ORBIT_MIN: 380,
  ORBIT_MAX: 2400,
  SECTOR_RADIUS: 2800,
  GATE_ORBIT: 900,
  HOTSPOTS_PER_BODY: 2,
  CONTRACTS_PER_RUN: 1,

  // ---- hud ----------------------------------------------------------------
  HUD_MIN_PX: 14, // smallest HUD text at design scale
  LOG_LINES: 3, // discovery lines on the play screen
  LOG_MAX: 40,

  // ---- persistence --------------------------------------------------------
  STORE_KEY: 'drift.survey.meta.v1',
};
