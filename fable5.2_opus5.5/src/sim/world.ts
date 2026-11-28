// The World is everything fixed by the seed: hourly weather, fuel price paths, and the schedule of
// events. It is generated season by season from dedicated random streams that nothing else touches,
// so player actions can never change it, and it can be regenerated exactly from (seed, mode).
import { Stream, SALT, hnormal, hrand } from './rng';
import {
  MODES, Mode, P, infl, TICKS_PER_DAY, TICKS_PER_SEASON, DAYS_PER_SEASON, SEASONS_PER_YEAR,
} from './params';
import { NODES } from './map';

export type WeatherEventKind = 'coldspell' | 'icestorm' | 'heatwave' | 'drought' | 'gale' | 'flood' | 'wildfire';
export type OtherEventKind =
  | 'gasshortage' | 'coalstrike' | 'neighbour' | 'connection' | 'festival' | 'squirrel' | 'eclipse';
export type EventKind = WeatherEventKind | OtherEventKind;

export interface WorldEvent {
  id: number;
  kind: EventKind;
  /** tick the effect starts / ends (exclusive) */
  start: number;
  end: number;
  /** tick the player is told (== start for no-warning events) */
  warn: number;
  severity: number;
  /** node id for town-targeted events; centre/radius for wildfire */
  target?: string;
  x?: number;
  y?: number;
  r?: number;
  /** connection requests: date the joiner wants to connect */
  connectAt?: number;
  mult?: number;
}

export interface SeasonOutlook {
  tempAnom: number; // true seasonal anomaly (°C)
  hintedAnom: number; // what the outlook says (truth + error)
  riverFactor: number; // drought factor
  text: string;
}

export const SEASON_MEAN_WIND = [7.0, 5.3, 7.3, 8.3];
export const SEASON_MEAN_CLOUD = [0.5, 0.3, 0.55, 0.66];

export function meanTemp(doy: number): number {
  // doy 0..23 (6 days a season). Warmest mid-summer (~day 9), coldest mid-winter (~day 21).
  return 10.5 + 11 * Math.cos((2 * Math.PI * (doy + 0.5 - 9)) / 24);
}

export function riverSeasonal(doy: number): number {
  // Spring snowmelt high, late summer low.
  const pts = [1.35, 1.5, 1.6, 1.6, 1.45, 1.25, 1.05, 0.9, 0.78, 0.66, 0.56, 0.5, 0.55, 0.65, 0.78, 0.88, 0.95, 1.0, 0.95, 0.88, 0.82, 0.8, 0.85, 1.05];
  const i = Math.floor(doy) % 24;
  return pts[i];
}

export class World {
  readonly seed: number;
  readonly mode: Mode;
  hours = 0;
  temp: number[] = [];
  wind: number[] = [];
  cloud: number[] = [];
  river: number[] = [];
  /** extra flags per hour */
  stillCold: Uint8Array = new Uint8Array(0);
  gasDaily: number[] = []; // gas market price per day
  events: WorldEvent[] = [];
  outlooks: SeasonOutlook[] = [];
  private ws: Stream;
  private es: Stream;
  private fs: Stream;
  private tAnom = 0;
  private lw = 0;
  private lc = 0;
  private gasX = 0;
  private seasonsDone = 0;
  private droughtUntilSeason = -1;
  private droughtFactor = 1;
  private nextEventId = 1;
  private crisisSeason: number;
  private wobbleSeason: number;
  private connectionPlan: { season: number; node: string }[];

