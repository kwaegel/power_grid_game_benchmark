# Design notes: Kilowatt Valley

## What I built

Kilowatt Valley is a real-time grid-management game on a 16×10 tile map. The simulation runs hour by hour (one in-game hour lasts 220 ms at 1×, with 2× and 4× available). There are 7 plant types, 8 kinds of disaster with a choice card for each, seasonal and daily demand curves, weather, money, happiness, plant ageing and repairs, upgrades, emergency imports, a score with a local top-10, autosave, and save export/import. A tutorial mascot ("Watt") gives contextual tips. All the art is drawn with canvas code, and the sounds are WebAudio synth blips.

The code is split into:
- `src/sim.js`: a pure, seeded simulation. It has no DOM access and runs in both Node and the browser. All state is plain JSON (including the RNG state), so a save is just `JSON.stringify(state)`, and a loaded game continues exactly as it would have.
- `src/config.js`: every tunable number (plants, disasters, the difficulty curve).
- `src/render.js`, `src/icons.js`, `src/chart.js`: canvas drawing.
- `src/main.js`: the loop, HUD, input, modals and coach. `src/storage.js` handles saves and scores. `src/audio.js` handles sound.
- `server.js`: a zero-dependency static server (`npm start`), so the game starts with one command and no `npm install`.

## Main design decisions and why

**Real-time with pause, not turn-based.** The interesting tension in grid management is the *shape* of demand over a day: night troughs, evening peaks, and solar disappearing at sunset. Hourly ticks make that shape visible on the chart and give each plant's ramp rate a real meaning. Pause and three speeds keep it relaxed.

**Automatic dispatch, player-controlled investment.** Players don't set plant outputs by hand. A merit order runs every hour: renewables first, then baseload (nuclear, then coal, both ramp-limited), then hydro, batteries, gas, imports, and finally shortfall. Surplus charges batteries (from renewables or spare baseload headroom), and anything left over is curtailed. The player's decisions are *what to build, where, when, and how to prepare*. That keeps the game readable for newcomers while letting plant characteristics (ramp, min-load, intermittency, storage) do the teaching. Players can still switch plants off to save upkeep, which matters when money is tight.

**Tradeoffs designed so no type dominates.** Each plant is strong on one axis and weak on another (see the README table). I checked this with "mono-type" bots that only ever build one kind of plant. Every one of them dies far earlier than a mixed strategy:

| Strategy (20 seeds) | Median survival |
|---|---|
| Idle (never builds) | 15 days (~1.4 min at 1×) |
| Careless (random builds, ignores disasters, never repairs) | 98 days (~2.5 years) |
| Only coal / only gas / only wind / only hydro | 115 / 115 / 100 / 97 days |
| Only solar / battery / nuclear | 33–36 days |
| Careful mixed strategy, but never prepares for disasters | 260 days |
| Careful mixed strategy (plans a season ahead, weatherproofs, repairs) | 294 days (~7.3 years) |

Coal dies to smoke unhappiness (people mind smoke more each year, and carbon tax rises). Gas dies to fuel bills (bankruptcy). Wind and solar die to intermittency. Batteries make no energy. Nuclear is unaffordable early and can't follow demand.

**Map and terrain matter a little, not a lot.** Hills and coast boost wind. Dams need river tiles. Nuclear needs water next to it. Riverside tiles flood, forests catch fire, and coal next to a town is extra unpopular. Building on forest costs extra and a little happiness. That gives placement meaning without needing transmission lines.

**No transmission network.** I left out power lines. They would add a lot of UI and rules, and the brief preferred a small game where everything works. Spatial play comes from terrain bonuses and disaster zones instead. This is the biggest thing I'd add with more time.

**Disasters are forecast and answered.** Most disasters are announced about 2 days ahead in the Forecast panel. Storms and wildfires also draw a dashed circle on the map, so you can weatherproof the plants inside it or build spare capacity. When a disaster hits, the game pauses on a card with 2–3 responses (spend money, spend happiness, or accept the risk). Each choice changes either the damage or the demand and supply modifiers. Earthquakes (Year 2+) are the only unforecast disaster. Disasters are survivable: damage reduces health, and only plants at 0 health go offline until repaired. Bot comparison: preparing and choosing well is worth about 13% more survival time, about 40% more score, and far fewer bankruptcies.

**Two ways to lose, one score.** Happiness (blackouts hit hard, smoke wears it down slowly, and steady supply recovers it) reaching 0 means you're voted out. Debt beyond a limit that scales with the size of the valley means bankruptcy. Score = MWh delivered ÷ 10 + 25 per day survived + up to 20% bonus for reliability above 90%. That rewards lasting long *and* actually keeping the lights on.

**Rising difficulty and a guaranteed end.** Each year: towns grow faster (the growth rate has a quadratic term), new villages appear, disasters get stronger (×1.5 per year) and more frequent (a gap of 8 days in Year 1, shrinking to 2), costs inflate, carbon tax rises, and people mind smoke and blackouts more. Town growth is uncapped while the map is finite and plants max out at level 3, so every run ends. Upgrades exist so that a full map isn't an instant wall.

