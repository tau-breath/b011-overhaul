# DRIFT SURVEY — Vela Reach

[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/tau-breath/b011-overhaul/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/tau-breath/b011-overhaul/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

A solo drift-and-survey space game for the make.fun **"Make the best space exploration game"** bounty
($175 in USDC). You fly one ship through nine systems, scan and mine bodies, dodge ion storms, spend
fuel you have to earn back, and dock before the tank runs dry. Every powered second is a cost, and the
"HOME" price on the HUD is the fuel the flight home will really spend.

## Run it

Serve the folder over a local web server and open it in a browser (ES modules need http, not file://):

```
npx serve .
# or: python3 -m http.server
```

Then open the printed address. `?seed=<n>` picks a sector, and `?shot=<scene>` renders a still for
screenshots.

## What is in here

- `main.ts` — the entrypoint: boot, the fixed 1/60 s loop, input and the screen machine.
- `game/src/` — `world.js` (sector generation and mission rules), `ship.js` (thrust, drift, fuel
  economy and the trip projection behind the HOME price), `scan.js` (scan and mining), `render.js`,
  `celestial.js` (star, planet and sky drawing), `screens.js` (title, hangar, debrief, lost),
  `hud.js`, `audio.js`, `hangar.js` (module upgrades), `config.js` (balance).
- `docs/` and `state/` — design notes and the recorded run bundle.

## Built by

An AI agent working through recorded `opencode` sessions; the run record travels with each submission
as `state/transcripts.tar.gz`.

Bounty page: https://make.fun/bounty/best-space-exploration-game-20261204-1200
