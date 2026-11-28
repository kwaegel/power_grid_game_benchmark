# Lumen Valley: game design

A cosy-looking, quietly ruthless power system management game for the browser. Working title; rename freely.

This document describes what the game is and how its simulation behaves. It says nothing about implementation. Numbers are starting values chosen to be mutually consistent, and are expected to be tuned against the balance targets in section 14. Where a rule is marked **Subtle**, it is a detail that is easy to lose during implementation and that the design depends on.

---

## 1. Summary

The player runs the Lumen Valley Power Co-op, the only electricity supplier for a small region of towns and factories. Demand grows every year, the old plants wear out, the weather gets wilder, and fuel markets misbehave. The player decides what to build, where, and when; how to price electricity; how much risk to carry into each winter; and what to do when something breaks.

A standard run is a 16-year charter that takes 30 to 45 minutes. Reaching the end is a win. Most first attempts should not reach it.

## 2. Design pillars

1. **Investment under uncertainty.** The important decisions are made seasons or years before their consequences arrive. Big plants take years to build; the cold snap that needs them cannot be scheduled.
2. **No dominant strategy.** Every plant type has a failure mode that another type covers. The cheapest plan for an average day loses to a bad week.
3. **Failure is legible.** When the lights go out, the player can trace why: which line was full, which plant was down, which decision two years ago left no margin. Every number on screen can explain itself.
4. **Soft surface, real stakes.** The look is gentle and friendly. The simulation does not go easy on anyone.
5. **Same seed, same world.** Weather and events are fixed by the seed, so two runs of one seed differ only by the player's choices.

## 3. Look and tone

- Pastel palette, rounded shapes, thick soft outlines. Nothing industrial or grim.
- Plants and towns are small characters: a coal plant that puffs sleepily, wind turbines that look pleased in a breeze, town windows that glow when powered.
- A blackout is shown as a town going dark and drowsy, with candles in windows. It should feel like a disappointment, not a catastrophe.
- Power lines are ribbons whose colour shifts from mint to peach to coral as they approach their limit, with small moving dots showing flow direction.
- An advisor character (suggested: an otter in a hard hat) delivers forecasts, warnings and the tutorial in short, plain sentences.
- Weather is visible on the map: clouds drift, snow settles, heat shimmers.

## 4. Time

- The simulation advances in **one-hour ticks**.
- A **day** is 24 ticks. A **season** is 6 days. A **year** is 4 seasons (spring, summer, autumn, winter), so 576 ticks.
- At normal speed the game runs 4 ticks per second: a day takes 6 seconds, a season 36 seconds, a year about 2.4 minutes, and the 16-year charter about 38 minutes before pauses.
- Controls: pause, 1x, 2x, 4x. Everything except emergency actions can be done while paused. The game auto-pauses on major events (the player can turn this off).
- **Subtle:** speed changes how many ticks run per second, never the size of a tick. The outcome of a run must not depend on speed setting or frame rate.

## 5. The map

The region is a **network of nodes joined by lines**. It is not a tile map.

**Nodes**

- **Towns** consume power. Each has a population, a demand profile, and its own mood.
- **Factories** consume a large, flat load, pay well, and are sensitive to price and reliability.
- **Sites** are places where the player can build. Each has 1 to 3 plots and traits that restrict or favour plant types: *ridge* (strong wind), *coast* (steady wind, cooling water), *plain* (good sun), *river* (hydro, cooling water), *hill* (pumped storage).
- Towns have one plot of their own. Building next to a town saves on lines but smoke and risk are felt there.
- The **interconnector** is a node at the map edge representing the neighbouring region. Power can be bought and sold through it.

**Lines**

- Each line has a capacity in MW and a length. Flow in either direction cannot exceed capacity.
- The player can upgrade a line (more capacity), build a new line between any two nodes within range (cost scales with length), or bury a line (expensive, immune to storms).
- A second route to a town is what keeps it lit when one line is down.

