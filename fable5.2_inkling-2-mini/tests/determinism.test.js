// Determinism, save/load, weather independence, forecast convergence,
// dispatch capacity + shortfall cause.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';
import { INTERCONNECTOR_CAPACITY, COLD_SNAP_IMPORT_FRAC, IMPORT_PRICE_COLD_MULTIPLIER, TICKS_PER_YEAR, TICKS_PER_SEASON, GAS_CRISIS_MULTIPLIER, GAS_SHORTAGE_CAP_FRAC } from '../src/sim/constants.js';
import { yearOfTick } from '../src/sim/weather.js';
import { demandFactor, electrificationLevelFor } from '../src/sim/demand.js';

// Helper: play N ticks with scripted actions
function play(seed, action, ticks, opts = {}) {
  const g = new Game({ seed, mode: opts.mode || 'standard' });
  for (let i = 0; i < ticks; i++) {
    g.act(action);
    g.tickOne();
  }
  return g;
}

test('same seed + same actions -> identical run (even with render calls between ticks)', () => {
  const a = play(7, 'sensibleMixed', 400);
  // Same run, but the "renderer" calls strip()/outlook() every tick,
  // as the real UI does
  const b = new Game({ seed: 7, mode: 'standard' });
  for (let i = 0; i < 400; i++) {
    b.act('sensibleMixed');
    b.tickOne();
    b.strip(); b.outlook();
  }
  assert.equal(a.cash, b.cash);
  assert.equal(a.score, b.score);
  assert.equal(a.approval, b.approval);
  assert.equal(a.plants.length, b.plants.length);
  assert.equal(a.eventsLog.length, b.eventsLog.length);
});

test('save/load mid-run reproduces the same final state', () => {
  const g = new Game({ seed: 11, mode: 'standard' });
  for (let i = 0; i < 150; i++) { g.act('sensibleMixed'); g.tickOne(); }
  const saved = JSON.parse(JSON.stringify(g.save()));
  const g2 = Game.load(saved);
  for (let i = 0; i < 100; i++) { g.act('sensibleMixed'); g.tickOne(); }
  for (let i = 0; i < 100; i++) { g2.act('sensibleMixed'); g2.tickOne(); }
  assert.equal(g.cash, g2.cash);
  assert.equal(g.score, g2.score);
  assert.equal(g.approval, g2.approval);
  assert.equal(g.plants.length, g2.plants.length);
  assert.equal(g.lines.length, g2.lines.length);
  assert.deepEqual(g.eventsLog, g2.eventsLog);
});

test('weather is identical regardless of player actions', () => {
  const a = play(5, 'gasOnly', 300);
  const b = play(5, 'buildEverything', 300);
  const c = play(5, 'doNothing', 300);
  for (let t = 0; t < 300; t += 13) {
    assert.deepEqual(a._weatherAt(t), b._weatherAt(t));
    assert.deepEqual(a._weatherAt(t), c._weatherAt(t));
  }
});

test('forecast converges on the true weather as lead shrinks', () => {
  const g = play(3, 'sensibleMixed', 200);
  const t = Math.min(g.tick + 30, 250);
  const actual = g._weatherAt(t);
  // Lead 0 -> exact
  assert.deepEqual(g.forecastAt(g.tick), g._weatherAt(g.tick));
  // Forecast approaches the truth as lead shrinks
  const far = g.forecastAt(t);                       // lead ~30
  const near = new Game({ seed: 3, mode: 'standard' });
  for (let i = 0; i < t - 1; i++) near.tickOne();    // now at t-1, lead ~1
  const nearFc = near.forecastAt(t);                 // lead 1
  const errFar = Math.abs(far.temp - actual.temp);
  const errNear = Math.abs(nearFc.temp - near._weatherAt(t).temp);
  assert.ok(errNear < errFar + 2, `near forecast error ${errNear} should be <= far ${errFar} + margin`);
  // Forecast is deterministic: same call twice gives same answer
  const again = g.forecastAt(t);
  assert.deepEqual(again, far);
});

test('dispatch never exceeds line capacity, and names the cause on shortfall', () => {
  // Force a constrained run: gas-only policy (1 gas plant, few lines)
  const g = new Game({ seed: 1, mode: 'standard' });
  let blackoutCause = null;
  for (let i = 0; i < 400; i++) {
    g.act('gasOnly');
    g.tickOne();
    for (const line of g.lines) {
      const cap = g._lineCap(line);
      const flow = Math.abs(g.lineFlow(line.id));
      assert.ok(flow <= cap + 0.5, `line ${line.id} flow ${flow} exceeds cap ${cap}`);
    }
    if (g._currentLost > 1 && !blackoutCause) {
      blackoutCause = g._shortfallCause();
      assert.ok(typeof blackoutCause === 'string' && blackoutCause.length > 0);
    }
  }
  assert.ok(blackoutCause, 'expected at least one blackout in the gas-only policy');
});

test('simultaneous same-seed runs with different policies diverge (not trivially identical)', () => {
  const a = play(9, 'gasOnly', 200);
  const b = play(9, 'sensibleMixed', 200);
  assert.notEqual(a.cash, b.cash);
});

