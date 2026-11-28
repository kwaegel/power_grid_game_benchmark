// Saving: the complete game state is plain JSON. The world (weather, fuel prices, event schedule) is a
// pure function of (seed, mode) and its generator streams are consumed only by itself in a fixed
// order, so it is regenerated exactly on load. Per-tick randomness is hashed from (seed, tick, object),
// so it has no position to save. Together this means loading and continuing reproduces exactly the
// run that not saving would have produced.
import { SAVE_VERSION } from './state';
import type { GameState } from './state';
import { Game } from './sim';

export interface SaveFile {
  game: 'lumen-valley';
  version: number;
  savedAt: string;
  name: string;
  state: GameState;
}

export function toSave(game: Game, name: string): SaveFile {
  return { game: 'lumen-valley', version: SAVE_VERSION, savedAt: new Date().toISOString(), name, state: structuredClone(game.state) };
}

export function serialize(game: Game, name = 'save'): string {
  return JSON.stringify(toSave(game, name));
}

export function deserialize(text: string): Game {
  const data = JSON.parse(text) as SaveFile;
  if (!data || data.game !== 'lumen-valley' || !data.state) throw new Error('Not a Lumen Valley save file.');
  if (data.version !== SAVE_VERSION) {
    throw new Error(`This save is from version ${data.version}; this build reads version ${SAVE_VERSION}.`);
  }
  return new Game(data.state);
}
