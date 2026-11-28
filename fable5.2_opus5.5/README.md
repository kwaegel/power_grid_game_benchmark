# Lumen Valley

A cosy-looking, quietly ruthless power-system management game for the browser. You run the valley's power co-op for a 16-year charter: build plants and lines, set the price, ride out cold snaps, storms and gas crises, and keep enough folk happy to keep your job.

Everything runs client-side. Once the page is served it needs no network.

![Mid-game](screenshots/06-mid-game.png)

## Requirements

- **Node.js 22 or newer** with npm. The game was developed on Node 24.22 and npm 12.2.
- To build and play, nothing else.
- For the browser play-test script only: a Chromium. `scripts/playtest.mjs` uses `/usr/bin/chromium` by default; override it with `CHROMIUM=/path/to/chrome`. Playwright's own browser works too, after `npx playwright install chromium`.

## Run the game

```bash
npm install
npm start          # type-checks, builds to dist/, and serves it at http://localhost:4173
```

Open <http://localhost:4173> in a desktop browser. `npm run dev` starts a live-reloading dev server on port 5173 instead.

`dist/` is a static site. You can also open it from any static file server; asset paths are relative.

## Tests and balance runs

```bash
npm test                         # Vitest: determinism, save/load, weather, forecasts, dispatch, money/approval rules
npm run typecheck
npm run balance                  # scripted players x 100 seeds, Standard mode; prints the target table
npx tsx scripts/balance.ts 30 sensible,nuclearLed cosy   # seeds, players (or 'all'), mode
node scripts/playtest.mjs        # needs `npm run preview` running; drives the real UI and saves screenshots to shots/
```

The simulation in `src/sim/` has no DOM dependencies. `npm run balance` runs it headless on all CPU cores; 900 sixteen-year runs take about 75 s on 12 cores. The scripted players are in `src/players/players.ts`.

## How to play

- **Map.** Click a site, town or line.
  - The **Place** tab shows what is there and what you can build or upgrade.
  - Empty plots are marked **+**.
  - *New line…* lets you click a second place to run a line to it.
- **Top bar.** Shows the date and the speed controls (pause, 1×, 2×, 4×; keys Space, 1, 2, 3). It also shows cash, approval and your retail price against the "fair" price. Hover cash or approval for an itemised breakdown of what moved it this season and last.
- **Strip along the bottom.** The main instrument: the last 48 hours stacked by source, with demand as a line. Red hatching marks unserved demand. The next 24 hours show the forecast.
- **Outlook tab.**
  - Forecast peak for each of the next four seasons against *dependable* capacity, which counts wind at 10%, solar at 5% and imports at 50%.
  - The 3-day weather forecast, with bands that widen with lead time.
  - Warnings, construction progress and the maintenance schedule.
- **Money & tools tab.**
  - Finances and credit.
  - Gas price fixing and the coal stockpile.
  - The conservation appeal, interruptible contracts and shedding priority.
  - Repair crews and the repair queue.
  - Vegetation budget.
  - Connection requests.
- **Otto the otter** gives warnings and explains blackouts. The first year has a short tutorial, which you can skip.
- **Saves.**
  - The game autosaves at the start of every season.
  - *Menu → Save / load / export* has named slots, export to a `.json` file, and import.
- **Losing.** Approval at or below 15 at the end of two seasons in a row, or 0 at any time, means you are fired. Staying over your credit limit for a whole season means bankruptcy.
- **Winning.** Complete year 16. You can then keep going in overtime.

See `NOTES.md` for what was built, the design decisions, balance results and known issues. `PREFLIGHT.md` records the environment checks.
