# CONTRACTS — B-011 Phase 0 freeze (freeze/v1)

Everything in this document is **frozen**. Five worktrees build against it in parallel. A change to
any signature, state field or event name below is a change request to the integrator, not a local
edit. The tag `freeze/v1` marks the commit this document describes.

Base: `tau-breath/b011-overhaul` `main` (v20 snapshot `e209353` + `MASTER_PLAN.md` `1f0fa28`).

---

## 1. Frozen shared files (integrator-owned — nobody else edits)

| File | Role |
|---|---|
| `CONTRACTS.md` | this document |
| `game/index.html` | one canvas + one module script; design resolution 1280×800 |
| `game/src/config.js` | every tunable number and the six-colour palette |
| `game/src/state.js` | state tree, `createMeta/loadMeta/saveMeta`, `createShip`, `createState` |
| `game/src/assets.js` | media registry loader (`loadAssets`, `getImage/getAudio/getVideo`, `playBgm`) |
| `game/src/main.js` | bootstrap, fixed-step loop, input snapshot, camera, screen machine, `?shot=` staging |
| `game/src/input.js` | keyboard/pointer → input state (v20, unchanged) |
| `game/assets/manifest.json` | media registry data (append-only; integrator merges) |
| `main.ts`, `serve.ts`, `vendor/makefun-game.ts`, `shots.json`, `LICENSE` | submission gate — untouched |

Frozen files may only change by a worktree asking the integrator; the integrator applies it on
`main` and merges forward.

## 2. File ownership

| WT | Branch · path | May modify (only these) | Read-only dependence |
|---|---|---|---|
| WT1 core | `wt/core` · `/data/home/b011-wt-core` | `game/src/math.js`, `game/src/orbit.js`, `game/src/flight.js` | `config.js`, `state.js` |
| WT2 world | `wt/world` · `/data/home/b011-wt-world` | `game/src/world.js`, `game/src/economy.js` | `config.js`, `state.js`, `orbit.js` signatures |
| WT3 interact | `wt/interact` · `/data/home/b011-wt-interact` | `game/src/scan.js`, `game/src/mining.js` | `config.js`, `state.js` |
| WT4 art | `wt/art` · `/data/home/b011-wt-art` | `game/src/render/space.js`, `game/src/render/ship.js` | `config.js`, `state.js`, `assets.js` |
| WT5 ui | `wt/ui` · `/data/home/b011-wt-ui` | `game/src/ui/hud.js`, `game/src/ui/screens.js`, `game/src/ui/hangar.js`, `game/src/audio.js` | `config.js`, `state.js`, `assets.js` |

Each worktree may add **one** probe file at the repo root: `probe-core.mjs`, `probe-world.mjs`,
`probe-interact.mjs`, `probe-art.mjs`, `probe-ui.mjs`. It is not imported by the game.

Rules:
1. `git diff --stat main` in a worktree must list owned files and that worktree's probe only.
2. A new runtime file needs a line in this document and the integrator's approval.
3. A new shared constant goes in your own file as `const LOCAL = { … }`; do not edit `config.js`.
4. No new npm dependency, no runtime network request except `assets.js` reading `assets/manifest.json`,
   no `Math.random()` in gameplay (use `math.js` seeded random), no `setTimeout` for game timing.
5. Drawing uses `PALETTE` only; a hex literal outside `config.js` fails the art probe.
6. Commit style: `wt/<name>: <what>`. Push the branch; the integrator merges in order
   main ← core → world → interact → art → ui.

## 3. State contract (`state.js`)

```js
createState({ seed = 7, meta, shot = null }) -> State
```

