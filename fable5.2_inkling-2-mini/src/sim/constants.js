// Central game parameters. Values are design starting values; balance pass
// may tune them (see NOTES.md).

export const TICKS_PER_DAY = 24;
export const DAYS_PER_SEASON = 6;
export const SEASONS_PER_YEAR = 4;
export const TICKS_PER_SEASON = TICKS_PER_DAY * DAYS_PER_SEASON; // 144
export const TICKS_PER_YEAR = TICKS_PER_SEASON * SEASONS_PER_YEAR; // 576
export const YEARS_PER_CHARTER = 16;
export const TICKS_PER_CHARTER = TICKS_PER_YEAR * YEARS_PER_CHARTER;

export const TICKS_PER_SEC_NORMAL = 4;

export const START_CASH = 6_000_000;
export const START_APPROVAL = 65;
export const START_PRICE = 60; // per MWh

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

// Plant types
export const PLANT_TYPES = {
  coal:     { size: 200, cost: 9_000_000, build_seasons: 6, upkeep: 1_000_000, running: 20, rampPerTick: 0.10, minOutput: 0.40, life: 30, refurbFactor: 0.4, refurbLife: 0.5 },
  gas:      { size: 100, cost: 2_500_000, build_seasons: 2, upkeep: 250_000, running: null, rampPerTick: 1.0, minOutput: 0, life: 25, refurbFactor: 0.4, refurbLife: 0.5 },
  nuclear:  { size: 300, cost: 30_000_000, build_seasons: 12, upkeep: 2_400_000, running: 6, rampPerTick: 0.25, minOutput: 0.80, life: 40, refurbFactor: 0.4, refurbLife: 0.5 },
  hydro:    { size: 120, cost: 10_000_000, build_seasons: 8, upkeep: 400_000, running: 0, rampPerTick: 1.0, minOutput: 0, life: 60, refurbFactor: 0.4, refurbLife: 0.5 },
  wind:     { size: 100, cost: 5_000_000, build_seasons: 3, upkeep: 300_000, running: 0, rampPerTick: 2.0, minOutput: 0, life: 25, refurbFactor: 0.4, refurbLife: 0.5 },
  solar:    { size: 100, cost: 3_000_000, build_seasons: 2, upkeep: 150_000, running: 0, rampPerTick: 4.0, minOutput: 0, life: 25, refurbFactor: 0.4, refurbLife: 0.5 },
  battery:  { size: 50, cost: 3_000_000, build_seasons: 1, upkeep: 100_000, running: 0, rampPerTick: 8.0, minOutput: 0, life: 15, refurbFactor: 0.4, refurbLife: 0.5, capacityMWh: 200 },
  pumped:   { size: 100, cost: 9_000_000, build_seasons: 8, upkeep: 300_000, running: 0, rampPerTick: 4.0, minOutput: 0, life: 50, refurbFactor: 0.4, refurbLife: 0.5, capacityMWh: 800 },
};

export const SEASON_OF_YEAR = { spring: 0, summer: 1, autumn: 2, winter: 3 };

// Storage economics
export const STORAGE_RELEASE_BASE = 25;   // per MWh mid-level
export const STORAGE_RELEASE_LOW = 80;    // per MWh near empty
export const STORAGE_CHARGE_PRICE = 30;   // per MWh charge trigger price
export const BATTERY_EFFICIENCY = 0.85;
export const PUMPED_EFFICIENCY = 0.75;

export const RESERVOIR_RELEASE_BASE = 15; // near full
export const RESERVOIR_RELEASE_LOW = 100; // near empty
export const RESERVOIR_CAPACITY = 2000;   // MWh of water ≈ 1.4 days at full output
export const RESERVOIR_MAX_FLOW_SHARE = 0.95; // dam cannot draw more than this of stored energy per tick per... see game

// Emergency reserve: fraction of storage energy held in reserve
export const EMERGENCY_RESERVE_FRAC = 0.25;
// reserve release cost
export const RESERVE_RELEASE_PRICE = 250;

// Interconnector
export const INTERCONNECTOR_CAPACITY = 80;
export const IMPORT_PRICE_BASE = 55;
export const EXPORT_PRICE_BASE = 40;
// Region-wide cold snap: imports get dearer and scarcer (design: neighbours
// hammered by the same cold — unreliable exactly when the player most needs them)
export const IMPORT_PRICE_COLD_MULTIPLIER = 2.0;
export const COLD_SNAP_IMPORT_FRAC = 0.4;   // import cap during cold snap, as a fraction

// Fuel
export const GAS_PRICE_BASE = 48;          // annual-average per MWh
export const COAL_PRICE_BASE = 20;         // per MWh (stable)
export const GAS_WINTER_MULTIPLIER = 1.18;
export const GAS_CRISIS_MULTIPLIER = 3.0;
export const GAS_SHORTAGE_CAP_FRAC = 0.5;   // gas-plant supply cap during a gas shortage

// Demand / growth
export const ELLECTRIFICATION_START_YEAR = 9; // electrification begins

// Approval & fair price
export const APPROVAL_BLACKOUT_BASE = 4;   // per lost GWh per season (tuning)
export const FAIR_PRICE_BASE = START_PRICE;

// Money
export const CREDIT_LIMIT_LAST_YEAR_INCOME_MULTIPLIER = 1.5;
export const INTEREST_BASE = 0.04;
export const INTEREST_FRAC_OVER_LIMIT = 0.12;

// Festival/eclipse charm
export const ECLIPSE_FIXED_DATE = { year: 4, season: 2, seasonDay: 3, hour: 12 };

// Repair crews
export const REPAIR_CREW_YEARLY_COST = 250_000;
export const REPAIR_HOURS_PER_TICK = 0.5; // half a repair per tick (~2h)

// Hardening
export const BURIED_LINE_COST_PER_KM = 30_000; // per line-length unit (arbitrary)
export const WINTERISE_COST = 150_000;    // per plant
export const VEGETATION_YEARLY_COST = 150_000;

// Score
export const SCORE_SERVICE_PER_GWH = 1;
export const SCORE_LOST_LOAD_PER_GWH = -20;
export const SCORE_CHARTER_BONUS = 1000;

// Blackout / approval approval consequences
export const APPROVAL_LOSS_PER_LOST_GWH = 0.4;
export const APPROVAL_BLACKOUT_WINTER_MULT = 1.5;
export const APPROVAL_GAIN_CLEAN_SEASON = 6;
export const APPROVAL_GAIN_BELOW_FAIR = 1;   // per half-gap per season (tune)
export const APPROVAL_PRICE_GAP_COST = 1.2;  // per $10 above fair per season

// Fair price drift
export const FAIR_PRICE_DRIFT_PER_YEAR = 1.5; // upward drift per year

// Events
export const EVENT_START_YEAR = 1;
