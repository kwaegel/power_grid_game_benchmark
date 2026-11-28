// The game simulation: state transitions for one hour, season and year rollovers, and player actions.
import {
  CHARTER_YEARS, MODES, Mode, P, infl, PLANTS, PlantType, SEASON_NAMES, TICKS_PER_DAY, TICKS_PER_SEASON, TICKS_PER_YEAR,
} from './params';
import { LINES, NODES, START_PLANTS, distKm, nodeDef } from './map';
import { SALT, hrand, strHash } from './rng';
import { World } from './world';
import type { WorldEvent } from './world';
import { SAVE_VERSION } from './state';
import type { Consumer, GameState, HistPoint, Line, Notice, Unit } from './state';
import { dispatch, storageEff } from './dispatch';
import type { DispatchResult } from './dispatch';
import {
  consumerScale, dayOfSeason, gasPriceNow, hourOf, seasonIdx, seasonNo, tripProb, unitAgeYears, yearOf,
} from './model';

export type Action =
  | { kind: 'setPrice'; price: number }
  | { kind: 'build'; type: PlantType; node: string }
  | { kind: 'retire'; unit: number }
  | { kind: 'mothball'; unit: number }
  | { kind: 'reactivate'; unit: number }
  | { kind: 'refurbish'; unit: number }
  | { kind: 'winterise'; unit: number }
  | { kind: 'setMaint'; unit: number; season: number }
  | { kind: 'setSave'; unit: number; pref: number }
  | { kind: 'newLine'; a: string; b: string; mw: number }
  | { kind: 'upgradeLine'; line: string }
  | { kind: 'buryLine'; line: string }
  | { kind: 'repairOrder'; queue: string[] }
  | { kind: 'crews'; n: number }
  | { kind: 'vegetation'; on: boolean }
  | { kind: 'floodWall'; node: string }
  | { kind: 'gasFix'; on: boolean }
  | { kind: 'coalStock'; days: number }
  | { kind: 'interruptible'; node: string; on: boolean }
  | { kind: 'conservation' }
  | { kind: 'shedOrder'; order: string[] | null }
  | { kind: 'connection'; eventId: number; accept: boolean }
  | { kind: 'continueOvertime' }
  | { kind: 'tutorial'; step?: number; skip?: boolean };

export interface ActionResult {
  ok: boolean;
  msg: string;
}

const PRICE_MIN = 20;
const PRICE_MAX = 250;

export function newGameState(seed: number, mode: Mode): GameState {
  const m = MODES[mode];
  const s: GameState = {
    version: SAVE_VERSION,
    seed: seed >>> 0,
    mode,
    tick: 0,
    cash: m.cash,
    price: P.startPrice,
    fair: P.startFair,
    gasEma: P.gasBase,
    approval: P.startApproval,
    lowSeasons: 0,
    overLimitTicks: 0,
    creditLimit: P.creditMultiple * P.initialCreditBase,
    lastYearIncome: P.initialCreditBase,
    yearIncome: 0,
    units: [],
    lines: [],
    consumers: [],
    nextUnitId: 1,
    nextLineId: 100,
    crews: 1,
    repairQueue: [],
    crewWork: {},
    vegetation: false,
    floodWalls: [],
    gasFixNext: false,
    gasFixedPrice: null,
    coalStock: 0,
    coalStockDays: P.defaultCoalStockDays,
    conservationUntil: -1,
    conservationCooldownUntil: -1,
    shedOrder: null,
    requests: [],
    priceRef: [{ t: 0, price: P.startPrice }],
    riseCharged: 0,
    score: 0,
    seasonScore: [],
    yearScore: [],
    ledger: { cash: {}, approval: {} },
    lastLedger: { cash: {}, approval: {} },
    history: [],
    notices: [],
    seenEvents: [],
    eventFlags: {},
    ended: null,
    overtime: false,
    stats: {
      delivered: 0, unserved: 0, seasonDelivered: 0, seasonUnserved: 0, mix: {}, blackouts: [], current: null, worst: null,
      firstBlackoutTick: -1, winterTight: {}, peakDemand: 0, yearDemandPeak: {}, yearUnserved: {}, gasSpend: 0, builtTypes: {},
    },
    tutorial: { step: 0, done: false, skipped: false },
  };
  for (const n of NODES) {
    if (n.kind === 'town' || n.kind === 'factory') {
      s.consumers.push({
        id: n.id, active: !n.future, scale: 1, growth: 0, grievance: 0, interruptible: false, demand: 0, served: 0,
        darkHours: 0, litHours: 999, cause: '', joinedTick: n.future ? -1 : 0,
      });
    }
  }
  for (const l of LINES) {
    s.lines.push(mkLine(l.id, l.a, l.b, l.mw, -1));
  }
  for (const sp of START_PLANTS) {
    const u = mkUnit(s, sp.type, sp.node, 'online');
    u.ageTicks = sp.age * TICKS_PER_YEAR;
    if (sp.mw) u.mw = sp.mw;
    if (sp.energy) u.energy = sp.energy;
    if (sp.name) u.name = sp.name;
    if (u.type === 'hydro') u.stored = u.energy * 0.7;
    s.units.push(u);
  }
  s.coalStock = coalTarget(s);
  return s;
}

function mkLine(id: string, a: string, b: string, mw: number, builtAt: number): Line {
  return {
    id, a, b, mw, km: distKm(nodeDef(a), nodeDef(b)), buried: false, damaged: false, damageCause: '', repairLeft: 0,
    offUntil: -1, offCause: '', flow: 0, builtAt,
  };
}

function mkUnit(s: GameState, type: PlantType, node: string, status: Unit['status']): Unit {
  const spec = PLANTS[type];
  const id = s.nextUnitId++;
  const sameType = s.units.filter((u) => u.type === type).length;
  return {
    id, type, node, name: `${nodeDef(node).name} ${spec.name}${sameType ? ' ' + (sameType + 1) : ''}`,
    mw: spec.mw, energy: spec.energy, status, buildLeft: 0, buildTotal: 0, costLeft: 0, ageTicks: 0, life: spec.life,
    output: 0, stored: 0, tripUntil: -1, maintSeason: spec.needsMaintenance ? (id % 2 === 0 ? 0 : 2) : -1, maintUntil: -1,
    maintRiskYear: -1, maintDoneYear: 0, winterised: false, savePref: 0, statusUntil: -1, refurbs: 0, spilled: 0,
  };
}

export function coalTarget(s: GameState): number {
  const coalMW = s.units.filter((u) => u.type === 'coal' && (u.status === 'online' || u.status === 'refurbishing')).reduce((a, u) => a + u.mw, 0);
  return s.coalStockDays * TICKS_PER_DAY * coalMW * 0.75;
}

