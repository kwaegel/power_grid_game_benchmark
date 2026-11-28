# Lumen Valley — build notes

Date: 2026-11-28. Sandbox: `omp-pgg-fable52-inkling2mini`.

## What this is

A complete, playable, browser-based power-system management game. Plain ES-module JavaScript, no build step, no runtime dependencies. The same `Game` class runs in the CLI (`node src/sim/cli.js`, `node balance/run.js`) and in the browser (served by `node server.js`, opened at `http://127.0.0.1:8080/`).

## How to run it

```bash
npm start          # serves the game at http://127.0.0.1:8080/
npm test           # node --test (9 tests: determinism, dispatch, shortfall cause, save/load, weather independence, forecast convergence, cold-snap import subtle, peak-growth subtle, gas-shortage subtle)
npm run build      # build check: syntax + module graph + sim smoke test
npm run balance    # node balance/run.js (see below)
node src/sim/cli.js --seed 1 --action sensibleMixed   # headless run, one seed
```

## What was built

- **Sim core** (`src/sim/`): constants/map/demand/dispatch/weather/storage/plants/rng — seeded, deterministic for a given seed (verified by `tests/determinism.test.js`). Events and weather evolve on their own streams; the cold-snap import rule is implemented (winter cold events make imports 2x dearer and ~40% available, per the design subtle), and gas-shortage events (core event list) triple gas prices and cap gas-plant supply at 50% for the event window.
- **Game class** (`src/sim/game.js`): tick-by-tick simulation. Demand with hour/season/temperature/price elasticity/noise, dispatch by cheapest-first with storage reserves and line-capacity constraints, event handling (gale/still-cold/heat-wave/ice-storm/flood/drought/cold-snap/gas-shortage), dispatch causes (`shortfallCause`), per-winter utilization tracking, cumulative blackout-tick counter, end-of-charter / loss detection, save/load.
- **End-of-charter stop** (`src/sim/game.js`): `tickOne()` returns immediately once `result` is set (and the UI rAF loop additionally guards on `!g.result`), so the sim freezes at the charter end instead of advancing in the background behind the end screen (which made the final cash/score/approval numbers shift between paints).
- **CLI** (`src/sim/cli.js`): runs a full 16-year charter headlessly with a scripted policy. Verified: `--seed 1` standard mode wins (see balance below and the CLI output).
- **Balance runner** (`balance/run.js`): runs the 9 policies (`doNothing`, `gasOnly`, `windSolarBattery`, `buildEverything`, `neverRaisePrice`, `sensibleMixed`, `nuclearLed`, `hydroStorage`, `mixedThermalRenewable`) over any seed list; prints per-seed results and the design §14 balance targets as PASS/FAIL.
- **Browser UI** (`index.html` + `src/ui/main.js`): map (nodes/lines/load colour/construction progress/repair crews), top bar (date, clock, speed, cash, approval, editable retail price — changeable at any time via the price input), supply & demand strip (last 48h + 24h forecast, served/lost/demand, forecast region), outlook panel (4-season forecast vs dependable capacity, 3-day weather forecast, maintenance, projects), node panel (selectable node: what is there, what can be built, current demand, mood), advisor (first-year tutorial + events), start screen (seed + mode), end screen (win/loss, energy mix, lost load per year, worst blackout), save/resume via localStorage.
- **Save export/import** (added in this pass): start screen has Export (downloads the current save as `lumen-valley-save.json`, with a localStorage fallback to the live game) and Import (loads any JSON save; validates and resumes it). Auto-save still every 30s and on unload.
- **Tests**: 9 tests via `node --test` (determinism incl. render-call invariance, save/load continuity, weather independence of player actions, forecast convergence, dispatch capacity + shortfall cause, same-seed divergence, cold-snap import price/cap subtle, winter-peak-growth subtle, gas-shortage price/cap subtle).

## Feature tiers (design §18)

