import type { Mode, PlantType } from './params';

export const SAVE_VERSION = 3;

export type UnitStatus = 'building' | 'online' | 'mothballed' | 'reactivating' | 'refurbishing' | 'retired';

export interface Unit {
  id: number;
  type: PlantType;
  node: string;
  name: string;
  mw: number;
  energy: number; // storage / reservoir size, MWh
  status: UnitStatus;
  buildLeft: number; // ticks
  buildTotal: number;
  costLeft: number; // M still to pay during construction
  ageTicks: number;
  life: number; // years
  output: number; // MW last tick (storage: + discharge, - charge)
  stored: number; // MWh
  tripUntil: number;
  maintSeason: number; // 0..3 or -1 to skip
  maintUntil: number;
  maintRiskYear: number; // year in which skipped maintenance raises risk
  maintDoneYear: number;
  winterised: boolean;
  savePref: number; // -1 (use freely) .. +1 (save)
  statusUntil: number; // for reactivating / refurbishing
  refurbs: number;
  spilled: number; // MWh this season (hydro)
}

export interface Line {
  id: string;
  a: string;
  b: string;
  mw: number;
  km: number;
  buried: boolean;
  /** permanently damaged, waits for a repair crew */
  damaged: boolean;
  damageCause: string;
  repairLeft: number; // ticks of crew work left
  /** temporarily switched off (wildfire, squirrel) until tick */
  offUntil: number;
  offCause: string;
  flow: number; // signed MW a->b last tick
  builtAt: number;
}

export interface Consumer {
  id: string;
  active: boolean;
  scale: number; // growth multiplier applied to basePeak, at the start of the current year
  growth: number; // growth rate for the current year
  grievance: number;
  interruptible: boolean;
  demand: number; // last tick MW
  served: number;
  darkHours: number; // current blackout episode length
  litHours: number; // hours since last shortfall
  cause: string; // last shortfall cause
  joinedTick: number;
}

export interface Ledger {
  cash: Record<string, number>;
  approval: Record<string, number>;
}

export interface HistPoint {
  t: number;
  demand: number;
  served: number;
  unserved: number;
  bySource: Record<string, number>; // coal, gas, nuclear, hydro, wind, solar, storage, imports
  charge: number;
  exports: number;
  spill: number;
}

export interface Notice {
  tick: number;
  text: string;
  kind: 'info' | 'warn' | 'bad' | 'good';
  major: boolean;
  eventId?: number;
}

export interface Blackout {
  start: number;
  end: number;
  mwh: number;
  towns: string[];
  cause: string;
}

export interface Request {
  eventId: number;
  node: string;
  arrive: number;
  decideBy: number;
  connectAt: number;
  decision: 'pending' | 'accept' | 'refuse';
  connected: boolean;
}

export interface GameState {
  version: number;
  seed: number;
  mode: Mode;
  tick: number;
  cash: number;
  price: number;
  fair: number;
  gasEma: number;
  approval: number;
  lowSeasons: number;
  overLimitTicks: number;
  creditLimit: number;
  lastYearIncome: number;
  yearIncome: number;
  units: Unit[];
  lines: Line[];
  consumers: Consumer[];
  nextUnitId: number;
  nextLineId: number;
  crews: number;
  repairQueue: string[];
  crewWork: Record<string, string>; // crew index -> line id being repaired
  vegetation: boolean;
  floodWalls: string[];
  gasFixNext: boolean;
  gasFixedPrice: number | null;
  coalStock: number; // MWh of fuel
  coalStockDays: number;
  conservationUntil: number;
  conservationCooldownUntil: number;
  shedOrder: string[] | null; // first = shed first
  requests: Request[];
  priceRef: { t: number; price: number }[]; // recent price history for sudden-rise check
  riseCharged: number;
  score: number;
  seasonScore: number[]; // per season
  yearScore: number[];
  ledger: Ledger; // current season
  lastLedger: Ledger;
  history: HistPoint[]; // last 48 hours
  notices: Notice[];
  seenEvents: number[]; // events already announced / started / ended
  eventFlags: Record<string, number>; // misc per-event flags (e.g. unserved during)
  ended: null | { reason: 'fired' | 'bankrupt' | 'charter'; tick: number; text: string };
  overtime: boolean;
  stats: {
    delivered: number; // MWh
    unserved: number; // MWh
    seasonDelivered: number;
    seasonUnserved: number;
    mix: Record<string, number>; // MWh by source
    blackouts: Blackout[];
    current: Blackout | null;
    worst: Blackout | null;
    firstBlackoutTick: number;
    winterTight: Record<number, number>; // year -> min margin fraction in winter
    peakDemand: number;
    yearDemandPeak: Record<number, number>;
    yearUnserved: Record<number, number>;
    gasSpend: number;
    builtTypes: Record<string, number>;
  };
  tutorial: { step: number; done: boolean; skipped: boolean };
}
