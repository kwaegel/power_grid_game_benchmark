// Scripted players for balance testing (design section 14). Each acts through the same Action API as the UI.
import type { Game } from '../sim/sim';
import { PLANTS, PlantType, TICKS_PER_DAY, TICKS_PER_SEASON, TICKS_PER_YEAR } from '../sim/params';
import { NODES, nodeDef, distKm } from '../sim/map';
import { forecastPeak, dependableAt } from '../sim/outlook';
import { plotsUsed, creditUsed, buildTicks, plantCost } from '../sim/sim';
import { seasonNo, yearOf, unitAgeYears } from '../sim/model';

export interface Player {
  name: string;
  tick(g: Game): void;
}

// ------------------------------------------------------------------ helpers

const SITE_PREF: Record<PlantType, string[]> = {
  wind: ['windyridge', 'gullcove', 'sunnyflats', 'upperfell', 'fernhollow'],
  solar: ['sunnyflats', 'gullcove', 'windyridge', 'upperfell', 'fernhollow', 'otterfalls'],
  coal: ['sunnyflats', 'gullcove', 'windyridge', 'otterfalls', 'upperfell', 'fernhollow', 'millbrook', 'ashford'],
  gas: ['fernhollow', 'sunnyflats', 'gullcove', 'otterfalls', 'windyridge', 'upperfell', 'millbrook', 'ashford'],
  nuclear: ['gullcove', 'otterfalls', 'upperfell'],
  hydro: ['otterfalls', 'upperfell'],
  battery: ['fernhollow', 'sunnyflats', 'gullcove', 'windyridge', 'otterfalls', 'upperfell', 'millbrook', 'ashford'],
  pumped: ['upperfell'],
};

export function findSite(g: Game, type: PlantType): string | null {
  const s = g.state;
  for (const id of SITE_PREF[type]) {
    const def = nodeDef(id);
    const c = s.consumers.find((x) => x.id === id);
    if (c && !c.active) continue;
    if (!PLANTS[type].allowed(def.traits, def.kind === 'town')) continue;
    if (plotsUsed(s, id) >= def.plots) continue;
    return id;
  }
  // joiner towns' own plots
  for (const n of NODES) {
    if (n.kind !== 'town' || !n.future) continue;
    const c = s.consumers.find((x) => x.id === n.id);
    if (!c?.active) continue;
    if (!PLANTS[type].allowed(n.traits, true)) continue;
    if (plotsUsed(s, n.id) >= n.plots) continue;
    return n.id;
  }
  return null;
}

/** Cash plus credit, minus construction costs already committed. */
export function headroom(g: Game): number {
  const committed = g.state.units.filter((u) => u.status === 'building').reduce((a, u) => a + u.costLeft, 0);
  return g.state.cash + g.state.creditLimit - committed;
}

/** Build a plant and make sure the site's lines can carry its output. */
export function build(g: Game, type: PlantType, reserve = 0, costFrac = 1): boolean {
  const node = findSite(g, type);
  if (!node) return false;
  if (headroom(g) - plantCost(type, g.state.tick) * costFrac < reserve) return false;
  const r = g.act({ kind: 'build', type, node });
  if (r.ok) ensureExport(g, node);
  return r.ok;
}

/** Upgrade lines out of a node until they can carry its installed generation. */
export function ensureExport(g: Game, node: string) {
  const s = g.state;
  const installed = s.units.filter((u) => u.node === node && u.status !== 'retired').reduce((a, u) => a + u.mw, 0);
  const local = s.consumers.find((c) => c.id === node && c.active)?.demand ?? 0;
  for (let i = 0; i < 4; i++) {
    const lines = s.lines.filter((l) => l.a === node || l.b === node);
    const cap = lines.reduce((a, l) => a + l.mw, 0);
    if (cap >= installed - local * 0.5) return;
    const smallest = [...lines].sort((a, b) => a.mw - b.mw)[0];
    if (!smallest || !g.act({ kind: 'upgradeLine', line: smallest.id }).ok) return;
  }
}

/** Seasons from now until a plant of this type ordered now would be ready. */
function readyIn(g: Game, type: PlantType): number {
  return Math.ceil(buildTicks(g.state, type) / TICKS_PER_SEASON) + 1;
}