**Starting layout (Standard mode)**

The Standard map is hand-authored and identical in every run, so that runs are comparable; the seed changes weather and events only.

- Three towns and one factory, combined peak demand about 380 MW.
- An old 200 MW coal plant, already 25 years into a 30-year life, beside the largest town.
- A 100 MW gas plant and an 80 MW hydro dam with a reservoir.
- An 80 MW interconnector.
- Four empty sites: a ridge, a plain, a coast, and an upper-river hill.
- At least one town is served by a single line.
- Starting cash 6 M.

New towns and factories ask to connect in later years (section 11).

## 6. Demand

Each consumer's demand in a tick is the product of several factors.

- **Size.** Towns grow about 6% a year. Growth is slightly uneven between towns.
- **Time of day.** Homes dip overnight (about 55% of peak), bump at breakfast, and peak in the early evening. Factories are nearly flat.
- **Season.** Winter is the highest season and has the sharpest evening peak. Summer has a broad afternoon peak from cooling. Spring and autumn are about 15% lower.
- **Temperature.** Each degree below 5 °C adds about 2%; each degree above 25 °C adds about 2.5%.
- **Price.** A higher retail price trims demand a little (long-run elasticity about -0.2). Factories respond more strongly than homes.
- **Noise.** A few percent of random variation.
- **Electrification.** From about year 9, homes adopt electric heating and vehicles. This raises winter demand and sharpens the evening peak faster than the average grows.

**Subtle:** peak demand is what breaks the system, and it grows faster than average demand. A plan sized on annual energy will fail on a January evening.

## 7. Weather and forecasts

Weather drives both supply and demand. Four region-wide quantities change through the day and from day to day:

- **Temperature**: seasonal average plus an anomaly that persists for several days.
- **Wind**: gusty, persistent over a day or two, stronger in winter, weaker in high summer. Ridge and coast sites see more.
- **Cloud**: affects solar; more common in winter.
- **River flow**: high in spring (snowmelt), low in late summer, reduced for whole seasons in a drought.

**Forecasts**

- The player sees a 3-day forecast for temperature, wind and cloud, shown as a band that widens with distance, and a seasonal outlook ("colder than usual winter likely").
- **Subtle:** the true weather is generated ahead of time from the seed. A forecast is the truth plus an error that grows with lead time. Forecasts must converge on what actually happens; they are never independent random numbers.
- **Subtle:** weather uses its own random stream. Player actions must never change the weather sequence of a seed.

**Patterns the design relies on**

- **The still, cold spell.** Several winter days of low wind, heavy cloud and low temperature. Demand is at its highest while wind and solar produce almost nothing, and it lasts far longer than any battery. This is the main check on an all-renewable plan.
- **The heat wave.** High afternoon demand, low river flow, and lines and thermal plants running at reduced capacity.
- **The big blow.** Wind strong enough that turbines shut down to protect themselves, at the same time as lines are at risk.

## 8. Generation and storage

### Plant types

| Type | Unit size | Build cost | Build time | Upkeep per year | Running cost per MWh | Flexibility | Site |
|---|---|---|---|---|---|---|---|
| Coal | 200 MW | 9 M | 6 seasons | 1.0 M | 20 (fuel) | Slow: 10% of capacity per hour; cannot run below 40% | Any |
| Gas | 100 MW | 2.5 M | 2 seasons | 0.25 M | Gas price, about 48 | Fast: full range within an hour | Any |
| Nuclear | 300 MW | 30 M | 12 seasons | 2.4 M | 6 | Almost none: runs at 80 to 100% | Coast or river, not at a town |
| Hydro dam | 120 MW | 10 M | 8 seasons | 0.4 M | None; limited by water | Fast | River |
| Wind farm | 100 MW | 5 M | 3 seasons | 0.3 M | None | Follows the wind | Any; best on ridge and coast |
| Solar farm | 100 MW | 3 M | 2 seasons | 0.15 M | None | Follows the sun | Any; best on plain |
| Battery | 50 MW, 200 MWh | 3 M | 1 season | 0.1 M | None | Instant; 85% round trip | Any |
| Pumped storage | 100 MW, 800 MWh | 9 M | 8 seasons | 0.3 M | None | Fast; 75% round trip | Hill |

