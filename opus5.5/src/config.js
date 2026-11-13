// All the tunable numbers live here so balance passes touch one file.

export const GRID_W = 16;
export const GRID_H = 10;
export const DAYS_PER_SEASON = 10;
export const DAYS_PER_YEAR = DAYS_PER_SEASON * 4;
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
export const MS_PER_HOUR = 220; // real-time at 1x speed: one day ~5.3 s, one season ~53 s
export const SPEEDS = [1, 2, 4];

export const PRICE_PER_MWH = 1.0; // what towns pay for each MWh delivered
export const START_MONEY = 1800;
export const START_HAPPINESS = 75;
export const DEBT_LIMIT = -1500; // below this the bank shuts you down
export const MW_PER_TOWN_SIZE = 10; // a size-1 town's typical peak demand, before season and time of day
export const IMPORT_MW_FRACTION = 0.2; // emergency imports can cover at most this share of demand
export const IMPORT_PRICE = 2.4; // per MWh; buying is always a loss, so it's a safety net, not a strategy

// Hourly demand shape (multiplier of town base). Index = hour of day.
export const DAILY = {
  normal: [0.55, 0.5, 0.48, 0.48, 0.5, 0.6, 0.75, 0.9, 0.95, 0.9, 0.88, 0.88, 0.9, 0.88, 0.86, 0.88, 0.95, 1.05, 1.15, 1.15, 1.05, 0.9, 0.75, 0.62],
  // summer: air conditioning pushes the hump into the afternoon
  summer: [0.55, 0.5, 0.48, 0.47, 0.48, 0.55, 0.66, 0.78, 0.86, 0.92, 0.98, 1.04, 1.1, 1.14, 1.16, 1.16, 1.14, 1.1, 1.08, 1.04, 0.96, 0.84, 0.72, 0.6],
  // winter: dark mornings and heaters give two sharp peaks
  winter: [0.62, 0.57, 0.55, 0.55, 0.58, 0.7, 0.92, 1.08, 1.05, 0.92, 0.86, 0.84, 0.84, 0.82, 0.82, 0.88, 1.0, 1.15, 1.2, 1.17, 1.08, 0.94, 0.8, 0.68],
};
// Seasonal demand multiplier at the middle of each season; days in between are interpolated.
export const SEASON_DEMAND = [0.85, 1.05, 0.92, 1.22];

// Sun: [sunrise, sunset, peak intensity]
export const SUN = [[6, 19, 0.85], [5, 21, 1.0], [6.5, 18.5, 0.68], [8, 16.5, 0.42]];
export const SEASON_CLOUD = [0.4, 0.22, 0.45, 0.55];
export const SEASON_WIND = [0.62, 0.42, 0.68, 0.78];
export const HYDRO_FLOW = [1.35, 0.6, 0.8, 0.7];

export const TERRAIN = {
  grass: { name: 'Meadow', build: true },
  hill: { name: 'Hills', build: true },
  forest: { name: 'Forest', build: true, clearCost: 150 },
  river: { name: 'River', build: false },
  sea: { name: 'Sea', build: false },
  town: { name: 'Town', build: false },
};
export const FOREST_CLEAR_HAPPINESS = 2;

