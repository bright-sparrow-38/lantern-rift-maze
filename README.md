[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/bright-sparrow-38/lantern-rift-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/bright-sparrow-38/lantern-rift-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

# Lantern Rift Maze

A little lantern keeper lost in a neon rift maze. Your lantern lights only the
cells around you — the rest is fog — while your expedition map fills in under
your feet. Find the keys, open their doors, gather lantern shards, dodge the
shadow patrols, and reach the rift portal before the clock embarrasses you.

![Title screen](screenshots/1-title.jpg)
![Exploring with lantern fog and the expedition map](screenshots/2-play.jpg)
![Opening a key door](screenshots/3-door.jpg)
![Level clear with grade](screenshots/4-clear.jpg)

## How to play

- **Move:** Arrow keys / WASD (hold to keep walking), or **click** any mapped
  cell to auto-walk there along the shortest route.
- **H** spend a **lantern echo** (3 per level): the nearest still-hidden
  shard pulses on your expedition map for 1.5 seconds, with a bearing line
  from your position — a lifeline when the last shard is hiding in the fog.
- **P / Esc** pause (the clock freezes; losing window focus pauses too).
- **R** restart the level · **M** mute · **Enter** start / next level.
- **Today's Rift** (title screen): a daily expedition seeded by the date
  (`YYYYMMDD`, chained +1 per level) — the same three mazes for everyone,
  all day; clear screens carry a Daily marker with the date.
- Each level opens with a brief intro card naming the maze and your first
  objective; it fades as soon as you move.
- Your run is timed from your first step and every step is counted.
- Shadow patrols walk fixed routes; being caught costs **+5 seconds** and a
  knockback — never death.
- Lantern shards are optional collectibles that lift your grade.

## The three mazes

| Level | Name | Size | Keys & doors | Shards | Shadows |
|---|---|---|---|---|---|
| 1 | Ember Hollow | 15×11 | 1 (Gold) | 5 | 1 |
| 2 | Neon Undercroft | 21×15 | 2 (Gold, Cyan) | 7 | 2 |
| 3 | The Deep Rift | 27×19 | 2 (Gold, Cyan) | 9 | 3 |

Every level is generated fresh from a seed (shown in the HUD): a
recursive-backtracker maze with a few loops knocked through, the exit placed
at the farthest reachable cell, doors set on the solution path, and each key
hidden in the region you can reach before its door — so every maze is
solvable, but rarely by the obvious route. The sidebar minimap only ever
shows cells your lantern has actually lit; keys, shards and the portal appear
on it once discovered.

## Grades

Par time is the true solution route (start → keys → doors → portal) walked at
4.2 cells/second.

- **S** — time ≤ 1.55× par, ≥ 80% shards, steps ≤ 2.2× route
- **A** — time ≤ 2.2× par and ≥ 50% shards
- **B** — time ≤ 3.2× par
- **C** — you made it out, eventually

Best times per level and for the full expedition are kept in `localStorage`.

## Design notes

```
                 ┌──────────────────────────────────────────────┐
                 │  main.js — state machine, movement, patrols, │
                 │  echoes, pause, daily mode, screenshot driver│
                 └──┬────────┬────────┬────────┬────────┬───────┘
                    │        │        │        │        │
              ┌─────▼───┐ ┌──▼────┐ ┌─▼─────┐ ┌▼──────┐ ┌▼────────┐
              │ maze.js │ │render │ │ input │ │ audio │ │ storage │
              │ gen+BFS │ │canvas │ │keys+  │ │WebAudio│ │local-   │
              │ grading │ │+fog   │ │mouse  │ │synth  │ │Storage  │
              └────┬────┘ └───────┘ └───────┘ └───────┘ └─────────┘
                   │
              ┌────▼─────┐
              │random.js │  Mulberry32 seeded RNG + stable cell hash
              └──────────┘
```

Three decisions carry the game:

1. **Key/door solvability by construction.** Doors sit in order on the
   start→exit solution path. Key *i* is placed only in the region reachable
   when doors before *i* are open and door *i* is still shut (one BFS per
   key). By induction the player can always reach the next key, so no
   generated maze can soft-lock — and the measured solution route
   (start → key → door → … → exit) doubles as the par for grading.
2. **Three-state fog.** Every cell is *unseen* (painted as dark fog),
   *remembered* (drawn, then veiled dark), or *lit* (inside the 4.2-cell
   lantern radius, full colour under a warm gradient). The minimap mirrors
   the same states and only reveals markers (portal, keys, shards) once
   their cell has actually been lit — the map is a record of where your
   light has been, not a cheat sheet.
3. **Echoes measure corridors, not straight lines.** A lantern echo picks
   the hidden shard with the smallest BFS distance through the maze's
   corridors, so the pulse always points at the shard you can actually
   walk to soonest, never one behind three walls. The 1.5-second pulse
   shows position plus a bearing line, then the fog takes it back.

Grading, per level: `par = solutionSteps / 4.2` seconds. **S** needs
time ≤ 1.55·par, shards ≥ 80% and steps ≤ 2.2·solutionSteps; **A** needs
time ≤ 2.2·par and shards ≥ 50%; **B** needs time ≤ 3.2·par; anything
else that escapes is a **C**. The expedition grade applies the same
formula to the summed pars, steps and shard share.

## Run it

Static files only — no build, no network, no assets (all art and sound are
generated in code):

```sh
node serve.ts        # then open http://localhost:8080
```

Hand-in build (writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Source layout

- `game/src/random.js` — seeded PRNG + stable per-cell decoration hash
- `game/src/maze.js` — maze generation, key/door/shard/patrol placement, BFS, grading
- `game/src/render.js` — canvas rendering: fog, lantern light, sprites, minimap, HUD, screens
- `game/src/input.js` — keyboard + mouse intent
- `game/src/audio.js` — WebAudio-synthesized sound effects
- `game/src/storage.js` — best-record persistence
- `game/src/main.js` — state machine, movement, patrols, lantern echoes, level intro cards, screenshot driver

MIT licensed. Built for the make.fun "best maze game" bounty.