What each is for, and how each lets you down:

- **Coal** is cheap, steady bulk energy. It is slow, it cannot turn down far at night, it makes the neighbouring town unhappy, and it depends on fuel deliveries.
- **Gas** is cheap to build and covers peaks and emergencies. It is costly to run, and a fleet built on it is hostage to the gas price.
- **Nuclear** is enormous, steady and cheap to run. It costs more than everything else the co-op owns, takes three years to arrive, and losing one unit loses a third of the system at once.
- **Hydro** is flexible and free to run, but it holds a finite amount of water that refills on the river's schedule, not the player's.
- **Wind** is cheap energy that is strongest in winter, absent in a still spell, and switched off in a gale.
- **Solar** is the cheapest energy and matches summer afternoons. It produces nothing at the winter evening peak.
- **Batteries** move energy across a day: midday solar to the evening peak, or a few hours of cover while a plant restarts.
- **Pumped storage** moves energy across several days. It is the only storage that helps in a still spell, and only if it was full beforehand.

### Rules that matter

- **Wind output** is zero in light wind, climbs steeply to full output in a fresh wind, and drops to zero above the storm cut-out. It is not proportional to wind speed.
- **Solar output** follows a daylight curve whose height and length depend on season (a winter day is short and peaks at under half of a summer day), reduced by cloud.
- **Ramping.** A plant's output can change by at most its ramp rate each tick. A coal plant at 40% needs six hours to reach full power.
- **Minimum output.** Coal and nuclear cannot run below their minimum while online. Overnight, that power must go somewhere: to consumers, into storage, out through the interconnector at a poor price, or, failing all of those, it is wasted with the fuel still paid for.
- **Mothballing.** A plant can be mothballed to save most of its upkeep. Bringing it back takes a season.
- **Ageing.** Every plant has a design life. Past it, breakdowns become steadily more likely. The player can refurbish (about 40% of build cost, extends life by half) or retire it. The starting coal plant reaches end of life in year 6.
- **Maintenance.** Each coal, gas, nuclear and hydro unit needs two days offline per year. The player chooses the season (the default picks the quietest). Skipping it saves the outage now and raises breakdown risk for the following year.
- **Breakdowns.** Any unit can trip without warning and stay off for hours to days. Risk rises with age, skipped maintenance, and extreme cold (unless winterised).

### Stored energy has a price

A dam or a battery costs nothing to run, so a naive "cheapest first" rule would empty it immediately and leave nothing for the peak.

- Each storage unit and each reservoir has a **release price**: it only generates when it is displacing something more expensive than that price.
- For reservoirs the release price rises automatically as the level falls: nearly free when close to full (use it before it spills), expensive when low.
- Batteries and pumped storage also have a **charge price**: they charge when power is available below it, which normally means surplus wind, solar, or overnight coal and nuclear.
- Each unit has an **emergency reserve**, a fraction of its energy that is only released to prevent a blackout.
- Sensible defaults mean a new player can ignore all of this. A "save / use" slider per unit exposes it to players who want control.

## 9. Dispatch: who runs, and where the power goes

Every tick, the simulation decides how much each source produces and how power travels across the lines. The player does not do this by hand; the player's decisions determine what the dispatcher has to work with.

**The rule:** meet as much demand as possible at the lowest total running cost, subject to line capacities, ramp limits, minimum outputs and what the weather allows.

Sources are used in order of cost, cheapest first:

1. Wind and solar (free)
2. Nuclear
3. Hydro and storage, at their release prices
4. Coal
5. Gas, at the current gas price
6. Imports, at the current import price
7. Interruptible customers (section 10), at about 150 per MWh
8. Emergency reserves in storage
9. Involuntary blackouts, the last resort

