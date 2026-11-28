# Lumen Valley: implementation notes

## Stack

TypeScript 7, Vite 8 to build and serve, Vitest 5 for tests, tsx for headless runs, and Playwright 1.65 driving Debian's Chromium 156 for play-testing. This is the stack chosen in `PREFLIGHT.md`; it did not change.

Rendering is Canvas 2D for the map and the strip, plus plain DOM/HTML for the panels. There are no frameworks and no downloaded assets: every visual (the otter, plants, towns, weather) is drawn in code.

Layout:
- `src/sim/`: the simulation. No DOM; it runs in Node or the browser.
- `src/players/`: scripted players for balance runs.
- `src/ui/`: the interface.
- `scripts/`: the balance runner, the play-test and debugging aids.
- `tests/`: Vitest.

## What was built

**Core: all of it.**
- Node and line map, with dispatch that respects every line's limit.
- Hourly demand with daily and seasonal shape, and growth.
- Weather that drives wind, solar and demand, with a 3-day forecast.
- Coal, gas, wind, solar and battery, with ramping and minimum output.
- Money, retail price and approval, with both ways to lose.
- Still cold spell, storms with line damage, plant trips and gas shortage.
- The supply and demand strip, the outlook panel, and itemised approval and cash.
- Save, load, export and import; score and end screen.

**Depth: all of it.**

| Feature | Notes |
|---|---|
| Hydro with reservoir; pumped storage; nuclear | |
| Release and charge prices | A per-unit save/use slider and an emergency reserve |
| Interconnector | Prices and availability follow the region's weather and the gas price |
| Maintenance, ageing, refurbishment, mothballing | Maintenance season can be chosen or skipped; breakdown risk rises past design life |
| Repair crews | Reorderable queue; hire more crews |
| Hardening | Buried lines, winterising, flood walls, vegetation budget |
| Fuel | Fixed-price gas contract and coal stockpile target |
| Tools for a tight day | Interruptible contracts, conservation appeal, shedding priority |
| Events | Every event in the design's table: still cold spell, ice storm, heat wave, drought, gale, flood, wildfire, plant trip, gas shortage, coal strike, neighbour in trouble, connection request, festival, squirrel, eclipse. Compound events from year 10 |
| Connection requests and electrification | |
| Tutorial, modes, seed | First-year tutorial (skippable); Cosy and Stormy modes; seed entry and display |

**Stretch.**
- **Built:** Overtime (continue after the charter). This is lightly tested: one headless run continued six years past the charter, and I did not exercise it through the UI.
- **Not built:** Clean Air Charter, random maps, sound, separate home and industry prices.

## Decisions where the design was silent

### Time and determinism
- A tick is always one hour. Speed changes ticks per second: 1× = 4 ticks/s, then 2× and 4×.
- The UI loop accumulates real time, clamps any frame to 250 ms (a stall never becomes a bigger step), and runs whole ticks.
- Actions apply between ticks and are logged with their tick, so `replay()` reproduces a run.
- The only "emergency action" blocked while paused is the conservation appeal.

### Randomness
- **The world.** Hourly weather, the gas price path, the neighbour's conditions and the full event schedule form a `World`. It is generated season by season from three dedicated `sfc32` streams (weather, events, fuel) that nothing else reads. So it is a pure function of (seed, mode), and player actions cannot shift it.
- **Per-object rolls.** Plant trips, line faults, demand noise and the forecast error are *hashed* from (seed, object, tick), so they have no stream position at all.
- **Saves.** A save is the full `GameState` JSON plus a version number. The world is regenerated on load. Tests show that load-and-continue is byte-identical to an uninterrupted run.

### Weather and forecasts
- **Forecast error.** A forecast is `truth + σ(lead) · z`, where σ grows with lead time (to about 3.2 °C at 72 h) and is 0 at lead 0. `z` mixes a per-target-day term with a per-issue (6-hourly) term, so forecasts wobble a little between issues but converge on the truth.
- **Seasonal outlook.** The season's true anomaly plus noise.

