// Standard map: hand-authored, identical every run (seed changes weather only).

export const MAP_W = 1000;
export const MAP_H = 700;

// Nodes: id -> {name, kind, x, y, ...}
// kind: town | factory | site | interconnector
export const NODES = {
  ridge:  { name: 'Ridge',  kind: 'site',  x: 90,  y: 110, traits: ['ridge'] },
  plain:  { name: 'Plain',  kind: 'site',  x: 430, y: 95,  traits: ['plain'] },
  coast:  { name: 'Coast',  kind: 'site',  x: 880, y: 130, traits: ['coast'] },
  hill:   { name: 'Upper River Hill', kind: 'site', x: 870, y: 330, traits: ['hill'] },
  coal:   { name: 'Coal Plant', kind: 'site', x: 155, y: 460, traits: [] },
  gas:    { name: 'Gas Plant', kind: 'site', x: 430, y: 215, traits: [] },
  hydro:  { name: 'Hydro Dam', kind: 'site', x: 760, y: 190, traits: ['river'] },
  interconnector: { name: 'Interconnector', kind: 'interconnector', x: 70, y: 615 },
  millbrook: { name: 'Millbrook', kind: 'town', x: 250, y: 405, baseDemand: 140, growth: 0.065, population: 95000 },
  riverford: { name: 'Riverford', kind: 'town', x: 405, y: 520, baseDemand: 85, growth: 0.057, population: 45000 },
  stonefield: { name: 'Stonefield', kind: 'town', x: 595, y: 300, baseDemand: 55, growth: 0.068, population: 28000 },
  cannery:  { name: 'Cannery', kind: 'factory', x: 655, y: 520, baseDemand: 95, growth: 0.041, population: 0 },
};

// lines: {a, b, cap, length}  (length used for build cost; default start lines)
export const START_LINES = [
  { a: 'coal', b: 'millbrook', cap: 170, length: 90 },
  { a: 'coal', b: 'riverford', cap: 110, length: 175 },
  { a: 'gas', b: 'stonefield', cap: 100, length: 135 },
  { a: 'gas', b: 'cannery', cap: 120, length: 160 },
  { a: 'hydro', b: 'millbrook', cap: 70, length: 320 },
  { a: 'hydro', b: 'riverford', cap: 90, length: 210 },
  { a: 'hydro', b: 'cannery', cap: 90, length: 180 },
];

// Sites for 1..3 plots
export const SITE_PLOTS = {
  ridge: 3,
  plain: 4,
  coast: 3,
  hill: 2,
  coal: 2,
  gas: 3,
  hydro: 2,
};

export const LINE_MAX_RANGE = 520;
export const LINE_COST_PER_KM = 20_000; // $ per line-length unit (arbitrary)

export function distance(a, b) {
  const dx = NODES[a].x - NODES[b].x;
  const dy = NODES[a].y - NODES[b].y;
  return Math.sqrt(dx * dx + dy * dy);
}

export function isConnectedLine(a, b) {
  return START_LINES.some(l => (l.a === a && l.b === b) || (l.a === b && l.b === a));
}
