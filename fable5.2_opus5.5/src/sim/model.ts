// Physical model: demand, renewable output, availability. Pure functions of (state, world, tick).
import { MODES, P, PLANTS, TICKS_PER_DAY, TICKS_PER_SEASON, TICKS_PER_YEAR, DAYS_PER_SEASON } from './params';
import { SALT, hnormal, strHash } from './rng';
import { nodeDef } from './map';
import type { Consumer, GameState, Unit } from './state';
import type { World } from './world';

export const yearOf = (t: number) => Math.floor(t / TICKS_PER_YEAR) + 1;
export const seasonIdx = (t: number) => Math.floor(t / TICKS_PER_SEASON) % 4;
export const seasonNo = (t: number) => Math.floor(t / TICKS_PER_SEASON);
export const hourOf = (t: number) => t % TICKS_PER_DAY;
export const doyOf = (t: number) => (t % TICKS_PER_YEAR) / TICKS_PER_DAY;
export const dayOfSeason = (t: number) => Math.floor((t % TICKS_PER_SEASON) / TICKS_PER_DAY);

const WINTER = [0.58, 0.55, 0.54, 0.54, 0.56, 0.62, 0.74, 0.84, 0.82, 0.76, 0.73, 0.72, 0.72, 0.71, 0.72, 0.76, 0.85, 0.95, 1.0, 0.98, 0.9, 0.8, 0.7, 0.62];
const SUMMER = [0.58, 0.55, 0.53, 0.53, 0.54, 0.58, 0.65, 0.72, 0.76, 0.8, 0.84, 0.88, 0.9, 0.92, 0.93, 0.93, 0.92, 0.9, 0.88, 0.86, 0.82, 0.75, 0.68, 0.62];
const SHOULDER = WINTER.map((w, i) => 0.6 * w + 0.4 * SUMMER[i]);
const PROFILES = [SHOULDER, SUMMER, SHOULDER, WINTER];
const SEASON_FACTOR = [0.74, 0.78, 0.76, 1.0];
const FACTORY = Array.from({ length: 24 }, (_, h) => (h >= 6 && h <= 21 ? 1.0 : 0.9));

export function tempFactor(temp: number): number {
  return 1 + P.coldPerDeg * Math.max(0, P.coldThreshold - temp) + P.hotPerDeg * Math.max(0, temp - P.hotThreshold);
}

export function priceRef(t: number): number {
  return P.elasticityRef * Math.pow(1 + P.fairDriftPerYear, t / TICKS_PER_YEAR);
}

export function electrification(t: number, hour: number, sIdx: number): number {
  const y = yearOf(t) + (t % TICKS_PER_YEAR) / TICKS_PER_YEAR - P.electrifyStartYear;
  if (y <= 0) return 1;
  let f = 1 + 0.005 * y;
  if (sIdx === 3) f += P.electrifyWinterPerYear * y;
  if (hour >= 17 && hour <= 21) f += P.electrifyEveningPerYear * y * (sIdx === 3 ? 1.5 : 0.6);
  return f;
}

/** Growth scale of a consumer at tick t (continuous within the year). */
export function consumerScale(c: Consumer, t: number): number {
  const frac = (t % TICKS_PER_YEAR) / TICKS_PER_YEAR;
  return c.scale * Math.pow(1 + c.growth, frac);
}

export interface DemandOpts {
  temp?: number;
  noNoise?: boolean;
  noEvents?: boolean;
}

/** Demand (MW) of a consumer at tick t. */
export function demandOf(state: GameState, world: World, c: Consumer, t: number, opts: DemandOpts = {}): number {
  const def = nodeDef(c.id);
  const hour = hourOf(t);
  const sIdx = seasonIdx(t);
  const temp = opts.temp ?? world.temp[t];
  const base = (def.basePeak ?? 0) * consumerScale(c, t);
  const pr = state.price / priceRef(t);
  let d: number;
  if (def.kind === 'factory') {
    d = base * FACTORY[hour] * Math.pow(pr, P.factoryElasticity);
  } else {
    d = base * PROFILES[sIdx][hour] * SEASON_FACTOR[sIdx] * tempFactor(temp) * Math.pow(pr, P.homeElasticity) * electrification(t, hour, sIdx);
  }
  if (!opts.noNoise) {
    const h = strHash(c.id);
    const n = 0.7 * hnormal(state.seed, SALT.demandNoise, h, Math.floor(t / 6)) + 0.3 * hnormal(state.seed, SALT.demandNoise, h, t);
    d *= 1 + P.demandNoise * n;
  }
  if (!opts.noEvents) {
    if (t < state.conservationUntil) d *= 1 - P.conservationCut;
    for (const e of world.eventsAt(t)) {
      if (e.kind === 'festival' && e.target === c.id && hour >= 16 && hour <= 23) d *= e.severity;
    }
  }
  return Math.max(0, d);
}