### Dispatch
- **Method.** Min-cost flow by successive shortest paths (SPFA) on the line network. It is deterministic with a fixed arc order.
  - Consumers drain at the value of lost load.
  - Coal and nuclear minimum output enters at a huge negative cost, so it always goes somewhere: to customers, storage, exports, or a "spill" sink (wasted, with the fuel still paid).
  - Storage charges into sink arcs at its charge price.
  - Interruptible factory load is valued at 150/MWh.
  - Emergency storage reserve is priced at 1000/MWh.
  - Each direction of a line has the full capacity, with a tiny per-km cost, so the solver never sends flow both ways.
- **Proportional shortfall.** When demand can't all be met, each consumer's demand is split into 10 equal tranches of decreasing value, so every town's first 10% is served before anyone's second. That is proportional to within 10%. A shedding priority adds a larger offset per rank.
- **Causes.** The shortfall cause comes from the residual graph. "Line X is down" applies if the town's island is cut off by a downed line while spare power exists outside it. "Line X is full" applies if a saturated line separates the shortfall region from spare power. Otherwise it is "not enough generation".
- **Unit commitment.** Coal and nuclear stay committed whenever they are available; there is no decommitting overnight. When coal comes back from a trip, it restarts at 40% and ramps up.
- **Heat.** Above 30 °C, lines and thermal plant lose 15% of their capacity.

### Money
- **Construction.** A 25% deposit, with the rest paid evenly over the build. Large projects therefore lean on credit, as the design intends.
- **Coal fuel.** Paid on delivery into the stockpile. The pile refills at up to twice the burn rate toward the target number of days, and a strike stops deliveries.
- **Credit.** The limit is 1.5 × last year's income; year 1 uses 9 M as "last year's income". Interest is 5% + 10% × (borrowed / limit).

### Approval
- **Price.** Charging above fair costs 45 points per season per 100% above. Charging below fair earns half that rate, capped at +4 per season.
- **Sudden rises.** A rise of more than 12% over the lowest price in the past 7 days costs an extra penalty, charged once per rise.
- **Blackouts.** Per hour, per town: base × fraction unserved × town size × (1 + hours dark / 3), and × 1.5 in winter. The cost accumulates into each town's *grievance*, which decays 35% a year, dulls the clean-season bonus and shows in the town's mood.
- **Bonuses.** +2.5 for a full season with no blackouts. +3 for coming through a weather disaster without losing supply.
- **Unwelcome neighbours.** Announcing nuclear within 30 km of a town costs 8.
- **Permits.** Below 50 approval, build times stretch, by up to 2×.

### Other decisions
- **Connection requests.**
  - They arrive with a year's notice and must be answered within a season; an unanswered request is accepted.
  - A joiner arrives with its own single line to a nearby node, so a second route is the player's job.
  - Refusing costs 6 approval.
- **Map.**
  - Four empty sites: Windy Ridge (ridge, 3 plots), Sunny Flats (plain, 3), Gull Cove (coast, 3) and Upper Fell (hill + river, 3).
  - Otter Falls is a river site with the existing dam plus one free plot.
  - Crossways is a junction substation.
  - Fernhollow is the town on a single line.
  - Four joiners appear over the run: Brightwater, Quarry Works, Little Haven and Dovecote.
- **Score.** As specified. The local best-scores table keeps the top 10 per mode.

## Rules I changed, and why

1. **Cost inflation (added): 2.5% a year** on every cost (building, upkeep, fuel, imports, lines, hardening). The fair-price drift is set to the same 2.5%.
   - Without it, a fixed price of 60 became steadily *more* profitable as demand grew, so "never raises the price" (target 5) could not fail.
   - The design already has the fair price drifting upward; this gives that drift a cause.
2. **Default maintenance timing.** The design says the default picks the quietest season. In practice, taking the 200 MW coal plant out in any season blacked out the starting system, which has no N-1 margin.
   - Within the chosen season, each unit's two-day outage now starts at 06:00 on the first day when the rest of the fleet can cover the recent peak plus 10%.
   - If it doesn't fit, maintenance carries into the following seasons, but never into winter unless winter was chosen.
   - If the year ends without it, the unit counts as having skipped maintenance, with higher risk next year.