// Plant definitions. cap = MW; cost & upkeep in coins; upkeep is per day; fuel per MWh.
// ramp = fraction of capacity it can change per hour; min = minimum stable output when running.
export const PLANTS = {
  coal: {
    name: 'Old Smoky', kind: 'Coal plant', cap: 40, cost: 1500, upkeep: 190, fuel: 0.4, ramp: 0.1, min: 0.35,
    build: 3, smog: 1.0, aging: 0.35, terrain: ['grass', 'hill', 'forest'],
    blurb: 'Big, steady and cheap to buy. Slow to ramp, so it struggles with evening peaks. Smoke upsets people more every year, and carbon tax arrives in Year 2.',
    tags: ['+ steady day & night', '+ cheap per MW', '− slow to ramp', '− smoky, taxed later'],
  },
  gas: {
    name: 'Puffer', kind: 'Gas turbine', cap: 25, cost: 900, upkeep: 85, fuel: 0.6, ramp: 1, min: 0,
    build: 2, smog: 0.45, aging: 0.3, terrain: ['grass', 'hill', 'forest'],
    blurb: 'Switches on instantly, which makes it great for peaks and emergencies. Fuel is pricey and gas prices swing.',
    tags: ['+ instant ramp', '+ quick to build', '− pricey fuel', '− gas price shocks'],
  },
  solar: {
    name: 'Sunflower Farm', kind: 'Solar farm', cap: 22, cost: 1000, upkeep: 42, fuel: 0, ramp: 1, min: 0,
    build: 2, smog: 0, aging: 0.15, terrain: ['grass', 'hill', 'forest'],
    blurb: 'Free, clean power while the sun shines. Strong in summer, weak in winter, nothing at night.',
    tags: ['+ no fuel, no smoke', '+ great in summer', '− zero at night', '− weak in winter'],
  },
  wind: {
    name: 'Pinwheel', kind: 'Wind turbine', cap: 18, cost: 1100, upkeep: 50, fuel: 0, ramp: 1, min: 0,
    build: 2, smog: 0, aging: 0.25, terrain: ['grass', 'hill', 'forest'],
    blurb: 'Free, clean power that comes and goes with the breeze. Windiest in winter. Hills and coast give a big boost. Storms can hurt it.',
    tags: ['+ no fuel, no smoke', '+ windy winters', '− unpredictable', '− storm-prone'],
  },
  hydro: {
    name: 'Splashy Dam', kind: 'Hydro dam', cap: 28, cost: 2000, upkeep: 85, fuel: 0, ramp: 1, min: 0,
    build: 4, smog: 0, aging: 0.1, terrain: ['river'],
    blurb: 'Stores river water and releases it on demand. Clean and flexible, but only on river tiles. Its reservoir fills fastest in spring and runs low in droughts.',
    tags: ['+ clean & flexible', '+ stores water', '− river tiles only', '− droughts & floods'],
  },
  battery: {
    name: 'Snack Battery', kind: 'Battery', cap: 15, energy: 60, eff: 0.85, cost: 1000, upkeep: 38, fuel: 0, ramp: 1, min: 0,
    build: 1, smog: 0, aging: 0.2, terrain: ['grass', 'hill', 'forest'],
    blurb: 'Soaks up spare power and gives it back at peaks (15 MW for up to 4 hours). Makes no energy on its own.',
    tags: ['+ shaves peaks', '+ pairs with solar', '− stores, doesn\'t make', '− 15% lost in storage'],
  },
  nuclear: {
    name: 'Atom Bun', kind: 'Nuclear plant', cap: 110, cost: 12000, upkeep: 450, fuel: 0.08, ramp: 0.03, min: 0.6,
    build: 10, smog: 0, aging: 0.2, terrain: ['grass', 'hill'], needsWater: true, unlockYear: 1,
    blurb: 'Huge, clean, round-the-clock power. Very expensive, slow to build, barely ramps, and shuts down after earthquakes. Needs a river or the sea next to it for cooling.',
    tags: ['+ huge & clean', '+ cheap fuel', '− very expensive', '− inflexible'],
  },
};
export const PLANT_ORDER = ['coal', 'gas', 'solar', 'wind', 'hydro', 'battery', 'nuclear'];
export const SOURCE_ORDER = ['nuclear', 'coal', 'hydro', 'wind', 'solar', 'gas', 'battery', 'import'];
export const SOURCE_COLORS = {
  nuclear: '#c7a6e8', coal: '#a99a96', hydro: '#7ec4e8', wind: '#9fe0c9', solar: '#ffd36e',
  gas: '#f6a77f', battery: '#f59ac0', import: '#c9c9d6',
};
export const SOURCE_LABELS = {
  nuclear: 'Nuclear', coal: 'Coal', hydro: 'Hydro', wind: 'Wind', solar: 'Solar', gas: 'Gas', battery: 'Battery', import: 'Import',
};

export const WEATHERPROOF_COST = 0.3; // fraction of build cost
export const WEATHERPROOF_DAMAGE = 0.4; // damage multiplier when weatherproofed
export const REPAIR_COST = 0.45; // fraction of build cost for a full 0->100 repair
export const DEMOLISH_REFUND = 0.25;
export const OFF_UPKEEP = 0.35; // mothballed plants still cost this share of upkeep

// Difficulty curve; `y` is the zero-based year.
export const DIFFICULTY = {
  inflation: (y) => 1 + 0.1 * y, // build/repair/choice costs
  carbonTax: (y) => Math.max(0, 0.1 * y), // per MWh of coal (gas pays half)
  eco: (y) => 0.5 + 0.35 * y, // how much people mind smoke
  expectation: (y) => 1 + 0.3 * y, // how much people mind blackouts
  severity: (y) => 1 + 0.5 * y, // disaster strength
  eventGap: (y) => Math.max(2, 8 - 1.4 * y), // average days between disasters
  townGrowth: (y) => 0.013 * (1 + 0.3 * y + 0.08 * y * y), // size added per town per day
  gasDrift: (y) => 1 + 0.06 * y,
};

