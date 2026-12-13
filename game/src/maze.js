// maze.js — level construction and grid queries for Lantern Rift Maze.
//
// A level is a rectangular grid of cells. Walls live on the edges between
// cells (and around the border). Generation carves a perfect maze with a
// recursive backtracker, knocks out a few extra walls to make loops, then
// places the exit, key/door pairs, lantern shards and shadow patrol routes
// with breadth-first searches so every level is guaranteed solvable.
//
// Solvability argument for keys and doors: doors are placed in order along
// the unique start-to-exit solution path. Key i is chosen from the region a
// BFS reaches from the start when doors before i are treated as open and
// doors i..end as shut — by construction that region is exactly where a
// player who has opened the earlier doors can walk, so key i is always
// reachable before door i, and door i then opens the way to key i+1.
// Induction over the door order gives a full solution; buildLevel also
// measures that solution (start -> key -> door -> ... -> exit) to derive
// the par time used for grading.

import { makeRng, randInt, pick, shuffle } from './random.js';

export const LEVELS = [
  { name: 'Ember Hollow', w: 15, h: 11, doors: 1, shards: 5, patrols: 1 },
  { name: 'Neon Undercroft', w: 21, h: 15, doors: 2, shards: 7, patrols: 2 },
  { name: 'The Deep Rift', w: 27, h: 19, doors: 2, shards: 9, patrols: 3 },
];

export const KEY_COLORS = [
  { id: 'gold', label: 'Gold', main: '#ffd166', dark: '#a97b1e', glow: 'rgba(255,209,102,' },
  { id: 'cyan', label: 'Cyan', main: '#4de8ff', dark: '#1c7d94', glow: 'rgba(77,232,255,' },
];

export const DIRS = [
  { dx: 0, dy: -1, name: 'up' },
  { dx: 1, dy: 0, name: 'right' },
  { dx: 0, dy: 1, name: 'down' },
  { dx: -1, dy: 0, name: 'left' },
];

export function keyOf(x, y) {
  return `${x},${y}`;
}

export function parseKey(k) {
  const i = k.indexOf(',');
  return { x: Number(k.slice(0, i)), y: Number(k.slice(i + 1)) };
}

function idx(w, x, y) {
  return y * w + x;
}

/** Recursive-backtracker carving on the cell graph; returns the wall set. */
function carveMaze(rng, w, h) {
  // walls: Set of "x,y,dirIndex" meaning the edge from (x,y) toward DIRS[dir]
  // is walled. Stored once per undirected edge using the lower cell.
  const walls = new Set();
  const edgeId = (x, y, d) => {
    const nx = x + DIRS[d].dx;
    const ny = y + DIRS[d].dy;
    return x < nx || (x === nx && y < ny) ? `${x},${y},${d}` : `${nx},${ny},${(d + 2) % 4}`;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let d = 0; d < 4; d++) {
        const nx = x + DIRS[d].dx;
        const ny = y + DIRS[d].dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) walls.add(edgeId(x, y, d));
      }
    }
  }
  const seen = new Set([keyOf(0, 0)]);
  const stack = [{ x: 0, y: 0 }];
  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const options = [];
    for (let d = 0; d < 4; d++) {
      const nx = cur.x + DIRS[d].dx;
      const ny = cur.y + DIRS[d].dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && !seen.has(keyOf(nx, ny))) options.push(d);
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const d = pick(rng, options);
    walls.delete(edgeId(cur.x, cur.y, d));
    const nx = cur.x + DIRS[d].dx;
    const ny = cur.y + DIRS[d].dy;
    seen.add(keyOf(nx, ny));
    stack.push({ x: nx, y: ny });
  }
  // Knock out a few extra walls so the maze has loops and alternate routes.
  const loops = Math.max(2, Math.round(w * h * 0.045));
  const wallList = shuffle(rng, [...walls]);
  for (let i = 0; i < Math.min(loops, wallList.length); i++) walls.delete(wallList[i]);
  return { walls, edgeId };
}

export function hasWall(level, x, y, d) {
  const nx = x + DIRS[d].dx;
  const ny = y + DIRS[d].dy;
  if (nx < 0 || ny < 0 || nx >= level.w || ny >= level.h) return true;
  return level.walls.has(level.edgeId(x, y, d));
}

/**
 * Breadth-first search over cells. `passable(x, y)` decides whether a cell may
 * be entered (walls are always respected). Returns { dist: Map, prev: Map }.
 */
