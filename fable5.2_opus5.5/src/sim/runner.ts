// Real-time driver for the simulation. Speed changes how many ticks run per second, never the size
// of a tick: the simulation only ever advances in whole one-hour steps, and actions are applied
// between steps. So the outcome depends only on which tick each action lands on, not on speed or
// frame rate. Every action is logged with its tick so a run can be replayed exactly.
import { Game } from './sim';
import type { Action, ActionResult } from './sim';
import type { Notice } from './state';
import { TICKS_PER_SEASON } from './params';

export const TICKS_PER_SECOND_1X = 4;
export type Speed = 0 | 1 | 2 | 4;

export interface LoggedAction {
  tick: number;
  action: Action;
}

/** Actions that cannot be taken while paused (emergency measures act in real time). */
export const EMERGENCY_ACTIONS: Action['kind'][] = ['conservation'];

export class Runner {
  game: Game;
  speed: Speed = 0;
  autoPause = true;
  acc = 0;
  log: LoggedAction[] = [];
  onSeasonStart: ((g: Game) => void) | null = null;
  onTick: ((g: Game) => void) | null = null;
  onAutoPause: ((n: Notice) => void) | null = null;
  private pendingPause: Notice | null = null;

  constructor(game: Game) {
    this.game = game;
    this.hook();
  }

  setGame(game: Game) {
    this.game = game;
    this.acc = 0;
    this.log = [];
    this.hook();
  }

  private hook() {
    this.game.onNotice = (n) => {
      if (n.major && this.autoPause && !this.pendingPause) this.pendingPause = n;
    };
  }

  setSpeed(s: Speed) {
    this.speed = s;
    if (s === 0) this.acc = 0;
  }

  act(a: Action): ActionResult {
    if (this.speed === 0 && EMERGENCY_ACTIONS.includes(a.kind)) {
      return { ok: false, msg: 'Emergency measures can only be taken while the clock is running.' };
    }
    const r = this.game.act(a);
    if (r.ok) this.log.push({ tick: this.game.state.tick, action: a });
    return r;
  }

  /** Advance by real elapsed milliseconds. Returns the number of ticks run. */
  advance(dtMs: number): number {
    if (this.speed === 0) return 0;
    const dt = Math.min(dtMs, 250); // don't try to catch up after a stall
    this.acc += (dt / 1000) * TICKS_PER_SECOND_1X * this.speed;
    let n = 0;
    while (this.acc >= 1) {
      this.acc -= 1;
      if (!this.stepOnce()) break;
      n++;
      if (this.pendingPause) {
        const p = this.pendingPause;
        this.pendingPause = null;
        this.setSpeed(0);
        this.onAutoPause?.(p);
        break;
      }
    }
    return n;
  }

  /** One tick. Returns false if the run is over. */
  stepOnce(): boolean {
    const g = this.game;
    if (g.state.ended && !g.state.overtime) {
      this.setSpeed(0);
      return false;
    }
    g.step();
    this.onTick?.(g);
    if (g.state.tick % TICKS_PER_SEASON === 0 && !g.state.ended) this.onSeasonStart?.(g);
    if (g.state.ended && !g.state.overtime) this.setSpeed(0);
    return true;
  }
}

/** Replays a logged run headlessly (used by tests). */
export function replay(seed: number, mode: Game['state']['mode'], log: LoggedAction[], untilTick: number): Game {
  const g = Game.create(seed, mode);
  let i = 0;
  while (g.state.tick < untilTick && !(g.state.ended && !g.state.overtime)) {
    while (i < log.length && log[i].tick === g.state.tick) g.act(log[i++].action);
    g.step();
  }
  while (i < log.length && log[i].tick === g.state.tick) g.act(log[i++].action);
  return g;
}