// Disasters. `seasons` = weight in [spring, summer, autumn, winter].
export const EVENTS = {
  heatwave: {
    name: 'Heatwave', seasons: [0.4, 3, 0.5, 0], dur: [3, 4], warn: 2,
    desc: 'Scorching days ahead! Air conditioners will hum all afternoon, and warm rivers make coal and nuclear plants run below full power.',
    effect: 'Demand way up, coal & nuclear −15%.',
    choices: [
      { id: 'centers', label: 'Open cooling centers', cost: 250, desc: 'Demand −10% during the heatwave.' },
      { id: 'appeal', label: 'Ask folks to save power', happiness: -5, desc: 'Demand −15%, but people grumble (−5 happiness).' },
      { id: 'ride', label: 'Ride it out', desc: 'No cost. Hope you have spare capacity.' },
    ],
  },
  coldsnap: {
    name: 'Cold Snap', seasons: [0.2, 0, 0.7, 3], dur: [3, 5], warn: 2,
    desc: 'An icy front is rolling in. Heaters everywhere, snow on the solar panels, and gas prices will jump.',
    effect: 'Demand way up, solar −40%, gas price ×1.8.',
    choices: [
      { id: 'blankets', label: 'Hand out cozy blankets', cost: 300, desc: 'Demand −10% during the cold snap.' },
      { id: 'contract', label: 'Lock in a gas contract', cost: 350, desc: 'Gas price stays normal during the cold snap.' },
      { id: 'ride', label: 'Ride it out', desc: 'No cost.' },
    ],
  },
  storm: {
    name: 'Big Storm', seasons: [1, 0.3, 2, 1.5], dur: [1, 2], warn: 2, region: 3,
    desc: 'A big storm is heading for the circled area. Strong winds can damage turbines and panels there, and the sky will be dark everywhere.',
    effect: 'Damage in the storm zone. Turbines cut out, solar −70%.',
    choices: [
      { id: 'stow', label: 'Lock turbines & stow panels', desc: 'Wind & solar make nothing during the storm, but they take far less damage.' },
      { id: 'crews', label: 'Hire storm crews', cost: 300, desc: 'All storm damage halved.' },
      { id: 'spin', label: 'Keep turbines spinning', desc: 'Wind runs at full power, but turbines take much more damage.' },
    ],
  },
  flood: {
    name: 'Spring Flood', seasons: [3, 0.3, 0.6, 0], dur: [2, 3], warn: 2,
    desc: 'Snowmelt is swelling the river. Dams and anything built right beside the river may be damaged.',
    effect: 'Damage to dams and riverside plants.',
    choices: [
      { id: 'spill', label: 'Open the spillways', desc: 'Dams make nothing during the flood, but take much less damage.' },
      { id: 'sandbag', label: 'Sandbag the riverbanks', cost: 350, desc: 'Riverside (non-dam) plants take much less damage.' },
      { id: 'ride', label: 'Ride it out', desc: 'No cost.' },
    ],
  },
  drought: {
    name: 'Drought', seasons: [0, 2, 1.5, 0.2], dur: [6, 8], warn: 2,
    desc: 'A long dry spell is coming. Reservoirs will barely refill, and low rivers can\'t cool coal and nuclear plants properly.',
    effect: 'Hydro inflow −85%, coal & nuclear −15%.',
    choices: [
      { id: 'save', label: 'Water-saving campaign', happiness: -4, desc: 'Coal & nuclear only −7% (−4 happiness).' },
      { id: 'ride', label: 'Ride it out', desc: 'No cost.' },
    ],
  },
  wildfire: {
    name: 'Wildfire', seasons: [0, 2, 1, 0], dur: [2, 2], warn: 2, region: 2, needsForest: true,
    desc: 'Dry forests are ready to burn near the circled area. Plants close by may be damaged, and the smoke will dim solar everywhere.',
    effect: 'Damage near the fire, solar −40%, forests burn.',
    choices: [
      { id: 'firebreak', label: 'Cut firebreaks', cost: 300, desc: 'Fire damage −60%.' },
      { id: 'ride', label: 'Ride it out', desc: 'No cost.' },
    ],
  },
  quake: {
    name: 'Earthquake', seasons: [0.5, 0.5, 0.5, 0.5], dur: [1, 1], warn: 0, minYear: 1,
    desc: 'The ground shook! Some plants were damaged, and nuclear plants shut down for safety checks.',
    effect: 'Random damage. Nuclear offline for 3 days.',
    choices: [
      { id: 'inspect', label: 'Rush the inspections', cost: 400, desc: 'Nuclear back online after 1 day instead of 3.' },
      { id: 'ride', label: 'Follow normal procedure', desc: 'No cost. Nuclear offline for 3 days.' },
    ],
  },
  gasshock: {
    name: 'Gas Price Shock', seasons: [0.6, 0.6, 0.6, 0.8], dur: [8, 8], warn: 2,
    desc: 'Trouble in faraway markets: gas prices are about to spike.',
    effect: 'Gas fuel ×2.5 for 8 days.',
    choices: [
      { id: 'contract', label: 'Lock in a contract', cost: 400, desc: 'Gas price only ×1.3.' },
      { id: 'ride', label: 'Ride it out', desc: 'No cost.' },
    ],
  },
};