export function creditUsed(s: GameState): number {
  return Math.max(0, -s.cash);
}

export function plotsUsed(s: GameState, node: string): number {
  return s.units.filter((u) => u.node === node && u.status !== 'retired').length;
}

export function lineCost(km: number, mw: number, t = 0): number {
  return infl(t) * (P.lineBaseCost + P.linePerKmPer100 * km * (mw / 100));
}
export function upgradeCost(l: Line, t = 0): number {
  return infl(t) * (P.lineUpgradeBase + P.lineUpgradePerKm * l.km);
}
export function buryCost(l: Line, t = 0): number {
  return infl(t) * P.buryPerKm * l.km * Math.max(1, l.mw / 150);
}
export function refurbishCost(u: Unit, t = 0): number {
  return infl(t) * PLANTS[u.type].cost * P.refurbishCostFrac * (u.mw / PLANTS[u.type].mw);
}
export function plantCost(type: PlantType, t = 0): number {
  return PLANTS[type].cost * infl(t);
}
export function buildTicks(s: GameState, type: PlantType): number {
  const base = PLANTS[type].buildSeasons * TICKS_PER_SEASON;
  const slow = s.approval < P.permitSlowBelow ? 1 + (P.permitSlowBelow - s.approval) / P.permitSlowBelow : 1;
  return Math.round(base * slow);
}

export class Game {
  state: GameState;
  world: World;
  last: DispatchResult | null = null;
  /** Listeners for notices (UI) */
  onNotice: ((n: Notice) => void) | null = null;

  constructor(state: GameState, world?: World) {
    this.state = state;
    this.world = world ?? new World(state.seed, state.mode);
    this.world.ensure(state.tick + TICKS_PER_YEAR * 2);
  }

  static create(seed: number, mode: Mode): Game {
    const g = new Game(newGameState(seed, mode));
    g.startYear(true);
    g.notice('Welcome to the Lumen Valley Power Co-op. Keep the lights on, keep the books balanced, keep folk happy.', 'info');
    return g;
  }

  // ---------------------------------------------------------------- helpers
  notice(text: string, kind: Notice['kind'] = 'info', major = false, eventId?: number) {
    const n: Notice = { tick: this.state.tick, text, kind, major, eventId };
    this.state.notices.push(n);
    if (this.state.notices.length > 80) this.state.notices.splice(0, this.state.notices.length - 80);
    this.onNotice?.(n);
  }

  cashItem(key: string, amount: number) {
    this.state.cash += amount;
    this.state.ledger.cash[key] = (this.state.ledger.cash[key] ?? 0) + amount;
  }

  approvalItem(key: string, amount: number) {
    const s = this.state;
    const before = s.approval;
    s.approval = Math.max(0, Math.min(100, s.approval + amount));
    s.ledger.approval[key] = (s.ledger.approval[key] ?? 0) + (s.approval - before);
  }

  consumer(id: string): Consumer {
    return this.state.consumers.find((c) => c.id === id)!;
  }

  get year(): number {
    return yearOf(this.state.tick);
  }

  // ---------------------------------------------------------------- tick
  step(): void {
    const s = this.state;
    if (s.ended && !s.overtime) return;
    const t = s.tick;
    this.world.ensure(t + TICKS_PER_YEAR * 2);

    if (t % TICKS_PER_SEASON === 0) this.startSeason();
    this.processEvents(t);
    this.processUnitsBefore(t);
    this.processLines(t);

    const r = dispatch(s, this.world, t);
    this.last = r;
    this.applyDispatch(r, t);
    this.money(r, t);
    this.approvalTick(r, t);
    this.coalDeliveries(t);
    this.record(r, t);

    s.tick++;
    if (s.tick % TICKS_PER_SEASON === 0) this.endSeason();
    if (s.tick % TICKS_PER_YEAR === 0 && !s.ended) this.startYear(false);
  }

  run(ticks: number) {
    for (let i = 0; i < ticks; i++) {
      if (this.state.ended && !this.state.overtime) break;
      this.step();
    }
  }

  // ---------------------------------------------------------------- events
  private processEvents(t: number) {
    const s = this.state;
    const w = this.world;
    for (const e of w.events) {
      if (e.warn > t + 1 || e.end < t - 1) continue;
      const key = (stage: string) => `${e.id}:${stage}`;
      if (t >= e.warn && t < e.start && !s.eventFlags[key('warn')]) {
        s.eventFlags[key('warn')] = 1;
        this.warnEvent(e, t);
      }
      if (t === e.start || (t > e.start && t < e.end && !s.eventFlags[key('start')])) {
        if (!s.eventFlags[key('start')]) {
          s.eventFlags[key('start')] = 1;
          s.eventFlags[key('unserved')] = 0;
          this.startEvent(e, t);
        }
      }
      if (t >= e.start && t < e.end) this.duringEvent(e, t);
      if (t === e.end && s.eventFlags[key('start')] && !s.eventFlags[key('end')]) {
        s.eventFlags[key('end')] = 1;
        this.endEvent(e, t);
      }
    }
    // Connection requests: decide-by and connect dates
    for (const r of s.requests) {
      if (r.decision === 'pending' && t >= r.decideBy) {
        r.decision = 'accept';
        this.notice(`I've pencilled ${nodeDef(r.node).name} in for connection. They join in about ${Math.round((r.connectAt - t) / TICKS_PER_SEASON)} seasons.`, 'info');
      }
      if (r.decision === 'accept' && !r.connected && t >= r.connectAt) {
        r.connected = true;
        const c = this.consumer(r.node);
        c.active = true;
        c.joinedTick = t;
        const def = nodeDef(r.node);
        // Joiners arrive at their size for the current year
        c.scale = Math.pow(1 + MODES[s.mode].growth, Math.max(0, yearOf(t) - 5) * 0.5);
        c.growth = MODES[s.mode].growth;
        s.lines.push(mkLine('L' + s.nextLineId++, r.node, def.hookTo!, def.hookMW!, t));
        this.notice(`${def.name} is now connected. A single line feeds it from ${nodeDef(def.hookTo!).name}; a second route would be wise.`, 'good', true);
      }
    }
  }