// ---------- renewables

export function windSiteMult(node: string): { mult: number; steady: number } {
  const traits = nodeDef(node).traits;
  if (traits.includes('ridge')) return { mult: 1.25, steady: 0 };
  if (traits.includes('coast')) return { mult: 1.12, steady: 0.35 };
  if (traits.includes('town')) return { mult: 0.85, steady: 0 };
  return { mult: 0.92, steady: 0 };
}

export function windCurve(v: number): number {
  const cutIn = 3.5, rated = 12.5, cutOut = 24.5;
  if (v < cutIn || v >= cutOut) return 0;
  if (v >= rated) return 1;
  const x = (v - cutIn) / (rated - cutIn);
  return x * x * (3 - 2 * x) * 0.6 + x * x * x * 0.4;
}

export function windAt(world: World, node: string, t: number, regional?: number): number {
  const w = regional ?? world.wind[t];
  const { mult, steady } = windSiteMult(node);
  const sIdx = seasonIdx(t);
  const meanW = [7.0, 5.3, 7.3, 8.3][sIdx];
  return mult * ((1 - steady) * w + steady * Math.max(w, meanW * 0.8));
}

export function solarShape(t: number): number {
  const doy = doyOf(t);
  const hour = hourOf(t) + 0.5;
  const c = Math.cos((2 * Math.PI * (doy - 9)) / 24); // +1 midsummer, -1 midwinter
  const dayLen = 12 + 4 * c;
  const height = 0.71 + 0.29 * c;
  const rise = 12.5 - dayLen / 2;
  const x = (hour - rise) / dayLen;
  if (x <= 0 || x >= 1) return 0;
  return height * Math.pow(Math.sin(Math.PI * x), 1.2);
}

export function solarSiteMult(node: string): number {
  const traits = nodeDef(node).traits;
  if (traits.includes('plain')) return 1.12;
  if (traits.includes('coast')) return 0.97;
  if (traits.includes('ridge') || traits.includes('hill')) return 0.95;
  return 1.0;
}

export function solarAt(world: World, node: string, t: number, cloud?: number): number {
  const c = cloud ?? world.cloud[t];
  for (const e of world.eventsAt(t)) if (e.kind === 'eclipse') return 0;
  return Math.min(1, solarShape(t) * (1 - 0.75 * c) * solarSiteMult(node));
}

// ---------- availability

export function isFlooded(state: GameState, world: World, node: string, t: number): boolean {
  if (!nodeDef(node).traits.includes('river')) return false;
  if (state.floodWalls.includes(node)) return false;
  return world.eventsAt(t).some((e) => e.kind === 'flood');
}

/** Is the unit physically able to run this tick (ignoring fuel/water/weather output)? */
export function unitUp(state: GameState, world: World, u: Unit, t: number): boolean {
  if (u.status !== 'online') return false;
  if (t < u.tripUntil) return false;
  if (t < u.maintUntil) return false;
  if (isFlooded(state, world, u.node, t)) return false;
  return true;
}

export function heatDerate(world: World, t: number): number {
  return world.temp[t] > 30 ? 0.85 : 1;
}

export function gasPriceNow(state: GameState, world: World, t: number): number {
  return state.gasFixedPrice ?? world.gasPrice(t);
}

export function gasSupplyCap(world: World, t: number): number {
  for (const e of world.eventsAt(t)) {
    if (e.kind !== 'gasshortage') continue;
    if ((e.mult ?? 1) >= P.gasCrisisMult * 0.99) return P.gasCrisisSupplyCap;
    if ((e.mult ?? 1) >= 2.5) return 0.7;
  }
  return 1;
}

export function unitAgeYears(u: Unit): number {
  return u.ageTicks / TICKS_PER_YEAR;
}

export function tripProb(state: GameState, world: World, u: Unit, t: number): number {
  const spec = PLANTS[u.type];
  const over = Math.max(0, unitAgeYears(u) - u.life);
  let p = spec.tripPerHour * (1 + 1.2 * Math.pow(over, 1.5));
  if (u.maintRiskYear === yearOf(t)) p *= 2.5;
  const temp = world.temp[t];
  if (!u.winterised && spec.thermal) {
    if (temp < -6) p *= 3;
    if (world.eventsAt(t).some((e) => e.kind === 'icestorm')) p *= 4;
  }
  return p * Math.max(0.5, MODES[state.mode].eventSeverity);
}

export const DAYS = DAYS_PER_SEASON;