3. **Before year 10, at most one major weather event per season.** This follows the design's "from about year 10, events may overlap".

There are no other rule changes. Everything else is a number.

## Numbers changed from the design's starting values

| What | Design | Now | Why |
|---|---|---|---|
| Base peak demand | ~380 MW | Typical winter evening ~340 MW; cold-day peak ~380 | So "does nothing" first blacks out in years 3–4, not year 1 |
| Spring / autumn demand | ~15% below winter | ~25% below (season factors 0.74–0.78) | A single coal trip on a spring evening caused blackouts |
| Electrification | (unspecified rate) | +0.7%/yr winter and +0.7%/yr evening from year 9 | Earlier settings pushed year-16 peaks to 4× the start |
| Joiner sizes | (unspecified) | 22–32 MW base | Same reason |
| Plant upkeep | coal 1.0, gas 0.25, nuclear 2.4, hydro 0.4, wind 0.3, solar 0.15, battery 0.1, pumped 0.3 | coal 1.8, gas 0.45, nuclear 4.32, hydro 0.45, wind 0.54, solar 0.27, battery 0.18, pumped 0.35 (M/yr) | At design values the co-op made a ~50% margin, so building was never constrained |
| Coal fuel | 20/MWh | 24/MWh | Same reason |
| Nuclear cost | 30 M | 24 M | No nuclear-led plan could ever afford one |
| Hydro dam | 10 M | 8 M | Hydro-led plans could not win |
| Pumped storage | 9 M | 7 M | Same reason |
| River inflow | (unspecified) | Otter Falls 44 MW-equivalent, Upper Fell 65 | Same reason |
| Breakdowns per hour within design life | (unspecified) | coal 0.0001, gas 0.0002, nuclear 0.0003; ×(1 + 1.2·yearsPast^1.5) after design life | Old Smokey trips dominated early blackouts |
| Plots | 1–3 | Gull Cove and Upper Fell 3 | Hydro and storage plans ran out of plots |
| Blackout approval | (unspecified) | base 0.35, duration scale 3 h | An evening outage costs ~5–15 points; a multi-day cold-spell failure gets you fired |
| Gas crisis supply | "may be capped" | Major crisis: gas plant output capped at 50%; other big shortages 70% | Makes the crisis what finishes off the gas-only player (target 2) |
| Still cold spell | 3–5 days | Years 1–2: one mild 2-day spell (the "warning"). Later: 3–5 days, −10 °C × severity rising with year, imports cut to 20% | Target 3; and "a first mild cold spell" in years 1–4 |
| Squirrel / wildfire frequency | — | Start near zero and rise each year | Kept single-line blackouts out of years 1–2 |
| Starting cash, coal plant age, line capacities | 6 M, 25 of 30 years | Unchanged; Old Smokey reaches end of life in year 6 | |

## Balance results

100 seeds per player, Standard mode: `npm run balance`. Players are in `src/players/players.ts`.

| # | Target | Measured (n) | Result |
|---|---|---|---|
| 1a | Does nothing: first blackout in years 3–4 | 61% in years 3–4; 36% earlier (100) | Pass, but borderline (bar set at 60%) |
| 1b | Does nothing: run over by year 7 | 100% (100) | Pass |
| 2 | Gas only: does well early, then bankrupt or fired during a gas crisis in most seeds | 98% fail; 69% during or within a season after a gas crisis; only 4% fail before year 7 (100) | Pass |
| 3 | Wind, solar and batteries: comfortable summers; severe blackout in the first long still cold spell | 85% lose ≥ 300 MWh in their first ≥ 3-day cold spell; mean summer unserved 105 MWh per run (91 runs that reached one) | Pass |
| 4 | Builds everything: out of credit before year 8 | 99% bankrupt before year 8 (100) | Pass |
| 5 | Never raises the price: cannot fund replacements | 0% finish; 96% bankrupt (100). They do start a replacement coal plant but cannot pay for it | Pass |
| 6 | Sensible mixed plan: ~70% complete, usually with a blackout | **98% complete**; 91% of completions had at least one blackout (100) | **Miss** |
| 7 | Several ways to win; no plant type in every win | Nuclear-led 93%, hydro-and-storage-led 47%, thermal-and-renewable 95% complete; no type was built in every winning run (333 wins) | Pass |
| 8 | Close calls: tightest winter hour within ~10% of available capacity in most winters (winning runs) | 50% of 5,328 winters, a hair under the "more than half" bar | **Miss by a hair** (it passed at exactly 50% before the joiner towns moved; see below) |