/** Shortfall (MW) against a margin, looking at the winter/summer peaks up to `horizon` seasons ahead. */
export function shortfall(g: Game, margin: number, fromSeasons: number, horizon: number): number {
  const s = g.state;
  const cur = seasonNo(s.tick);
  let worst = 0;
  for (let k = fromSeasons; k <= horizon; k++) {
    const sn = cur + k;
    const peak = forecastPeak(s, g.world, sn);
    const dep = dependableAt(s, sn * TICKS_PER_SEASON + 72);
    worst = Math.max(worst, peak * (1 + margin) - dep);
  }
  return worst;
}

/** Track recent max line loading to find congestion. */
const lineMax = new WeakMap<Game, Record<string, number>>();
function trackLines(g: Game) {
  let m = lineMax.get(g);
  if (!m) lineMax.set(g, (m = {}));
  for (const l of g.state.lines) m[l.id] = Math.max(m[l.id] ?? 0, Math.abs(l.flow) / l.mw);
}
function upgradeCongested(g: Game, limit = 0.97, reserve = 2) {
  const m = lineMax.get(g);
  if (!m) return;
  for (const [id, v] of Object.entries(m)) {
    if (v >= limit && headroom(g) > reserve) g.act({ kind: 'upgradeLine', line: id });
    m[id] = 0;
  }
}

/** Move the price toward a target without tripping the "sudden rise" penalty. */
export function steerPrice(g: Game, target: number) {
  const s = g.state;
  const ref = Math.min(...s.priceRef.map((x) => x.price));
  const maxUp = ref * 1.11;
  const next = Math.min(target, maxUp);
  if (Math.abs(next - s.price) >= 0.5) g.act({ kind: 'setPrice', price: next });
}

function secondRoutes(g: Game, reserve: number) {
  const s = g.state;
  for (const c of s.consumers) {
    if (!c.active) continue;
    const lines = s.lines.filter((l) => l.a === c.id || l.b === c.id);
    if (lines.length >= 2) continue;
    if (headroom(g) < reserve) return;
    const def = nodeDef(c.id);
    const linked = new Set(lines.flatMap((l) => [l.a, l.b]));
    const cands = NODES.filter((n) => n.id !== c.id && !linked.has(n.id) && n.kind !== 'interconnector' && (s.consumers.find((x) => x.id === n.id)?.active ?? true))
      .map((n) => ({ n, d: distKm(n, def) }))
      .filter((x) => x.d <= 45)
      .sort((a, b) => a.d - b.d);
    if (cands.length) g.act({ kind: 'newLine', a: c.id, b: cands[0].n.id, mw: Math.max(100, Math.round((def.basePeak ?? 50) * 2.2 / 10) * 10) });
  }
}

const isDay = (g: Game) => g.state.tick % TICKS_PER_DAY === 0;
const isSeason = (g: Game) => g.state.tick % TICKS_PER_SEASON === 0;

// ------------------------------------------------------------------ players

export const nothing: Player = { name: 'nothing', tick() {} };

export const gasOnly: Player = {
  name: 'gasOnly',
  tick(g) {
    if (!isDay(g)) return;
    steerPrice(g, g.state.fair * 1.02);
    if (shortfall(g, 0.1, readyIn(g, 'gas'), readyIn(g, 'gas') + 1) > 0) build(g, 'gas');
    trackLines(g);
    if (isSeason(g)) upgradeCongested(g);
  },
};

export const renewables: Player = {
  name: 'renewables',
  tick(g) {
    trackLines(g);
    if (!isDay(g)) return;
    const s = g.state;
    steerPrice(g, s.fair * 1.03);
    if (isSeason(g)) upgradeCongested(g);
    // Size on energy and nameplate: wind+solar nameplate >= 1.4x forecast peak, batteries >= 25% of peak
    const peak = forecastPeak(s, g.world, seasonNo(s.tick) + 4);
    const live = s.units.filter((u) => u.status !== 'retired');
    const ren = live.filter((u) => u.type === 'wind' || u.type === 'solar').reduce((a, u) => a + u.mw, 0);
    const bat = live.filter((u) => u.type === 'battery').reduce((a, u) => a + u.mw, 0);
    if (s.tick % TICKS_PER_SEASON !== 0 || headroom(g) < 6) return;
    if (ren < peak * 1.4) {
      const nWind = live.filter((u) => u.type === 'wind').length, nSol = live.filter((u) => u.type === 'solar').length;
      build(g, nWind <= nSol ? 'wind' : 'solar') || build(g, nWind <= nSol ? 'solar' : 'wind');
    } else if (bat < peak * 0.25) build(g, 'battery');
  },
};

