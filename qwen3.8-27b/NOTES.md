# NOTES — Glowtown

Design decisions, testing log, screenshot-driven fixes, and known problems.
The environment check (Part 1) is in [PREFLIGHT.md](PREFLIGHT.md).

## Design decisions

**Stack: vanilla ES modules + Vite, zero runtime dependencies.**
The game is ~2.5k lines of dependency-free JS. Vite is only the bundler/dev server, so
`npm install` is tiny and `npm run serve` (build + preview) is the single documented
command. Canvas for the world (all art drawn in code — no image assets), DOM for HUD/
panels (cheap text layout, accessible buttons, CSS animations for toasts/overlays).

**Time and world.** 1 real second = 2 game hours → a day is 12 s, a 120-day year is
~24 min. Four 30-day seasons. Weather is rolled once per day with a seeded RNG, so the
4-day forecast strip is *truth*, not a guess — the core strategy is reading it.

**Demand model.** `base × seasonal gaussian (winter peak at day ~115) × daytime bump ×
weather × event multipliers × small noise`. Base demand grows at month start: +3%/month
in year 1, +1.5 points more per year. This is the long-term pressure: even a perfect
grid eventually loses unless you keep building, and nuclear ($1200/80 MW) is the endgame
answer.

**Dispatch and economics.** Cheapest-first: solar → wind → nuclear → coal → gas (gas is
the expensive peaker — it idles and covers emergencies, which makes the "insurance"
flavor real). Revenue $0.4/MWh delivered; each plant has fuel + maintenance costs, so
over-built plants are a net drain (you can go broke *winning* the energy war). Selling
refunds 40%.

**Stability, not health.** Supply shortfall drains stability at `1.25 × shortageFrac^0.7`
per game-hour; surplus ≥102% slowly regenerates it. The 0.7 exponent makes a small
shortage sting less than a proportional one — the curve was tuned after play-testing
(see below). Stability or funds hitting zero ends the run with a cause-specific
game-over screen.

**Disasters.** Regional events (heat wave, cold snap, storm, fuel spike, smog day) roll
daily with a probability that grows per year (5% → 13% cap), are announced 2–4 days
ahead in the forecast strip, and stack with weather. Storms can take one named plant
offline for a day; coal pollution past 50 causes smog days that halve coal output;
nuclear schedules a refuelling outage with two days' warning. Per-plant random
breakdowns (1.2%/day, rising) add low-level noise.

**Saves.** State is one plain object → `localStorage` (`glowtown-save-v1`, validated on
load), autosaved 1×/s while playing and on build/sell/pause/resume/quit. Export/import
to a JSON file (name includes the day), plus a persistent local best-score table.

**Debug hook.** `window._glowtown` (state getter, `tickHours(h)`, `demandMW`, `save`)
exists only for play-testing; harmless in prod.

## What I tested, and how

Everything was driven through the `agent-browser` CLI against headless Chromium
(open/click/press/`eval`/screenshot), exactly as a player would, plus `eval` for
state inspection and disaster injection.

- **New game flow** — menu → New game (confirm card when a save exists) → first night:
  gas covers 25/41 MW, stability ticks down, "Welcome to Year 1!" toast. ✓
- **Building** — via keys 1–6 and via clicking build-bar cards; toasts, funds deduction,
  plant appears on its plot. Unaffordable cards grey out. ✓
- **Selling** — clicked a built plant's plot at its canvas coordinates (computed from
  `plotRect`) → popup with capacity/online status/description → "Sell · +$100" → funds
  refund, plot empty. ✓
- **Heat wave** (injected via debug hook): demand ×1.45 (45 → 64 MW), orange event chip
  in the HUD, warm sky tint, "heat +45%" label under the day's forecast card. ✓
- **Storm + offline plant**: storm event targeting the coal plant → on the event's start
  day the plant went offline (`offlineUntil`, reason "storm"), drawn greyed with a
  "⚡ down" label, forecast shows the storm icon + label. ✓
- **Pause**: overlay with key reference and Resume/Save/Load/Menu; game frozen while
  paused. ✓
- **Save/reload**: reload → Continue → state restored (within the 1-second autosave lag;
  verified by comparing t/funds/plants). ✓
- **Export/import**: `S` downloaded `glowtown-save-day52.json` to `~/Downloads`;
  imported it via the menu's Import button path (native file dialog is not drivable in
  headless, so the `change` event was synthesized with a real `File` containing the
  downloaded bytes) → game jumped back to the file's day, funds and plants. ✓
- **Game over**: let an idle town die (blackout, day 6) — cause line, big score, best-
  score table with the current run highlighted, "Play again"/"Main menu". ✓
- **Console**: `agent-browser errors` after a fresh load of the final build → clean.
  (One stale `TypeError` from an intermediate bundle hash was in the buffer; it does not
  reproduce on the final build — see below.)

## What I changed after looking at screenshots

- **MWh stat showed a `$`.** The HUD energy chip and the game-over line called
  `fmtMoney(v, true)`, but `fmtMoney` ignores its second argument, so "10.2k MWh"
  rendered as "$10,200". Added `fmtMWh` (k/M compact, no `$`).
- **Wrong death text on bankruptcy.** The simulation ends runs with cause `"broke"`,
  but the game-over screen checked for `"bankrupt"`, so a money death showed the
  stability line. Aligned the strings.
- **Stability was too punishing early.** The first playthrough lost at day 7 with only
  the starter plants; the loss curve was flattened (the `^0.7` exponent + threshold) so
  an idle town now survives ~6–7 days — enough time to read the menu and build once —
  while active play (e.g. coal + wind on day 1) comfortably holds 95–100%.
- **Save hook no-op.** `window._glowtown.save` was the raw `saveGame(state)`; calling it
  with no argument threw inside `strip()` and was swallowed by the try/catch, so my
  "explicit save" during testing silently did nothing. Made the hook `() =>
  saveGame(ui.s)` and guarded `saveGame` against malformed input.

## Known problems / limitations

- **Two overlapping events on one day:** weather/HUD chip/forecast label all show the
  *first* matching event in array order (e.g. a heat wave scheduled before a storm on
  the same day hides the storm's icon). Consistent, but lossy.
- **Plant output labels round** (a plant at 39.6 MW shows "40/40"); cosmetic only.
- **Import was verified with a synthesized `change` event**, not the native file dialog
  (headless can't drive it). The parse/validate/enter path is fully exercised either way.
- **No audio, no mobile layout.** Desktop-first (comfortable from ~1000 px wide); touch
  works but panels aren't responsive.
- **Fixed game speed** (no 2×/4× button); long years can drag if you like to plan.
- **Idle loss at day ~6–7** is intended tension, but a first-time player who does nothing
  will die on their first winter — the menu text tries to preempt it.

## What I'd do next with more time

- Battery depth: time-of-day arbitrage UI (see stored MWh over time), more plant types
  and a small tech/upkeep system.
- Sound: a tiny chiptune loop + weather ambience + event stingers.
- Speed controls (1×/2×/4×) and an end-of-day "summary" ticker (MWh, $, events).
- More disaster variety (wildfire, algae on solar, grid upgrade that adds plots).
- Responsive layout for phones/tablets and a shareable "best score" via URL.
