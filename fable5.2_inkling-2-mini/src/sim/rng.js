// Deterministic random streams.
//
// The simulation uses several independent streams (weather, events, demand,
// breakdowns, ...). Each stream is an explicit-state generator so that a save
// can hold the exact position of every stream and a load resumes identically.
//
// Same seed and same call order always give the same sequence.

export function hashSeed(seed, name) {
  let h = 2166136261 >>> 0;
  const s = `${seed}:${name}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export class Stream {
  constructor(seed, name) {
    this.name = name;
    this.state = hashSeed(seed, name) >>> 0;
    if (this.state === 0) this.state = 0x9e3779b9 >>> 0;
  }
  // Next value in [0, 1)
  next() {
    let x = this.state >>> 0;
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    this.state = x >>> 0;
    if (this.state === 0) this.state = 0x85ebca6b >>> 0;
    return this.state / 0x100000000;
  }
  // Next integer in [0, n)
  int(n) { return Math.floor(this.next() * n); }
  // Standard normal approx (Box-Muller)
  gaussian() {
    const u1 = Math.max(this.next(), 1e-12);
    const u2 = this.next();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
  range(lo, hi) { return lo + this.next() * (hi - lo); }
  pick(arr) { return arr[this.int(arr.length)]; }
  getState() { return { name: this.name, state: this.state >>> 0 }; }
  setState(s) { this.name = s.name; this.state = s.state >>> 0; if (this.state === 0) this.state = 0x9e3779b9 >>> 0; }
}

export class RngSet {
  constructor(seed) {
    this.seed = seed;
    this.streams = new Map();
  }
  get(name) {
    if (!this.streams.has(name)) this.streams.set(name, new Stream(this.seed, name));
    return this.streams.get(name);
  }
  getState() {
    const out = {};
    for (const [name, s] of this.streams) out[name] = s.getState();
    return out;
  }
  loadState(obj) {
    this.streams.clear();
    for (const [name, s] of Object.entries(obj || {})) {
      if (s) { const st = new Stream(this.seed, s.name || name); st.setState(s); this.streams.set(name, st); }
    }
  }
}

export function hashU32(x) {
  let h = x >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