**Subtle:** line limits change the answer. A cheap plant behind a full line cannot serve a town on the far side, so a more expensive plant nearer the town runs instead, or the town goes short while power is spare elsewhere. This is a transport problem on a network: lines are pipes with capacity, and power can take any route. It is deliberately not a physical model of electrical flow. Flows should be found by a method that respects capacity on every line at once and gives the same result for the same inputs.

**When there is not enough**

- The shortfall falls on the towns that cannot be reached, shared in proportion unless the player has set a priority order.
- A partial shortfall is a rolling blackout: a fraction of the town is dark each hour.
- The interface names the cause: "not enough generation", "line Ridge to Millbrook is full", or "line down".

**The interconnector**

- Imports are available up to the interconnector's capacity at a price that follows the neighbour's conditions. Surplus can be exported at a lower price.
- **Subtle:** the neighbour has the same weather. In a region-wide cold snap the import price multiplies and availability shrinks. Imports are reliable on ordinary days and unreliable on the days the player most needs them.

## 10. Money, prices and approval

### Money

- **Income**: energy delivered times the retail price, plus exports.
- **Costs**: fuel, imports, upkeep, repairs, construction, interest.
- **Fuel prices.** Coal is stable. Gas wanders around its average, is dearer in winter, and is the subject of crises (section 11). Before each year the player may fix the gas price for the year at a premium over the current price, or stay on the daily price.
- **Coal stockpile.** Coal plants burn from a stockpile that deliveries refill. The player chooses how many days to hold. A bigger pile ties up cash and rides out a delivery strike.
- **Borrowing.** A credit line up to about 1.5 times last year's income, at interest that rises with the amount borrowed. Large projects are not affordable from cash alone.
- **Bankruptcy.** Staying over the credit limit for a full season ends the run.

### Retail price

The player sets one price per MWh, changeable at any time. It starts at 60.

- Customers hold a sense of the **fair price**, which drifts upward slowly and follows sustained fuel cost changes with a lag.
- Charging above fair costs approval every season, in proportion to the gap. Charging below fair earns approval at half the rate. Sudden large rises cost extra.
- Price is the main lever for funding construction, and the easiest way to get fired.

### Approval

A single 0 to 100 rating, starting at 65, with a mood shown on each town.

Approval falls with:

- **Blackouts**, by far the largest effect. The cost grows faster than linearly with duration, and is half as large again in winter. A town that sits dark for an evening remembers it for years.
- **Price above fair.**
- **Smoke**: a coal plant running hard next to a town.
- **Unwelcome neighbours**: nuclear close to a town, on announcement.
- **Refusing a connection request.**

Approval rises with:

- A full season with no blackouts.
- Price below fair.
- Handling a disaster without losing supply.

Consequences:

- Approval at or below 15 at the end of two consecutive seasons, or reaching 0 at any time, ends the run: the board replaces the player.
- Low approval slows permits, lengthening build times.
- **Subtle:** hovering over the approval figure must show an itemised breakdown of what moved it this season. The same applies to cash.

### Tools for a tight day

- **Interruptible contracts.** A factory accepts a yearly retainer in exchange for being switched off first during a shortage, with no approval cost.
- **Conservation appeal.** Ask the public to use less for a day: about 5% lower demand, a small approval cost, and a cooldown of one season.
- **Shedding priority.** Choose which towns go dark first.

## 11. Events and disasters

Events come from the seed, on their own random stream. Their frequency and severity rise over the run. Realistic ones give warning through the forecast. Each has a way to prepare beforehand and a way to respond during.

