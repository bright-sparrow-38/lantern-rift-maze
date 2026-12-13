# Lantern Rift Maze

Guide the little night-watchman through the neon rift. Your lantern reveals
the maze around you; the map on the right remembers everywhere the light has
touched. Find keys, open their doors, gather lantern shards, dodge the shadow
patrollers, and reach the glowing portal — timed and counted, every step.

![Title screen](screenshots/1-title.jpg)
![Exploring with lantern fog and a filling map](screenshots/2-play.jpg)
![Opening the gold door](screenshots/3-door.jpg)
![Level clear with an A rating](screenshots/4-clear.jpg)

## How to play

Open `game/index.html` in a desktop browser (or run `node serve.ts` and visit
http://localhost:8080). No network, no build step, no assets to load.

- **Move** with the arrow keys / WASD, or **click** any explored tile to walk
  there automatically.
- **Keys** open doors of the same colour. The objective line in the side
  panel always says what to hunt next.
- **Lantern shards** are scattered in dead ends and far corners; they feed
  your rating.
- **Shadow patrollers** walk fixed loops. If one touches you, +5 seconds and
  a knockback — no deaths, just lost time.
- **R** restarts the level, **M** mutes, **Enter** starts / continues.

## The three levels

| Level | Size | Doors | Shards | Patrollers |
|---|---|---|---|---|
| 1 · Ember Hollow | 15×11 | 1 | 5 | 1 |
| 2 · Cyan Deep | 21×15 | 2 | 7 | 2 |
| 3 · The Long Dark | 27×19 | 2 | 9 | 3 |

Every level is generated from a seed (shown on screen) with a recursive
backtracker plus a few loop knockouts, so runs are reproducible and never
identical twice. Keys are placed in territory reachable before their door,
so every generated level is solvable. The portal sits at the cell farthest
from the start.

## Scoring

Each run is timed (from your first step) and step-counted. The clear screen
rates you **S / A / B / C** from your time against the level's par, your
step efficiency, and the share of shards you gathered. Best records per
level and for a full three-level expedition persist in `localStorage`.

## Design notes

- **Fog of war with memory.** Only the lantern radius is fully lit; explored
  cells stay dimly visible, and the minimap fills in as you walk. The portal
  is marked on the map once your light has found it.
- **Pixel art, all code-drawn.** Brick-and-moss walls with neon rims, a
  two-frame watchman sprite, a pulsing portal, wispy shadows with glowing
  eyes — zero image or audio files. Sounds are synthesized with WebAudio.
- **Fair hazards.** Patrollers never kill; they cost time and position,
  which keeps the pressure on the clock rather than on survival.
- **Deterministic.** One seeded RNG drives generation, decoration and patrol
  routes, so a seed always rebuilds the same expedition.

## Source layout

- `game/index.html` — page shell, HUD, title/clear overlays
- `game/src/maze.js` — generation, key/door/shard/patrol placement, BFS, rating
- `game/src/render.js` — canvas rendering: tiles, fog, lantern light, minimap, particles
- `game/src/main.js` — game state machine, movement, collisions, screens, screenshot hooks
- `game/src/input.js` — keyboard + click-to-walk input
- `game/src/audio.js` — WebAudio synth sound bank
- `game/src/storage.js` — best-record persistence
- `game/src/random.js` — seeded PRNG and per-cell texture hashing
- `main.ts` — entry program: hands `game/` + `screenshots/` to the dossier builder
- `serve.ts` — tiny static server for local play-testing

Screenshot states are reproducible with `?shot=title|play|door|clear&seed=N`
(see `shots.json`); each state is reached by playing the game's own movement
code along real routes.

## License

MIT — see `LICENSE`. An original game: its own idea, art, sounds and names.
