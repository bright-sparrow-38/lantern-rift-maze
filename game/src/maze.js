// maze.js — maze generation and level furnishing for Lantern Rift Maze.
//
// A level is a grid of cells. Cell kinds: 0 floor, 1 wall, 2 door.
// Generation is the classic recursive-backtracker over a cell lattice, then
// the level is furnished in a solvability-preserving order:
//   1. carve the maze, pick start (top-left room) and portal (farthest cell)
//   2. lay 1–2 key/door pairs across the solution path, each key placed in
//      territory reachable before its door (so the level is always solvable)
//   3. scatter lantern shards into dead ends and far corners
//   4. assign shadow patrollers loop routes between two corridor cells
// Everything is driven by the level seed: same seed, same level.

import { Rng } from './random.js';

export const FLOOR = 0;
export const WALL = 1;
export const DOOR = 2;

export const LEVELS = [
  { name: 'Ember Hollow', cols: 15, rows: 11, doors: 1, shards: 5, patrollers: 1 },
  { name: 'Cyan Deep', cols: 21, rows: 15, doors: 2, shards: 7, patrollers: 2 },
  { name: 'The Long Dark', cols: 27, rows: 19, doors: 2, shards: 9, patrollers: 3 },
];

export const KEY_COLORS = ['gold', 'cyan'];
export const KEY_HEX = { gold: '#ffb84d', cyan: '#5ee7ff' };

const DIRS = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

export function key(x, y) {
  return `${x},${y}`;
}

/** Breadth-first distances from (sx, sy) over cells accepted by `pass(x, y)`. */
export function bfsDistances(cols, rows, pass, sx, sy) {
  const dist = new Int32Array(cols * rows).fill(-1);
  const queue = [sx + sy * cols];
  dist[sy * cols + sx] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const cx = cur % cols;
    const cy = (cur / cols) | 0;
    for (const d of DIRS) {
      const nx = cx + d.x;
      const ny = cy + d.y;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (dist[ny * cols + nx] !== -1 || !pass(nx, ny)) continue;
      dist[ny * cols + nx] = dist[cur] + 1;
      queue.push(nx + ny * cols);
    }
  }
  return dist;
}

/** Shortest path (list of {x, y}, start excluded) or null when unreachable. */
export function bfsPath(cols, rows, pass, sx, sy, tx, ty) {
  if (sx === tx && sy === ty) return [];
  const prev = new Int32Array(cols * rows).fill(-2);
  const queue = [sx + sy * cols];
  prev[sy * cols + sx] = -1;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const cx = cur % cols;
    const cy = (cur / cols) | 0;
    for (const d of DIRS) {
      const nx = cx + d.x;
      const ny = cy + d.y;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (prev[ny * cols + nx] !== -2 || !pass(nx, ny)) continue;
      prev[ny * cols + nx] = cur;
      if (nx === tx && ny === ty) {
        const path = [];
        let at = nx + ny * cols;
        while (at !== -1 && at !== sy * cols + sx) {
          path.push({ x: at % cols, y: (at / cols) | 0 });
          at = prev[at];
        }
        return path.reverse();
      }
      queue.push(nx + ny * cols);
    }
  }
  return null;
}

/** Recursive-backtracker carve on the odd lattice of a wall-filled grid. */
function carve(grid, cols, rows, rng) {
  const stack = [{ x: 1, y: 1 }];
  grid[1 * cols + 1] = FLOOR;
  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const options = [];
    for (const d of DIRS) {
      const nx = cur.x + d.x * 2;
      const ny = cur.y + d.y * 2;
      if (nx > 0 && ny > 0 && nx < cols - 1 && ny < rows - 1 && grid[ny * cols + nx] === WALL) {
        options.push({ x: nx, y: ny, wx: cur.x + d.x, wy: cur.y + d.y });
      }
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const next = rng.pick(options);
    grid[next.wy * cols + next.wx] = FLOOR;
    grid[next.y * cols + next.x] = FLOOR;
    stack.push({ x: next.x, y: next.y });
  }
  // Knock out a few extra walls so the maze has loops, not one long snake:
  // loops make patrols and key detours interesting and soften dead ends.
  const loops = Math.floor((cols * rows) / 90);
  for (let i = 0; i < loops; i++) {
    const x = rng.range(1, cols - 2);
    const y = rng.range(1, rows - 2);
    if (grid[y * cols + x] !== WALL) continue;
    const horizontal = grid[y * cols + x - 1] === FLOOR && grid[y * cols + x + 1] === FLOOR;
    const vertical = grid[(y - 1) * cols + x] === FLOOR && grid[(y + 1) * cols + x] === FLOOR;
    if (horizontal || vertical) grid[y * cols + x] = FLOOR;
  }
}

/**
 * Generate one furnished level.
 * Returns { cols, rows, grid, start, exit, doors, keys, shards, patrollers,
 *           solutionSteps, parSeconds, seed, name } where doors/keys/shards
 * are arrays of {x, y, color?} and patrollers are {path, speed, phase}.
 */
