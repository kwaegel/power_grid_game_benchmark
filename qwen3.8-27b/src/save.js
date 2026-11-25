const SAVE_KEY = "glowtown-save-v1";
const BEST_KEY = "glowtown-best-v1";

export function saveGame(state) {
  if (!state || !Array.isArray(state.plants)) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, state: strip(state) }));
  } catch {
    /* storage full or unavailable — ignore */
  }
}

export function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return validate(JSON.parse(raw).state);
  } catch {
    return null;
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
}

export function hasSave() {
  return loadSave() != null;
}

function strip(state) {
  // drop per-frame / per-render caches
  const s = { ...state };
  delete s.last;
  for (const p of s.plants) delete p._tNow;
  return s;
}

function validate(s) {
  if (!s || typeof s !== "object" || s.version !== 1) return null;
  if (typeof s.t !== "number" || typeof s.funds !== "number" || typeof s.stability !== "number") return null;
  if (!Array.isArray(s.plants)) return null;
  for (const p of s.plants) {
    if (!p.type || typeof p.id !== "number" || typeof p.offlineUntil !== "number") return null;
    if (p.type === "battery") {
      if (typeof p.stored !== "number") p.stored = 0;
    }
    delete p._tNow;
  }
  if (typeof s.weatherUpTo !== "number") s.weatherUpTo = -1;
  s.last = null;
  s.warnedLowStab = false;
  if (s.over) return s;
  return s;
}

// ---------- best scores ----------

export function loadBest() {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function recordBest(over) {
  const list = loadBest();
  const entry = {
    score: over.score,
    days: over.days,
    year: over.year,
    cause: over.cause,
    date: new Date().toISOString().slice(0, 10),
  };
  list.push(entry);
  list.sort((a, b) => b.score - a.score);
  const top = list.slice(0, 10);
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(top));
  } catch {
    /* ignore */
  }
  return { list: top, index: top.indexOf(entry) };
}

// ---------- file export / import ----------

export function exportSave(state) {
  const day = Math.floor(state.t / 24);
  const blob = new Blob([JSON.stringify({ v: 1, game: "glowtown", state: strip(state) }, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `glowtown-save-day${day}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function importSave(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const doc = JSON.parse(fr.result);
        const s = validate(doc.state);
        if (!s) return reject(new Error("not a valid Glowtown save file"));
        resolve(s);
      } catch (e) {
        reject(e);
      }
    };
    fr.onerror = () => reject(new Error("could not read file"));
    fr.readAsText(file);
  });
}
