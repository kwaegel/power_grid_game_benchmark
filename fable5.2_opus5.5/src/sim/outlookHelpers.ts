import { meanTemp } from './world';
export { demandOf, seasonNo, yearOf } from './model';

export function meanTempOfSeason(sIdx: number): number {
  // coolest/warmest point within the season (evening temperatures)
  const doys = [3, 9, 15, 21];
  return meanTemp(doys[sIdx]) - (sIdx === 1 ? -3 : 2);
}
