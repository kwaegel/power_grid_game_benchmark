// Deterministic random numbers.
//
// Two kinds are used:
//  * Stream: a sequential generator (sfc32) whose full state is four uint32s and can be saved.
//    The world generator (weather, fuel prices, scheduled events) uses dedicated streams that are
//    consumed only by the generator, so player actions can never shift them.
//  * Hash randomness: a pure function of (seed, salt, ...ints). Used for per-tick, per-object rolls
//    (demand noise, plant trips, line faults). These have no position at all, so they cannot drift.

export function hash32(...xs: number[]): number {
  let h = 0x811c9dc5 ^ xs.length;
  for (let i = 0; i < xs.length; i++) {
    let k = xs[i] | 0;
    k = Math.imul(k, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, 0x1b873593);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Uniform [0,1) from a hash of the inputs. */
export function hrand(...xs: number[]): number {
  return hash32(...xs) / 4294967296;
}

/** Standard normal from a hash of the inputs (Box-Muller on two hashed uniforms). */
export function hnormal(...xs: number[]): number {
  const u = (hash32(...xs, 0x51ed) + 1) / 4294967297;
  const v = hash32(...xs, 0x2f9a) / 4294967296;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function strHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export type StreamState = [number, number, number, number];

export class Stream {
  a: number;
  b: number;
  c: number;
  d: number;
  constructor(seed: number, salt: number) {
    this.a = hash32(seed, salt, 1);
    this.b = hash32(seed, salt, 2);
    this.c = hash32(seed, salt, 3);
    this.d = hash32(seed, salt, 4) | 1;
    for (let i = 0; i < 12; i++) this.next();
  }
  static from(s: StreamState): Stream {
    const r = Object.create(Stream.prototype) as Stream;
    [r.a, r.b, r.c, r.d] = s;
    return r;
  }
  state(): StreamState {
    return [this.a, this.b, this.c, this.d];
  }
  next(): number {
    // sfc32
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return (t >>> 0) / 4294967296;
  }
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }
  int(lo: number, hiInclusive: number): number {
    return lo + Math.floor(this.next() * (hiInclusive - lo + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  normal(): number {
    const u = 1 - this.next();
    const v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  pick<T>(xs: readonly T[]): T {
    return xs[Math.floor(this.next() * xs.length)];
  }
}

export const SALT = {
  weather: 101,
  events: 202,
  fuel: 303,
  growth: 404,
  forecast: 505,
  demandNoise: 606,
  trip: 707,
  lineFault: 808,
  tripLen: 809,
  wildfire: 810,
  outlook: 811,
} as const;
