// Hourly dispatch: a min-cost transport problem on the line network.
//
// Sources feed a super-source S at their marginal cost; consumers drain to a super-sink T at a large
// negative cost (the value of lost load). Must-run output (coal/nuclear minimums) enters at a huge
// negative cost so it is always placed somewhere; if nowhere else, it goes to a "spill" sink (wasted).
// Shortfall is shared in proportion by splitting each consumer's demand into equal tranches, each
// slightly less valuable than the last, so every town's first tranche is served before any town's
// second. A shedding priority adds a larger offset per rank, so it overrides the sharing.
import { FlowGraph } from './flow';
import { P, PLANTS, TICKS_PER_DAY } from './params';
import { NODES, nodeDef } from './map';
import type { GameState, Unit } from './state';
import type { World } from './world';
import {
  demandOf, gasPriceNow, gasSupplyCap, heatDerate, solarAt, unitUp, windAt, windCurve,
} from './model';

export interface DispatchResult {
  unitOut: Record<number, number>; // MW (+gen / discharge, -charge)
  unitSpill: Record<number, number>;
  lineFlow: Record<string, number>; // signed a->b
  demand: Record<string, number>;
  served: Record<string, number>;
  cause: Record<string, string>;
  imports: number;
  exports: number;
  importPrice: number;
  exportPrice: number;
  gasPrice: number;
  gasMWh: number;
  coalMWh: number;
  nuclearMWh: number;
  spill: number;
  interrupted: number; // MW of interruptible load switched off
  emergencyUsed: number;
  available: number; // total MW that could have been produced/imported this hour
  totalDemand: number;
  totalServed: number;
}

export const STORAGE_DEFAULTS = {
  battery: { release: 46, charge: 32, reserve: 0.2, eff: 0.85 },
  pumped: { release: 50, charge: 30, reserve: 0.15, eff: 0.75 },
};

export function storageEff(u: Unit): number {
  return u.type === 'battery' ? STORAGE_DEFAULTS.battery.eff : STORAGE_DEFAULTS.pumped.eff;
}

/** Release price of a hydro reservoir by level: nearly free when nearly full, expensive when low. */
export function hydroReleasePrice(u: Unit): number {
  const level = u.energy > 0 ? u.stored / u.energy : 0;
  const base = level > 0.96 ? 0.5 : 2 + 150 * Math.pow(1 - level, 1.6);
  return base * (1 + 0.7 * u.savePref);
}

export function releasePrice(u: Unit): number {
  if (u.type === 'hydro') return hydroReleasePrice(u);
  const d = u.type === 'battery' ? STORAGE_DEFAULTS.battery : STORAGE_DEFAULTS.pumped;
  return d.release * (1 + 0.5 * u.savePref);
}

export function chargePrice(u: Unit): number {
  const d = u.type === 'battery' ? STORAGE_DEFAULTS.battery : STORAGE_DEFAULTS.pumped;
  return d.charge * (1 + 0.35 * u.savePref);
}

export function reserveFrac(u: Unit): number {
  const base = u.type === 'hydro' ? 0.12 : u.type === 'battery' ? STORAGE_DEFAULTS.battery.reserve : STORAGE_DEFAULTS.pumped.reserve;
  return Math.min(0.6, Math.max(0, base * (1 + u.savePref)));
}

export function lineUsable(state: GameState, l: GameState['lines'][number], t: number): boolean {
  return !l.damaged && t >= l.offUntil;
}

export function activeNodeIds(state: GameState): string[] {
  const inactive = new Set(state.consumers.filter((c) => !c.active).map((c) => c.id));
  return NODES.filter((n) => !inactive.has(n.id)).map((n) => n.id);
}

export function interconnectorAvail(state: GameState, world: World, t: number) {
  const nb = world.neighbour(t);
  return { cap: P.interconnectorMW * nb.avail, price: nb.price, exportPrice: nb.exportPrice };
}