```js
State = {
  screen: 'title'|'guide'|'play'|'paused'|'tow'|'debrief'|'hangar',  // SCREENS in state.js
  seed: number,
  shot: string|null,          // ?shot= name, else null
  time: number,               // seconds since page load
  runTime: number,            // seconds of this expedition -> time penalty
  frame: number,
  world: World|null,          // buildSector(seed), assigned by main.js
  ship: Ship,                 // createShip(meta)
  cam: { x, y, zoom },        // world units, zoom is a scale factor
  log: DiscoveryEntry[],      // newest last, max CFG.LOG_MAX
  popups: Popup[],            // { text, x, y, t, life, colour }
  guide: { active, step, t },
  stats: { bodies, contracts, settled },
  settleRows: Row[]|null,     // economy.settle() rows
  settleTotal: number,
  meta: Meta,                 // persisted record
  assets: AssetState,         // see §6
}

Ship = {
  x, y, vx, vy,               // world units, u/s
  angle,                      // radians, 0 = +x
  fuel, hull,                 // 0..CFG.FUEL_MAX / CFG.HULL_MAX
  credit,                     // credits carried this run
  cargo: { units, value },    // ore units and credits they are worth at settle
  thrusting,                  // bool, set by flight.js each step
  invuln,                     // seconds of immunity left (guide opening)
  heatShield, heatShieldUsed, gravAnchor, cargoClamp, slingTuner,  // flat module flags
  grazes, distance,
}

Meta = { credits, runs, best, guideSeen, modules: { heatShield, gravAnchor, cargoClamp, slingTuner } }

DiscoveryEntry = { name, kind, resource, distance, amount }
Popup     = { text, x, y, t, life, colour }
Row       = { label, value }
AssetState= { ready, total, loaded, missing: string[], manifest, base }
```

`state.js` depends on `config.js` only. It never builds the world; `main.js` assigns
`state.world = buildSector(seed)`.

`input.js` (unchanged from v20) exposes `createInput(canvas) -> { state, reset(), dispose() }`.
`main.js` reads it once per frame into this snapshot and passes it to `stepFlight`:

```js
InputSnapshot = { thrust, turn /* -1|0|1 */, scan /* edge */, fuel /* F held */,
                  repair /* R held */, settle /* ENTER edge */, pause, confirm,
                  routeA, routeB, routeC, routeD /* digit edges */, reset() }
```

## 4. Public interfaces (frozen signatures)

Every function is ESM named export, no default exports. `dt` is always `CFG.STEP` from the loop.

### math.js (WT1)
```js
export function vec2(x = 0, y = 0)                 // {x, y}
export function add(a, b), sub(a, b), scale(a, k), dot(a, b), len(a), norm(a)   // -> {x,y} | number
export function clamp(v, lo, hi), lerp(a, b, t), damp(a, b, rate, dt)
export function createRandom(seed) -> () => number  // 0..1, deterministic
export function valueNoise2(seed, x, y) -> number   // -1..1, tileable not required
```

### orbit.js (WT1)
```js
export function orbitPos(orbit, t) -> {x, y}
export function orbitPath(orbit, t, seconds, samples) -> Array<{x, y}>
export function gravityAt(celestials, p) -> {ax, ay, inWell}
export function slingshotDeltaV(ship, body, rp, thetaIn) -> {dv, banded}
```
`orbit = {cx, cy, a, e, phase, period, inclination?}`; `orbitPos` solves Kepler (mean anomaly →
eccentric anomaly → true anomaly), `a` in world units. `slingshotDeltaV` returns `dv` clamped to
`0..CFG.SLING_MAX`, `banded` true when `|rp − r_ideal| < CFG.SLING_BAND` (plus `CFG.SLING_TUNER_BONUS`
when `ship.slingTuner`).

### world.js (WT2)
```js
export function buildSector(seed) -> World
export function stepWorld(world, dt) -> void          // appends to world.events
export function routeOptions(world) -> [Route, Route] // exactly A and B, always different bodies
export function selectRoute(world, id) -> boolean     // 'A' | 'B'; false for anything else
```
```js
World = {
  seed, time,
  gate: { x, y, r },                       // settle zone CFG.SETTLE_RANGE, services CFG.GATE_RANGE
  bodies: Body[],                          // CFG.BODY_MIN..CFG.BODY_MAX
  hotspots: Hotspot[],
  contracts: [{ id, bodyId, reward, done }],
  route: 'A'|'B',
  routes: { A: Route, B: Route },
  scan: { active, t, radius, revealed: [] },
  dockReady: false,
  flare: { state: 'idle'|'warn'|'burn', t, radius },
  storm: { x, y, r, vx, vy }|null,
  events: []                               // string names, drained by main each step
}
Body = { id, kind: 'star'|'planet'|'comet'|'belt', name, x, y, r, mu,
         orbit, revealed, surveyed, resource, rich }
Hotspot = { id, bodyId, x, y, r: CFG.MINE_RADIUS, vStar, rich, cooldown }
Route = { id: 'A'|'B', bodyId, fuel, time, cargo, risk }   // estimates; unexplored values only as ranges
```
`stepWorld` advances orbits, recomputes `hotspots[].x/y` and `bodies[].x/y`, ticks flare/storm and
hotspot cooldowns, sets `dockReady` (ship is not visible to world.js: main sets
`world.dockReady = distance(ship, gate) <= CFG.SETTLE_RANGE` before calling — see §5 integration note),
and appends event names to `world.events`.