  constructor(seed: number, mode: Mode) {
    this.seed = seed >>> 0;
    this.mode = mode;
    this.ws = new Stream(this.seed, SALT.weather);
    this.es = new Stream(this.seed, SALT.events);
    this.fs = new Stream(this.seed, SALT.fuel);
    // Fixed plot points from the events stream, drawn once up front.
    const m = MODES[mode];
    const shift = Math.max(0, Math.round(m.eventYearShift / 2));
    // The big gas crisis: years 9-12 in most seeds (85%).
    const crisisYear = this.es.chance(0.85 * Math.min(1, m.eventFreq + 0.1)) ? this.es.int(9, 12) - shift : -1;
    this.crisisSeason = crisisYear > 0 ? (crisisYear - 1) * 4 + this.es.pick([2, 3, 3]) : -1;
    this.wobbleSeason = (this.es.int(2, 4) - 1) * 4 + this.es.int(0, 2);
    const joiners = NODES.filter((n) => n.future).map((n) => n.id);
    for (let i = joiners.length - 1; i > 0; i--) {
      const j = Math.floor(this.es.next() * (i + 1));
      [joiners[i], joiners[j]] = [joiners[j], joiners[i]];
    }
    const yrs = mode === 'stormy' ? [4, 5, 8, 11] : mode === 'cosy' ? [6, 8, 11, 14] : [5, 6, 9, 12];
    this.connectionPlan = joiners.map((node, i) => ({ season: (yrs[i] - 1) * 4 + this.es.int(0, 3), node }));
    this.ensure(TICKS_PER_SEASON * 6);
  }

  /** Make sure weather exists up to (at least) tick t. */
  ensure(t: number): void {
    while (this.hours <= t) this.genSeason();
  }

  private yearOf(season: number): number {
    return Math.floor(season / 4) + 1;
  }

  private add(e: Omit<WorldEvent, 'id'>): WorldEvent {
    const ev = { ...e, id: this.nextEventId++ } as WorldEvent;
    this.events.push(ev);
    return ev;
  }