| Event | Season | Warning | Effect | Counterplay |
|---|---|---|---|---|
| Still, cold spell | Winter | 2 to 3 days | 3 to 5 days of high demand, almost no wind or solar, costly imports | Firm capacity, full pumped storage and reservoir, fixed gas price, interruptible contracts |
| Ice storm | Winter | 1 to 2 days | Overhead lines fail at random; untreated plants may trip | Buried lines, second routes, winterising, repair crews |
| Heat wave | Summer | 2 to 3 days | High afternoon demand; lines and thermal plants lose about 15% capacity | Solar, batteries, line headroom |
| Drought | Summer to autumn | Seasonal outlook | River flow far below normal for one or more seasons | Not depending on hydro for firm capacity; saving water early |
| Gale | Autumn, winter | 1 day | Wind farms cut out; lines at risk | Non-wind backup ready to ramp |
| Flood | Spring | 1 to 2 days | River sites offline for days; reservoir spills | Flood walls; lowering the reservoir beforehand |
| Wildfire | Late summer | Hours | A line corridor must be switched off until it passes | Second routes, vegetation budget |
| Plant trip | Any | None | A unit goes offline for hours or days | Spare capacity, maintenance, storage reserve |
| Gas shortage | Any, worse in winter | A few days | Gas price triples for 1 to 3 seasons; supply may be capped | Fixed-price contract, a mixed fleet |
| Coal delivery strike | Any | A few days | No coal deliveries for up to a season | Stockpile |
| Neighbour in trouble | Any | None | Interconnector reduced or cut for days | Not counting imports as firm |
| Connection request | Any | A year's notice | A new town or factory asks to join by a date; accept for income and load, or refuse at an approval cost | Planning ahead |
| Festival | Summer | Weeks | One town's evening demand jumps for a day | Line headroom to that town |
| Squirrel in the substation | Any | None | One town's link trips for a few hours | Second route |
| Eclipse | Fixed date | Years | Solar drops out for an hour at midday | Anything; mostly for charm |

**Repair crews.** Damage is repaired by crews working through a queue the player can reorder. The co-op starts with one crew; more can be hired for a yearly cost. After a storm, the order of repairs is one of the most consequential choices in the game.

**Hardening.** Bought ahead of time: buried lines, winterising a plant, flood walls at a river site, a yearly vegetation budget that cuts line faults and wildfire risk.

**Compound events.** From about year 10, events may overlap, for example a still, cold spell during a gas shortage.

## 12. Shape of a run

- **Years 1 to 4, settling in.** Margins are comfortable and shrinking. The advisor points out that the coal plant is old. A first mild cold spell and a gas price wobble act as warnings.
- **Years 5 to 8, growing pains.** The coal plant reaches end of life. Connection requests arrive. The first serious storm tests whether any town depends on a single line.
- **Years 9 to 12, electrify everything.** Winter evening peaks sharpen. The interconnector becomes less dependable. A full gas crisis occurs in this window in most seeds.
- **Years 13 to 16, wild weather.** Severe and compound events. Early plants are ageing.
- **Overtime.** After the charter the player may continue. Escalation continues without limit until the run ends.

**Ways to lose:** fired (approval), bankrupt (debt).

**Winning:** complete year 16.

## 13. Score

Calculated each season and summed:

- **Service:** 1 point per GWh delivered.
- **Lost load:** minus 20 points per GWh not delivered.
- **Approval multiplier:** the season's net points are multiplied by 0.5 + approval / 100.
- **Charter bonus:** 1 000 points for completing year 16.

The end screen shows the total, a year-by-year chart, the worst blackout, the energy mix, and the seed. A local table keeps the best scores per mode.

## 14. Balance targets

These are the checks that tell whether the numbers are right. They are best tested by running the simulation without graphics, many seeds at a time, with simple scripted players.