export const buildEverything: Player = {
  name: 'buildEverything',
  tick(g) {
    if (!isDay(g)) return;
    steerPrice(g, g.state.fair);
    for (const t of ['nuclear', 'coal', 'hydro', 'pumped', 'wind', 'solar', 'gas', 'battery'] as PlantType[]) {
      const node = findSite(g, t);
      if (node) g.act({ kind: 'build', type: t, node });
    }
  },
};

interface PlanOpts {
  name: string;
  /** Lead technology: saved up for and ordered when the deposit plus a year of payments are covered. */
  anchor?: PlantType;
  anchorFrom?: number; // earliest year
  anchorMax?: number; // most anchor units to order over the run
  firm: PlantType[]; // what to build for firm capacity, in order of preference
  energy: PlantType[]; // what to add for cheap energy when comfortable
  margin: number;
  neverRaise?: boolean;
  refurbishCoal?: boolean;
  /** Spread firm capacity across the firm types: build whichever has the least installed MW. */
  diversify?: boolean;
}

/** A planner that keeps a margin over forecast peak, diversifies, hedges fuel and adds second routes. */
export function planner(o: PlanOpts): Player {
  return {
    name: o.name,
    tick(g) {
      trackLines(g);
      const s = g.state;
      const t = s.tick;
      if (!isDay(g)) return;
      const y = yearOf(t);
      // --- price: follow fair, lean up when short of cash
      if (o.neverRaise) {
        if (s.price !== 60) g.act({ kind: 'setPrice', price: 60 });
      } else {
        let prem = 0.03;
        const debt = creditUsed(s);
        if (debt > 0.3 * s.creditLimit) prem = 0.09;
        else if (debt > 0) prem = 0.06;
        else if (s.cash > 20) prem = 0;
        if (o.anchor && !s.units.some((u) => u.type === o.anchor)) prem = Math.max(prem, 0.07);
        if (s.approval < 50) prem = Math.min(prem, 0.02);
        if (s.approval < 35) prem = Math.min(prem, -0.02);
        steerPrice(g, s.fair * (1 + prem));
      }
      // --- hedges & tools (once a season)
      if (isSeason(g)) {
        if (!s.gasFixNext) g.act({ kind: 'gasFix', on: true });
        if (s.coalStockDays < 20) g.act({ kind: 'coalStock', days: 20 });
        if (y >= 3 && !s.consumers.find((c) => c.id === 'kilnworks')!.interruptible) g.act({ kind: 'interruptible', node: 'kilnworks', on: true });
        if (y >= 7 && s.crews < 2) g.act({ kind: 'crews', n: 2 });
        if (y >= 4 && !s.vegetation && s.cash > 0) g.act({ kind: 'vegetation', on: true });
        for (const r of s.requests) if (r.decision === 'pending') g.act({ kind: 'connection', eventId: r.eventId, accept: true });
        upgradeCongested(g, 0.97, 3);
        if (y >= 2) secondRoutes(g, 4);
        // flood walls where a lot of plant sits on a river
        for (const n of NODES) {
          if (!n.traits.includes('river') || s.floodWalls.includes(n.id)) continue;
          const mw = s.units.filter((u) => u.node === n.id && u.status !== 'retired').reduce((a, u) => a + u.mw, 0);
          if (mw >= 150 && headroom(g) > 4) g.act({ kind: 'floodWall', node: n.id });
        }
        // winterise big thermal plant
        for (const u of s.units) if (!u.winterised && PLANTS[u.type].thermal && u.status === 'online' && headroom(g) > 6) g.act({ kind: 'winterise', unit: u.id });
        // ageing: refurbish or retire old plant
        for (const u of s.units) {
          if (u.status !== 'online') continue;
          const over = unitAgeYears(u) - u.life;
          if (over > -1 && seasonNo(t) % 4 === 0 && u.refurbs === 0 && o.refurbishCoal !== false && headroom(g) > 8) g.act({ kind: 'refurbish', unit: u.id });
        }
      }
      // --- conservation appeal when a cold spell is announced
      const cold = g.world.events.find((e) => e.kind === 'coldspell' && e.warn <= t && e.end > t);
      if (cold && t >= s.conservationCooldownUntil && t >= cold.start) g.act({ kind: 'conservation' });
      // --- capacity planning (every 3 days)
      if (t % (TICKS_PER_DAY * 3) !== 0) return;
      if (o.anchor && y >= (o.anchorFrom ?? 1)) {
        const h = readyIn(g, o.anchor);
        const short = shortfall(g, o.margin, h, h + 4);
        const have = s.units.some((u) => u.type === o.anchor && u.status !== 'retired');
        const building = s.units.some((u) => u.type === o.anchor && u.status === 'building');
        const ordered = s.stats.builtTypes[o.anchor] ?? 0;
        if (!building && ordered < (o.anchorMax ?? 99) && (short > -PLANTS[o.anchor].mw * 0.3 || !have) && build(g, o.anchor, 0, 0.8)) return;
      }
      let firmOrder = o.firm;
      if (o.diversify) {
        // Look as far ahead as the slowest firm option, then add the type we have least of.
        const far = Math.max(...o.firm.map((tp) => readyIn(g, tp)));
        if (shortfall(g, o.margin, far, far + 2) > 0) {
          const mwOf = (tp: PlantType) => s.units.filter((u) => u.type === tp && u.status !== 'retired').reduce((a, u) => a + u.mw, 0);
          const ordered = [...o.firm].sort((a, b) => mwOf(a) - mwOf(b));
          for (const type of ordered) if (findSite(g, type) && build(g, type, 1)) return;
        }
      }
      for (const type of firmOrder) {
        const horizon = readyIn(g, type);
        const short = shortfall(g, o.margin, horizon, horizon + 2);
        if (short <= 0) continue;
        if (build(g, type, 1)) return;
      }
      // energy additions when comfortable: limit to keep debt modest
      if (s.cash > 4 && o.energy.length) {
        const live = s.units.filter((u) => u.status !== 'retired');
        const peak = forecastPeak(s, g.world, seasonNo(t) + 4);
        const nameplate = live.filter((u) => o.energy.includes(u.type)).reduce((a, u) => a + u.mw, 0);
        if (nameplate < peak * 0.6) {
          const counts = o.energy.map((tp) => live.filter((u) => u.type === tp).length);
          const pick = o.energy[counts.indexOf(Math.min(...counts))];
          build(g, pick, 3);
        }
      }
    },
  };
}

export const sensible = planner({ name: 'sensible', firm: ['gas', 'coal'], energy: ['wind', 'solar'], margin: 0.04, diversify: true });
export const neverRaise = planner({ name: 'neverRaise', firm: ['gas', 'coal', 'battery'], energy: ['wind', 'solar'], margin: 0.08, neverRaise: true });
export const nuclearLed = planner({ name: 'nuclearLed', anchor: 'nuclear', anchorFrom: 2, firm: ['gas', 'battery'], energy: ['solar', 'wind'], margin: 0.08 });
export const hydroLed = planner({ name: 'hydroLed', anchor: 'hydro', anchorFrom: 1, anchorMax: 2, firm: ['pumped', 'hydro', 'coal', 'battery'], energy: ['wind', 'solar'], margin: 0.08 });
export const thermalRenewable = planner({ name: 'thermalRenewable', firm: ['coal', 'gas'], energy: ['wind', 'solar', 'battery'], margin: 0.08 });

export const ALL: Player[] = [nothing, gasOnly, renewables, buildEverything, neverRaise, sensible, nuclearLed, hydroLed, thermalRenewable];
export const TPY = TICKS_PER_YEAR;