**Learnable cold.** The game starts paused with a welcome tip, and Watt walks through the first build. Contextual tips cover the first forecast, blackout, damaged plant, summer, autumn, Year 2, debt and upgrades. Tips nobody dismisses retire after about 2.5 in-game days. Every HUD element has a hover tooltip. The build cards show the tradeoff tags. The placement preview shows cost, why a tile is invalid, and site bonuses or risks. The Outlook panel turns "plan for winter" into a bar you can see. The starter coal plant can't follow the evening ramp, so the very first lesson ("you need something flexible") happens naturally in the first evening.

**Look.** Pastel palette, rounded tiles, kawaii faces on every plant (they sleep when switched off, look sad when worn, and get X eyes when broken). Turbines and water wheels spin with output, smoke puffs scale with production, and the map has seasonal tints, a day/night tint, lit windows, snow, storm rain, fire, a heat shimmer and an earthquake shake. Blacked-out towns go grey with a pulsing red badge. There are no external assets or fonts, and the font stack falls back to system rounded/sans fonts.

### Decisions on ambiguous points
- **Season length:** 10 days. A year is about 3.5 minutes at 1× and under 1 minute at 4×, so players see seasonal patterns quickly.
- **Score** combines energy, survival and reliability (see above).
- **Saves:** one autosave slot in `localStorage`, plus file export/import of the same JSON. Finished runs clear the save. Imports are validated, and bad files are rejected with a message.
- **Imports default to off.** If they were on by default, the careless player would be protected without ever learning about them.
- **Desktop only.** The layout has a minimum width of 1100 px. There is no touch support.

## How I tested

- **Headless balance bots** (`npm run balance`, plus `MONO=1 ABLATE=1`): seeded runs of idle, careless, careful, careful-without-preparation and seven mono-type strategies. I used these throughout to tune the economy. Early versions let bots hoard millions, idle players die in 8 days, and late-game runs plateau once the map filled. The numbers above are from the final build.
- **Real-browser play-tests** with Playwright driving system Chromium (headless). Every action goes through the real UI: key presses and mouse clicks on map tiles, the inspector's buttons, modal choices, the menu, file download and upload. I looked at screenshots at many points (title, first build, placement preview, storm card and forecast circle, night, cold snap, autumn, blackout, Year 2, a crowded Year 5 map, game over, help, menu, card tooltips, 1280×720 and 1920×1080).
  - One scripted "careful human" played about 5.9 in-game years purely through the UI (building, weatherproofing forecast zones, repairing, answering 21 disasters) with no console errors, and then lost.
  - `npm run e2e` is the repeatable version. It covers title → new game → build by clicking a tile → several seasons at 4× including at least one disaster → inspector on/off → save → reload → Continue (state identical) → export → clear storage → import (state identical) → a bad import file is rejected → neglect the grid until game over → score shown and stored → title lists best scores → finished run not offered as Continue → no console errors. All 20 checks pass.
- **Bugs found and fixed through play-testing:**
  - The chart canvas grew its own height (DPR feedback loop).
  - The starter plant began below demand, causing a blackout at hour 1.
  - The coach bubble covered the inspector's buttons.
  - **Undispatched gas, hydro and battery plants kept their previous hour's output.** This showed phantom generation on the chart and charged phantom fuel. I spotted it in a Year-5 screenshot where supply was double demand.
  - Batteries never charged on coal-only grids. They now soak up spare baseload headroom.
  - A new village appeared at full size (a +30% demand step), and season boundaries made the daily curve jump. Both are now smoothed.
  - Blackouts were too punishing early on.
  - Blacked-out towns were too hard to spot.

## Known problems and limitations

- **Late-game money piles up once the map is full.** When every tile is used and plants are upgraded, there's nothing left to spend on, and the end comes from demand outgrowing capacity. It works as an ending, but a money sink or expansion option would make the last year more interesting.
- **Runs can be long for strong players.** The careful bot lasts about 7 years (about 27 minutes at 1×, about 7 at 4×). Humans are likely to last less, but I haven't verified that with real human players. All balance work used bots and my scripted playthroughs.
- **Sound is untested.** It is generated with WebAudio and couldn't be listened to in headless Chromium. The code is wrapped so failures are silent, and it can be muted in the menu.
- **Only Chromium was tested.** Firefox and Safari are untested, though the game uses only standard canvas and ES module features.
- **Chart semantics:** while batteries charge, the stacked generation can sit above the demand line. That's correct (the extra goes into storage), but it might confuse a newcomer.
- **Reloading after clearing storage:** if you clear site storage *while a game is open* and then reload, the `beforeunload` autosave writes the game back.
- **No touch support,** and the layout needs about 1100 px of width.
- Coach tips sit over the bottom-left corner of the map while visible.

## What I'd do next with more time

1. **Transmission:** lines with capacity between map regions, so placement and storm damage interact more.
2. **Late-game depth:** offshore wind on sea tiles, demand-response programmes, a research tree, or town happiness tracked per town.
3. **A forecast of tomorrow's demand curve** drawn on the chart as a dotted line, to make planning batteries and solar easier.
4. **Human play-testing,** especially the first 5 minutes and the length of a typical run, then retuning `DIFFICULTY` in `config.js`.
5. **Accessibility:** colour-blind-safe source colours, keyboard map navigation, and scalable UI text.
6. More disaster variety mid-run, such as heat plus drought combos and multi-day storms crossing the map.
