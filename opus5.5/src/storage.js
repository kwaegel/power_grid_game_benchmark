// localStorage saves, high scores, settings, and save-file export/import.
import { validateState, timeOf } from './sim.js';

const SAVE_KEY = 'kilowatt-valley.save.v1';
const SCORES_KEY = 'kilowatt-valley.scores.v1';
const SETTINGS_KEY = 'kilowatt-valley.settings.v1';

function get(key) { try { return localStorage.getItem(key); } catch { return null; } }
function set(key, val) { try { localStorage.setItem(key, val); return true; } catch { return false; } }
function del(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } }

export function saveGame(s) {
  return set(SAVE_KEY, JSON.stringify({ game: 'kilowatt-valley', savedAt: new Date().toISOString(), state: s }));
}
export function loadGame() {
  const raw = get(SAVE_KEY);
  if (!raw) return null;
  try { return validateState(JSON.parse(raw)); } catch (e) { console.warn('Ignoring broken save:', e.message); return null; }
}
export function hasSave() { const s = loadGame(); return s && !s.gameOver ? s : null; }
export function clearSave() { del(SAVE_KEY); }

export function saveLabel(s) {
  const t = timeOf(s.hour);
  return `Year ${t.year + 1}, ${t.seasonName}, day ${t.dos + 1}`;
}

export function exportSave(s) {
  const t = timeOf(s.hour);
  const blob = new Blob([JSON.stringify({ game: 'kilowatt-valley', exportedAt: new Date().toISOString(), state: s }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kilowatt-valley-y${t.year + 1}-${t.seasonName.toLowerCase()}-d${t.dos + 1}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return a.download;
}
export async function readImportFile(file) {
  const text = await file.text();
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error('That file is not valid JSON.'); }
  return validateState(obj);
}

export function loadScores() {
  try { const a = JSON.parse(get(SCORES_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}
export function recordScore(entry) {
  const list = loadScores();
  entry.id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  list.push(entry);
  list.sort((a, b) => b.score - a.score);
  const top = list.slice(0, 10);
  set(SCORES_KEY, JSON.stringify(top));
  return { list: top, id: entry.id, rank: top.findIndex((e) => e.id === entry.id) + 1 };
}

export function loadSettings() {
  try { return { sound: true, tips: true, ...JSON.parse(get(SETTINGS_KEY) || '{}') }; } catch { return { sound: true, tips: true }; }
}
export function saveSettings(st) { set(SETTINGS_KEY, JSON.stringify(st)); }