interface UnitArcs {
  u: Unit;
  arcs: number[]; // supply arcs (forward)
  forced: number; // must-run MW
  charge: number; // charge arc or -1
}

export function dispatch(state: GameState, world: World, t: number): DispatchResult {
  const first = runDispatch(state, world, t, 1);
  if (first.totalServed < first.totalDemand - 1e-6) return runDispatch(state, world, t, 10);
  return first;
}

function runDispatch(state: GameState, world: World, t: number, K: number): DispatchResult {
  const ids = activeNodeIds(state);
  const idx = new Map<string, number>();
  ids.forEach((id, i) => idx.set(id, i + 2));
  const g = new FlowGraph(ids.length + 2);
  const S = 0, T = 1;
  const M = P.mustRunCost;
  const derate = heatDerate(world, t);
  const gasPrice = gasPriceNow(state, world, t);
  const gasCap = gasSupplyCap(world, t);

  // Coal fuel available this hour, shared between coal units.
  const coalUnits = state.units.filter((u) => u.type === 'coal' && unitUp(state, world, u, t));
  const coalFuelEach = coalUnits.length ? state.coalStock / coalUnits.length : 0;

  const unitArcs: UnitArcs[] = [];
  const spillArcs: { arc: number; node: string }[] = [];
  const forcedAtNode = new Map<string, number>();
  let available = 0;
  const emergencyArcs: number[] = [];

  for (const u of state.units) {
    const n = idx.get(u.node);
    if (n === undefined) continue;
    const spec = PLANTS[u.type];
    const ua: UnitArcs = { u, arcs: [], forced: 0, charge: -1 };
    const up = unitUp(state, world, u, t);
    if (!up) {
      // storage that is down can neither charge nor discharge
      unitArcs.push(ua);
      continue;
    }
    switch (u.type) {
      case 'coal':
      case 'nuclear': {
        const cap = u.mw * derate;
        const fuelCap = u.type === 'coal' ? Math.min(cap, coalFuelEach) : cap;
        if (fuelCap < u.mw * spec.minFrac * 0.999) {
          // not enough fuel to run at minimum: offline
          break;
        }
        const ramp = u.mw * spec.rampFrac;
        const prev = Math.max(0, u.output);
        const minOut = Math.min(fuelCap, Math.max(u.mw * spec.minFrac, prev - ramp));
        const maxOut = Math.max(minOut, Math.min(fuelCap, Math.max(prev, u.mw * spec.minFrac) + ramp));
        ua.forced = minOut;
        ua.arcs.push(g.addArc(S, n, minOut, -M));
        ua.arcs.push(g.addArc(S, n, maxOut - minOut, spec.runCost));
        forcedAtNode.set(u.node, (forcedAtNode.get(u.node) ?? 0) + minOut);
        available += maxOut;
        break;
      }
      case 'gas': {
        const cap = u.mw * derate * gasCap;
        ua.arcs.push(g.addArc(S, n, cap, gasPrice));
        available += cap;
        break;
      }
      case 'wind': {
        const cap = u.mw * windCurve(windAt(world, u.node, t));
        ua.arcs.push(g.addArc(S, n, cap, 0));
        available += cap;
        break;
      }
      case 'solar': {
        const cap = u.mw * solarAt(world, u.node, t);
        ua.arcs.push(g.addArc(S, n, cap, 0));
        available += cap;
        break;
      }
      case 'hydro':
      case 'battery':
      case 'pumped': {
        const reserve = u.energy * reserveFrac(u);
        const normal = Math.max(0, Math.min(u.mw, u.stored - reserve));
        const emerg = Math.max(0, Math.min(u.mw - normal, u.stored - normal));
        ua.arcs.push(g.addArc(S, n, normal, releasePrice(u)));
        const ea = g.addArc(S, n, emerg, P.emergencyCost);
        ua.arcs.push(ea);
        emergencyArcs.push(ea);
        available += normal + emerg;
        if (u.type !== 'hydro') {
          const room = Math.max(0, (u.energy - u.stored) / storageEff(u));
          ua.charge = g.addArc(n, T, Math.min(u.mw, room), -chargePrice(u));
        }
        break;
      }
    }
    unitArcs.push(ua);
  }

  // Spill sinks for must-run output
  for (const [node, mw] of forcedAtNode) {
    if (mw > 0) spillArcs.push({ arc: g.addArc(idx.get(node)!, T, mw, P.spillCost), node });
  }

  // Interconnector
  const ic = interconnectorAvail(state, world, t);
  const bIdx = idx.get('border')!;
  const importArc = g.addArc(S, bIdx, ic.cap, ic.price);
  const exportArc = g.addArc(bIdx, T, P.interconnectorMW, -ic.exportPrice);
  available += ic.cap;

  // Lines
  const lineArcs: { id: string; f: number; r: number }[] = [];
  for (const l of state.lines) {
    const a = idx.get(l.a), b = idx.get(l.b);
    if (a === undefined || b === undefined) continue;
    if (!lineUsable(state, l, t)) continue;
    const cap = l.mw * derate;
    const [f, r] = g.addEdge(a, b, cap, 0.001 * l.km);
    lineArcs.push({ id: l.id, f, r });
  }

  // Demand
  const demand: Record<string, number> = {};
  const demandArcs: Record<string, number[]> = {};
  const rank = new Map<string, number>();
  if (state.shedOrder) state.shedOrder.forEach((id, i) => rank.set(id, i));
  let totalDemand = 0;
  for (const c of state.consumers) {
    if (!c.active) continue;
    const d = demandOf(state, world, c, t);
    demand[c.id] = d;
    totalDemand += d;
    const n = idx.get(c.id)!;
    const arcs: number[] = [];
    const interruptible = c.interruptible && nodeDef(c.id).kind === 'factory';
    const prio = rank.has(c.id) ? rank.get(c.id)! * 400 : 0;
    for (let k = 0; k < K; k++) {
      const value = interruptible ? P.interruptibleValue - k * 0.5 : P.voll - k * 20 + prio;
      arcs.push(g.addArc(n, T, d / K, -value));
    }
    demandArcs[c.id] = arcs;
  }

  g.solve(S, T);

  // --- read results
  const unitOut: Record<number, number> = {};
  const unitSpill: Record<number, number> = {};
  let gasMWh = 0, coalMWh = 0, nuclearMWh = 0, emergencyUsed = 0;
  for (const ua of unitArcs) {
    let out = 0;
    for (const a of ua.arcs) out += g.flow[a];
    if (ua.charge >= 0) out -= g.flow[ua.charge];
    unitOut[ua.u.id] = out;
    if (ua.u.type === 'gas') gasMWh += out;
    if (ua.u.type === 'coal') coalMWh += out;
    if (ua.u.type === 'nuclear') nuclearMWh += out;
  }
  for (const a of emergencyArcs) emergencyUsed += g.flow[a];
  let spill = 0;
  for (const s of spillArcs) {
    const f = g.flow[s.arc];
    if (f <= 1e-9) continue;
    spill += f;
    const forcedHere = unitArcs.filter((ua) => ua.u.node === s.node && ua.forced > 0);
    const tot = forcedHere.reduce((x, ua) => x + ua.forced, 0);
    for (const ua of forcedHere) unitSpill[ua.u.id] = (f * ua.forced) / tot;
  }
  const lineFlow: Record<string, number> = {};
  for (const la of lineArcs) lineFlow[la.id] = g.flow[la.f] - g.flow[la.r];
  const served: Record<string, number> = {};
  let totalServed = 0, interrupted = 0;
  for (const c of state.consumers) {
    if (!c.active) continue;
    let s = 0;
    for (const a of demandArcs[c.id]) s += g.flow[a];
    served[c.id] = s;
    totalServed += s;
    if (c.interruptible && nodeDef(c.id).kind === 'factory') interrupted += demand[c.id] - s;
  }

  // --- explain shortfalls
  const cause: Record<string, string> = {};
  const short = state.consumers.filter((c) => c.active && demand[c.id] - served[c.id] > 0.5 && !(c.interruptible && nodeDef(c.id).kind === 'factory'));
  if (short.length) {
    const toT = (e: number) => g.to[e] === T;
    const reach = g.reachable(S, toT);
    for (const c of short) cause[c.id] = explain(state, t, ids, idx, reach, lineArcs, g, c.id);
  }

  return {
    unitOut, unitSpill, lineFlow, demand, served, cause,
    imports: g.flow[importArc], exports: g.flow[exportArc], importPrice: ic.price, exportPrice: ic.exportPrice,
    gasPrice, gasMWh, coalMWh, nuclearMWh, spill, interrupted, emergencyUsed, available, totalDemand, totalServed,
  };
}

