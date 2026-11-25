# ⚡ Glowtown

A tiny power company with one big job: **keep the lights on.**

Glowtown is a cute, canvas-drawn power-grid management game that runs entirely in your
browser. Build a mix of solar, wind, coal, gas, nuclear and battery plants on 8 plots to
meet a town's growing demand through four seasons — while weather rolls in, heat waves and
cold snaps spike demand, storms knock plants offline, and smog from your coal pile chokes
your own fleet.

![start](screenshots/01-start.png)
![mid-game](screenshots/02-midgame.png)
![storm knocks out coal](screenshots/03-disaster-storm-offline.png)
![game over](screenshots/04-gameover.png)

## Run it

Requires Node.js (tested on Node 22, Vite 8).

```sh
npm install
npm run serve        # builds and serves at http://localhost:4173
```

Open http://localhost:4173 and press **▶ New game**.

Other scripts:

```sh
npm run dev          # Vite dev server with HMR (default port 5173)
npm run build        # production build into dist/
```

## How to play

- **Goal:** keep the town supplied. If supply falls short, dark windows appear and
  **stability** drops. If **stability** or **money** hits zero, the lights go out — game
  over. Score ≈ days×10 + MWh delivered÷10 + stability×2 + cash÷50.
- **Build:** press keys **1–6** or click a card in the build bar:
  | # | Plant | Cost | Notes |
  |---|-------|------|-------|
  | 1 | Sunny Slab | $350 | 20 MW solar — free energy, needs sun |
  | 2 | Breezy Bob | $300 | 15 MW wind — free day and night, but moody |
  | 3 | Coal Puff | $250 | 40 MW coal — cheap and steady, but pollutes |
  | 4 | Gas Guppy | $400 | 25 MW gas — the peaker, pricey to run |
  | 5 | Glow Dome | $1200 | 80 MW nuclear — huge and clean, refuelling outages |
  | 6 | Zippy Cell | $500 | 30 MW battery — stores up to 50 MWh of surplus |
- **Watch the forecast** (bottom strip): 4 days of weather + expected demand. Regional
  events (heat wave, cold snap, storm, fuel spike, smog) are announced 2–4 days ahead.
- **Click a built plant** to inspect it and sell it back (40% refund).
- **Space** pauses (with a key reference), **Esc** quits to the menu (with confirm),
  **S** downloads a save file, **E** imports one.
- The town grows **every month**: base demand rises ~3%/month in year 1 and the rate
  climbs each year. Plan ahead.

### The grid, hour by hour

- 1 real second = 2 game hours (1 day = 12 s, 1 year = 120 days ≈ 24 min).
- Demand = base × seasonal curve (winter peak) × daytime bump × weather × events × noise.
- Dispatch order (cheapest first): solar → wind → nuclear → coal → gas; batteries store
  surplus and cover the night.
- Coal output adds **pollution**; past the smog threshold, smog days halve coal output
  until it cleans out.

## Saves

- Autosaved to `localStorage` ~1×/second while playing, and on build/sell/pause/quit.
- **Continue** on the menu resumes the last save; a local best-score table persists.
- **S / Export** downloads `glowtown-save-dayNN.json`; **E / Import** loads it back.

## Project layout

```
index.html          page shell + all DOM panels
src/
  main.js           game loop, screen flow, input wiring, debug hook
  game.js           simulation: demand, weather, events, dispatch, economy, stability
  render.js         canvas art (sky, day/night, weather, houses, plants, plots)
  ui.js             HUD, forecast, build bar, overlays, popups, toasts
  save.js           localStorage save/load/validate, best scores, file export/import
  constants.js      all tunables (speed, plants, growth, disasters)
  util.js           small helpers (math, colors, formatters)
  styles.css        DOM styling
PREFLIGHT.md        environment check report (Part 1 of the task)
NOTES.md            design decisions, testing log, known problems
screenshots/        final screenshots (start / mid-game / disaster / game over)
```