  private warnEvent(e: WorldEvent, t: number) {
    const hrs = e.start - t;
    const when = hrs >= 48 ? `in about ${Math.round(hrs / 24)} days` : `in about ${hrs} hours`;
    switch (e.kind) {
      case 'coldspell':
        this.notice(`Forecast: a still, cold spell is coming ${when}. Little wind, thick cloud, and high demand for ${Math.round((e.end - e.start) / 24)} days or so. Fill storage, check your gas, line up interruptible customers.`, 'warn', true, e.id);
        break;
      case 'icestorm':
        this.notice(`Forecast: an ice storm ${when}. Overhead lines may come down and unwinterised plants may trip. Make sure crews are ready.`, 'warn', true, e.id);
        break;
      case 'heatwave':
        this.notice(`Forecast: a heat wave ${when}. Afternoon demand will climb, and lines and thermal plants lose about 15% of their capacity.`, 'warn', true, e.id);
        break;
      case 'gale':
        this.notice(`Forecast: a gale ${when}. Wind farms will shut down to protect themselves and lines are at risk. Have other plant ready.`, 'warn', true, e.id);
        break;
      case 'flood':
        this.notice(`Forecast: river flooding ${when}. River sites without flood walls will go offline for a few days.`, 'warn', true, e.id);
        break;
      case 'wildfire':
        this.notice(`Fire crews report a wildfire spreading. Lines in its path will be switched off ${when}.`, 'warn', true, e.id);
        break;
      case 'gasshortage':
        this.notice(`Gas traders are nervous. A gas shortage looks likely ${when}; prices could jump ${(e.mult ?? 2).toFixed(1)}x for ${Math.round((e.end - e.start) / TICKS_PER_SEASON)} season(s).`, 'warn', true, e.id);
        break;
      case 'coalstrike':
        this.notice(`The coal hauliers are threatening a strike ${when}. Your stockpile is ${Math.round(this.coalDaysHeld())} days.`, 'warn', true, e.id);
        break;
      case 'festival':
        this.notice(`${nodeDef(e.target!).name} is planning a summer festival. Expect a big evening on the day.`, 'info', false, e.id);
        break;
      case 'drought':
        this.notice(`Seasonal outlook: drought. River flows will be far below normal from next season. Save water early.`, 'warn', true, e.id);
        break;
      default:
        break;
    }
  }

  private startEvent(e: WorldEvent, t: number) {
    const s = this.state;
    switch (e.kind) {
      case 'coldspell': this.notice('The still, cold spell has arrived. Wind and sun will be scarce for days.', 'bad', true, e.id); break;
      case 'icestorm': this.notice('Ice storm! Lines are icing up.', 'bad', true, e.id); break;
      case 'heatwave': this.notice('Heat wave. Everything is running hot.', 'bad', false, e.id); break;
      case 'gale': this.notice('Gale! Turbines are feathering their blades.', 'bad', false, e.id); break;
      case 'flood': this.notice('The river is in flood.', 'bad', true, e.id); break;
      case 'wildfire': {
        let n = 0;
        for (const l of s.lines) {
          if (l.buried) continue;
          const a = nodeDef(l.a), b = nodeDef(l.b);
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          const r = (e.r ?? 10) * (s.vegetation ? 0.65 : 1);
          if (Math.hypot(mx - (e.x ?? 0), my - (e.y ?? 0)) < r) {
            l.offUntil = Math.max(l.offUntil, e.end);
            l.offCause = 'wildfire';
            n++;
          }
        }
        this.notice(n ? `Wildfire: ${n} line(s) switched off until the fire passes.` : 'A wildfire burned out in open country. No lines affected.', n ? 'bad' : 'info', n > 0, e.id);
        break;
      }
      case 'gasshortage':
        this.notice(`Gas shortage: the market price is now about ${Math.round(this.world.gasPrice(t))} per MWh.${s.gasFixedPrice ? ' Your fixed-price contract protects you.' : ''}`, 'bad', true, e.id);
        break;
      case 'coalstrike': this.notice('Coal deliveries have stopped. Plants are burning the stockpile.', 'bad', true, e.id); break;
      case 'neighbour': this.notice('The neighbouring region is in trouble. The interconnector is cut back for a few days.', 'bad', false, e.id); break;
      case 'festival': this.notice(`Festival day in ${nodeDef(e.target!).name}!`, 'info', false, e.id); break;
      case 'squirrel': {
        const c = this.consumer(e.target!);
        if (!c.active) break;
        const lines = s.lines.filter((l) => (l.a === e.target || l.b === e.target) && !l.damaged);
        if (!lines.length) break;
        const l = lines[Math.floor(hrand(s.seed, SALT.wildfire, e.id) * lines.length)];
        l.offUntil = Math.max(l.offUntil, e.end);
        l.offCause = 'squirrel';
        this.notice(`A squirrel got into the substation. The line ${nodeDef(l.a).name} to ${nodeDef(l.b).name} has tripped for a few hours.`, 'warn', false, e.id);
        break;
      }
      case 'eclipse': this.notice('Eclipse! Solar output drops out for an hour. Isn\'t it lovely?', 'info', false, e.id); break;
      case 'connection': {
        const def = nodeDef(e.target!);
        s.requests.push({ eventId: e.id, node: e.target!, arrive: t, decideBy: t + TICKS_PER_SEASON, connectAt: e.connectAt!, decision: 'pending', connected: false });
        this.notice(`${def.name} (${def.kind}, about ${Math.round((def.basePeak ?? 0) * 1.1)} MW at peak) asks to join the grid in a year. Accept for more income and load, or refuse at an approval cost. Decide within a season.`, 'info', true, e.id);
        break;
      }
      case 'drought': this.notice('The drought has set in. Rivers are low.', 'bad', false, e.id); break;
    }
  }

  private duringEvent(e: WorldEvent, t: number) {
    const s = this.state;
    if (e.kind === 'icestorm' || e.kind === 'gale') {
      for (const l of s.lines) {
        if (l.buried || l.damaged) continue;
        const base = e.kind === 'icestorm' ? 0.006 : 0.0025;
        const p = base * e.severity * (l.km / 20) * (s.vegetation ? 0.5 : 1);
        if (hrand(s.seed, SALT.lineFault, strHash(l.id), t) < p) this.damageLine(l, e.kind === 'icestorm' ? 'ice' : 'gale');
      }
    }
  }

  private endEvent(e: WorldEvent, t: number) {
    const s = this.state;
    const disaster = ['coldspell', 'icestorm', 'heatwave', 'gale', 'flood', 'wildfire'].includes(e.kind);
    if (disaster) {
      const uns = s.eventFlags[`${e.id}:unserved`] ?? 0;
      if (uns < 1) {
        this.approvalItem('Disaster handled', P.disasterHandledBonus);
        this.notice(`We came through the ${eventName(e.kind)} without losing supply. Folk noticed.`, 'good');
      } else {
        this.notice(`The ${eventName(e.kind)} is over. We lost ${uns.toFixed(0)} MWh of supply during it.`, 'info');
      }
    } else if (e.kind === 'gasshortage') this.notice('The gas shortage is easing.', 'info');
    else if (e.kind === 'coalstrike') this.notice('Coal deliveries have resumed.', 'info');
  }