export function generateLevel(levelIndex, seed) {
  const spec = LEVELS[levelIndex];
  const { cols, rows } = spec;
  const rng = new Rng(seed * 2654435761 + levelIndex * 97 + 11);
  const grid = new Uint8Array(cols * rows).fill(WALL);
  carve(grid, cols, rows, rng);

  const open = (x, y) => grid[y * cols + x] !== WALL;
  const start = { x: 1, y: 1 };
  const fromStart = bfsDistances(cols, rows, open, start.x, start.y);

  // Portal: the reachable cell farthest from the start.
  let exit = start;
  let best = -1;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const d = fromStart[y * cols + x];
      if (d > best) {
        best = d;
        exit = { x, y };
      }
    }
  }

  const solution = bfsPath(cols, rows, open, start.x, start.y, exit.x, exit.y) ?? [];
  const solutionSteps = solution.length;

  // --- key/door pairs across the solution path ---------------------------
  const doors = [];
  const keys = [];
  const doorAt = new Map();
  const fractions = spec.doors === 1 ? [0.45] : [0.34, 0.68];
  for (let i = 0; i < spec.doors; i++) {
    const at = Math.min(solution.length - 2, Math.max(2, Math.floor(solution.length * fractions[i])));
    const cell = solution[at];
    if (!cell || doorAt.has(key(cell.x, cell.y))) continue;
    const color = KEY_COLORS[i % KEY_COLORS.length];
    grid[cell.y * cols + cell.x] = DOOR;
    const door = { x: cell.x, y: cell.y, color, open: false };
    doors.push(door);
    doorAt.set(key(cell.x, cell.y), door);
  }
  // Keys: each key goes in territory reachable when earlier doors are open
  // and its own door (and later ones) are still shut; prefer far cells.
  for (let i = 0; i < doors.length; i++) {
    const pass = (x, y) => {
      const d = doorAt.get(key(x, y));
      if (d) return doors.indexOf(d) < i;
      return grid[y * cols + x] !== WALL;
    };
    const dist = bfsDistances(cols, rows, pass, start.x, start.y);
    const taken = new Set([
      key(start.x, start.y),
      key(exit.x, exit.y),
      ...keys.map((k) => key(k.x, k.y)),
      ...doors.map((d) => key(d.x, d.y)),
    ]);
    let pool = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const d = dist[y * cols + x];
        if (d >= 5 && !taken.has(key(x, y))) pool.push({ x, y, d });
      }
    }
    pool.sort((a, b) => b.d - a.d);
    pool = pool.slice(0, Math.max(3, Math.floor(pool.length / 3)));
    const spot = pool.length > 0 ? rng.pick(pool) : start;
    keys.push({ x: spot.x, y: spot.y, color: doors[i].color, taken: false });
  }

  // --- lantern shards: dead ends first, then far cells --------------------
  const shards = [];
  const shardTaken = new Set([
    key(start.x, start.y),
    key(exit.x, exit.y),
    ...keys.map((k) => key(k.x, k.y)),
    ...doors.map((d) => key(d.x, d.y)),
  ]);
  const deadEnds = [];
  const farCells = [];
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      if (grid[y * cols + x] !== FLOOR || shardTaken.has(key(x, y))) continue;
      const neighbours = DIRS.filter((d) => grid[(y + d.y) * cols + (x + d.x)] !== WALL).length;
      if (neighbours === 1) deadEnds.push({ x, y });
      else if (fromStart[y * cols + x] >= solutionSteps * 0.5) farCells.push({ x, y });
    }
  }
  rng.shuffle(deadEnds);
  rng.shuffle(farCells);
  for (const spot of [...deadEnds, ...farCells]) {
    if (shards.length >= spec.shards) break;
    shards.push({ x: spot.x, y: spot.y, taken: false });
    shardTaken.add(key(spot.x, spot.y));
  }

  // --- shadow patrollers: loop routes between two corridor cells ---------
  const patrollers = [];
  const floors = [];
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      if (grid[y * cols + x] === FLOOR && fromStart[y * cols + x] >= 6) floors.push({ x, y });
    }
  }
  for (let i = 0; i < spec.patrollers && floors.length > 4; i++) {
    const a = rng.pick(floors);
    const dist = bfsDistances(cols, rows, open, a.x, a.y);
    const candidates = floors.filter((c) => {
      const d = dist[c.y * cols + c.x];
      return d >= 6 && d <= 14;
    });
    if (candidates.length === 0) continue;
    const b = rng.pick(candidates);
    const there = bfsPath(cols, rows, open, a.x, a.y, b.x, b.y);
    if (!there || there.length < 4) continue;
    const back = [...there].reverse();
    patrollers.push({
      path: [{ x: a.x, y: a.y }, ...there, ...back.slice(1)],
      speed: 2.0 + rng.float() * 0.7,
      phase: rng.float(),
    });
  }

  return {
    cols,
    rows,
    grid,
    start,
    exit,
    doors,
    keys,
    shards,
    patrollers,
    solutionSteps,
    parSeconds: Math.max(12, solutionSteps / 4.2),
    seed,
    name: spec.name,
    index: levelIndex,
  };
}

/** Can the player stand on (x, y)? Doors need their key unless already open. */
export function passable(level, heldKeys, x, y) {
  if (x < 0 || y < 0 || x >= level.cols || y >= level.rows) return false;
  const cell = level.grid[y * level.cols + x];
  if (cell === WALL) return false;
  if (cell === DOOR) {
    const door = level.doors.find((d) => d.x === x && d.y === y);
    return door.open || heldKeys.has(door.color);
  }
  return true;
}

/** S/A/B/C rating for a finished level. */
export function rate(level, seconds, steps, shardsGot) {
  const timeRatio = seconds / level.parSeconds;
  const shardFrac = level.shards.length === 0 ? 1 : shardsGot / level.shards.length;
  const stepRatio = steps / Math.max(1, level.solutionSteps);
  if (timeRatio <= 1.55 && shardFrac >= 0.8 && stepRatio <= 2.2) return 'S';
  if (timeRatio <= 2.2 && shardFrac >= 0.5) return 'A';
  if (timeRatio <= 3.2) return 'B';
  return 'C';
}