### flight.js (WT1)
```js
export function stepFlight(ship, input, world, dt) -> { events: string[] }
export function applyDamage(ship, amount) -> void       // respects invuln and heat shield
export function tow(ship, world) -> void                // emergency tow: 50% cargo lost, hull>=1
```
`stepFlight` owns thrust, turn, drag (well-aware), fuel burn, F fuel purchase, R repair, scoop heat,
gate proximity purchases, upkeep, collision with bodies, graze/heat/storm damage application and
lift-off `ship.thrusting`. Purchases only inside `CFG.GATE_RANGE`; F buys fuel only, R repairs only —
there is no fallback from one to the other.

### scan.js (WT3)
```js
export function fireScan(world) -> { revealed: Body[], cost: number }
export function stepScan(world, dt) -> void
```
`fireScan` activates the pulse and returns the cost to charge (0 if a pulse is already running);
`main.js` deducts `cost` from `ship.fuel` in the same step. `stepScan` expands the radius, reveals
bodies/hotspots it reaches (appends `'reveal'` to `world.events` once per new body).

### mining.js (WT3)
```js
export function stepMining(ship, world, dt) -> { hit: boolean, cargoGain: number, collision: boolean }
```
Owns the fly-by rule: `r <= CFG.MINE_RADIUS`, `CFG.MINE_V_MIN <= v <= CFG.MINE_V_MAX`,
`|v − vStar| <= CFG.MINE_WINDOW`, dwell ≥ `CFG.MINE_DWELL`; payout `CFG.CARGO_BASE + CFG.CARGO_PRECISION *
precision` (× `CFG.RICH_MULT` on a rich hotspot); sets the hotspot's `CFG.HOTSPOT_COOLDOWN`; graze
(no payout, hull damage `CFG.GRAZE_DAMAGE`) when `v > CFG.MINE_GRAZE_V`. It mutates `ship.cargo`
and returns the summary; it never moves the ship.

### economy.js (WT2)
```js
export function settle(world, ship) -> { rows: Row[], total: number }
export function bankHangar(state, total) -> void     // +CFG.HANGAR_SHARE of total to state.meta.credits
export function buyModule(state, id) -> boolean      // spends meta credits, adds durability
```
`settle` total follows `MASTER_PLAN §5`: `(CFG.START_CREDIT + bodies×CFG.SCORE_BODY +
contracts×CFG.SCORE_CONTRACT) × hull% − runTime×CFG.TIME_PENALTY − upkeep already charged`; rows sum
exactly to `total`. `buyModule` accepts the four ids in `CFG.MODULES`; it never touches a settled score.

### render/space.js, render/ship.js (WT4)
```js
export function drawSpace(ctx, world, cam, t) -> void   // clears to PALETTE.space, then nebula/stars/
                                                        // bodies/orbit lines/hotspots/flare/storm
export function drawShip(ctx, ship, cam, t) -> void     // delta hull, thrust trail, slingshot band, particles
```
`cam = {x, y, zoom}`; render modules apply their own world→screen transform
(`screen = (world − cam) * zoom + design/2`).

### ui/*, audio.js (WT5)
```js
export function drawHUD(ctx, state) -> void        // gauges, velocity window bar, 3-line log, popups
export function drawScreen(ctx, state) -> void     // title | guide | paused | tow | debrief | hangar
export function drawHangar(ctx, state) -> void     // called by drawScreen for the hangar map
export function playEvent(name) -> void            // see §5
export function setThrust(on) -> void
export function unlockAudio() -> void
```

## 5. Events (names only — audio maps them, unknown names are ignored)

