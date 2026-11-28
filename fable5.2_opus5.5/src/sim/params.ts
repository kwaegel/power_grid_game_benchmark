// All tunable numbers live here. Starting values come from the design document; changes made
// during balancing are listed in NOTES.md.

export const TICKS_PER_DAY = 24;
export const DAYS_PER_SEASON = 6;
export const TICKS_PER_SEASON = TICKS_PER_DAY * DAYS_PER_SEASON; // 144
export const SEASONS_PER_YEAR = 4;
export const TICKS_PER_YEAR = TICKS_PER_SEASON * SEASONS_PER_YEAR; // 576
export const CHARTER_YEARS = 16;
export const SEASON_NAMES = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;

export type PlantType = 'coal' | 'gas' | 'nuclear' | 'hydro' | 'wind' | 'solar' | 'battery' | 'pumped';
export const PLANT_TYPES: PlantType[] = ['coal', 'gas', 'nuclear', 'hydro', 'wind', 'solar', 'battery', 'pumped'];

export type SiteTrait = 'ridge' | 'coast' | 'plain' | 'river' | 'hill' | 'town';

export interface PlantSpec {
  name: string;
  mw: number;
  /** MWh for storage, reservoir size for hydro */
  energy: number;
  cost: number; // M
  buildSeasons: number;
  upkeep: number; // M per year
  runCost: number; // per MWh (gas uses live gas price)
  rampFrac: number; // fraction of capacity per hour
  minFrac: number; // minimum stable output while online
  life: number; // design life, years
  tripPerHour: number; // base breakdown probability per hour
  needsMaintenance: boolean;
  thermal: boolean;
  allowed: (traits: SiteTrait[], isTown: boolean) => boolean;
}

const any = () => true;

export const PLANTS: Record<PlantType, PlantSpec> = {
  coal: {
    name: 'Coal', mw: 200, energy: 0, cost: 9, buildSeasons: 6, upkeep: 1.8, runCost: 24,
    rampFrac: 0.1, minFrac: 0.4, life: 30, tripPerHour: 0.0001, needsMaintenance: true, thermal: true, allowed: any,
  },
  gas: {
    name: 'Gas', mw: 100, energy: 0, cost: 2.5, buildSeasons: 2, upkeep: 0.45, runCost: 48,
    rampFrac: 1, minFrac: 0, life: 25, tripPerHour: 0.0002, needsMaintenance: true, thermal: true, allowed: any,
  },
  nuclear: {
    name: 'Nuclear', mw: 300, energy: 0, cost: 24, buildSeasons: 12, upkeep: 4.32, runCost: 6,
    rampFrac: 0.05, minFrac: 0.8, life: 40, tripPerHour: 0.0003, needsMaintenance: true, thermal: true,
    allowed: (t, town) => !town && (t.includes('coast') || t.includes('river')),
  },
  hydro: {
    name: 'Hydro dam', mw: 120, energy: 7000, cost: 8, buildSeasons: 8, upkeep: 0.45, runCost: 0,
    rampFrac: 1, minFrac: 0, life: 60, tripPerHour: 0.0002, needsMaintenance: true, thermal: false,
    allowed: (t) => t.includes('river'),
  },
  wind: {
    name: 'Wind farm', mw: 100, energy: 0, cost: 5, buildSeasons: 3, upkeep: 0.54, runCost: 0,
    rampFrac: 1, minFrac: 0, life: 22, tripPerHour: 0.0001, needsMaintenance: false, thermal: false, allowed: any,
  },
  solar: {
    name: 'Solar farm', mw: 100, energy: 0, cost: 3, buildSeasons: 2, upkeep: 0.27, runCost: 0,
    rampFrac: 1, minFrac: 0, life: 25, tripPerHour: 0.00005, needsMaintenance: false, thermal: false, allowed: any,
  },
  battery: {
    name: 'Battery', mw: 50, energy: 200, cost: 3, buildSeasons: 1, upkeep: 0.18, runCost: 0,
    rampFrac: 1, minFrac: 0, life: 15, tripPerHour: 0.0001, needsMaintenance: false, thermal: false, allowed: any,
  },
  pumped: {
    name: 'Pumped storage', mw: 100, energy: 800, cost: 7, buildSeasons: 8, upkeep: 0.35, runCost: 0,
    rampFrac: 1, minFrac: 0, life: 60, tripPerHour: 0.0001, needsMaintenance: false, thermal: false,
    allowed: (t) => t.includes('hill'),
  },
};