### Other modes

30 seeds each:

| Mode | Sensible completes | Nuclear-led | Thermal-renewable | Does nothing ends by |
|---|---|---|---|---|
| Cosy | 100% | 100% | 100% | year 7.1 (mean) |
| Stormy | 97% | 67% | 97% | year 3.4 (mean) |

### About the target 6 miss

The scripted "sensible" player wins 99% of the time. It has a blackout in most runs, but approval recovers to near 100 between incidents: clean seasons and handled disasters add points, and interruptible contracts and conservation appeals absorb shortfalls for free. A single bad winter can still swing approval from 100 to 0; the browser play-test showed exactly that.

Every general difficulty increase I tried hit the hydro-led and nuclear-led plans much harder than the sensible one:
- harsher blackout penalties;
- smaller approval bonuses;
- a tighter gas-crisis cap.

Those changes broke target 7 while barely moving target 6. The scripted planner may also simply be better than "sensible" implies. It reads the forecast peak four seasons ahead every three days and never forgets a hedge.

Next things to try:
- An approval soft cap (diminishing gains above ~80).
- A smaller interruptible factory load.
- Making the planner fallible, for example with a plan that only reviews yearly.

## What changed after looking at screenshots

### Second pass, after play-testing feedback
- **Money had no symbol.** Prices and money now use § everywhere: totals as "§6.00 M", energy prices as "§60/MWh". The currency is deliberately unnamed, in keeping with the design's no-real-prices rule. This covers the header price and fair price, the border link's import and export prices, gas prices, storage release prices, build and upgrade costs, the ledgers, and the advisor's notices.
- **The advisor bubble's height cap was a mistake** (it hid the tutorial's Next button). The bubble now grows to fit its text.
- **The map was cramped.** Icons and labels overlapped, worst at 1280×800. Fixes:
  - The map fills the canvas, with independent horizontal and vertical scales (within 25% of each other).
  - Node art scales with the map, down to 62%.
  - Site plots are spread further apart, and each town's own plot sits beside its houses rather than under its label.
  - Labels are drawn last, above clouds and night shading. Labels that would overlap are nudged sideways or down.
  - The joiner towns (Brightwater, Little Haven, Quarry Works) are moved a few km further from their neighbours. Their hook lines got slightly longer, which moved the balance numbers by a percent or so.
- **The top bar overflowed below about 1300 px**, cutting off Menu. The brand name and clock hide at narrower widths.
- **The advisor bubble** is wider and shorter, and the map reserves a band for it at the bottom.
- **The tutorial got stuck.** If the player ran the clock before reaching "run the clock", the first warning came and went, and Otto then waited for a second one. Steps whose goal is already met now show Next, or advance on their own in the case of the warning step.

### First pass

- **Horizontal overflow.** The page scrolled sideways at 1440 px because the top bar was too wide. I compacted the date and price chips and made the grids `minmax(0, 1fr)`.
- **Gas colour.** Gas and unserved energy were both pink in the strip. Gas is now orange, storage is lilac, and unserved demand is red hatching.
- **Exports.** Exported or stored energy stacked above the demand line looked like an error. It is now a pale band, with its own legend entry.
- **Advisor placement.** The advisor bubble covered Sunny Flats. The map now leaves room for it at the bottom.
- **Cloud opacity.** Clouds hid site labels, so they are more transparent.
- **Stale notices.** Old notices lingered in the advisor bubble during fast play. They now expire after two game days.
- **Labels and links.**
  - "Under construction" labels collided with site labels.
  - Supply routes showed negative numbers; they now say "in" or "out".
  - Links were browser-blue.
