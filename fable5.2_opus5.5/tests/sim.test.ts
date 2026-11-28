import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/sim';
import type { Action } from '../src/sim/sim';
import { Runner, replay } from '../src/sim/runner';
import { serialize, deserialize } from '../src/sim/save';
import { World } from '../src/sim/world';
import { dispatch, hydroReleasePrice, releasePrice } from '../src/sim/dispatch';
import { demandOf, heatDerate } from '../src/sim/model';
import { PLANTS, TICKS_PER_SEASON, TICKS_PER_YEAR } from '../src/sim/params';
import { SAVE_VERSION } from '../src/sim/state';
import type { GameState } from '../src/sim/state';

// A fixed schedule of player actions used by several tests.
const SCRIPT: [number, Action][] = [
  [5, { kind: 'build', type: 'gas', node: 'sunnyflats' }],
  [30, { kind: 'setPrice', price: 64 }],
  [200, { kind: 'build', type: 'wind', node: 'windyridge' }],
  [300, { kind: 'build', type: 'battery', node: 'fernhollow' }],
  [400, { kind: 'gasFix', on: true }],
  [700, { kind: 'newLine', a: 'fernhollow', b: 'gullcove', mw: 150 }],
  [900, { kind: 'setPrice', price: 68 }],
  [1300, { kind: 'build', type: 'solar', node: 'sunnyflats' }],
  [1500, { kind: 'setSave', unit: 3, pref: 0.5 }],
  [1800, { kind: 'build', type: 'coal', node: 'gullcove' }],
  [2400, { kind: 'interruptible', node: 'kilnworks', on: true }],
  [2600, { kind: 'conservation' }],
];

function scheduled(t: number): Action[] {
  return SCRIPT.filter(([at]) => at === t).map(([, a]) => a);
}

function runHeadless(seed: number, ticks: number): Game {
  const g = Game.create(seed, 'standard');
  while (g.state.tick < ticks && !g.state.ended) {
    for (const a of scheduled(g.state.tick)) g.act(a);
    g.step();
  }
  return g;
}

/** Run through the real-time Runner with a given speed and frame-time pattern. Actions are taken
 * the moment the clock shows their tick (as a player clicking at that moment would). */
function runRealtime(seed: number, ticks: number, speed: 1 | 2 | 4, frameMs: () => number): Runner {
  const r = new Runner(Game.create(seed, 'standard'));
  r.autoPause = false;
  r.setSpeed(speed);
  const doActions = () => { for (const a of scheduled(r.game.state.tick)) r.act(a); };
  doActions();
  r.onTick = () => doActions();
  while (r.game.state.tick < ticks && !r.game.state.ended) r.advance(frameMs());
  return r;
}

function snapshot(s: GameState) {
  // whole state, as JSON (includes every unit, line, ledger, score, notice)
  return JSON.stringify(s);
}

describe('determinism', () => {
  it('same seed and actions give the same run at any speed and frame rate', () => {
    const T = 3000;
    const a = runHeadless(42, T);
    let k = 0;
    const jitter = () => [16, 33, 7, 120, 250, 1, 60][k++ % 7];
    const b = runRealtime(42, T, 1, () => 16.7);
    const c = runRealtime(42, T, 4, jitter);
    const d = runRealtime(42, T, 2, () => 1000); // a long stall is clamped, not a bigger tick
    for (const r of [b, c, d]) {
      // runners may overshoot T by a frame; bring them to the same tick
      expect(r.game.state.tick).toBeGreaterThanOrEqual(T);
    }
    const align = (g: Game, t: number) => { while (g.state.tick < t && !g.state.ended) g.step(); };
    const maxT = Math.max(b.game.state.tick, c.game.state.tick, d.game.state.tick);
    align(a, maxT);
    for (const r of [b, c, d]) align(r.game, maxT);
    const ref = snapshot(a.state);
    expect(snapshot(b.game.state)).toBe(ref);
    expect(snapshot(c.game.state)).toBe(ref);
    expect(snapshot(d.game.state)).toBe(ref);
  });

  it('the action log replays to the identical state', () => {
    const r = runRealtime(7, 2000, 4, () => 40);
    const g = replay(7, 'standard', r.log, r.game.state.tick);
    expect(snapshot(g.state)).toBe(snapshot(r.game.state));
  });

  it('different seeds give different weather', () => {
    const w1 = new World(1, 'standard'), w2 = new World(2, 'standard');
    expect(w1.temp.slice(0, 200)).not.toEqual(w2.temp.slice(0, 200));
  });
});

