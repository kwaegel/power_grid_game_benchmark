// Determinism, save/load, weather independence, forecast convergence,
// dispatch capacity + shortfall cause.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/sim/game.js';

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