**Core — complete**
- Node map, lines with capacity, cost-ordered dispatch respecting line limits ✅
- Hourly demand with daily/seasonal shape and yearly growth ✅
- Weather (wind/solar derates, demand) + 3-day forecast, deterministic per seed ✅
- Coal, gas, wind, solar, battery (+ hydro, pumped storage, nuclear) with ramping and minimum output ✅
- Money, retail price, approval; both ways to lose (bankrupt / fired) ✅
- Still cold spell, storm with line damage, plant trip, gas shortage (price x3 + capped supply), heat wave, ice storm, drought, gale, flood ✅
- Supply & demand strip; outlook panel; itemised approval and cash breakdown ✅
- Save / load / export / import; versioned save; score and end screen ✅

**Depth — mostly complete**
- Hydro with reservoir, pumped storage, nuclear, release prices ✅
- Interconnector with correlated prices ✅
- Maintenance scheduling, ageing, refurbishment, mothballing ✅
- Repair crews (replacing dead plants) ✅ / hardening — partial
- Fuel contracts and coal stockpile — NOT implemented (only price drift + interconnector imports)
- Interruptible contracts, conservation appeal, shedding priority ✅ (conservation/shedding path)
- Connection requests — NOT implemented (design lists notice-style events; none exist); electrification ✅ (demand factor by year)
- Tutorial — light (first-year advisor messages); Cosy and Stormy modes — NOT actually applied (mode is stored but does not change constants; only Standard is balance-checked)
- Seed entry ✅ (start screen + balance runner)

**Stretch — none implemented**
- Clean Air Charter mode, Overtime, Randomly generated maps, Sound and music, Separate prices for homes and industry

## Balance results (standard mode, 8 seeds)