export const P = {
  startCash: 6,
  startPrice: 60,
  startApproval: 65,
  startFair: 60,

  // Demand
  growthPerYear: 0.06,
  growthSpread: 0.015, // per-town per-year jitter (std dev)
  coldThreshold: 5,
  coldPerDeg: 0.02,
  hotThreshold: 25,
  hotPerDeg: 0.025,
  homeElasticity: -0.2,
  factoryElasticity: -0.45,
  elasticityRef: 60,
  demandNoise: 0.025,
  electrifyStartYear: 9,
  electrifyWinterPerYear: 0.007, // extra winter demand per year after start
  electrifyEveningPerYear: 0.007, // extra evening-peak sharpening per year after start
  conservationCut: 0.05,
  conservationApprovalCost: 1,

  // Money
  creditMultiple: 1.5,
  initialCreditBase: 9, // stands in for "last year's income" in year 1
  interestBase: 0.05,
  interestSlope: 0.1,
  constructionDeposit: 0.25,
  mothballUpkeepFrac: 0.2,
  refurbishCostFrac: 0.4,
  refurbishSeasons: 1,
  crewCostPerYear: 0.3,
  vegetationCostPerYear: 0.25,
  interruptibleRetainer: 0.35, // M per year per factory
  interruptibleValue: 150,
  winteriseCost: 0.3,
  floodWallCost: 1.0,
  gasFixPremium: 0.15,
  coalDeliveryDays: 2, // how many days of full burn delivered per day of deliveries
  defaultCoalStockDays: 10,

  // Lines
  lineBaseCost: 0.3,
  linePerKmPer100: 0.025,
  lineUpgradeStep: 100,
  lineUpgradeBase: 0.15,
  lineUpgradePerKm: 0.018,
  buryPerKm: 0.07,
  lineRangeKm: 50,
  repairBaseHours: 6,
  repairPerKm: 0.5,

  // Dispatch
  voll: 10000,
  emergencyCost: 1000,
  mustRunCost: 100000,
  spillCost: 0.01,

  // Fair price & approval
  fairDriftPerYear: 0.025,
  inflation: 0.025, // all costs rise this much per year (added rule, see NOTES.md)
  fairFuelLagSeasons: 3, // time constant for following fuel costs
  fairFuelWeight: 0.35,
  priceAbovePerSeason: 45, // approval per season per 100% above fair
  priceBelowPerSeason: 22.5, // half rate
  priceBelowCapPerSeason: 4,
  suddenRiseThreshold: 0.12, // rise over a week as fraction of price
  suddenRisePenalty: 30, // per 100% of rise above threshold
  blackoutBase: 0.35,
  blackoutDurationScale: 3,
  blackoutWinterMult: 1.5,
  grievanceDecayPerYear: 0.35,
  smokePerSeason: 1.5,
  nuclearAnnouncePenalty: 8,
  nuclearNearKm: 30,
  refuseConnectionPenalty: 6,
  cleanSeasonBonus: 2.5,
  disasterHandledBonus: 3,
  fireThreshold: 15,
  permitSlowBelow: 50,

  // Score
  scoreServicePerGWh: 1,
  scoreLostPerGWh: 20,
  charterBonus: 1000,

  // Fuel & neighbour
  gasBase: 48,
  gasWinterPremium: 0.15,
  gasCrisisMult: 3,
  gasCrisisSupplyCap: 0.5, // share of gas plant output the network can fuel during the major crisis
  coalPrice: 24,
  importBase: 62,
  exportFrac: 0.5,
  interconnectorMW: 80,
};

/** Cost multiplier for general inflation at tick t. */
export function infl(t: number): number {
  return Math.pow(1 + P.inflation, t / TICKS_PER_YEAR);
}

export type Mode = 'cosy' | 'standard' | 'stormy';
export interface ModeSpec {
  growth: number;
  eventFreq: number;
  eventSeverity: number;
  cash: number;
  eventYearShift: number; // years added to the "effective year" for event escalation
}
export const MODES: Record<Mode, ModeSpec> = {
  cosy: { growth: 0.04, eventFreq: 0.6, eventSeverity: 0.7, cash: 12, eventYearShift: -2 },
  standard: { growth: P.growthPerYear, eventFreq: 1, eventSeverity: 1, cash: P.startCash, eventYearShift: 0 },
  stormy: { growth: 0.075, eventFreq: 1.35, eventSeverity: 1.25, cash: P.startCash, eventYearShift: 3 },
};