function lineName(state: GameState, id: string): string {
  const l = state.lines.find((x) => x.id === id)!;
  return `${nodeDef(l.a).name} to ${nodeDef(l.b).name}`;
}

function explain(
  state: GameState, t: number, ids: string[], idx: Map<string, number>, reach: Uint8Array,
  lineArcs: { id: string; f: number; r: number }[], g: FlowGraph, target: string,
): string {
  // Region U: nodes not reachable with spare power, connected to the target through usable lines.
  const adj = new Map<string, string[]>();
  for (const l of state.lines) {
    if (!lineArcs.some((la) => la.id === l.id)) continue;
    if (!idx.has(l.a) || !idx.has(l.b)) continue;
    (adj.get(l.a) ?? adj.set(l.a, []).get(l.a)!).push(l.b);
    (adj.get(l.b) ?? adj.set(l.b, []).get(l.b)!).push(l.a);
  }
  const reached = (id: string) => reach[idx.get(id)!] === 1;
  // Downed lines touching the target's island (all nodes connected by usable lines)
  const island = new Set<string>([target]);
  const st = [target];
  while (st.length) {
    const u = st.pop()!;
    for (const v of adj.get(u) ?? []) if (!island.has(v)) { island.add(v); st.push(v); }
  }
  const anySpare = ids.some((id) => reached(id));
  const downTouching = state.lines.filter((l) => !lineUsable(state, l, t) && (island.has(l.a) !== island.has(l.b)) && idx.has(l.a) && idx.has(l.b));
  const islandHasSpare = [...island].some((id) => reached(id));
  if (downTouching.length && !islandHasSpare && anySpare && island.size < ids.length) {
    return `line ${lineName(state, downTouching[0].id)} is down`;
  }
  // Saturated lines on the boundary between spare power and the shortfall region
  const U = new Set<string>();
  const st2 = [target];
  U.add(target);
  while (st2.length) {
    const u = st2.pop()!;
    for (const v of adj.get(u) ?? []) if (!U.has(v) && !reached(v)) { U.add(v); st2.push(v); }
  }
  let best: { id: string; load: number } | null = null;
  for (const la of lineArcs) {
    const l = state.lines.find((x) => x.id === la.id)!;
    const aIn = U.has(l.a), bIn = U.has(l.b);
    if (aIn === bIn) continue;
    const outside = aIn ? l.b : l.a;
    if (!reached(outside)) continue;
    const load = Math.abs(g.flow[la.f] - g.flow[la.r]) / l.mw;
    if (!best || load > best.load) best = { id: la.id, load };
  }
  if (best && anySpare) return `line ${lineName(state, best.id)} is full`;
  if (downTouching.length && island.size < ids.length && !anySpare) return 'not enough generation (and a line is down)';
  return 'not enough generation';
}

export const DAY = TICKS_PER_DAY;