  private genSeason(): void {
    const s = this.seasonsDone;
    const sIdx = s % SEASONS_PER_YEAR;
    const year = this.yearOf(s);
    const m = MODES[this.mode];
    const ey = Math.max(1, year + m.eventYearShift);
    const t0 = s * TICKS_PER_SEASON;
    const ws = this.ws;
    const freq = m.eventFreq;
    const sev = m.eventSeverity;

    // --- seasonal anomaly and outlook
    const tempAnom = ws.normal() * 1.3;
    const hinted = tempAnom + ws.normal() * 0.8;
    if (sIdx === 0) {
      // spring decides drought for summer & autumn (sometimes winter too)
      const pD = Math.min(0.45, (0.07 + 0.013 * ey) * freq);
      if (ws.chance(pD)) {
        this.droughtFactor = Math.max(0.2, 0.55 - ws.range(0, 0.2) * sev);
        this.droughtUntilSeason = s + (ws.chance(0.3) ? 3 : 2);
        const dStart = (s + 1) * TICKS_PER_SEASON;
        this.add({ kind: 'drought', start: dStart, end: (this.droughtUntilSeason + 1) * TICKS_PER_SEASON, warn: t0, severity: 1 - this.droughtFactor });
      } else {
        ws.next(); ws.next();
      }
    }
    const inDrought = s > Math.floor(this.droughtUntilSeason - 3) && s <= this.droughtUntilSeason && sIdx !== 0;
    const riverFactor = inDrought ? this.droughtFactor : 1;
    let text = 'A fairly ordinary season looks likely.';
    if (sIdx === 3 && hinted < -0.8) text = 'A colder than usual winter is likely.';
    else if (sIdx === 3 && hinted > 0.8) text = 'A mild winter is likely.';
    else if (sIdx === 1 && hinted > 0.8) text = 'A hotter than usual summer is likely.';
    else if (hinted < -1) text = 'Cooler than usual.';
    else if (hinted > 1) text = 'Warmer than usual.';
    if (inDrought) text += ' River flows will be well below normal (drought).';
    this.outlooks[s] = { tempAnom, hintedAnom: hinted, riverFactor, text };

    // --- weather events for this season (at most one major one, except compound later)
    type Mod = { from: number; to: number; dT: number; windMul: number; windSet: number; cloudSet: number; riverMul: number; still: boolean };
    const mods: Mod[] = [];
    const compound = ey >= 10;
    let major = false;
    const placeDays = (minD: number, maxD: number) => {
      const dur = ws.int(minD, maxD);
      const startDay = ws.int(0, Math.max(0, DAYS_PER_SEASON - dur));
      return { dur, startDay };
    };
    if (sIdx === 3) {
      // Still, cold spell. Year 1-2: a mild short one is likely (the warning shot).
      const early = ey <= 2;
      const p = early ? (year === 1 ? 0.6 : 0.5) : Math.min(0.9, (0.45 + 0.04 * ey) * freq);
      const roll = ws.next();
      const { dur, startDay } = placeDays(early ? 2 : 3, early ? 3 : 5);
      const sv = early ? 0.55 : Math.min(1.5, (0.8 + 0.035 * ey + ws.range(-0.1, 0.15)) * sev);
      const lead = ws.int(48, 72);
      if (roll < p) {
        const from = t0 + startDay * TICKS_PER_DAY + ws.int(0, 8);
        const to = Math.min(t0 + TICKS_PER_SEASON, from + dur * TICKS_PER_DAY);
        mods.push({ from, to, dT: -7.5 * sv, windMul: 0.22, windSet: 0, cloudSet: 0.93, riverMul: 1, still: true });
        this.add({ kind: 'coldspell', start: from, end: to, warn: Math.max(0, from - lead), severity: sv });
        major = true;
      }
      // Ice storm
      const pI = Math.min(0.5, (0.1 + 0.025 * ey) * freq);
      const r2 = ws.next();
      const iDay = ws.int(0, 5), iLead = ws.int(24, 48), iLen = ws.int(14, 30);
      if (r2 < pI && (!major || compound)) {
        const from = t0 + iDay * TICKS_PER_DAY + ws.int(0, 10);
        const to = Math.min(t0 + TICKS_PER_SEASON, from + iLen);
        mods.push({ from, to, dT: -3, windMul: 1.3, windSet: 0, cloudSet: 0.95, riverMul: 1, still: false });
        this.add({ kind: 'icestorm', start: from, end: to, warn: Math.max(0, from - iLead), severity: Math.min(1.6, (0.8 + 0.04 * ey) * sev) });
        major = true;
      }
    }
    if (sIdx === 1) {
      const p = Math.min(0.85, (0.28 + 0.035 * ey) * freq);
      const r = ws.next();
      const { dur, startDay } = placeDays(2, 4);
      const lead = ws.int(48, 72);
      const sv = Math.min(1.5, (0.8 + 0.03 * ey) * sev);
      if (r < p) {
        const from = t0 + startDay * TICKS_PER_DAY;
        const to = Math.min(t0 + TICKS_PER_SEASON, from + dur * TICKS_PER_DAY);
        mods.push({ from, to, dT: 8 * sv, windMul: 0.7, windSet: 0, cloudSet: 0.08, riverMul: 0.75, still: false });
        this.add({ kind: 'heatwave', start: from, end: to, warn: Math.max(0, from - lead), severity: sv });
        major = true;
      }
      // Wildfire, late summer
      const pW = Math.min(0.5, (0.04 + 0.025 * ey) * freq * (inDrought ? 1.6 : 1));
      const rW = ws.next();
      const wx = ws.range(15, 90), wy = ws.range(8, 55), wr = ws.range(9, 16);
      const wFrom = t0 + ws.int(3, 5) * TICKS_PER_DAY + ws.int(8, 16), wLen = ws.int(12, 40);
      if (rW < pW && (!major || compound || r >= p)) {
        this.add({ kind: 'wildfire', start: wFrom, end: Math.min(t0 + TICKS_PER_SEASON, wFrom + wLen), warn: Math.max(0, wFrom - ws.int(3, 8)), severity: 1, x: wx, y: wy, r: wr });
      }
    }
    if (sIdx === 2 || sIdx === 3) {
      const p = Math.min(0.6, (0.18 + 0.022 * ey) * freq);
      const r = ws.next();
      const day = ws.int(0, 5), len = ws.int(16, 30), lead = ws.int(20, 30);
      const speed = ws.range(25, 31);
      if (r < p && (!major || compound)) {
        const from = t0 + day * TICKS_PER_DAY + ws.int(0, 12);
        const to = Math.min(t0 + TICKS_PER_SEASON, from + len);
        mods.push({ from, to, dT: 0, windMul: 1, windSet: speed, cloudSet: 0.85, riverMul: 1, still: false });
        this.add({ kind: 'gale', start: from, end: to, warn: Math.max(0, from - lead), severity: Math.min(1.5, (0.8 + 0.035 * ey) * sev) });
      }
    }
    if (sIdx === 0) {
      const p = Math.min(0.5, (0.12 + 0.015 * ey) * freq);
      const r = ws.next();
      const day = ws.int(0, 4), len = ws.int(2, 4), lead = ws.int(24, 48);
      if (r < p) {
        const from = t0 + day * TICKS_PER_DAY;
        const to = Math.min(t0 + TICKS_PER_SEASON, from + len * TICKS_PER_DAY);
        mods.push({ from, to, dT: 1, windMul: 1.1, windSet: 0, cloudSet: 0.9, riverMul: 3.5, still: false });
        this.add({ kind: 'flood', start: from, end: to, warn: Math.max(0, from - lead), severity: 1 });
      }
    }

    // --- daily weather
    const dailyT: number[] = [], dailyW: number[] = [], dailyC: number[] = [];
    for (let d = 0; d < DAYS_PER_SEASON; d++) {
      this.tAnom = 0.7 * this.tAnom + 1.7 * ws.normal();
      this.lw = 0.55 * this.lw + 0.42 * ws.normal();
      this.lc = 0.5 * this.lc + 0.9 * ws.normal();
      dailyT.push(this.tAnom);
      dailyW.push(this.lw);
      dailyC.push(this.lc);
    }
    const diurnalAmp = [4, 5, 4, 3][sIdx];
    for (let h = 0; h < TICKS_PER_SEASON; h++) {
      const t = t0 + h;
      const dayF = h / TICKS_PER_DAY;
      const d = Math.floor(dayF);
      const doy = sIdx * DAYS_PER_SEASON + dayF;
      const hour = h % TICKS_PER_DAY;
      // interpolate daily anomalies between day midpoints
      const f = dayF - d - 0.5;
      const dn = f >= 0 ? Math.min(d + 1, DAYS_PER_SEASON - 1) : Math.max(d - 1, 0);
      const w = Math.abs(f);
      const lerp = (arr: number[]) => arr[d] * (1 - w) + arr[dn] * w;
      let temp = meanTemp(doy) + tempAnom + lerp(dailyT) - diurnalAmp * Math.cos((2 * Math.PI * (hour - 4)) / 24) + 0.4 * ws.normal();
      let wind = SEASON_MEAN_WIND[sIdx] * Math.exp(lerp(dailyW) - 0.09) * Math.max(0.3, 1 + 0.14 * ws.normal());
      const cBase = SEASON_MEAN_CLOUD[sIdx];
      const logit = Math.log(cBase / (1 - cBase)) + lerp(dailyC);
      let cloud = 1 / (1 + Math.exp(-logit));
      let river = riverSeasonal(doy) * riverFactor;
      let still = 0;
      for (const md of mods) {
        if (t >= md.from && t < md.to) {
          // ease in/out over 6 hours
          const k = Math.min(1, (t - md.from + 1) / 6, (md.to - t) / 6);
          temp += md.dT * k;
          wind = md.windSet > 0 ? wind * (1 - k) + md.windSet * k * (1 + 0.08 * ws.normal()) : wind * (1 - k + md.windMul * k);
          cloud = cloud * (1 - k) + md.cloudSet * k;
          river *= 1 - k + md.riverMul * k;
          if (md.still) still = 1;
        }
      }
      this.temp.push(temp);
      this.wind.push(Math.max(0, wind));
      this.cloud.push(Math.min(1, Math.max(0, cloud)));
      this.river.push(river);
      this.pushStill(still);
    }

    // --- fuel: daily gas price path and non-weather events (separate streams)
    this.genOtherEvents(s, sIdx, year, ey, t0);
    this.hours += TICKS_PER_SEASON;
    this.seasonsDone++;
  }