  damageLine(l: Line, cause: string) {
    const s = this.state;
    l.damaged = true;
    l.damageCause = cause;
    l.repairLeft = Math.round(P.repairBaseHours + P.repairPerKm * l.km);
    if (!s.repairQueue.includes(l.id)) s.repairQueue.push(l.id);
    this.notice(`Line ${nodeDef(l.a).name} to ${nodeDef(l.b).name} is down (${cause}). Added to the repair queue.`, 'bad');
  }

  // ---------------------------------------------------------------- units & lines
  private processUnitsBefore(t: number) {
    const s = this.state;
    for (const u of s.units) {
      if (u.status === 'retired') continue;
      if (u.status === 'building') {
        if (u.costLeft > 0) {
          const pay = Math.min(u.costLeft, u.costLeft / Math.max(1, u.buildLeft));
          u.costLeft -= pay;
          this.cashItem('Construction', -pay);
        }
        u.buildLeft--;
        if (u.buildLeft <= 0) {
          u.status = 'online';
          if (u.type === 'hydro') u.stored = u.energy * 0.3;
          if (u.type === 'battery' || u.type === 'pumped') u.stored = u.energy * 0.5;
          this.notice(`${u.name} is finished and online.`, 'good', true);
        }
        continue;
      }
      if ((u.status === 'reactivating' || u.status === 'refurbishing') && t >= u.statusUntil) {
        if (u.status === 'refurbishing') {
          u.life += PLANTS[u.type].life * 0.5;
          u.refurbs++;
        }
        u.status = 'online';
        this.notice(`${u.name} is back online.`, 'good');
      }
      if (u.status === 'online') {
        u.ageTicks++;
        // Maintenance: from the chosen season on, start a 48-hour outage at 06:00 on the first day
        // the rest of the fleet can cover recent peak demand with a 10% margin. If it never fits
        // before the year ends, it counts as skipped (risk rises next year).
        const spec = PLANTS[u.type];
        if (spec.needsMaintenance && u.maintSeason >= 0 && u.maintDoneYear !== yearOf(t) && seasonIdx(t) >= u.maintSeason && (seasonIdx(t) !== 3 || u.maintSeason === 3)
          && hourOf(t) === 6 && t >= u.tripUntil && t >= u.maintUntil && this.canSpare(u, t)) {
          u.maintUntil = t + 48;
          u.maintDoneYear = yearOf(t);
        }
        // Breakdowns
        if (t >= u.tripUntil && t >= u.maintUntil) {
          const p = tripProb(s, this.world, u, t);
          if (hrand(s.seed, SALT.trip, u.id, t) < p) {
            const len = Math.round(6 + 66 * Math.pow(hrand(s.seed, SALT.tripLen, u.id, t), 2) * (u.type === 'coal' || u.type === 'nuclear' ? 1.4 : 1));
            u.tripUntil = t + len;
            u.output = 0;
            this.notice(`${u.name} has tripped and will be off for about ${len} hours.`, 'bad', u.mw >= 150);
          }
        }
      }
    }
  }

  private processLines(t: number) {
    const s = this.state;
    // Small background fault rate on overhead lines
    for (const l of s.lines) {
      if (l.buried || l.damaged) continue;
      const p = 0.000012 * (l.km / 20) * (s.vegetation ? 0.4 : 1) * (seasonIdx(t) === 3 ? 2 : 1);
      if (hrand(s.seed, SALT.lineFault, strHash(l.id), t, 7) < p) this.damageLine(l, 'fault');
    }
    // Crews work the queue in order
    s.repairQueue = s.repairQueue.filter((id) => s.lines.find((l) => l.id === id)?.damaged);
    const working = s.repairQueue.slice(0, s.crews);
    for (const id of working) {
      const l = s.lines.find((x) => x.id === id)!;
      l.repairLeft--;
      this.cashItem('Repairs', -0.002);
      if (l.repairLeft <= 0) {
        l.damaged = false;
        l.damageCause = '';
        this.notice(`Crews have repaired ${nodeDef(l.a).name} to ${nodeDef(l.b).name}.`, 'good');
      }
    }
    s.repairQueue = s.repairQueue.filter((id) => s.lines.find((l) => l.id === id)?.damaged);
  }

  /** Could the system cover the recent peak (last 24 h, +10%) without this unit? */
  canSpare(u: Unit, t: number): boolean {
    const s = this.state;
    const recent = s.history.slice(-24);
    const peak = recent.length ? Math.max(...recent.map((h) => h.demand)) : 0;
    let cap = 0;
    for (const v of s.units) {
      if (v === u || v.status !== 'online' || t < v.tripUntil || t < v.maintUntil) continue;
      const f = v.type === 'wind' || v.type === 'solar' ? 0.15 : v.type === 'hydro' ? Math.min(1, v.stored / (v.mw * 12)) : v.type === 'battery' ? 0.2 : v.type === 'pumped' ? 0.5 : 1;
      cap += v.mw * f;
    }
    cap += this.world.neighbour(t).avail * P.interconnectorMW;
    return cap >= peak * 1.1;
  }

  private applyDispatch(r: DispatchResult, t: number) {
    const s = this.state;
    const w = this.world;
    for (const u of s.units) {
      const out = r.unitOut[u.id] ?? 0;
      u.output = out;
      if (u.type === 'hydro') {
        u.stored -= Math.max(0, out);
        const node = nodeDef(u.node);
        const dams = s.units.filter((x) => x.node === u.node && x.type === 'hydro' && x.status !== 'retired' && x.status !== 'building').length;
        const inflow = ((node.riverInflow ?? 30) * w.river[t]) / Math.max(1, dams) * (u.mw / 100);
        u.stored += inflow;
        if (u.stored > u.energy) {
          u.spilled += u.stored - u.energy;
          u.stored = u.energy;
        }
        u.stored = Math.max(0, u.stored);
      } else if (u.type === 'battery' || u.type === 'pumped') {
        if (out > 0) u.stored -= out;
        else u.stored += -out * storageEff(u);
        u.stored = Math.max(0, Math.min(u.energy, u.stored));
      }
    }
    // coal burn
    s.coalStock = Math.max(0, s.coalStock - r.coalMWh);
    for (const l of s.lines) l.flow = r.lineFlow[l.id] ?? 0;
    for (const c of s.consumers) {
      if (!c.active) continue;
      c.demand = r.demand[c.id] ?? 0;
      c.served = r.served[c.id] ?? 0;
    }
  }

