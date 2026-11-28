# Lumen Valley — timekeeping

How long the build took, from the timestamps in the repository.

**Caveat:** file mtimes record when a file was *last written*, not when the work happened. The wall-clock spans below include idle gaps between commits (the session waited between them — e.g. a long balance run between 03:37 and 05:29), so they overstate active editing time. Commit timestamps are the most reliable measure of the actual development window.

## Milestones (UTC-7)

| Milestone | Timestamp |
|---|---|
| Task files dropped (`grid-game-prompt-sandbox-predesigned.md`, `lumen-valley-design.md`) | 2026-11-27 21:42:05 |
| PREFLIGHT.md written, first commit (`Preflight: environment check passed`) | 2026-11-27 22:00:49 |
| First source files (`server.js`, `src/sim/rng.js`) | 2026-11-27 22:02–22:03 |
| Last commit (`Auto-resume unpauses on load…`) | 2026-11-28 07:55:19 |

## Spans

- **Commit span (most reliable):** 2026-11-27 22:00:49 → 2026-11-28 07:55:19 = **~9 h 54 min** (594 min), 17 commits.
- **File-mtime span:** 2026-11-27 21:42:05 → 2026-11-28 08:07:39 = **~10 h 25 min** (626 min). The 08:07:39 tail is `src/sim/game.js` — only a write-timestamp touch from the final audit turn (content restored byte-identically, tree clean). The meaningful last modification is NOTES.md at 2026-11-28 07:55:11.
- **From task-drop to last commit:** ~10 h 13 min (21:42 → 07:55), of which ~18 min is the preflight-preparation gap before the first commit.

## Commit activity by hour

| Hour (2026-11-27/28) | Commits | Approx. content |
|---|---|---|
| 2026-11-27 22xx | 1 | Preflight |
| 2026-11-28 00xx | 2 | Dispatch fixes, determinism, metrics |
| 2026-11-28 01xx | 1 | Balance metric fix |
| 2026-11-28 02xx | 3 | Blackout counter, forecast-margin block, tuning (batched at 02:40:43) |
| 2026-11-28 03xx | 2 | Theme policies; save export/import UI, README |
| 2026-11-28 05xx | 1 | Balance pass, hydroStorage fix, docs |
| 2026-11-28 06xx | 3 | Cold-snap import, screenshots, docs |
| 2026-11-28 07xx | 4 | Final verification: tests, screenshots, price control, end-of-charter stop, browser flow |

## Notable gaps (unaccounted waiting)

- 2026-11-28 03:37 → 05:29 (~1 h 50 min): typically the long balance run across 8 seeds × 9 policies.
- 2026-11-28 04xx: fully idle.
- 2026-11-28 05:29 → 06:17 (~48 min).

## Screenshot capture window

Final screenshots were captured in a tight final pass: `start.png` 07:19 → `midgame.png` 07:38 → `blackout.png` 07:39 → `endscreen.png` 07:46 (~27 min).

## Summary

- **Wall-clock elapsed (task-drop → last commit): ~10 h 13 min**
- **Commit span (22:00:49 → 07:55:19): ~9 h 54 min**, 17 commits
- **Active development: far less** — the ~10 h includes hours of waiting (balance runs, agent turns). A reasonable estimate is **4–5 h of committed editing**, not ~10 h of "work".