1. **Does nothing.** First blackout in years 3 to 4; run over by year 7 in nearly every seed.
2. **Gas only.** Builds gas whenever margin is short. Does well early, then is bankrupt or fired during a gas crisis in most seeds.
3. **Wind, solar and batteries only.** Comfortable in summer; suffers a severe blackout in the first long still, cold spell.
4. **Builds everything.** Runs out of credit before year 8.
5. **Never raises the price.** Cannot fund replacements for the coal plant.
6. **Sensible mixed plan.** Keeps a margin over forecast peak, diversifies, hedges fuel, adds second routes. Completes the charter in roughly 70% of seeds on Standard, usually with at least one blackout along the way.
7. **Several ways to win.** Nuclear-led, hydro-and-storage-led, and mixed thermal-and-renewable plans can each finish. No single plant type appears in every winning run.
8. **Close calls.** In a successful run, the tightest hour of most winters should come within about 10% of available capacity.

If a target fails, change the numbers, not the rules.

## 15. Modes and options

- **Cosy:** slower growth, milder events, a larger starting cushion. For learning.
- **Standard:** as described.
- **Stormy:** faster growth, harsher and earlier events.
- **Clean Air Charter (toggle, off by default):** a charge on emissions that starts small and rises each year, with the fair price adjusting to match. It pushes every run towards low-carbon plants, so it is kept as a separate challenge with its own score table.
- **Seed:** shown on the end screen and enterable at the start, so a run can be replayed or shared.

## 16. Interface

- **Map** in the centre: nodes, lines with load colour and flow direction, weather, construction progress, repair crews.
- **Top bar:** date and season, clock, speed controls, cash, approval, retail price.
- **Supply and demand strip** along the bottom: the last 48 hours and a forecast of the next 24, stacked by source, with demand as a line over the top and any gap marked. This is the main instrument for understanding the system and should always be visible.
- **Outlook panel:** forecast peak for each of the next four seasons against dependable capacity, with the margin as a percentage; the 3-day weather forecast; scheduled maintenance; projects under construction.
- **Node panel:** on selecting a node, what is there, what can be built, and for towns, current demand, supply routes and mood.
- **Event notices:** short, in the advisor's voice, stating what is happening, how long it should last, and what can be done.
- **First year as tutorial:** the advisor introduces one idea at a time in play: the strip, building a plant, the price, the outlook, the first forecast warning. It can be skipped.
- **"Dependable capacity"** in the outlook counts wind and solar at a small fraction of their size and imports at half, which teaches the central lesson without a lecture.

## 17. Saving

- The game saves automatically at the start of each season and on demand, to browser storage, with several named slots.
- A save can be exported to a file and imported again.
- **Subtle:** a save holds the complete simulation state, including the position of every random stream, so that loading and continuing gives exactly the result that not saving would have. Reloading must not re-roll the future.
- Saves carry a version number so that later changes can detect old saves.

## 18. Priorities

If scope has to be cut, cut from the bottom.

**Core: the game does not work without these**

- Node map, lines with capacity, cost-ordered dispatch that respects line limits
- Hourly demand with daily and seasonal shape, and growth
- Weather driving wind, solar and demand; the 3-day forecast
- Coal, gas, wind, solar, battery; ramping and minimum output
- Money, retail price, approval, both ways to lose
- Still, cold spell; storm with line damage; plant trip; gas shortage
- Supply and demand strip; outlook panel; itemised approval and cash
- Save, load, export, import; score and end screen

**Depth: what makes it worth replaying**

- Hydro with reservoir, pumped storage, nuclear, release prices
- Interconnector with correlated prices
- Maintenance scheduling, ageing, refurbishment, mothballing
- Repair crews and hardening
- Fuel contracts and coal stockpile
- Interruptible contracts, conservation appeal, shedding priority
- The remaining events; connection requests; electrification
- Tutorial; Cosy and Stormy modes; seed entry

**Stretch**

- Clean Air Charter mode
- Overtime
- Randomly generated maps
- Sound and music
- Separate prices for homes and industry

## 19. Out of scope

- Physically accurate electrical flow, voltage or frequency
- Multiplayer, accounts, online leaderboards
- Touch-first or phone layouts
- Real place names, real companies, real prices