  private money(r: DispatchResult, t: number) {
    const s = this.state;
    const sales = (r.totalServed * s.price) / 1e6;
    const exp = (r.exports * r.exportPrice) / 1e6;
    this.cashItem('Electricity sales', sales);
    if (exp > 0) this.cashItem('Exports', exp);
    s.yearIncome += sales + exp;
    const gasCost = (r.gasMWh * r.gasPrice) / 1e6;
    if (gasCost > 0) this.cashItem('Gas fuel', -gasCost);
    s.stats.gasSpend += gasCost;
    const nucCost = (r.nuclearMWh * PLANTS.nuclear.runCost * infl(t)) / 1e6;
    if (nucCost > 0) this.cashItem('Nuclear fuel', -nucCost);
    const imp = (r.imports * r.importPrice) / 1e6;
    if (imp > 0) this.cashItem('Imports', -imp);
    // upkeep
    let upkeep = 0;
    for (const u of s.units) {
      if (u.status === 'retired' || u.status === 'building') continue;
      const k = u.status === 'mothballed' ? P.mothballUpkeepFrac : 1;
      upkeep += infl(t) * (PLANTS[u.type].upkeep * (u.mw / PLANTS[u.type].mw) * k) / TICKS_PER_YEAR;
    }
    this.cashItem('Upkeep', -upkeep);
    const extraCrews = Math.max(0, s.crews - 1);
    if (extraCrews) this.cashItem('Repair crews', (-extraCrews * P.crewCostPerYear * infl(t)) / TICKS_PER_YEAR);
    if (s.vegetation) this.cashItem('Vegetation budget', -P.vegetationCostPerYear * infl(t) / TICKS_PER_YEAR);
    const retainers = s.consumers.filter((c) => c.active && c.interruptible).length;
    if (retainers) this.cashItem('Interruptible retainers', (-retainers * P.interruptibleRetainer * infl(t)) / TICKS_PER_YEAR);
    // interest
    const debt = creditUsed(s);
    if (debt > 0) {
      const rate = P.interestBase + P.interestSlope * Math.min(2, debt / Math.max(1, s.creditLimit));
      this.cashItem('Interest', (-debt * rate) / TICKS_PER_YEAR);
    }
    // bankruptcy check
    if (debt > s.creditLimit) {
      s.overLimitTicks++;
      if (s.overLimitTicks === 1) this.notice(`We're over our credit limit. If we're still over it in a season, the co-op is bankrupt.`, 'bad', true);
      if (s.overLimitTicks >= TICKS_PER_SEASON) this.end('bankrupt', 'The co-op stayed over its credit limit for a whole season and has been wound up.');
    } else s.overLimitTicks = 0;
  }

  private coalDeliveries(t: number) {
    const s = this.state;
    const strike = this.world.eventsAt(t).some((e) => e.kind === 'coalstrike');
    if (strike) return;
    const target = coalTarget(s);
    if (s.coalStock >= target) return;
    const coalMW = s.units.filter((u) => u.type === 'coal' && u.status === 'online').reduce((a, u) => a + u.mw, 0);
    const amt = Math.min(target - s.coalStock, coalMW * P.coalDeliveryDays);
    s.coalStock += amt;
    this.cashItem('Coal fuel', (-amt * P.coalPrice * infl(t)) / 1e6);
  }

  coalDaysHeld(): number {
    const coalMW = this.state.units.filter((u) => u.type === 'coal' && u.status === 'online').reduce((a, u) => a + u.mw, 0);
    return coalMW ? this.state.coalStock / (coalMW * 0.75 * TICKS_PER_DAY) : 0;
  }

  private approvalTick(r: DispatchResult, t: number) {
    const s = this.state;
    // Price vs fair
    const gap = (s.price - s.fair) / s.fair;
    if (gap > 0.005) this.approvalItem('Price above fair', (-P.priceAbovePerSeason * gap) / TICKS_PER_SEASON);
    else if (gap < -0.005) {
      const gain = Math.min(P.priceBelowCapPerSeason, P.priceBelowPerSeason * -gap) / TICKS_PER_SEASON;
      this.approvalItem('Price below fair', gain);
    }
    // Blackouts
    const winter = seasonIdx(t) === 3;
    let unservedTotal = 0;
    const darkTowns: string[] = [];
    for (const c of s.consumers) {
      if (!c.active) continue;
      const def = nodeDef(c.id);
      const isInt = c.interruptible && def.kind === 'factory';
      const uns = isInt ? 0 : Math.max(0, c.demand - c.served);
      unservedTotal += Math.max(0, c.demand - c.served) * (isInt ? 0 : 1);
      if (uns > 0.5) {
        c.darkHours++;
        c.litHours = 0;
        c.cause = r.cause[c.id] ?? c.cause;
        darkTowns.push(c.id);
        const frac = uns / Math.max(1, c.demand);
        const weight = def.kind === 'factory' ? 0.6 : Math.max(0.5, (def.basePeak ?? 50) / 80);
        const hit = P.blackoutBase * frac * weight * (1 + c.darkHours / P.blackoutDurationScale) * (winter ? P.blackoutWinterMult : 1);
        this.approvalItem('Blackouts', -hit);
        c.grievance += hit;
      } else {
        c.litHours++;
        if (c.litHours > 2) c.darkHours = 0;
      }
    }
    s.stats.unserved += unservedTotal;
    s.stats.seasonUnserved += unservedTotal;
    const y = yearOf(t);
    s.stats.yearUnserved[y] = (s.stats.yearUnserved[y] ?? 0) + unservedTotal;
    for (const e of this.world.eventsAt(t)) {
      const k = `${e.id}:unserved`;
      if (k in s.eventFlags) s.eventFlags[k] += unservedTotal;
    }
    // Blackout episode tracking
    if (unservedTotal > 0.5) {
      if (s.stats.firstBlackoutTick < 0) s.stats.firstBlackoutTick = t;
      const cause = darkTowns.map((id) => r.cause[id]).find(Boolean) ?? 'not enough generation';
      if (!s.stats.current) {
        s.stats.current = { start: t, end: t + 1, mwh: 0, towns: [], cause };
        const names = darkTowns.map((id) => nodeDef(id).name).join(', ');
        this.notice(`Blackout in ${names}: ${cause}.`, 'bad', true);
      }
      const b = s.stats.current;
      b.end = t + 1;
      b.mwh += unservedTotal;
      for (const id of darkTowns) if (!b.towns.includes(id)) b.towns.push(id);
    } else if (s.stats.current) {
      const b = s.stats.current;
      s.stats.blackouts.push(b);
      if (s.stats.blackouts.length > 200) s.stats.blackouts.shift();
      if (!s.stats.worst || b.mwh > s.stats.worst.mwh) s.stats.worst = { ...b, towns: [...b.towns] };
      s.stats.current = null;
      this.notice(`The lights are back on. That blackout lasted ${b.end - b.start} hours and left ${b.mwh.toFixed(0)} MWh unserved.`, 'info');
    }
    // Smoke: coal next to a town running hard
    for (const u of s.units) {
      if (u.type !== 'coal' || u.output <= 0) continue;
      if (nodeDef(u.node).kind !== 'town') continue;
      const load = u.output / u.mw;
      if (load > 0.5) this.approvalItem('Smoke', (-P.smokePerSeason * (load - 0.3)) / TICKS_PER_SEASON);
    }
    if (s.approval <= 0) this.end('fired', 'Approval hit zero. The board has replaced you.');
  }

