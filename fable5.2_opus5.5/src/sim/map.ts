// The hand-authored Standard map. Coordinates are in kilometres on a 100 x 62 km region.
import type { PlantType, SiteTrait } from './params';

export type NodeKind = 'town' | 'factory' | 'site' | 'junction' | 'interconnector';

export interface NodeDef {
  id: string;
  name: string;
  kind: NodeKind;
  x: number;
  y: number;
  traits: SiteTrait[];
  plots: number;
  /** Base peak demand (MW) in year 1: a winter evening at 5 °C, at the reference price. */
  basePeak?: number;
  /** Average river inflow (MW-equivalent) for river sites. */
  riverInflow?: number;
  /** Nodes that join only after a connection request. */
  future?: boolean;
  /** For future nodes: the node they hook onto and the line size they arrive with. */
  hookTo?: string;
  hookMW?: number;
}

export interface LineDef {
  id: string;
  a: string;
  b: string;
  mw: number;
}

export interface StartPlant {
  type: PlantType;
  node: string;
  age: number;
  mw?: number;
  energy?: number;
  name?: string;
}

export const NODES: NodeDef[] = [
  { id: 'border', name: 'Border Link', kind: 'interconnector', x: 3, y: 30, traits: [], plots: 0 },
  { id: 'millbrook', name: 'Millbrook', kind: 'town', x: 30, y: 34, traits: ['town'], plots: 1, basePeak: 150 },
  { id: 'ashford', name: 'Ashford', kind: 'town', x: 60, y: 22, traits: ['town'], plots: 1, basePeak: 85 },
  { id: 'fernhollow', name: 'Fernhollow', kind: 'town', x: 82, y: 47, traits: ['town'], plots: 1, basePeak: 48 },
  { id: 'kilnworks', name: 'Kilnworks', kind: 'factory', x: 47, y: 50, traits: ['town'], plots: 0, basePeak: 70 },
  { id: 'crossways', name: 'Crossways', kind: 'junction', x: 47, y: 33, traits: [], plots: 0 },
  { id: 'otterfalls', name: 'Otter Falls', kind: 'site', x: 17, y: 14, traits: ['river'], plots: 2, riverInflow: 34 },
  { id: 'upperfell', name: 'Upper Fell', kind: 'site', x: 38, y: 7, traits: ['hill', 'river'], plots: 2, riverInflow: 46 },
  { id: 'windyridge', name: 'Windy Ridge', kind: 'site', x: 76, y: 8, traits: ['ridge'], plots: 3 },
  { id: 'sunnyflats', name: 'Sunny Flats', kind: 'site', x: 24, y: 53, traits: ['plain'], plots: 3 },
  { id: 'gullcove', name: 'Gull Cove', kind: 'site', x: 93, y: 24, traits: ['coast'], plots: 2 },
  // Joiners (connection requests)
  { id: 'brightwater', name: 'Brightwater', kind: 'town', x: 9, y: 52, traits: ['town'], plots: 1, basePeak: 42, future: true, hookTo: 'sunnyflats', hookMW: 90 },
  { id: 'quarryworks', name: 'Quarry Works', kind: 'factory', x: 90, y: 7, traits: ['town'], plots: 0, basePeak: 45, future: true, hookTo: 'windyridge', hookMW: 90 },
  { id: 'littlehaven', name: 'Little Haven', kind: 'town', x: 94, y: 52, traits: ['town'], plots: 1, basePeak: 38, future: true, hookTo: 'fernhollow', hookMW: 80 },
  { id: 'dovecote', name: 'Dovecote', kind: 'town', x: 64, y: 57, traits: ['town'], plots: 1, basePeak: 34, future: true, hookTo: 'kilnworks', hookMW: 80 },
];

export const LINES: LineDef[] = [
  { id: 'L1', a: 'border', b: 'millbrook', mw: 120 },
  { id: 'L2', a: 'millbrook', b: 'crossways', mw: 250 },
  { id: 'L3', a: 'crossways', b: 'ashford', mw: 170 },
  { id: 'L4', a: 'crossways', b: 'kilnworks', mw: 150 },
  { id: 'L5', a: 'crossways', b: 'fernhollow', mw: 85 },
  { id: 'L6', a: 'millbrook', b: 'kilnworks', mw: 110 },
  { id: 'L7', a: 'ashford', b: 'millbrook', mw: 110 },
  { id: 'L8', a: 'otterfalls', b: 'millbrook', mw: 130 },
  { id: 'L9', a: 'windyridge', b: 'ashford', mw: 120 },
  { id: 'L10', a: 'sunnyflats', b: 'kilnworks', mw: 120 },
  { id: 'L11', a: 'gullcove', b: 'ashford', mw: 120 },
  { id: 'L12', a: 'upperfell', b: 'crossways', mw: 120 },
];

export const START_PLANTS: StartPlant[] = [
  { type: 'coal', node: 'millbrook', age: 25, name: 'Old Smokey' },
  { type: 'gas', node: 'ashford', age: 8 },
  { type: 'hydro', node: 'otterfalls', age: 30, mw: 80, energy: 5000, name: 'Otter Falls Dam' },
];

export function nodeDef(id: string): NodeDef {
  const n = NODES.find((n) => n.id === id);
  if (!n) throw new Error('unknown node ' + id);
  return n;
}

export function distKm(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