test('cold snap makes imports dearer and scarcer (design subtle)', () => {
  const g = new Game({ seed: 5, mode: 'standard' });
  const cold = g.events.find(ev => ['coldSnap', 'stillCold', 'iceStorm'].includes(ev.type));
  assert.ok(cold, 'expected a cold-snap-type event in the schedule');
  const t = cold.tick + Math.floor(cold.dur / 2);
  const active = g._activeEvents(t);
  const effects = g._eventEffects(active);
  assert.equal(effects.coldSnapActive, true, 'cold event should set coldSnapActive');
  // availability shrinks
  assert.equal(g._importCap(effects), Math.round(INTERCONNECTOR_CAPACITY * COLD_SNAP_IMPORT_FRAC));
  // price multiplies
  const bands = g._suppliesForState(new Map(), g._weatherAt(t), effects, t);
  const imp = bands.find(s => s.key === '__interconnector__');
  assert.ok(imp, 'interconnector should be a supply');
  assert.equal(imp.cap, Math.round(INTERCONNECTOR_CAPACITY * COLD_SNAP_IMPORT_FRAC));
  assert.ok(Math.abs(imp.cost - IMPORT_PRICE_COLD_MULTIPLIER * g.importPrice) < 1e-9,
    `import cost ${imp.cost} should be ${IMPORT_PRICE_COLD_MULTIPLIER}x base ${g.importPrice}`);
  // ordinary days: full availability, base price
  const quiet = g._eventEffects([]);
  assert.equal(g._importCap(quiet), INTERCONNECTOR_CAPACITY);
  const quietBands = g._suppliesForState(new Map(), g._weatherAt(t), quiet, t);
  const quietImp = quietBands.find(s => s.key === '__interconnector__');
  assert.equal(quietImp.cap, INTERCONNECTOR_CAPACITY);
  assert.equal(quietImp.cost, g.importPrice);
});

test('gas shortage triples gas price and caps gas output (design core event)', () => {
  const g = new Game({ seed: 5, mode: 'standard' });
  const short = g.events.find(ev => ev.type === 'gasShortage');
  assert.ok(short, 'expected a gas shortage event in the schedule');
  const t = short.tick + Math.floor(short.dur / 2);
  const active = g._activeEvents(t);
  const effects = g._eventEffects(active);
  assert.equal(effects.gasShortageActive, true, 'gas shortage event should set gasShortageActive');
  const gas = g.plants.find(p => p.type === 'gas');
  assert.ok(gas, 'expected the blackstart gas plant');
  const weather = g._weatherAt(t);
  // supply is capped
  const cap = g._capacityForPlant(gas, weather, effects, t);
  assert.ok(cap < gas.size, `gas cap ${cap} should be below full size ${gas.size} during a shortage`);
  assert.ok(Math.abs(cap - gas.size * GAS_SHORTAGE_CAP_FRAC) < 1e-6,
    `gas cap ${cap} should be ${gas.size * GAS_SHORTAGE_CAP_FRAC}`);
  // price triples
  const bands = g._suppliesForState(new Map([[gas.id, cap]]), weather, effects, t);
  const imp = bands.find(s => s.key === '__interconnector__');
  assert.ok(imp, 'interconnector should be a supply');
  const gasBand = bands.find(s => s.key === gas.id);
  assert.ok(gasBand, 'gas plant should be a supply');
  assert.ok(Math.abs(gasBand.cost - g.gasPrice * GAS_CRISIS_MULTIPLIER) < 1e-9,
    `gas cost ${gasBand.cost} should be ${GAS_CRISIS_MULTIPLIER}x base ${g.gasPrice}`);
  // ordinary days: full capacity, base price
  const quiet = g._eventEffects([]);
  const quietCap = g._capacityForPlant(gas, weather, quiet, t);
  assert.equal(quietCap, gas.size);
  const quietBand = g._suppliesForState(new Map([[gas.id, quietCap]]), weather, quiet, t).find(s => s.key === gas.id);
  assert.equal(quietBand.cost, g.gasPrice);
});

test('winter evening peak grows faster than average over the charter (design subtle)', () => {
  const g = new Game({ seed: 2, mode: 'standard' });
  const consumers = g._consumers();
  const totalAt = (tick) => consumers.reduce((s, c) =>
    s + demandFactor(tick, c, g._weatherAt(tick), g.retailPrice, g.fairPrice, 1, electrificationLevelFor(yearOfTick(tick)), false, g.seed), 0);
  const ratio = (year) => {
    // winter season start of the given year (ticks: 3 seasons in)
    const winterStart = (year - 1) * TICKS_PER_YEAR + 3 * TICKS_PER_SEASON;
    const dayAvg = [];
    for (let h = 0; h < 24; h++) dayAvg.push(totalAt(winterStart + h));
    const avg = dayAvg.reduce((a, b) => a + b, 0) / dayAvg.length;
    // hour 19 = 19 ticks into the day (24 ticks/day)
    return totalAt(winterStart + 19) / avg;
  };
  const early = ratio(2);
  const late = ratio(13);
  assert.ok(early > 1.1, `winter evening peak should exceed day average (early ratio ${early.toFixed(2)})`);
  assert.ok(late > early, `peak should grow faster than average: early ${early.toFixed(2)} vs late ${late.toFixed(2)}`);
});