  private pushStill(v: number) {
    if (this.hours + TICKS_PER_SEASON > this.stillCold.length) {
      const n = new Uint8Array(Math.max(this.stillCold.length * 2, TICKS_PER_SEASON * 8));
      n.set(this.stillCold);
      this.stillCold = n;
    }
    // index = current length of temp - 1
    this.stillCold[this.temp.length - 1] = v;
  }

  private genOtherEvents(s: number, sIdx: number, year: number, ey: number, t0: number) {
    const es = this.es;
    const m = MODES[this.mode];
    const freq = m.eventFreq;
    // Gas shortage
    let gasMult = 1;
    let gasLen = 1;
    let gasWarn = 0;
    if (s === this.crisisSeason) {
      gasMult = P.gasCrisisMult * Math.min(1.2, m.eventSeverity);
      gasLen = es.int(2, 3);
      gasWarn = es.int(48, 96);
    } else if (s === this.wobbleSeason) {
      gasMult = 1.5;
      gasLen = 1;
      gasWarn = es.int(48, 96);
      es.next();
    } else {
      const p = Math.min(0.2, (0.02 + 0.006 * ey) * freq * (sIdx === 3 ? 1.6 : 1));
      const r = es.next();
      const mult = ey >= 8 ? es.range(2, 3) : es.range(1.4, 1.9);
      const len = ey >= 8 ? es.int(1, 3) : 1;
      gasWarn = es.int(48, 96);
      if (r < p && Math.abs(s - this.crisisSeason) > 4) {
        gasMult = mult;
        gasLen = len;
      }
    }
    if (gasMult > 1) {
      const startOff = es.int(0, 2) * TICKS_PER_DAY;
      const start = t0 + startOff;
      // only add if no gas shortage currently running
      const overlapping = this.events.some((e) => e.kind === 'gasshortage' && e.end > start);
      if (!overlapping)
        this.add({ kind: 'gasshortage', start, end: start + gasLen * TICKS_PER_SEASON, warn: Math.max(0, start - gasWarn), severity: gasMult, mult: gasMult });
    }
    // Daily gas price path for this season
    for (let d = 0; d < DAYS_PER_SEASON; d++) {
      this.gasX = 0.88 * this.gasX + 0.04 * this.fs.normal();
      const tDay = t0 + d * TICKS_PER_DAY;
      let price = infl(tDay) * P.gasBase * Math.exp(this.gasX) * (sIdx === 3 ? 1 + P.gasWinterPremium : sIdx === 1 ? 0.95 : 1);
      for (const e of this.events) if (e.kind === 'gasshortage' && tDay >= e.start && tDay < e.end) price *= e.mult ?? 1;
      this.gasDaily.push(price);
    }
    // Coal delivery strike
    {
      const p = Math.min(0.15, (0.035 + 0.004 * ey) * freq);
      const r = es.next();
      const day = es.int(0, 5), len = es.int(3, 6 + Math.min(10, ey)) * TICKS_PER_DAY, lead = es.int(48, 96);
      if (r < p && year >= 2) {
        const start = t0 + day * TICKS_PER_DAY;
        this.add({ kind: 'coalstrike', start, end: start + Math.min(len, TICKS_PER_SEASON), warn: Math.max(0, start - lead), severity: 1 });
      }
    }
    // Neighbour in trouble (no warning)
    {
      const p = Math.min(0.35, (0.06 + 0.008 * ey) * freq * (ey >= 9 ? 1.5 : 1));
      const r = es.next();
      const day = es.int(0, 5), len = es.int(1, 4) * TICKS_PER_DAY, mult = es.range(0, 0.35);
      if (r < p) {
        const start = t0 + day * TICKS_PER_DAY + es.int(0, 20);
        this.add({ kind: 'neighbour', start, end: start + len, warn: start, severity: 1, mult });
      }
    }
    // Festival (summer), weeks of warning
    if (sIdx === 1) {
      const r = es.next();
      const town = es.pick(['millbrook', 'ashford', 'fernhollow']);
      const day = es.int(1, 5);
      if (r < 0.55) {
        const start = t0 + day * TICKS_PER_DAY;
        this.add({ kind: 'festival', start, end: start + TICKS_PER_DAY, warn: Math.max(0, t0 - TICKS_PER_SEASON / 2), severity: 1.35, target: town });
      }
    }
    // Squirrel in the substation
    {
      const r = es.next();
      const town = es.pick(['millbrook', 'ashford', 'fernhollow', 'kilnworks']);
      const at = t0 + es.int(0, TICKS_PER_SEASON - 8);
      const len = es.int(2, 6);
      if (r < Math.min(0.3, (0.04 + 0.014 * ey) * freq)) this.add({ kind: 'squirrel', start: at, end: at + len, warn: at, severity: 1, target: town });
    }
    // Eclipse: fixed date, year 7 summer, day 3 noon
    if (s === 6 * 4 + 1) {
      const at = t0 + 2 * TICKS_PER_DAY + 12;
      this.add({ kind: 'eclipse', start: at, end: at + 1, warn: 0, severity: 1 });
    }
    // Connection requests (a year's notice)
    for (const c of this.connectionPlan) {
      if (c.season === s) {
        const at = t0 + es.int(0, 3) * TICKS_PER_DAY;
        this.add({ kind: 'connection', start: at, end: at + TICKS_PER_SEASON, warn: at, severity: 1, target: c.node, connectAt: at + TICKS_PER_YEAR_CONST });
      }
    }
  }

