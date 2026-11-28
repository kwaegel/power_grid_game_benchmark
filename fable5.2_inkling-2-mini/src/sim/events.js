// Event scheduling and application.
//
// Events are scheduled deterministically from the seed at game creation and
// applied per tick. Schedules are pre-generated for the whole charter so that
// forecasts are the truth with an error margin (not independent randomness).

import { SEASONS, TICKS_PER_YEAR, YEARS_PER_CHARTER } from './constants.js';
import { yearOfTick, seasonOfTick, seasonIndexOfTick, ticksFromYearStart } from './weather.js';

const SEASON_WEIGHTS = {
  stillCold:   { winter: 1.0 },
  iceStorm:    { winter: 1.0, autumn: 0.4 },
  heatWave:    { summer: 1.0 },
  drought:     { summer: 0.6, autumn: 0.4 },
  gale:        { autumn: 0.5, winter: 0.5 },
  flood:       { spring: 1.0 },
  wildfire:    { summer: 0.4, autumn: 0.6 },
  plantTrip:   { spring: 1, summer: 1, autumn: 1, winter: 1 },
  gasShortage: { spring: 0.6, summer: 0.6, autumn: 0.8, winter: 1.0 },
  coalStrike:  { spring: 1, summer: 1, autumn: 1, winter: 1 },
  neighbourTrouble: { spring: 1, summer: 1, autumn: 1, winter: 1 },
  connectionRequest: { spring: 1, summer: 1, autumn: 1, winter: 1 },
  festival:    { summer: 1.0 },
  squirrel:    { spring: 1, summer: 1, autumn: 1, winter: 1 },
  eclipse:     { spring: 1 }, // eclipse happens once, fixed date
};

const EVENT_DURATION = {
  stillCold:  [3, 5],       // days
  iceStorm:   [1, 2],
  heatWave:   [2, 3],
  drought:    [1, 2],       // seasons
  gale:       [1, 2],
  flood:      [1, 3],
  wildfire:   [1, 1],
  plantTrip:  [0.25, 1.5],  // days
  gasShortage:[1, 2],       // seasons
  coalStrike: [1, 1],       // seasons
  neighbourTrouble: [2, 4], // days
  connectionRequest: [0, 0], // year-notice
  festival:   [1, 1],       // days
  squirrel:   [0.25, 0.5],  // days
  eclipse:    [0, 0],
};

function ticksFor(days) { return Math.round(days * 24); }

// Generate events for the whole charter from the event stream.
export function generateEvents(rng, year) {
  const events = [];
  // Base count: 2 per year in early years, rising.
  const n = 1 + Math.floor(year * 0.35 + rng.get('events').next() * 2);
  for (let i = 0; i < n; i++) {
    const seasonIdx = rng.get('events').int(4);
    const season = SEASONS[seasonIdx];
    // Pick a type weighted by season compatibility
    const candidates = [];
    for (const [type, weights] of Object.entries(SEASON_WEIGHTS)) {
      const w = weights[season] || 0;
      if (w > 0) candidates.push([type, w]);
    }
    // Avoid double-scheduling the same type in the same year
    const picked = candidates.filter(([t]) => !events.some(e => e.type === t && e.year === year));
    if (picked.length === 0) continue;
    const totalW = picked.reduce((a, [, w]) => a + w, 0);
    let r = rng.get('events').next() * totalW;
    let type = picked[0][0];
    for (const [t, w] of picked) { if (r < w) { type = t; break; } r -= w; }

    const [dmin, dmax] = EVENT_DURATION[type];
    let duration = 0;
    if (type === 'connectionRequest') {
      // One connection request per 2-3 years from year 4 onward
      if (year < 4) continue;
      duration = 0;
    } else if (type === 'eclipse') {
      continue; // eclipse is scheduled separately
    } else if (type === 'drought' || type === 'gasShortage') {
      duration = ticksFor((dmin + rng.get('events').next() * (dmax - dmin)) * 6); // seasons x 6 days
    } else {
      duration = ticksFor(dmin + rng.get('events').next() * (dmax - dmin));
    }

    // Start within the season (or anywhere in the year)
    const start = year * TICKS_PER_YEAR + Math.max(0, seasonIdx * 144 + rng.get('events').int(144 - Math.max(duration, 6)));
    events.push({
      type,
      year,
      season: season,
      startTick: start,
      endTick: start + Math.max(duration, 1),
      duration: duration,
      severity: Math.min(1, 0.45 + year * 0.045 + rng.get('events').next() * 0.3),
      data: {
        lineAtRisk: null,
        plantId: null,
      },
      id: `${type}-${year}-${i}`,
    });
  }
  // Eclipse: fixed date, year 4
  events.push({
    type: 'eclipse',
    year: 4,
    season: 'spring',
    startTick: (4 * TICKS_PER_YEAR) + (2 * 144) + (3 * 24) + 12,
    endTick: (4 * TICKS_PER_YEAR) + (2 * 144) + (3 * 24) + 13,
    duration: 24,
    severity: 1,
    data: {},
    id: 'eclipse-4',
  });
  // Sort by start
  events.sort((a, b) => a.startTick - b.startTick);
  return events;
}

export function generateAllEvents(rng) {
  const all = [];
  for (let year = 1; year <= YEARS_PER_CHARTER; year++) {
    all.push(...generateEvents(rng, year));
  }
  all.sort((a, b) => a.startTick - b.startTick);
  return all;
}

// Events active at a tick (started but not ended)
export function activeEvents(events, tick) {
  return events.filter(e => e.startTick <= tick && tick < e.endTick);
}

export function upcomingEvents(events, tick, daysAhead) {
  const horizon = tick + daysAhead * 24;
  return events.filter(e => e.startTick > tick && e.startTick < horizon).slice(0, 3);
}

// Season-level events: not active on given tick but affect outlook
export function eventsThisYear(events, tick) {
  const y = yearOfTick(tick);
  return events.filter(e => e.year === y && e.type !== 'eclipse');
}
