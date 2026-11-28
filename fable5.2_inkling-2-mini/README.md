# Lumen Valley

A cosy, quietly ruthless power-system management game for the browser. You run the
**Lumen Valley Power Co-op** — the only electricity supplier in a small region of towns
and factories — through a 16-year charter. Demand grows every year, old plants wear out,
weather gets wilder, and fuel markets misbehave. Finish the charter to win.

Built with plain ES-module JavaScript: no build step, no runtime dependencies, one
`Game` class shared by the CLI, the test suite and the browser.

## Run it

```bash
npm start          # serve the game at http://127.0.0.1:8080/
node server.js --port 8090   # serve on a specific port
PORT=8090 npm start          # alternative: pick the port via env var
```

Node 22+ is all you need. The game is static files; the server is a small in-repo
`node:http` static file server (`server.js`).

Port selection: `--port` flag > `PORT` env var > default 8080. If the default
port is already in use, the server logs the conflict and tries the next free port
(up to 20 attempts). If you pass `--port` or set `PORT` explicitly and that port
is taken, the server exits with an error instead of silently moving ports.

## Common commands

```bash
npm test                          # node --test (determinism, dispatch, shortfall cause)
npm run build                     # build check: syntax + module graph + sim smoke test
npm start                         # serve at 127.0.0.1:8080 (next free port if busy)
node server.js --port 8090        # serve on a specific port
npm run balance                   # 9 policies x 8 seeds, prints §14 target checks
npm run sim -- --seed 2 --action sensibleMixed   # one headless run
```

## Gameplay

- **Map** in the centre: towns and sites as nodes, grid lines with load colour and flow
  direction, weather, construction progress, repair crews.
- **Top bar:** date and season, clock, speed controls (pause / 1× / 2× / 4×), cash,
  approval, retail price.
- **Supply & demand strip** along the bottom: the last 48 hours and a 24-hour forecast,
  stacked by source, with lost load marked.
- **Outlook panel:** forecast peak, four-season forecast, and a plain-language brief.
- **Advisor:** hints and warnings (demand shortfall, price drift, weather risks).
- **Start screen:** seed entry (enter a number to replay a run; blank = random), mode
  (Cosy / Standard / Stormy), and **Export/Import save** (download/upload a `.json` save).
- Auto-saves every 30s and on unload (localStorage); resume on reload.

## How the simulation works

- Tick-by-tick model of a 16-year charter (4 seasons per year, 24 hours per day).
- Demand with hour/season/temperature/price elasticity/noise; growth per year.
- Plants dispatch by cheapest-first, with line capacity and storage as reserves.
- Weather drives plant derates and demand; events (storms, cold spells, market shocks,
  plant trips) perturb each season.
- Approval moves with clean seasons, lost load (worse in winter) and price.
- Deterministic per seed (`node --test tests/determinism.test.js`).

## Balance status (design §14)

9 policies × 8 seeds via `npm run balance`. Passing per target:

| Target | Result |
|---|---|
| doNothing: over by year 7 | ✅ 8/8 (all end in ruin by year 5–7) |
| gasOnly: bankrupt/fired in most seeds | ✅ 8/8 |
| windSolarBattery: severe blackout | ✅ 8/8 (>500 blackout ticks) |
| buildEverything: loses before year 8 | ✅ 8/8 (all lost) |
| neverRaisePrice: cannot fund replacements | ✅ 8/8 (bankrupt/fired) |
| sensibleMixed ≈70% win rate | ✅ 7/8 (88%) |
| sensibleMixed: ≥1 blackout in most wins | ✅ 7/7 |
| nuclearLed can finish | ✅ 8/8 |
| mixedThermalRenewable can finish | ✅ 8/8 |
| hydroStorage can finish | ✅ 4/8 (weakest theme — see NOTES.md) |
| winter tightness (tightest hour within ~10%) | ❌ 0/7 winning runs (16/112 winters) — documented |

Known weakness: the hydro/storage theme finishes only 4/8 of seeds under the design's
constants (target still passes per the runner's `wins ≥ 1` criterion). The thermal/nuclear
backbone is load-bearing. See `NOTES.md` for the honest analysis; per the design, the fix is
tuning constants (not rules).

## Project layout

```
server.js           static file server (node:http, no deps)
index.html          game shell (top bar, map, advisor/outlook, strip, overlays)
src/sim/            simulation: constants, map, demand, dispatch, weather, events,
                    storage, plants, rng, game (the shared Game class), cli.js
src/ui/main.js      browser wiring: render loop, map SVG, strip canvas, overlays
balance/run.js      8-seed × 9-policy balance matrix + §14 target checks
tests/              node:test — determinism, dispatch capacity, shortfall cause
scripts/build.js    build check (syntax + module graph + sim smoke test)
screenshots/        start / mid-game / event / blackout / end-screen captures
```

## Notes

- `NOTES.md` has the full build log: decisions, tuning history, target-7/8 findings,
  and what I would do next with more time.
- Screenshots in `screenshots/` were captured from a real headless Chromium against the
  running game (start, mid-game, event, blackout, end screen).