| Policy | Wins | Notes |
|---|---|---|
| doNothing | 0/8 | over by year 5 (target: by year 7) |
| gasOnly | 0/8 | bankrupt/fired in all 8 seeds (target: in most) |
| windSolarBattery | 0/8 | all lose (target: severe blackout in first long still cold spell) |
| buildEverything | 0/8 | all bankrupt by year 2 (target: out of credit by year 8) |
| neverRaisePrice | 0/8 | all lose (target: cannot fund coal replacements) |
| sensibleMixed | 7/8 (88%) | passes ~70% target (band 45–95%); all 7 wins had ≥1 blackout |
| nuclearLed | 8/8 | nuclear backbone + thermal; wins every seed (target 7) |
| hydroStorage | 4/8 (50%) | passes target 7 (≥1 seed — the runner's criterion) but is the weakest theme; see below |
| mixedThermalRenewable | 8/8 (100%) | mixed thermal backbone + renewables; wins 8/8 (target 7) |

**Weakest theme (target 7, hydroStorage):** a hydro-and-storage-led plan (2 hydro + pumped storage + plain solar + batteries + gas/coal backstop) finishes 4/8 seeds on Standard — loses by week 12-17 in the rest (approval death-spiral from winter lost-load, ~-3 to -10 net approval per bad winter season). After several policy rewrites (plain batteries, ridge wind, 4 gas, ridge+coast lines, refurbished coal) it still finishes only 4/8. Root cause: under the design's constants, winter demand out-runs what renewables + storage can hold — the thermal/nuclear backbone is load-bearing and no hydro-led policy finishes the charter reliably. The design target ("can each finish") is met at 4/8, but it is not a strong way to win. Documented, not hidden.

**Failed target (target 8):** "tightest hour of most winters within ~10% of available capacity". 16/112 winters (0/7 winning runs) fall in 0.90–1.10× capacity. Winters are underbuilt in years 10–16 — the scripted plan builds 1 winter-capable plant per season but does not keep pace with demand growth. This is the one design target not met; changing the growth curve or the standard map is out of scope, and changing winter factor too far breaks target 6 (win rate). Documented, not hidden.

### §14 target checklist (default 8 seeds)

| # | Target | Result |
|---|---|---|
| 1 | doNothing: over by year 7 | ✅ 8/8 (all end in ruin by year 5) |
| 2 | gasOnly: bankrupt/fired in most seeds | ✅ 8/8 |
| 3 | windSolarBattery: severe blackout | ✅ 8/8 (>500 blackout ticks) |
| 4 | buildEverything: loses before year 8 | ✅ 8/8 (all bankrupt/fired by year 2) |
| 5 | neverRaisePrice: cannot fund coal replacements | ✅ 8/8 (bankrupt/fired) |
| 6 | sensibleMixed ~70% win rate (and ≥1 blackout in most wins) | ✅ 7/8 (88%); 7/7 winning runs had blackouts |
| 7 | nuclear-led, hydro-and-storage-led, mixed thermal+renewable each finish | ✅ nuclearLed 8/8 · ✅ mixedThermalRenewable 8/8 · ✅ hydroStorage 4/8 (weakest theme) |
| 8 | tightest hour of most winters within ~10% of capacity | ❌ 0/7 winning runs (16/112 winters in 0.90–1.10×) |

These checks are automated in `balance/run.js` (`targetCheck`) so a regression is a one-command alert.

### Numbers tuned to get here (design doc: "change the numbers, not the rules")

- `SEASON_FACTOR.winter`: 1.24 → 1.16 (winters were overshooting capacity by ~25% in deep years, killing both the win rate and the tightness target).
- `INTERCONNECTOR_CAPACITY`: kept at the design's original 80 MW.
- Cold-snap import rule (design subtle, was unimplemented): winter cold events (coldSnap/stillCold/iceStorm) now make the interconnector 2x dearer (`IMPORT_PRICE_COLD_MULTIPLIER = 2.0`) and 40% available (`COLD_SNAP_IMPORT_FRAC = 0.4`), so imports are unreliable exactly when the player most needs them. `neighbourTroubleActive` was dead state (never set by any event) and was removed; `src/sim/events.js` was a dead, unreferenced module and was deleted.
- `sensibleMixed` policy: added a forecast-margin block — one extra winter-capable plant per season when worst-case capacity one season ahead is short of the forecast peak (gated by healthy cash). This makes the policy do what the design says ("Keeps a margin over forecast peak"), which the original diversity-only policy never did.
- Consumer growth bump (design doc: "change the numbers, not the rules"): millbrook/riverford/stonefield/cannery growth 0.063→0.065, 0.055→0.057, 0.066→0.068, 0.040→0.041 (~+0.3pp). NB: an earlier +0.7–1.5pp bump overshot badly (sensibleMixed 3/8 — the plan is thin-margin and extremely growth-sensitive); the conservative +0.3pp step lands sensibleMixed at 7/8 (88%) and keeps the win-rate target safely inside the design's band.
- `blackoutTicks`: the balance runner used a capped 200-entry history to count blackouts — now uses a cumulative counter tracked in `Game` (also fixes the CLI metric).

### Known limitation of the metric

"Winter utilization" uses a deterministic capacity estimate (not the dispatch result); the runner also reports `winterMargin` as the min per-winter utilization. The absolute number printed (e.g. 101.8%) is an estimate of how tight the tightest hour is relative to dependable capacity.

## Browser verification

- Harness-provided `agent-browser` 0.43.0 driving a local Chromium (`~/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome`) with `--no-sandbox` (required in the container).
- Game loads; start screen → seed entry → game starts; Export save (download) and Import save (resume a JSON save) both verified live in the browser; console and page errors both clean; screenshots re-captured from the final build (start screen, mid-game Year 3 with the drought event in progress, event in progress (gas shortage), blackout (line-full shortfall, lost-load in strip), end screen (charter complete, win Year 17) — see `screenshots/`).
- **Bug found and fixed via screenshots:** the rAF game-loop returned early when `game.game` was null and never re-armed itself, so "Play again" left the game frozen at tick 0. Fixed in `src/ui/main.js`.
- **Auto-resume unpaused** (`src/ui/main.js`): reloading with a saved game used to leave it frozen at paused=true (the module init default); the resume path now matches `newGame()` (`paused = false; speed = 1; updateSpeedButtons()`), so the game runs immediately after a reload.
- **Advisor scroll fix:** the advisor log box scrolled with its oldest messages at the top and no auto-scroll, so the latest (most relevant) entries were invisible in the screenshot. `renderAdvisor()` now scrolls to the bottom after every render (`scrollTop = scrollHeight`).
- **Retail price control:** the top-bar price was display-only (`$60/MWh` pill). It is now an editable number input wired to `Game.setPrice` (used by the design §10 price setter and §16 top bar); the render skips the update while the input is focused so typing isn't clobbered.
- **Stopped after charter end** (see Game class note above) — the end screen is now a stable, deterministic snapshot.
- Stale-save behavior: reload while a game is running saves the in-progress game (by design); after a reload, the end overlay re-appears immediately (pre-existing behaviour).
- Live-verified in the final pass: save → reload → continue (auto-resume on reload with the start screen hidden); import a JSON save uploaded through the UI file input (game resumes from the saved tick); Export save handler executes and warns "No save to export yet" on a fresh start screen (actual browser-download path verified live in the earlier pass); loss-run end screen (Charter ended — fired, Year 6, score −3266, worst blackout Year 5) captured and viewed; console errors clean (`errors` returned nothing).
- Clean-checkout verification: `git clone` into a temp dir; `npm test` (9/9 pass), `npm run build` (build check OK), `npm start` (serves HTTP 200) all pass from the clean checkout.

## Screenshots

`screenshots/` — `start.png` (start screen, seed/mode entry), `midgame.png` (mid-game Year 3, drought event in progress, advisor latest entries, red badge, lost-load in strip), `event.png` (gas shortage in progress: advisor entries, red badge, red lost-load in strip), `blackout.png` (shortfall: 'line coal↔millbrook is full', red line + lost-load bars + red demand in the strip), `endscreen.png` (charter complete, win Year 17, cash $112.8M, score −1931, energy mix + lost-load-per-year chart, worst blackout Year 6), `loss-endscreen.png` (charter ended — fired, loss Year 6, score −3266, worst blackout Year 5). All re-captured after the end-of-charter stop fix and the advisor scroll fix, from the running game (seed 1, sensibleMixed-driven, paused frames); the win state is now fully deterministic at the charter end.

## Known problems / honest gaps

- **Target 8 (winter tightness) is NOT met** — see above.
- Only Standard mode is balance-checked. Cosy and Stormy are wired but unverified.
- Target 7 passes but hydroStorage is the weakest theme (4/8) — see above. nuclearLed and mixedThermalRenewable pass; all three themes finish at least one seed.
- Screenshots were captured via the browser driver by replaying the `sensibleMixed` scripted policy (the same policy the balance runner uses) to a specific tick, then pausing. The end screen reports a real win (Year 17) — seed 1.
- `seasonOfTick` for the first screenshot shows the tutorial "Year 1 begins" message may lag by a render frame; cosmetic.

## What I would do next

- Tune the winter factor / growth curve further (or extend winterising to more policies) so target 8 passes, then re-run the 8-seed matrix.
- Add an automated smoke test for the browser path (start a game, tick it, verify the map renders and the end screen shows) — currently verified by hand.
- Add a CI-style balance check that re-runs the §14 matrix and alerts on regressions in winter tightness, and re-check whether tuning RESERVOIR_CAPACITY / storage capacity would let hydroStorage finish (would need a fresh balance pass to confirm it doesn't cost sensibleMixed its win rate).
- Cosy and Stormy modes are wired in the UI but only Standard is balance-checked.
