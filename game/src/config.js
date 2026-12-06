// DRIFT SURVEY balance table. Every tunable number that shapes the run lives here so the
// economy, the thrust feel and the scoring can be retuned without touching game logic. The
// design resolution is fixed; the stage scales it, so no rule below depends on screen size.

export const BALANCE = {
  // Ship reserves: fuel is the mission's one real currency; hull is the other way to lose.
  FUEL_MAX: 100,
  HULL_MAX: 100,

  // Thrust model: acceleration in units/s^2, turn rate in rad/s, 0.42/s velocity damping, and the
  // fuel a powered second costs, so a full tank buys about 62 seconds of full thrust.
  THRUST: 190,
  TURN: 2.6,
  DRAG: 0.42,
  THRUST_BURN: 1.6,

  // Scan: a ring costs 2 fuel, expands for 1.4 s and reveals every body inside 620 units.
  SCAN_COST: 2,
  SCAN_RADIUS: 620,
  SCAN_TIME: 1.4,

  // Mining: 4 fuel and 1.5 s of holding station within 110 units of a body. The cut breaks at
  // 60 u/s, and a nudge above that limit is forgiven for 0.9 s, so a well inside a gravity pull
  // does not cancel a cut the pilot is already holding.
  MINE_COST: 4,
  MINE_TIME: 1.5,
  MINE_RANGE: 110,
  MINE_SPEED: 60,
  MINE_SPEED_GRACE: 0.9,

  // Refuelling: hold near a star or station within 140 units to take on 9 fuel per second.
  REFUEL_RATE: 9,
  REFUEL_RANGE: 140,

  // Hazards and docking: a storm chips 6 hull per second; docking needs 70 units.
  STORM_DAMAGE: 6,
  DOCK_RANGE: 70,
  // A hostile world pays a hazard premium; the cut is made under fire.
  HOSTILE_YIELD: 2.2,
  HOSTILE_HIT: 6,
  HOSTILE_HIT_EVERY: 0.5,
  // Fuel runs dry: the ship may still coast. It is lost only once it has stopped out of reach.
  LOST_SPEED: 2,
  // Docked at the gate, F services the ship: the tank fills at 2 CR a unit and the hull is patched
  // at 2.5 CR a point, so coming home whole is a purchase and not a reset.
  HULL_REPAIR_RATE: 4,
  HULL_REPAIR_COST: 2.5,
  // Supply is not free: a station sells fuel at 2 CR a unit, and a star scoops free fuel at 12 a
  // second while its heat takes 5.8 hull a second off the ship. A tank rescued at a star therefore
  // costs about half the hull and roughly three fifths of what the pump charges: a bargain for a
  // pilot who still has hull to spend, and a death sentence below 40 hull.
  STATION_FUEL_COST: 2,
  SCOOP_RATE: 12,
  SCOOP_HEAT: 5.8,
  SCOOP_RANGE: 120,
  // Kepler Gate keeps one emergency reserve a run: below this share of the tank it hands out free
  // fuel once, so an empty tank with an empty account can limp home and earn, while a pilot who
  // spends it must keep fuel or credit for the way back.
  EMERGENCY_FUEL_FLOOR: 0.15,

  // Gravity: stars and worlds are wells. The pull is mu / distance^2, capped so a close pass is a
  // shove and not a wall, and faded out at the rim of the well.
  GRAV_STAR: 600000,
  GRAV_WORLD: 18000,
  GRAV_CAP: 60,
  GRAV_WELL_STAR: 620,
  GRAV_WELL_WORLD: 260,

  // Return maths: the projection already flies the ship, so the margin only covers a pilot's slack.
  RETURN_MARGIN: 1.08,

  // Scoring: start with 24 cr so the first tank of fuel is a choice and not a wall, lose 30 cr per
  // minute (half a credit a second, so the penalty runs smoothly instead of stepping once a
  // minute), and bank 60 cr per surveyed body.
  START_CREDIT: 24,
  TIME_PENALTY_PER_MIN: 30,
  SURVEY_BONUS: 60,
  // One priority contract a run: the marked site pays this on docking once it has been cut.
  CONTRACT_BONUS: 150,

  // Hangar: between runs the office banks a tenth of the settled balance as hangar credit, after
  // the score is fixed, and sells four fittings with it. Nothing here can change a settled score.
  HANGAR_SHARE: 0.1,
  HANGAR_COST_TANK: 300,
  HANGAR_COST_REPAIR: 400,
  HANGAR_TANK_BONUS: 20,
  HANGAR_REPAIR_FACTOR: 0.8,
  // A wider ring and a faster hold: both are field comfort, and neither adds or removes a point.
  HANGAR_COST_SCAN: 350,
  HANGAR_COST_MINE: 450,
  HANGAR_SCAN_BONUS: 0.25,
  HANGAR_MINE_BONUS: 0.35,
};

/** Fixed simulation step: 60 updates a second, whatever the display refresh rate. */
export const STEP = 1 / 60;

/** Design resolution of the stage; the canvas fills this and CSS scales it to the window. */
export const DESIGN = { width: 1280, height: 800 };