- **Strip legend.** The legend was clipped, and the "expected capacity" forecast line was drawn off the top of the chart.
- **Otter size.** The otter rendered huge in dialogs.

## Testing done

- **`npm test`** (23 Vitest tests, about 6 s):
  - Same seed and actions give the identical state at 1×, 2× and 4× and with irregular frame times, including a 1-second stall.
  - The action log replays exactly.
  - Saving mid-run, loading and continuing gives a byte-identical result.
  - Saves are versioned and reject other versions; loading does not re-roll weather or events.
  - Weather and events are identical whatever the player does.
  - Forecast error shrinks monotonically with lead time and is 0 at lead 0; forecasts correlate above 0.9 with the truth at 24 h; bands narrow with lead time.
  - Line flows never exceed capacity over a 4-year run, and energy balances every hour.
  - Shortfall causes: "line full" (with spare power elsewhere), "line down" and "not enough generation".
  - Proportional sharing; a shedding priority overrides it.
  - A cheap plant behind a full line is displaced by a dearer plant nearer the load.
  - Coal ramp and minimum output.
  - Reservoir release price rises as the level falls.
  - Import price and availability worsen during still cold spells.
  - Cash and approval ledgers sum exactly to the change over a season.
  - Peak demand grows faster than average once electrification starts.
  - Both ways to lose.
- **Browser play-test** (`scripts/playtest.mjs`, headless Chromium 156 at 1440×900). It walks through:
  - the start screen and the tutorial (built gas at Sunny Flats by clicking the map, raised the price, opened the Outlook, ran the clock to the first forecast warning);
  - several years of play with builds, a new line and a price rise;
  - the approval and cash breakdowns;
  - a still cold spell in progress;
  - an ice-storm blackout with its cause shown ("line Crossways to Kilnworks is down");
  - save via the UI, reload, Continue (same tick);
  - export, clear storage, import (same tick);
  - a loss: fired in year 11, with the end screen and best-scores table.

  No console errors or page errors occurred. Screenshots are in `screenshots/`.
- **Clean checkout.** A fresh `git clone`, then `npm install && npm start`, serves the game.

## Known problems

- **Balance.**
  - Target 6 misses, as described above.
  - Targets 1a and 8 pass only narrowly.
  - Competent players sit near 100 approval, so the late game can feel safe until a single severe winter.
- **Dispatch model.**
  - Dispatch is hour-by-hour (myopic). Storage behaviour comes entirely from release and charge prices; nothing plans ahead, which is as designed but sometimes looks odd. For example, the dam alternates on and off between hours when its price sits right at the gas price.
  - Coal and nuclear never decommit overnight. During still cold spells the co-op may export at night while imports are scarce. That is logically consistent (the neighbour pays well) but surprising.
- **UI.**
  - Built for desktop at 1180 px wide or more; checked at 1440×900 in headless Chromium only.
  - Fonts fall back to system sans-serif. No web font is bundled, to stay offline.
  - Panels re-render from HTML strings about four times a second. Fine at this scale, but a text field or slider in a panel can occasionally lose its state mid-edit.
- **Overtime** was exercised headlessly, not through the UI.
- **The tutorial** advances on the first build, price change, Outlook click and forecast warning. If you do those before Otto asks, the steps still need clicking through.

## With more time

- Fix target 6 with an approval soft cap and a less omniscient sensible player; run more seeds per mode and tune Cosy and Stormy explicitly.
- Add the Clean Air Charter mode (emissions charge and its own score table) and separate home and industry prices.
- Add sound: gentle ambient music and soft clicks.
- Improve the map:
  - plots and units laid out to avoid every overlap;
  - drag to pan, zoom;
  - per-line flow tooltips over time.
- Add a "what happened" replay of the worst blackout: the hour-by-hour strip around it, which lines were full and which plant was down.