  private record(r: DispatchResult, t: number) {
    const s = this.state;
    const by: Record<string, number> = { coal: 0, gas: 0, nuclear: 0, hydro: 0, wind: 0, solar: 0, storage: 0, imports: r.imports };
    let charge = 0;
    for (const u of s.units) {
      const out = r.unitOut[u.id] ?? 0;
      if (u.type === 'battery' || u.type === 'pumped') {
        if (out > 0) by.storage += out;
        else charge += -out;
      } else by[u.type] += out;
    }
    // Spilled must-run output did not reach anyone: take it off the bars
    for (const [id, sp] of Object.entries(r.unitSpill)) {
      const u = s.units.find((x) => x.id === Number(id))!;
      by[u.type] -= sp;
    }
    for (const k of Object.keys(by)) s.stats.mix[k] = (s.stats.mix[k] ?? 0) + Math.max(0, by[k]);
    const h: HistPoint = { t, demand: r.totalDemand, served: r.totalServed, unserved: Math.max(0, r.totalDemand - r.totalServed - r.interrupted), bySource: by, charge, exports: r.exports, spill: r.spill };
    s.history.push(h);
    if (s.history.length > 48) s.history.shift();
    s.stats.delivered += r.totalServed;
    s.stats.seasonDelivered += r.totalServed;
    s.stats.peakDemand = Math.max(s.stats.peakDemand, r.totalDemand);
    const y = yearOf(t);
    s.stats.yearDemandPeak[y] = Math.max(s.stats.yearDemandPeak[y] ?? 0, r.totalDemand);
    if (seasonIdx(t) === 3 && r.available > 0) {
      const margin = (r.available - r.totalDemand) / r.available;
      s.stats.winterTight[y] = Math.min(s.stats.winterTight[y] ?? 1, margin);
    }
    // fair price follows sustained gas prices with a lag
    const k = 1 / (P.fairFuelLagSeasons * TICKS_PER_SEASON);
    s.gasEma += (this.world.gasPrice(t) - s.gasEma) * k;
    const base = P.startFair * Math.pow(1 + P.fairDriftPerYear, t / TICKS_PER_YEAR);
    s.fair = base + P.fairFuelWeight * Math.max(-10, s.gasEma - P.gasBase);
    // tutorial / price refs
    if (t % TICKS_PER_DAY === 0) {
      s.priceRef.push({ t, price: s.price });
      while (s.priceRef.length > 8) s.priceRef.shift();
    }
  }

  // ---------------------------------------------------------------- season & year
  private startSeason() {
    const s = this.state;
    const sn = seasonNo(s.tick);
    const o = this.world.outlook(sn + 1);
    if (sn > 0 || s.tick === 0) {
      const name = SEASON_NAMES[(sn + 1) % 4];
      if (s.tick > 0) this.notice(`${SEASON_NAMES[sn % 4]} has begun. Outlook for ${name}: ${o.text}`, 'info');
    }
    // Remind about maintenance
    const due = s.units.filter((u) => u.status === 'online' && PLANTS[u.type].needsMaintenance && u.maintSeason === seasonIdx(s.tick));
    if (due.length) this.notice(`Maintenance this season: ${due.map((u) => u.name).join(', ')} (two days each).`, 'info');
  }

  private endSeason() {
    const s = this.state;
    const t = s.tick - 1;
    // Clean season bonus
    if (s.stats.seasonUnserved < 1) {
      const griev = s.consumers.reduce((a, c) => a + c.grievance, 0);
      this.approvalItem('No blackouts this season', P.cleanSeasonBonus * (1 - Math.min(0.8, griev / 40)));
    }
    // Score
    const pts = (s.stats.seasonDelivered / 1000) * P.scoreServicePerGWh - (s.stats.seasonUnserved / 1000) * P.scoreLostPerGWh;
    const seasonPts = pts * (0.5 + s.approval / 100);
    s.score += seasonPts;
    s.seasonScore.push(seasonPts);
    const yi = yearOf(t) - 1;
    s.yearScore[yi] = (s.yearScore[yi] ?? 0) + seasonPts;
    s.stats.seasonDelivered = 0;
    s.stats.seasonUnserved = 0;
    // Approval loss condition
    if (s.approval <= P.fireThreshold) {
      s.lowSeasons++;
      if (s.lowSeasons >= 2) this.end('fired', 'Approval stayed at rock bottom for two seasons. The board has replaced you.');
      else this.notice('Approval is dangerously low. Another season like this and the board will replace you.', 'bad', true);
    } else s.lowSeasons = 0;
    // Ledger roll
    s.lastLedger = s.ledger;
    s.ledger = { cash: {}, approval: {} };
    for (const u of s.units) u.spilled = 0;
  }

  private startYear(first: boolean) {
    const s = this.state;
    const y = yearOf(s.tick);
    if (!first) {
      // Charter complete?
      if (y === CHARTER_YEARS + 1 && !s.overtime) {
        s.score += P.charterBonus;
        s.yearScore[CHARTER_YEARS - 1] = (s.yearScore[CHARTER_YEARS - 1] ?? 0) + P.charterBonus;
        this.end('charter', 'You completed the 16-year charter. The valley is grateful.');
        return;
      }
      s.lastYearIncome = s.yearIncome;
      s.yearIncome = 0;
      s.creditLimit = P.creditMultiple * Math.max(4, s.lastYearIncome);
      for (const c of s.consumers) {
        c.grievance *= 1 - P.grievanceDecayPerYear;
        if (c.active) c.scale *= 1 + c.growth;
      }
    }
    const g = MODES[s.mode].growth;
    for (const c of s.consumers) c.growth = Math.max(0, g + P.growthSpread * this.world.growthJitter(c.id, y));
    // Skipped maintenance raises next year's risk
    for (const u of s.units) {
      if (!first && PLANTS[u.type].needsMaintenance && u.status === 'online' && u.ageTicks >= TICKS_PER_YEAR && u.maintDoneYear !== y - 1) {
        u.maintRiskYear = y;
        this.notice(`${u.name} missed its maintenance last year. Breakdowns are more likely this year.`, 'warn');
      }
    }
    // Gas contract
    if (s.gasFixNext) {
      const cur = this.world.gasPrice(s.tick);
      s.gasFixedPrice = cur * (1 + P.gasFixPremium);
      this.notice(`Gas is fixed at ${s.gasFixedPrice.toFixed(0)} per MWh for year ${y}.`, 'info');
    } else s.gasFixedPrice = null;
    if (!first) this.notice(`Year ${y} begins.`, 'info');
    // Advisor nudges about the old coal plant
    const old = s.units.find((u) => u.name === 'Old Smokey' && u.status !== 'retired');
    if (old && (y === 2 || y === 4 || y === 5)) {
      const left = old.life - unitAgeYears(old);
      this.notice(left > 0 ? `Old Smokey, our coal plant, has about ${Math.round(left)} years of design life left. A replacement takes years to build.` : 'Old Smokey is past its design life. Breakdowns will get more frequent.', 'warn', y >= 4);
    }
  }