describe('saving', () => {
  it('save partway, load, continue == uninterrupted run', () => {
    const full = runHeadless(99, 4000);
    const part = runHeadless(99, 1777);
    const text = serialize(part, 'mid');
    const loaded = deserialize(text);
    while (loaded.state.tick < 4000 && !loaded.state.ended) {
      for (const a of scheduled(loaded.state.tick)) loaded.act(a);
      loaded.step();
    }
    expect(snapshot(loaded.state)).toBe(snapshot(full.state));
  });

  it('saves carry a version and reject other versions', () => {
    const g = Game.create(5, 'standard');
    const data = JSON.parse(serialize(g));
    expect(data.version).toBe(SAVE_VERSION);
    data.version = SAVE_VERSION - 1;
    expect(() => deserialize(JSON.stringify(data))).toThrow(/version/);
  });

  it('loading does not re-roll the future (weather and events identical after load)', () => {
    const g = runHeadless(11, 1000);
    const loaded = deserialize(serialize(g));
    loaded.world.ensure(3000);
    g.world.ensure(3000);
    expect(loaded.world.temp.slice(0, 3000)).toEqual(g.world.temp.slice(0, 3000));
    expect(loaded.world.events.map((e) => [e.kind, e.start])).toEqual(g.world.events.map((e) => [e.kind, e.start]));
  });
});

describe('weather', () => {
  it('is the same for a seed whatever the player does', () => {
    const passive = Game.create(123, 'standard');
    passive.run(3 * TICKS_PER_YEAR);
    const active = runHeadless(123, 3 * TICKS_PER_YEAR);
    const fresh = new World(123, 'standard');
    fresh.ensure(3 * TICKS_PER_YEAR);
    const n = 3 * TICKS_PER_YEAR;
    for (const w of [active.world, fresh]) {
      expect(w.temp.slice(0, n)).toEqual(passive.world.temp.slice(0, n));
      expect(w.wind.slice(0, n)).toEqual(passive.world.wind.slice(0, n));
      expect(w.cloud.slice(0, n)).toEqual(passive.world.cloud.slice(0, n));
      expect(w.river.slice(0, n)).toEqual(passive.world.river.slice(0, n));
      expect(w.gasDaily.slice(0, n / 24)).toEqual(passive.world.gasDaily.slice(0, n / 24));
      const ev = (x: World) => x.events.filter((e) => e.start < n).map((e) => `${e.kind}@${e.start}-${e.end}`);
      expect(ev(w)).toEqual(ev(passive.world));
    }
  });

  it('forecasts converge on the weather that actually occurs', () => {
    const w = new World(77, 'standard');
    w.ensure(5000);
    const leads = [72, 48, 24, 12, 6, 1];
    const err: Record<number, number> = {};
    for (const lead of leads) {
      let sum = 0, n = 0;
      for (let h = 500; h < 4500; h += 7) {
        const f = w.forecast('temp', h, h - lead);
        sum += Math.abs(f.mid - w.temp[h]);
        n++;
      }
      err[lead] = sum / n;
    }
    for (let i = 1; i < leads.length; i++) expect(err[leads[i]]).toBeLessThan(err[leads[i - 1]]);
    expect(err[1]).toBeLessThan(0.3);
    // at lead 0 the forecast is the truth
    for (let h = 100; h < 1000; h += 13) {
      expect(w.forecast('temp', h, h).mid).toBe(w.temp[h]);
      expect(w.forecast('wind', h, h).mid).toBe(w.wind[h]);
      expect(w.forecast('cloud', h, h).mid).toBe(w.cloud[h]);
    }
    // forecast for one target hour, issued at successive times, approaches the truth
    const h = 3000;
    const seq = [72, 60, 48, 36, 24, 12, 0].map((lead) => Math.abs(w.forecast('wind', h, h - lead).mid - w.wind[h]));
    expect(seq[seq.length - 1]).toBe(0);
    // the uncertainty band narrows with lead time
    const band = (lead: number) => { const f = w.forecast('temp', h, h - lead); return f.hi - f.lo; };
    expect(band(72)).toBeGreaterThan(band(24));
    expect(band(24)).toBeGreaterThan(band(3));
  });

  it('a forecast is the truth plus error, not an independent random draw', () => {
    const w = new World(5, 'standard');
    w.ensure(3000);
    // correlation between 24-hour-ahead forecast and truth is high
    const xs: number[] = [], ys: number[] = [];
    for (let h = 200; h < 2800; h += 5) { xs.push(w.forecast('temp', h, h - 24).mid); ys.push(w.temp[h]); }
    const mean = (a: number[]) => a.reduce((p, c) => p + c, 0) / a.length;
    const mx = mean(xs), my = mean(ys);
    let num = 0, dx = 0, dy = 0;
    xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); dx += (x - mx) ** 2; dy += (ys[i] - my) ** 2; });
    expect(num / Math.sqrt(dx * dy)).toBeGreaterThan(0.9);
  });
});