  // --- accessors
  gasPrice(t: number): number {
    this.ensure(t);
    return this.gasDaily[Math.floor(t / TICKS_PER_DAY)];
  }

  /** Neighbour's import price multiplier and availability (0..1). Same weather as us. */
  neighbour(t: number): { price: number; avail: number; exportPrice: number } {
    this.ensure(t);
    const temp = this.temp[t];
    let price = infl(t) * P.importBase * (1 + 0.035 * Math.max(0, 5 - temp)) * (1 + 0.02 * Math.max(0, temp - 27));
    let avail = 1;
    if (this.stillCold[t]) {
      price *= 3;
      avail = 0.3;
    } else if (temp < -4) {
      price *= 1.6;
      avail = 0.6;
    }
    if (temp > 30) {
      price *= 1.5;
      avail = Math.min(avail, 0.7);
    }
    // gas price feeds the neighbour too
    price *= 0.6 + 0.4 * (this.gasPrice(t) / (P.gasBase * infl(t)));
    for (const e of this.eventsAt(t)) if (e.kind === 'neighbour') avail = Math.min(avail, e.mult ?? 0);
    // Electrification later in the run makes the neighbour tighter as well
    const year = Math.floor(t / (TICKS_PER_SEASON * 4)) + 1;
    if (year >= 9 && temp < 0) avail *= 0.85;
    return { price, avail, exportPrice: price * P.exportFrac };
  }