  end(reason: 'fired' | 'bankrupt' | 'charter', text: string) {
    const s = this.state;
    if (s.ended) {
      if (s.overtime && reason !== 'charter') {
        s.ended = { reason, tick: s.tick, text };
        s.overtime = false;
      }
      return;
    }
    if (s.stats.current) {
      s.stats.blackouts.push(s.stats.current);
      if (!s.stats.worst || s.stats.current.mwh > s.stats.worst.mwh) s.stats.worst = s.stats.current;
    }
    s.ended = { reason, tick: s.tick, text };
    this.notice(text, reason === 'charter' ? 'good' : 'bad', true);
  }

  // ---------------------------------------------------------------- actions
  act(a: Action): ActionResult {
    const s = this.state;
    if (s.ended && !s.overtime && a.kind !== 'continueOvertime' && a.kind !== 'tutorial') return { ok: false, msg: 'The run is over.' };
    const fail = (msg: string) => ({ ok: false, msg });
    const ok = (msg: string) => ({ ok: true, msg });
    const unit = (id: number) => s.units.find((u) => u.id === id);
    switch (a.kind) {
      case 'setPrice': {
        const p = Math.round(Math.min(PRICE_MAX, Math.max(PRICE_MIN, a.price)) * 2) / 2;
        const ref = Math.min(...s.priceRef.map((x) => x.price));
        // Sudden large rises cost extra (once per rise, measured against the lowest price this week)
        const rise = (p - ref) / ref;
        if (rise > P.suddenRiseThreshold) {
          const owed = P.suddenRisePenalty * (rise - P.suddenRiseThreshold);
          const extra = owed - s.riseCharged;
          if (extra > 0) {
            this.approvalItem('Sudden price rise', -extra);
            s.riseCharged = owed;
          }
        }
        if (p <= ref) s.riseCharged = 0;
        s.price = p;
        return ok(`Price set to ${p}.`);
      }
      case 'build': {
        const spec = PLANTS[a.type];
        const def = nodeDef(a.node);
        if (def.kind === 'junction' || def.kind === 'interconnector' || def.kind === 'factory') return fail('Nothing can be built there.');
        const c = s.consumers.find((x) => x.id === a.node);
        if (c && !c.active) return fail('That town is not connected yet.');
        if (!spec.allowed(def.traits, def.kind === 'town')) return fail(`${spec.name} cannot be built at ${def.name}.`);
        if (plotsUsed(s, a.node) >= def.plots) return fail(`No free plot at ${def.name}.`);
        const cost = plantCost(a.type, s.tick);
        const deposit = cost * P.constructionDeposit;
        if (s.cash - deposit < -s.creditLimit) return fail('Not enough cash or credit for the deposit.');
        const u = mkUnit(s, a.type, a.node, 'building');
        u.buildTotal = u.buildLeft = buildTicks(s, a.type);
        u.costLeft = cost - deposit;
        this.cashItem('Construction', -deposit);
        s.units.push(u);
        s.stats.builtTypes[a.type] = (s.stats.builtTypes[a.type] ?? 0) + 1;
        if (a.type === 'nuclear') {
          const near = NODES.some((n) => n.kind === 'town' && !n.future && distKm(n, def) < P.nuclearNearKm);
          if (near) this.approvalItem('Unwelcome neighbours', -P.nuclearAnnouncePenalty);
        }
        if (a.type === 'coal') s.coalStock += 0; // stockpile target grows when it comes online
        return ok(`Construction of ${u.name} has begun. Ready in about ${Math.round(u.buildTotal / TICKS_PER_SEASON)} seasons.`);
      }
      case 'retire': {
        const u = unit(a.unit);
        if (!u || u.status === 'retired') return fail('No such plant.');
        if (u.status === 'building') {
          u.status = 'retired';
          u.costLeft = 0;
          return ok(`${u.name} construction cancelled. Money already spent is gone.`);
        }
        u.status = 'retired';
        u.output = 0;
        return ok(`${u.name} retired.`);
      }
      case 'mothball': {
        const u = unit(a.unit);
        if (!u || u.status !== 'online') return fail('Only an online plant can be mothballed.');
        u.status = 'mothballed';
        u.output = 0;
        return ok(`${u.name} mothballed. Bringing it back takes a season.`);
      }
      case 'reactivate': {
        const u = unit(a.unit);
        if (!u || u.status !== 'mothballed') return fail('That plant is not mothballed.');
        u.status = 'reactivating';
        u.statusUntil = s.tick + TICKS_PER_SEASON;
        return ok(`${u.name} will be back in a season.`);
      }
      case 'refurbish': {
        const u = unit(a.unit);
        if (!u || (u.status !== 'online' && u.status !== 'mothballed')) return fail('That plant cannot be refurbished now.');
        const cost = refurbishCost(u, s.tick);
        if (s.cash - cost < -s.creditLimit) return fail('Not enough cash or credit.');
        this.cashItem('Construction', -cost);
        u.status = 'refurbishing';
        u.output = 0;
        u.statusUntil = s.tick + Math.round(P.refurbishSeasons * TICKS_PER_SEASON * (s.approval < P.permitSlowBelow ? 1.3 : 1));
        return ok(`${u.name} is being refurbished (offline for a season). Its life will be extended by ${PLANTS[u.type].life / 2} years.`);
      }
      case 'winterise': {
        const u = unit(a.unit);
        if (!u || u.winterised || u.status === 'retired') return fail('Cannot winterise that.');
        if (s.cash - P.winteriseCost * infl(s.tick) < -s.creditLimit) return fail('Not enough cash or credit.');
        this.cashItem('Hardening', -P.winteriseCost * infl(s.tick));
        u.winterised = true;
        return ok(`${u.name} winterised.`);
      }
      case 'setMaint': {
        const u = unit(a.unit);
        if (!u || !PLANTS[u.type].needsMaintenance) return fail('That plant has no maintenance schedule.');
        u.maintSeason = a.season;
        return ok(a.season < 0 ? `${u.name} will skip maintenance this year (risk rises next year).` : `${u.name} maintenance moved to ${SEASON_NAMES[a.season]}.`);
      }
      case 'setSave': {
        const u = unit(a.unit);
        if (!u) return fail('No such unit.');
        u.savePref = Math.max(-1, Math.min(1, a.pref));
        return ok('Storage preference updated.');
      }
      case 'newLine': {
        if (a.a === a.b) return fail('Pick two different places.');
        const A = nodeDef(a.a), B = nodeDef(a.b);
        for (const id of [a.a, a.b]) {
          const c = s.consumers.find((x) => x.id === id);
          if (c && !c.active) return fail('That place is not connected yet.');
        }
        const km = distKm(A, B);
        if (km > P.lineRangeKm) return fail(`Too far (${km.toFixed(0)} km; range is ${P.lineRangeKm} km).`);
        if (s.lines.some((l) => (l.a === a.a && l.b === a.b) || (l.a === a.b && l.b === a.a))) return fail('There is already a line there. Upgrade it instead.');
        const mw = Math.max(50, Math.min(400, a.mw));
        const cost = lineCost(km, mw, s.tick);
        if (s.cash - cost < -s.creditLimit) return fail('Not enough cash or credit.');
        this.cashItem('Lines', -cost);
        s.lines.push(mkLine('L' + s.nextLineId++, a.a, a.b, mw, s.tick));
        return ok(`New ${mw} MW line ${A.name} to ${B.name} built.`);
      }
      case 'upgradeLine': {
        const l = s.lines.find((x) => x.id === a.line);
        if (!l) return fail('No such line.');
        if (l.mw >= 450) return fail('That line is already at its maximum.');
        const cost = upgradeCost(l, s.tick);
        if (s.cash - cost < -s.creditLimit) return fail('Not enough cash or credit.');
        this.cashItem('Lines', -cost);
        l.mw += P.lineUpgradeStep;
        return ok(`Line upgraded to ${l.mw} MW.`);
      }
      case 'buryLine': {
        const l = s.lines.find((x) => x.id === a.line);
        if (!l || l.buried) return fail('Cannot bury that line.');
        const cost = buryCost(l, s.tick);
        if (s.cash - cost < -s.creditLimit) return fail('Not enough cash or credit.');
        this.cashItem('Hardening', -cost);
        l.buried = true;
        return ok('Line buried. It is now immune to storms and fire.');
      }
      case 'repairOrder': {
        const set = new Set(s.repairQueue);
        const q = a.queue.filter((id) => set.has(id));
        for (const id of s.repairQueue) if (!q.includes(id)) q.push(id);
        s.repairQueue = q;
        return ok('Repair order updated.');
      }
      case 'crews': {
        s.crews = Math.max(1, Math.min(5, Math.round(a.n)));
        return ok(`${s.crews} repair crew(s).`);
      }
      case 'vegetation': {
        s.vegetation = a.on;
        return ok(a.on ? 'Vegetation budget funded.' : 'Vegetation budget cancelled.');
      }
      case 'floodWall': {
        const def = nodeDef(a.node);
        if (!def.traits.includes('river')) return fail('Flood walls are for river sites.');
        if (s.floodWalls.includes(a.node)) return fail('Already walled.');
        if (s.cash - P.floodWallCost * infl(s.tick) < -s.creditLimit) return fail('Not enough cash or credit.');
        this.cashItem('Hardening', -P.floodWallCost * infl(s.tick));
        s.floodWalls.push(a.node);
        return ok(`Flood wall built at ${def.name}.`);
      }
      case 'gasFix': {
        s.gasFixNext = a.on;
        return ok(a.on ? 'Gas will be fixed for next year at a premium.' : 'Gas will float on the daily price next year.');
      }
      case 'coalStock': {
        s.coalStockDays = Math.max(2, Math.min(60, Math.round(a.days)));
        return ok(`Coal stockpile target: ${s.coalStockDays} days.`);
      }
      case 'interruptible': {
        const c = s.consumers.find((x) => x.id === a.node);
        if (!c || nodeDef(c.id).kind !== 'factory' || !c.active) return fail('Only connected factories take interruptible contracts.');
        c.interruptible = a.on;
        return ok(a.on ? `${nodeDef(c.id).name} signs an interruptible contract.` : 'Contract ended.');
      }
      case 'conservation': {
        if (s.tick < s.conservationCooldownUntil) return fail('We asked recently. Folk need a rest before we ask again.');
        s.conservationUntil = s.tick + TICKS_PER_DAY;
        s.conservationCooldownUntil = s.tick + TICKS_PER_SEASON;
        this.approvalItem('Conservation appeal', -P.conservationApprovalCost);
        return ok('Conservation appeal: about 5% less demand for a day.');
      }
      case 'shedOrder': {
        s.shedOrder = a.order;
        return ok('Shedding priority updated.');
      }
      case 'connection': {
        const r = s.requests.find((x) => x.eventId === a.eventId);
        if (!r || r.decision !== 'pending') return fail('No pending request.');
        r.decision = a.accept ? 'accept' : 'refuse';
        if (!a.accept) this.approvalItem('Refused connection', -P.refuseConnectionPenalty);
        return ok(a.accept ? `${nodeDef(r.node).name} will be connected in about a year.` : `${nodeDef(r.node).name} refused.`);
      }
      case 'continueOvertime': {
        if (!s.ended || s.ended.reason !== 'charter') return fail('Overtime is only after the charter.');
        s.overtime = true;
        return ok('Overtime! Escalation continues until the run ends.');
      }
      case 'tutorial': {
        if (a.skip) { s.tutorial.skipped = true; s.tutorial.done = true; }
        if (a.step !== undefined) s.tutorial.step = a.step;
        return ok('');
      }
    }
  }
}

export function eventName(k: string): string {
  return ({
    coldspell: 'still, cold spell', icestorm: 'ice storm', heatwave: 'heat wave', drought: 'drought', gale: 'gale', flood: 'flood',
    wildfire: 'wildfire', gasshortage: 'gas shortage', coalstrike: 'coal strike', neighbour: 'neighbour trouble',
    connection: 'connection request', festival: 'festival', squirrel: 'squirrel', eclipse: 'eclipse',
  } as Record<string, string>)[k] ?? k;
}

export { hourOf, dayOfSeason, consumerScale, gasPriceNow };