describe('dispatch', () => {
  it('never exceeds a line capacity, through a busy multi-year run', () => {
    const g = Game.create(2024, 'standard');
    let checked = 0;
    while (g.state.tick < 4 * TICKS_PER_YEAR && !g.state.ended) {
      for (const a of scheduled(g.state.tick)) g.act(a);
      g.step();
      const t = g.state.tick - 1;
      const der = heatDerate(g.world, t);
      for (const l of g.state.lines) {
        expect(Math.abs(l.flow)).toBeLessThanOrEqual(l.mw * der + 1e-6);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10000);
  });

  it('energy balance holds: generation + imports = served + charging + exports + spill', () => {
    const g = runHeadless(31, 1500);
    for (let i = 0; i < 200; i++) {
      const t = g.state.tick;
      const r = dispatch(g.state, g.world, t);
      let gen = 0, charge = 0;
      for (const v of Object.values(r.unitOut)) { if (v > 0) gen += v; else charge -= v; }
      expect(gen + r.imports).toBeCloseTo(r.totalServed + charge + r.exports + r.spill, 4);
      g.step();
    }
  });

  it('a town behind a full line goes short with the cause named, while power is spare elsewhere', () => {
    const g = Game.create(1, 'standard');
    g.run(10);
    const s = g.state;
    // Squeeze Fernhollow's only line and find an evening hour.
    const line = s.lines.find((l) => (l.a === 'fernhollow' || l.b === 'fernhollow'))!;
    line.mw = 10;
    while (s.tick % 24 !== 18) g.step();
    const r = dispatch(s, g.world, s.tick);
    expect(r.demand.fernhollow - r.served.fernhollow).toBeGreaterThan(5);
    expect(r.cause.fernhollow).toMatch(/line Crossways to Fernhollow is full/);
    expect(Math.abs(r.lineFlow[line.id])).toBeLessThanOrEqual(10 + 1e-9);
    // spare capacity existed elsewhere (other towns fully served)
    expect(r.served.millbrook).toBeCloseTo(r.demand.millbrook, 6);
  });

  it('names "line down" when the only route is out', () => {
    const g = Game.create(1, 'standard');
    g.run(20);
    const s = g.state;
    const line = s.lines.find((l) => l.a === 'fernhollow' || l.b === 'fernhollow')!;
    line.damaged = true;
    const r = dispatch(s, g.world, s.tick);
    expect(r.served.fernhollow).toBe(0);
    expect(r.cause.fernhollow).toMatch(/line Crossways to Fernhollow is down/);
  });

  it('names "not enough generation" and shares the shortfall in proportion', () => {
    const g = Game.create(1, 'standard');
    g.run(20);
    const s = g.state;
    // Knock out coal and gas
    for (const u of s.units) if (u.type === 'coal' || u.type === 'gas') u.tripUntil = s.tick + 100;
    while (s.tick % 24 !== 18) g.step();
    const r = dispatch(s, g.world, s.tick);
    const short = ['millbrook', 'ashford', 'fernhollow', 'kilnworks'].filter((id) => r.demand[id] - r.served[id] > 0.5);
    expect(short.length).toBeGreaterThan(1);
    for (const id of short) expect(r.cause[id]).toMatch(/not enough generation/);
    // proportional sharing within one tranche (10%)
    const fr = short.map((id) => r.served[id] / r.demand[id]);
    expect(Math.max(...fr) - Math.min(...fr)).toBeLessThan(0.11);
  });

  it('a shedding priority overrides proportional sharing', () => {
    const g = Game.create(1, 'standard');
    g.run(20);
    const s = g.state;
    for (const u of s.units) if (u.type === 'coal' || u.type === 'gas') u.tripUntil = s.tick + 100;
    while (s.tick % 24 !== 18) g.step();
    g.act({ kind: 'shedOrder', order: ['ashford', 'fernhollow', 'kilnworks', 'millbrook'] });
    const r = dispatch(s, g.world, s.tick);
    expect(r.served.ashford).toBeLessThan(r.demand.ashford * 0.5);
    expect(r.served.millbrook).toBeCloseTo(r.demand.millbrook, 6);
  });

  it('cheap plant behind a full line is displaced by a dearer plant nearer the load', () => {
    const g = Game.create(1, 'standard');
    g.run(30);
    const s = g.state;
    while (s.tick % 24 !== 18) g.step();
    for (const u of s.units) { u.tripUntil = -1; u.maintUntil = -1; }
    const base = dispatch(s, g.world, s.tick);
    // choke Millbrook's link to Crossways (coal is at Millbrook)
    for (const l of s.lines) if (l.id === 'L2' || l.id === 'L6' || l.id === 'L7') l.mw = 20;
    const r = dispatch(s, g.world, s.tick);
    const gasId = s.units.find((u) => u.type === 'gas')!.id;
    expect(r.unitOut[gasId]).toBeGreaterThan(base.unitOut[gasId]);
  });

  it('respects ramp limits and minimum output for coal', () => {
    const g = Game.create(8, 'standard');
    const coal = g.state.units.find((u) => u.type === 'coal')!;
    let prev = coal.output;
    for (let i = 0; i < 2000; i++) {
      const t = g.state.tick;
      g.step();
      const up = coal.status === 'online' && t >= coal.tripUntil && t >= coal.maintUntil && g.state.coalStock > 200;
      if (up && prev > 0) {
        expect(coal.output).toBeGreaterThanOrEqual(coal.mw * 0.4 - 1e-6);
        expect(Math.abs(coal.output - prev)).toBeLessThanOrEqual(coal.mw * PLANTS.coal.rampFrac + coal.mw * 0.4 + 1e-6);
        if (prev >= coal.mw * 0.4) expect(coal.output - prev).toBeLessThanOrEqual(coal.mw * 0.1 + 1e-6);
      }
      prev = coal.output;
    }
  });
});

describe('stored energy, interconnector, money and approval', () => {
  it('reservoir release price rises as the level falls; nearly free when full', () => {
    const g = Game.create(1, 'standard');
    const dam = g.state.units.find((u) => u.type === 'hydro')!;
    dam.stored = dam.energy * 0.99;
    const full = hydroReleasePrice(dam);
    dam.stored = dam.energy * 0.5;
    const half = hydroReleasePrice(dam);
    dam.stored = dam.energy * 0.1;
    const low = hydroReleasePrice(dam);
    expect(full).toBeLessThan(2);
    expect(half).toBeGreaterThan(full);
    expect(low).toBeGreaterThan(half);
    // the save/use slider shifts it
    dam.savePref = 1;
    expect(releasePrice(dam)).toBeGreaterThan(low);
  });

  it('the neighbour shares our weather: still cold spells raise import prices and cut availability', () => {
    const w = new World(3, 'standard');
    w.ensure(16 * TICKS_PER_YEAR);
    const spell = w.events.find((e) => e.kind === 'coldspell' && e.end - e.start >= 48)!;
    expect(spell).toBeTruthy();
    const mid = Math.floor((spell.start + spell.end) / 2);
    const inSpell = w.neighbour(mid);
    // compare with an ordinary hour a week earlier at the same time of day
    const ord = w.neighbour(mid - 24 * 12);
    expect(inSpell.price).toBeGreaterThan(ord.price * 1.8);
    expect(inSpell.avail).toBeLessThan(ord.avail);
  });

  it('cash and approval breakdowns are itemised and add up to the change over a season', () => {
    const g = Game.create(4, 'standard');
    g.run(TICKS_PER_SEASON); // to season boundary
    const cash0 = g.state.cash, appr0 = g.state.approval;
    g.act({ kind: 'setPrice', price: 70 });
    g.run(TICKS_PER_SEASON);
    const L = g.state.lastLedger;
    const sumC = Object.values(L.cash).reduce((a, b) => a + b, 0);
    const sumA = Object.values(L.approval).reduce((a, b) => a + b, 0);
    expect(sumC).toBeCloseTo(g.state.cash - cash0, 6);
    expect(sumA).toBeCloseTo(g.state.approval - appr0, 6);
    expect(L.approval['Price above fair']).toBeLessThan(0);
    expect(L.approval['Sudden price rise']).toBeLessThan(0);
    expect(L.cash['Electricity sales']).toBeGreaterThan(0);
  });

  it('peak demand grows faster than average demand once electrification starts', () => {
    // Evaluate the demand model directly over whole years (no supply side needed).
    const g = Game.create(9, 'standard');
    const s = g.state;
    g.world.ensure(15 * TICKS_PER_YEAR);
    const ratio = (y: number) => {
      let peak = 0, sum = 0;
      const t0 = (y - 1) * TICKS_PER_YEAR;
      for (let t = t0; t < t0 + TICKS_PER_YEAR; t++) {
        let d = 0;
        for (const c of s.consumers) {
          if (!c.active) continue;
          d += demandOf(s, g.world, { ...c, scale: Math.pow(1.06, y - 1), growth: 0.06 }, t, { noNoise: true });
        }
        peak = Math.max(peak, d); sum += d;
      }
      return peak / (sum / TICKS_PER_YEAR);
    };
    const early = (ratio(3) + ratio(4) + ratio(5) + ratio(6)) / 4;
    const late = (ratio(11) + ratio(12) + ratio(13) + ratio(14)) / 4;
    expect(late).toBeGreaterThan(early);
  });

  it('low approval at the end of two seasons gets you fired', () => {
    const g = Game.create(4, 'standard');
    g.run(10);
    for (let i = 0; i < TICKS_PER_SEASON * 2 + 10 && !g.state.ended; i++) {
      g.state.approval = Math.min(g.state.approval, 8);
      g.step();
    }
    expect(g.state.ended?.reason).toBe('fired');
  });

  it('staying over the credit limit for a season is bankruptcy', () => {
    const g = Game.create(4, 'standard');
    g.state.cash = -g.state.creditLimit - 20;
    g.run(TICKS_PER_SEASON + 5);
    expect(g.state.ended?.reason).toBe('bankrupt');
  });
});