export function bfs(level, sx, sy, passable) {
  const dist = new Map();
  const prev = new Map();
  const queue = [{ x: sx, y: sy }];
  dist.set(keyOf(sx, sy), 0);
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const cd = dist.get(keyOf(cur.x, cur.y));
    for (let d = 0; d < 4; d++) {
      if (hasWall(level, cur.x, cur.y, d)) continue;
      const nx = cur.x + DIRS[d].dx;
      const ny = cur.y + DIRS[d].dy;
      const k = keyOf(nx, ny);
      if (dist.has(k)) continue;
      if (passable && !passable(nx, ny)) continue;
      dist.set(k, cd + 1);
      prev.set(k, keyOf(cur.x, cur.y));
      queue.push({ x: nx, y: ny });
    }
  }
  return { dist, prev };
}

/** Reconstruct a BFS path (list of cells, start..goal) or null. */
export function pathTo(bfsResult, sx, sy, gx, gy) {
  const goalK = keyOf(gx, gy);
  if (!bfsResult.dist.has(goalK)) return null;
  const path = [];
  let k = goalK;
  while (k !== keyOf(sx, sy)) {
    path.push(parseKey(k));
    k = bfsResult.prev.get(k);
    if (k === undefined) return null;
  }
  path.push({ x: sx, y: sy });
  path.reverse();
  return path;
}

/** Convenience: shortest path between two cells under a passable rule. */
export function findPath(level, sx, sy, gx, gy, passable) {
  return pathTo(bfs(level, sx, sy, passable), sx, sy, gx, gy);
}

function degree(level, x, y) {
  let n = 0;
  for (let d = 0; d < 4; d++) if (!hasWall(level, x, y, d)) n++;
  return n;
}

/**
 * Build one level. Doors sit on the start-to-exit solution path; each key is
 * placed in the region reachable when earlier doors are open and its own door
 * is still shut, preferring far, off-path cells so the player must detour.
 */
