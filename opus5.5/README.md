# Kilowatt Valley

A cozy browser game about running the power grid for a small valley. Keep supply matched to demand through the seasons and disasters, while the valley keeps growing.

## Running it

Requires Node.js 18 or newer. There are no runtime dependencies.

```bash
npm start
```

Then open **http://localhost:8080/** in a desktop browser. Use `PORT=9000 npm start` to pick another port.

The game is plain HTML, CSS and ES modules, with no build step, and runs entirely client-side. All art and sound are generated in code. Once the page has loaded, it needs no network access.

### Tests (optional)

```bash
npm install          # only needed for the browser test (playwright-core)
npm run balance      # headless balance bots: idle / careless / careful (+ MONO=1 ABLATE=1 for more)
npm run e2e          # real-Chromium play-test of the UI, saves, export/import and game over
```

`npm run e2e` expects Chromium at `/usr/bin/chromium`. Set `CHROMIUM_PATH` to point it somewhere else.

## How to play

**The goal:** every hour the towns want a certain amount of electricity. On the chart, demand is the **dark line** and your supply is the **coloured area**. Keep the coloured area at or above the line. Blackouts make the towns unhappy fast. If happiness reaches zero you're voted out, and if you sink too deep into debt you go bankrupt. Every run ends eventually, so the question is how long you can last.

**Building:** pick a plant on the left (or press 1–7), then click a tile. Hover over a card to see its strengths and weaknesses. Shift-click builds several. Right-click or Esc cancels.

**Managing:** click any plant to switch it off or on, **repair** it, **weatherproof** it (−60% disaster damage), **upgrade** it (+50% capacity, up to level 3), or demolish it. Click a town or an empty tile for information.

| Plant | Good at | Bad at |
|---|---|---|
| Old Smoky (coal) | Cheap, steady output day and night | Ramps slowly. Smoke annoys people more every year. Carbon tax from Year 2 |
| Puffer (gas) | Instant ramping, quick to build | Expensive fuel, and the price swings |
| Sunflower Farm (solar) | Free, clean, strongest in summer afternoons | Nothing at night, weak in winter |
| Pinwheel (wind) | Free, clean, strongest in winter. Hills and coast boost it | Unpredictable. Storms damage it |
| Splashy Dam (hydro) | Clean, stores water and releases it on demand | River tiles only. Droughts and floods |
| Snack Battery | Charges from spare power and covers peaks | Stores energy but doesn't make any. 15% is lost |
| Atom Bun (nuclear, Year 2+) | Huge, clean, cheap to run | Very expensive, barely ramps. Earthquakes shut it down |

**Things to learn**
- **Daily rhythm:** demand is low at night and peaks in the evening. In summer the peak moves to the afternoon, and winter has two peaks a day.
- **Seasons:** each lasts 10 days. Winter is the hungriest and summer comes next. The **Outlook** panel compares each upcoming season's expected peak with your *reliable capacity* (solar counts as zero, wind as 20%).
- **Disasters:** heatwaves, cold snaps, storms, floods, droughts, wildfires, gas price shocks and (from Year 2) earthquakes. Most are forecast about 2 days ahead, and storms and fires draw a circle on the map. When one hits, the game pauses and you pick a response.
- **Emergency imports** (toggle on the right) buy up to 20% of demand from the neighbours at a steep price. They're a safety net, not a plan.
- **Rising difficulty:** towns grow faster each year, new villages appear, disasters get stronger and more frequent, costs inflate, carbon tax rises, and people mind smoke and blackouts more.

**Score:** 1 point per 10 MWh delivered, plus 25 per day survived, plus up to +20% for a near-perfect delivery record. Your 10 best runs are kept on the title screen.

**Controls:** Space pauses, F cycles the speed (1×/2×/4×), 1–7 picks a building, Esc cancels.

**Saving:** the game autosaves every in-game day and when you leave the page. Use the ☰ menu to save now, **export** a save file (`.json`), or **import** one. You can also import from the title screen.