  eventsAt(t: number): WorldEvent[] {
    const out: WorldEvent[] = [];
    for (const e of this.events) if (t >= e.start && t < e.end) out.push(e);
    return out;
  }

  /** Forecast of a weather variable for hour h, as issued at time `now`. Converges to truth. */
  forecast(v: 'temp' | 'wind' | 'cloud', h: number, now: number): { mid: number; lo: number; hi: number } {
    this.ensure(h);
    const lead = Math.max(0, h - now);
    const truth = this[v][h];
    if (lead === 0) return { mid: truth, lo: truth, hi: truth };
    const k = Math.pow(lead / 72, 0.85);
    const day = Math.floor(h / TICKS_PER_DAY);
    const issue = Math.floor(now / 6); // forecasts re-issued every 6 hours
    const vi = v === 'temp' ? 1 : v === 'wind' ? 2 : 3;
    const z = 0.8 * hnormal(this.seed, SALT.forecast, vi, day) + 0.6 * hnormal(this.seed, SALT.forecast, vi, day, issue);
    if (v === 'temp') {
      const sd = 3.2 * k;
      const mid = truth + sd * z;
      return { mid, lo: mid - sd, hi: mid + sd };
    }
    if (v === 'wind') {
      const sd = 0.45 * k;
      const mid = truth * Math.exp(sd * z);
      return { mid, lo: mid * Math.exp(-sd), hi: mid * Math.exp(sd) };
    }
    const sd = 0.28 * k;
    const clamp = (x: number) => Math.min(1, Math.max(0, x));
    const mid = clamp(truth + sd * z);
    return { mid, lo: clamp(mid - sd), hi: clamp(mid + sd) };
  }

  outlook(season: number): SeasonOutlook {
    this.ensure((season + 1) * TICKS_PER_SEASON);
    return this.outlooks[season];
  }

  /** Random but player-independent per-town growth jitter for a year. */
  growthJitter(node: string, year: number): number {
    let h = 0;
    for (let i = 0; i < node.length; i++) h = (h * 31 + node.charCodeAt(i)) | 0;
    return hnormal(this.seed, SALT.growth, h, year);
  }

  rand(...xs: number[]): number {
    return hrand(this.seed, ...xs);
  }
}

const TICKS_PER_YEAR_CONST = TICKS_PER_SEASON * 4;
