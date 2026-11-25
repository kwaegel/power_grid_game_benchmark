// One in-game day = 12 real seconds at 1x speed  =>  2 game-hours per real second.
export const HOURS_PER_REAL_SEC = 2;

export const YEAR_DAYS = 120; // 12 months x 10 days
export const MONTH_DAYS = 10;
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const PLOTS = 8;

export const START = {
  funds: 1200,
  stability: 100,
  baseDemand: 28, // MW
};

export const REV_PER_MWH = 0.4;
export const SELL_REFUND = 0.4;

// Growth applied to base demand at the start of each month: 3%/month in year 1, +1.5% per extra year.
export const GROWTH_BASE = 0.03;
export const GROWTH_PER_YEAR = 0.015;

// Stability: per game-hour.
export const STAB_LOSS_PER_H = 30 / 24; // scaled by (shortageFrac ^ 0.7)
export const STAB_REGEN_PER_H = 8 / 24; // when covering >= 102% of demand

// Pollution: +0.001 per MWh of coal output, -0.3/day natural cleaning.
export const POLLUTION_PER_MWH = 0.001;
export const POLLUTION_DECAY_PER_DAY = 0.3;
export const SMOG_THRESHOLD = 50;

// Disasters: base daily chance of a new regional event, grows per year.
export const EVENT_CHANCE_BASE = 0.05;
export const EVENT_CHANCE_PER_YEAR = 0.02;
export const EVENT_CHANCE_MAX = 0.13;
export const EVENT_LEAD_DAYS = [2, 4]; // event announced 2-4 days ahead

// Per-plant failure chances per day (breakdowns), nuclear refuelling outages.
export const BREAK_CHANCE = 0.012;
export const BREAK_CHANCE_PER_YEAR = 0.004;
export const NUCLEAR_REFUEL_CHANCE = 0.02;

export const PLANTS = {
  solar: {
    name: "Sunny Slab",
    cap: 20,
    cost: 350,
    fuel: 0,
    maint: 10,
    key: "1",
    desc: "Free when the sun is out, nothing at night or under heavy cloud. Great for the day shift.",
  },
  wind: {
    name: "Breezy Bob",
    cap: 15,
    cost: 300,
    fuel: 0,
    maint: 10,
    key: "2",
    desc: "Free, day and night, but the wind is moody. Storms slow him down a lot.",
  },
  coal: {
    name: "Coal Puff",
    cap: 40,
    cost: 250,
    fuel: 0.28,
    maint: 30,
    key: "3",
    desc: "Cheap and steady, but puffs pollution. High pollution brings smog days that halve his output.",
  },
  gas: {
    name: "Gas Guppy",
    cap: 25,
    cost: 400,
    fuel: 0.35,
    maint: 40,
    key: "4",
    desc: "Your insurance plant. Costly to run, so he idles — but he covers peaks and emergencies.",
  },
  nuclear: {
    name: "Glow Dome",
    cap: 80,
    cost: 1200,
    fuel: 0.08,
    maint: 120,
    key: "5",
    desc: "Huge, cheap, clean. Occasionally takes a day to refuel — it warns you two days ahead.",
  },
  battery: {
    name: "Zippy Cell",
    cap: 30,
    cost: 500,
    fuel: 0,
    maint: 10,
    energy: 50, // MWh stored
    key: "6",
    desc: "Soothes up to 50 MWh from surplus power and gives it back when things run tight.",
  },
};

export const BUILD_ORDER = ["solar", "wind", "coal", "gas", "nuclear", "battery"];

// Weather kinds (per day).
export const WEATHER = ["sunny", "cloudy", "rain", "storm", "hot", "cold"];

export const EVENT_LABELS = {
  heat: "heat wave",
  cold: "cold snap",
  storm: "storm",
  fuel: "fuel spike",
  refuel: "refuelling",
  break: "breakdown",
  smog: "smog day",
};
