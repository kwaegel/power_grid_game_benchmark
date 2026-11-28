// Browser storage: named save slots and the local best-scores table.
import type { SaveFile } from '../sim/save';

const SAVES = 'lumen-valley:saves';
const SCORES = 'lumen-valley:scores';
const PREFS = 'lumen-valley:prefs';

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}

export function listSaves(): SaveFile[] {
  const m = read<Record<string, SaveFile>>(SAVES, {});
  return Object.values(m).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}
export function putSave(s: SaveFile): boolean {
  const m = read<Record<string, SaveFile>>(SAVES, {});
  m[s.name] = s;
  return write(SAVES, m);
}
export function getSave(name: string): SaveFile | null {
  return read<Record<string, SaveFile>>(SAVES, {})[name] ?? null;
}
export function deleteSave(name: string) {
  const m = read<Record<string, SaveFile>>(SAVES, {});
  delete m[name];
  write(SAVES, m);
}

export interface ScoreRow {
  score: number;
  seed: number;
  outcome: string;
  year: number;
  date: string;
}
export function scores(mode: string): ScoreRow[] {
  return read<Record<string, ScoreRow[]>>(SCORES, {})[mode] ?? [];
}
export function addScore(mode: string, row: ScoreRow): number {
  const all = read<Record<string, ScoreRow[]>>(SCORES, {});
  const list = all[mode] ?? [];
  list.push(row);
  list.sort((a, b) => b.score - a.score);
  all[mode] = list.slice(0, 10);
  write(SCORES, all);
  return all[mode].indexOf(row);
}

export function prefs(): { autoPause: boolean } {
  return read(PREFS, { autoPause: true });
}
export function setPrefs(p: { autoPause: boolean }) {
  write(PREFS, p);
}
