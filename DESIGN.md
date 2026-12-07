# DRIFT SURVEY — DESIGN.md

The visual system of the entry. Refined 2026-12-07 from the v1 neon pass.

## World
A deep-field survey ship's console: a warm bone-on-black instrument plate, sodium work-lamp
amber for what matters, oxidised slate for the chart, rust for damage, sage for cargo. Printed
star atlas and drafting marks, not a neon HUD. The canvas is the dark of an unlit cabin; light
is what the ship brings to it.

## Palette (game/src/config.js — six values, nothing else)
| Token | Value | Role |
|---|---|---|
| space | `#0B0D0B` | canvas, warm near-black |
| cyan | `#E5DDC9` | bone: hull, thrust trail, primary text and rules |
| gold | `#E3A046` | sodium amber: stars, credits, heat, the chosen route |
| purple | `#5F7F8C` | oxidised slate: gravity wells, orbits, secondary data |
| red | `#C2563E` | rust: damage, critical |
| green | `#8FAE8B` | sage: cargo, hotspots, fitted modules |

Amber is rare on purpose: selection, the fuel reserve, the price. Everything else is bone at
reduced opacity. No gradient text, no coloured halo, no full-screen grid.

## Type
Two voices, each with one job.
- **Display** `Georgia, "DejaVu Serif", "Liberation Serif", "Times New Roman", serif` — ship
  plaques and headings (HANGAR, DRIFT SURVEY, FLIGHT SCHOOL, PAUSED, Module bay, LEG A).
- **Data** `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` — measured values, keys,
  tick labels, table cells. Monospace never carries prose.

Roles: heading (serif 17–74px, no tracking) → value (mono 13–26px, bone or amber) → label
(mono 10px caps, +1.6px tracking, 45–55% bone). A label and its value never share size or
colour, so the eye can scan the number and skip the name.

## Plate
Panels are drafting plates: a 16% bone hairline, four amber corner ticks, a top rule for the
selected state. No rounded cards, no glow.

## Layout rules
- Fixed 1280×800 design space; every measured value sits in a fixed-width cell, so a longer
  number can never cross a plate edge. LEG A/B use four 73px cells (FUEL / TIME / CARGO / RISK).
- The play HUD keeps the screenshot's four required reads in one frame: ship reserves (top
  left), sector and minimap (right), discovery log (bottom left), control strip (bottom).

## Verified by
`probe-freeze.mjs` (tokens, contracts), `probe-ui.mjs` (palette discipline: every colour drawn
comes from PALETTE), `probe-core/world/interact` (simulation), plus the headless capture of the
three entry frames and the full browser smoke.