| Producer | Names |
|---|---|
| `main.js` | `scan`, `mine`, `graze`, `settle`, `buy`, `deny` |
| `stepFlight` → `{events}` | `collide`, `sling`, `scoop`, `fuel_dead`, `tow`, `fuel_buy`, `repair_buy` |
| `world.events` (drained by main) | `flare_warn`, `flare_burn`, `flare_end`, `storm_hit`, `reveal` |

`main.js` calls `playEvent(name)` for each name in the step and `setThrust(ship.thrusting)` once.
Screen transitions owned by `main.js`: `tow` when the step reports `tow`; `debrief` on settlement
(`ENTER` inside `CFG.SETTLE_RANGE` with `world.dockReady`); `hangar` from `debrief` on confirm;
`play` from `hangar`/`tow` on confirm with a new seed; `paused` toggled by ESC/P in `play`.

## 6. Media contract (`assets.js` + `game/assets/`)

- **Tree**: `assets/images/*.webp|*.png`, `assets/audio/bgm/*.ogg|*.mp3`,
  `assets/audio/sfx/*.wav|*.ogg`, `assets/audio/voice/*.mp3|*.ogg`, `assets/video/*.mp4|*.webm`
  (details and budget in `game/assets/README.md`).
- **Registry**: `assets/manifest.json`, keys → paths relative to `assets/`. Only list files present in
  the same commit; a 404 is a console error and fails the gate. Sample entries exist as empty groups;
  worktrees append keys, they never restructure the tree.
- **Loader**: `loadAssets(onProgress)` starts at boot and never blocks the loop; it resolves with
  `AssetState` and reports partial state as files land. A missing manifest, a 404, a decode error or
  an 8 s timeout each land in `assets.missing[]` — **never an exception, never a stalled frame**.
- **Consumers**: `getImage(key)`, `getAudio(key)`, `getVideo(key)` return the decoded object or `null`.
  Every call site must keep a working procedural fallback: vector nebula when `getImage` is null,
  synth when `getAudio` is null, HUD-drawn sky when `getVideo` is null. `playBgm(key)` returns false
  when absent.
- **No gameplay coupling**: media never changes dt, RNG, scores or collision. Video is drawn with
  `ctx.drawImage(video, …)` only when `video.readyState >= 2`.
- **Budget** (gate): `game/` ≤ 993 entries and ≤ 48 MiB, `index.html` ≤ 1 MiB, dossier ≤ 4 MiB,
  screenshots ≤ 4 × 256 KiB. Target ≤ 6 MiB of media.

## 7. Probe acceptance (each worktree runs its own; numbers from MASTER_PLAN §7)

- **core** `node probe-core.mjs`: circular orbit position error < 1 u after 60 s; periapsis 60 u pass
  gives Δv 20–80; 100 fuel buys 62 ± 2 s of full thrust; dt 1/30 vs 1/120 differ < 2 %.
- **world** `node probe-world.mjs`: 5 seeds → 7–9 bodies, A ≠ B, fuel estimate error < 5 %,
  settle rows sum = total, four modules buy and apply.
- **interact** `node probe-interact.mjs`: v=220 r=25 → cargo 6–8; v=400 → hull −2.5; v=60 → 0 cargo;
  scan charges 2 fuel up-front and logs no duplicate on 3 scans; no payout inside the 6 s cooldown.
- **art** `node probe-art.mjs` (headless): colours outside the six palette = 0; bloom calls ≤ 40/frame;
  silhouette readable at 768×480; 100-frame mean < 8 ms.
- **ui** `node probe-ui.mjs`: title→guide→play→debrief→hangar transitions; HUD text ≥ 14 px; F/R
  wording identical on HUD and title; AudioContext node count stable.

## 8. Integration

1. Merge order `main ← core → world → interact → art → ui`; smoke after each merge:
   thrust → planet approach (core) → scan reveals hotspot (interact) → fast pass adds cargo (interact)
   → neon render (art) → ENTER at gate settles (world) → hangar purchase (ui).
2. After each merge: `node main.ts` (dossier builds), console error 0, no failed network request,
   `game/` file count < 60 and < 5 MiB of code, 100-frame mean < 8 ms.
3. Rollback points: `freeze/v1`, the `main` before each merge, v20 `e209353`.
4. Submission: `makefun check` must be 0 failed including transcripts; code is authored in
   `opencode` recorded sessions (handed_over_places must not be the source of the code).