export function buildLevel(levelIndex, seed) {
  const spec = LEVELS[levelIndex];
  const rng = makeRng(seed * 7919 + levelIndex * 104729 + 13);
  const { w, h } = spec;
  const { walls, edgeId } = carveMaze(rng, w, h);
  const level = {
    index: levelIndex,
    spec,
    w,
    h,
    walls,
    edgeId,
    seed,
    start: { x: 0, y: 0 },
    exit: { x: w - 1, y: h - 1 },
    doors: [],
    keys: [],
    shards: [],
    patrolRoutes: [],
    solutionSteps: 0,
    parSeconds: 0,
  };

  // Exit: the reachable cell farthest from the start.
  const open = bfs(level, 0, 0, null);
  let bestD = -1;
  for (const [k, d] of open.dist) {
    if (d > bestD) {
      bestD = d;
      level.exit = parseKey(k);
    }
  }
  const solution = pathTo(open, 0, 0, level.exit.x, level.exit.y);
  const onSolution = new Set(solution.map((c) => keyOf(c.x, c.y)));

  // Doors on the solution path.
  const fractions = spec.doors === 1 ? [0.45] : [0.34, 0.68];
  const used = new Set([keyOf(0, 0), keyOf(level.exit.x, level.exit.y)]);
  fractions.forEach((f, i) => {
    let at = Math.round(f * (solution.length - 1));
    at = Math.max(2, Math.min(solution.length - 3, at));
    while (used.has(keyOf(solution[at].x, solution[at].y)) && at < solution.length - 3) at++;
    const cell = solution[at];
    const door = { x: cell.x, y: cell.y, color: KEY_COLORS[i], open: false, order: i };
    level.doors.push(door);
    used.add(keyOf(cell.x, cell.y));
  });

  const doorAt = (x, y) => level.doors.find((dr) => dr.x === x && dr.y === y);

  // Keys: reachable with earlier doors open, own door (and later ones) shut.
  level.doors.forEach((door, i) => {
    const region = bfs(level, 0, 0, (x, y) => {
      const dr = doorAt(x, y);
      return !dr || dr.order < i;
    });
    const candidates = [];
    for (const [k, d] of region.dist) {
      if (used.has(k)) continue;
      const c = parseKey(k);
      if (c.x === level.exit.x && c.y === level.exit.y) continue;
      const offPath = onSolution.has(k) ? 0 : 6;
      const deadEnd = degree(level, c.x, c.y) === 1 ? 4 : 0;
      candidates.push({ ...c, score: d + offPath + deadEnd + rng() * 3 });
    }
    candidates.sort((a, b) => b.score - a.score);
    // Pick from the upper-middle band: far enough to force a detour, not so
    // far that the key hunt becomes the whole level.
    const lo = Math.floor(candidates.length * 0.15);
    const hi = Math.max(lo + 1, Math.floor(candidates.length * 0.45));
    const chosen = pick(rng, candidates.slice(lo, hi));
    level.keys.push({ x: chosen.x, y: chosen.y, color: door.color, taken: false });
    used.add(keyOf(chosen.x, chosen.y));
  });

  // Shards: dead ends first, then far cells.
  const shardCandidates = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = keyOf(x, y);
      if (used.has(k)) continue;
      const d = open.dist.get(k) ?? 0;
      const deadEnd = degree(level, x, y) === 1 ? 30 : 0;
      shardCandidates.push({ x, y, score: deadEnd + d * 0.4 + rng() * 8 });
    }
  }
  shardCandidates.sort((a, b) => b.score - a.score);
  const shardPool = shuffle(rng, shardCandidates.slice(0, spec.shards * 3));
  for (let i = 0; i < spec.shards && i < shardPool.length; i++) {
    level.shards.push({ x: shardPool[i].x, y: shardPool[i].y, taken: false });
    used.add(keyOf(shardPool[i].x, shardPool[i].y));
  }

  // Patrol routes: BFS paths of 6-14 steps that avoid door cells.
  const noDoors = (x, y) => !doorAt(x, y);
  let guard = 0;
  while (level.patrolRoutes.length < spec.patrols && guard++ < 300) {
    const ax = randInt(rng, w);
    const ay = randInt(rng, h);
    if (doorAt(ax, ay)) continue;
    const from = bfs(level, ax, ay, noDoors);
    const targets = [];
    for (const [k, d] of from.dist) {
      if (d >= 6 && d <= 14) targets.push(k);
    }
    if (targets.length === 0) continue;
    const t = parseKey(pick(rng, targets));
    const route = pathTo(from, ax, ay, t.x, t.y);
    if (route && route.length >= 7) level.patrolRoutes.push(route);
  }
  if (level.patrolRoutes.length === 0) {
    const fallback = findPath(level, 0, 0, level.exit.x, level.exit.y, noDoors);
    if (fallback) level.patrolRoutes.push(fallback.slice(0, Math.min(10, fallback.length)));
  }

  // Solution cost: start -> key1 -> door1 -> key2 -> door2 -> exit.
  let steps = 0;
  let cx = 0;
  let cy = 0;
  const opened = new Set();
  const passWithOpened = (x, y) => {
    const dr = doorAt(x, y);
    return !dr || opened.has(dr.color.id);
  };
  for (const door of level.doors) {
    const key = level.keys.find((k) => k.color.id === door.color.id);
    const toKey = findPath(level, cx, cy, key.x, key.y, passWithOpened);
    steps += (toKey ? toKey.length - 1 : 0);
    cx = key.x;
    cy = key.y;
    opened.add(door.color.id);
    const toDoor = findPath(level, cx, cy, door.x, door.y, passWithOpened);
    steps += (toDoor ? toDoor.length - 1 : 0);
    cx = door.x;
    cy = door.y;
  }
  const toExit = findPath(level, cx, cy, level.exit.x, level.exit.y, passWithOpened);
  steps += (toExit ? toExit.length - 1 : 0);
  level.solutionSteps = Math.max(1, steps);
  level.parSeconds = level.solutionSteps / 4.2;
  return level;
}

/** S/A/B/C grade for one finished level. */
export function gradeFor(level, timeSeconds, steps, shardsGot) {
  const par = level.parSeconds;
  const shardRatio = level.shards.length === 0 ? 1 : shardsGot / level.shards.length;
  if (timeSeconds <= 1.55 * par && shardRatio >= 0.8 && steps <= 2.2 * level.solutionSteps) return 'S';
  if (timeSeconds <= 2.2 * par && shardRatio >= 0.5) return 'A';
  if (timeSeconds <= 3.2 * par) return 'B';
  return 'C';
}

/** Grade for a full three-level expedition from summed totals. */
export function totalGrade(parSum, solutionSum, timeSeconds, steps, shardRatio) {
  if (timeSeconds <= 1.55 * parSum && shardRatio >= 0.8 && steps <= 2.2 * solutionSum) return 'S';
  if (timeSeconds <= 2.2 * parSum && shardRatio >= 0.5) return 'A';
  if (timeSeconds <= 3.2 * parSum) return 'B';
  return 'C';
}

export const GRADE_RANK = { S: 4, A: 3, B: 2, C: 1 };
