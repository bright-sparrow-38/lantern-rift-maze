// main.js — game state machine and update loop for Lantern Rift Maze.
//
// States: title -> playing -> clear -> (next level | allclear), with a
// paused flag that freezes the clock and every actor (P/Esc, window blur,
// or the resume button). The player walks cell to cell with smooth pixel
// interpolation; arrival at a cell center is what triggers pickups, doors
// and the exit. Clicking a mapped cell auto-walks a BFS path. Shadow
// patrols follow BFS routes back and forth; touching one costs +5s and a
// one-cell knockback, never death. Lantern echoes (H) spend one of three
// charges to pulse the nearest hidden shard on the minimap, and Today's
// Rift mode chains the three levels from the date seed YYYYMMDD.
//
// Screenshot mode (?shot=title|play|door|clear&seed=N&level=L) boots the
// real game and drives it with the same movement code: a planner repeatedly
// picks the next objective (key, then its door, then shards/exit) and walks
// the BFS route, waiting for true arrival at each cell. When the target
// scene is reached it sets window.__shotReady for the screenshot script.

import { buildLevel, bfs, pathTo, findPath, hasWall, keyOf, gradeFor, totalGrade, LEVELS } from './maze.js';
import { drawGame, screenToCell, cellCenterPx, BUTTONS, TILE, VIEW_RADIUS } from './render.js';
import { createInput } from './input.js';
import { sfx, unlockAudio, setMuted, isMuted } from './audio.js';
import { recordLevel, recordTotal } from './storage.js';
import { freshSeed } from './random.js';

const PLAYER_SPEED = 5.4; // cells per second
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const params = new URLSearchParams(window.location.search);
const shotMode = params.get('shot');
const shotSeed = Number(params.get('seed')) || 555;
const shotLevel = Math.max(0, Math.min(2, Number(params.get('level')) || 0));

const game = {
  state: 'title',
  levelIndex: 0,
  level: null,
  seed: freshSeed(),
  player: null,
  patrols: [],
  explored: new Set(),
  keysHeld: new Set(),
  time: 0,
  steps: 0,
  shardsGot: 0,
  timerStarted: false,
  particles: [],
  clearInfo: null,
  muted: false,
  totals: null,
  echoesLeft: 3,
  echoPulse: null,
  intro: null,
  paused: false,
  daily: null, // { seed, label } in Today's Rift mode
};

let autoPath = null; // remaining cells for click-to-walk
let shotPlan = null; // { kind, phase, shardsTarget, done }
let confettiTimer = 0;

function resetTotals() {
  game.totals = { time: 0, steps: 0, shards: 0, shardsTotal: 0, parSum: 0, solutionSum: 0 };
}

function doorAt(x, y) {
  return game.level.doors.find((d) => d.x === x && d.y === y);
}

function passableForPlayer(x, y) {
  const door = doorAt(x, y);
  if (!door || door.open) return true;
  return game.keysHeld.has(door.color.id);
}

function startLevel(levelIndex, seed) {
  game.levelIndex = levelIndex;
  game.seed = seed;
  game.level = buildLevel(levelIndex, seed);
  const startPx = cellCenterPx(game.level.start.x, game.level.start.y);
  game.player = {
    cx: game.level.start.x,
    cy: game.level.start.y,
    px: startPx.x,
    py: startPx.y,
    dir: 1,
    moving: false,
    tx: startPx.x,
    ty: startPx.y,
    tcx: game.level.start.x,
    tcy: game.level.start.y,
    walkPhase: 0,
    invuln: 0,
    forced: false,
  };
  game.patrols = game.level.patrolRoutes.map((route, i) => {
    const c = cellCenterPx(route[0].x, route[0].y);
    return { route, seg: 0, dirSign: 1, px: c.x, py: c.y, phase: i * 1.7, speed: 1.9 + levelIndex * 0.25 + i * 0.12, trail: [] };
  });
  game.explored = new Set();
  game.keysHeld = new Set();
  game.time = 0;
  game.steps = 0;
  game.shardsGot = 0;
  game.timerStarted = false;
  game.particles = [];
  game.clearInfo = null;
  game.echoesLeft = 3;
  game.echoPulse = null;
  game.intro = { age: 0 };
  game.paused = false;
  autoPath = null;
  updateExplored();
  setStatus(`Level ${levelIndex + 1}: ${game.level.spec.name}. Find the key, open the door, reach the portal.`);
}

function setStatus(msg) {
  if (statusEl) statusEl.textContent = msg;
}

function updateExplored() {
  const fx = game.player.px / TILE - 0.5;
  const fy = game.player.py / TILE - 0.5;
  const r = Math.ceil(VIEW_RADIUS) + 1;
  const cx0 = Math.round(fx);
  const cy0 = Math.round(fy);
  for (let cy = cy0 - r; cy <= cy0 + r; cy++) {
    for (let cx = cx0 - r; cx <= cx0 + r; cx++) {
      if (cx < 0 || cy < 0 || cx >= game.level.w || cy >= game.level.h) continue;
      const dx = cx - fx;
      const dy = cy - fy;
      if (dx * dx + dy * dy <= (VIEW_RADIUS + 0.45) * (VIEW_RADIUS + 0.45)) game.explored.add(keyOf(cx, cy));
    }
  }
}

function spawnParticles(x, y, colors, count, speed = 90, life = 0.7, size = 4, gravity = 160) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.85);
    game.particles.push({
      x, y,
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v - 40,
      life: life * (0.6 + Math.random() * 0.7),
      maxLife: life,
      color: colors[i % colors.length],
      size: size * (0.6 + Math.random() * 0.8),
      gravity,
      // gold motes sometimes sparkle as four-point stars (confetti)
      star: colors[i % colors.length] === '#ffd166' && Math.random() < 0.55,
      spin: Math.random() * Math.PI,
    });
  }
}

function updateParticles(dt) {
  for (const pt of game.particles) {
    pt.life -= dt;
    pt.vy += pt.gravity * dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
  }
  game.particles = game.particles.filter((pt) => pt.life > 0);
}

/** Begin walking into a neighbouring cell. Returns true when the step starts. */
function tryStep(dx, dy, forced = false) {
  const p = game.player;
  if (p.moving) return false;
  const d = dy === -1 ? 0 : dx === 1 ? 1 : dy === 1 ? 2 : 3;
  p.dir = d;
  const nx = p.cx + dx;
  const ny = p.cy + dy;
  if (nx < 0 || ny < 0 || nx >= game.level.w || ny >= game.level.h) return false;
  if (hasWall(game.level, p.cx, p.cy, d)) {
    if (!forced) sfx.bump();
    return false;
  }
  const door = doorAt(nx, ny);
  if (door && !door.open && !game.keysHeld.has(door.color.id)) {
    if (!forced) sfx.bump();
    return false;
  }
  const c = cellCenterPx(nx, ny);
  p.moving = true;
  p.forced = forced;
  p.tx = c.x;
  p.ty = c.y;
  p.tcx = nx;
  p.tcy = ny;
  if (!game.timerStarted && !forced) game.timerStarted = true;
  if (!forced) game.intro = null; // the intro card yields to the first step
  return true;
}

/**
 * Spend a lantern echo: ping the nearest still-hidden shard (by corridor
 * distance) so it pulses on the expedition map for 1.5 seconds. Three echoes
 * per level; an echo with nothing hidden to find is not spent.
 */
function useEcho() {
  if (game.state !== 'playing') return false;
  if (game.echoesLeft <= 0) {
    sfx.bump();
    setStatus('No echoes left this level.');
    return false;
  }
  const hidden = game.level.shards.filter((s) => !s.taken && !game.explored.has(keyOf(s.x, s.y)));
  if (hidden.length === 0) {
    setStatus('The echo fades — no hidden shards remain.');
    return false;
  }
  const reach = bfs(game.level, game.player.cx, game.player.cy, null);
  let best = null;
  let bestDist = Infinity;
  for (const shard of hidden) {
    const d = reach.dist.get(keyOf(shard.x, shard.y));
    if (d !== undefined && d < bestDist) {
      bestDist = d;
      best = shard;
    }
  }
  if (!best) return false;
  game.echoesLeft--;
  game.echoPulse = { x: best.x, y: best.y, ttl: 1.5, max: 1.5 };
  sfx.echo();
  spawnParticles(game.player.px, game.player.py, ['#aef4ff', '#ffd166'], 10, 60, 0.5, 3, 40);
  setStatus('Echo ping — a hidden shard pulses on your map.');
  return true;
}

/** Step toward a specific neighbouring cell (used by path following). */
function stepToward(cell) {
  const p = game.player;
  const dx = Math.sign(cell.x - p.cx);
  const dy = Math.sign(cell.y - p.cy);
  if (dx === 0 && dy === 0) return true;
  if (Math.abs(cell.x - p.cx) + Math.abs(cell.y - p.cy) !== 1) return false;
  return tryStep(dx, dy);
}

/** Arrival at a cell center: pickups, doors, exit all trigger here. */
function onArrive() {
  const p = game.player;
  if (!p.forced) {
    game.steps++;
    sfx.step();
  }
  p.forced = false;
  updateExplored();
  const level = game.level;

  for (const key of level.keys) {
    if (!key.taken && key.x === p.cx && key.y === p.cy) {
      key.taken = true;
      game.keysHeld.add(key.color.id);
      sfx.key();
      spawnParticles(p.px, p.py, [key.color.main, '#fff3cf'], 14, 80, 0.6, 4);
      setStatus(`Picked up the ${key.color.label} Key.`);
    }
  }
  for (const shard of level.shards) {
    if (!shard.taken && shard.x === p.cx && shard.y === p.cy) {
      shard.taken = true;
      game.shardsGot++;
      sfx.shard();
      spawnParticles(p.px, p.py, ['#ffe9a8', '#ffd166', '#fff7dd'], 12, 75, 0.55, 3.5);
    }
  }
  const door = doorAt(p.cx, p.cy);
  if (door && !door.open && game.keysHeld.has(door.color.id)) {
    door.open = true;
    game.keysHeld.delete(door.color.id);
    sfx.door();
    spawnParticles(p.px, p.py, [door.color.main, '#ffffff'], 20, 110, 0.8, 4.5);
    setStatus(`The ${door.color.label} Door swings open.`);
  }
  if (p.cx === level.exit.x && p.cy === level.exit.y) finishLevel();
}

function finishLevel() {
  const level = game.level;
  const grade = gradeFor(level, game.time, game.steps, game.shardsGot);
  const result = { time: game.time, steps: game.steps, shards: game.shardsGot, grade };
  const { record, isNewBest } = recordLevel(game.levelIndex, result);
  game.totals.time += game.time;
  game.totals.steps += game.steps;
  game.totals.shards += game.shardsGot;
  game.totals.shardsTotal += level.shards.length;
  game.totals.parSum += level.parSeconds;
  game.totals.solutionSum += level.solutionSteps;
  sfx.win();
  spawnParticles(game.player.px, game.player.py, ['#ffd166', '#4de8ff', '#7dff9a', '#ff9ad5'], 42, 150, 1.1, 5);
  confettiTimer = 1.6;
  if (game.levelIndex === LEVELS.length - 1) {
    const t = game.totals;
    const ratio = t.shardsTotal === 0 ? 1 : t.shards / t.shardsTotal;
    const tGrade = totalGrade(t.parSum, t.solutionSum, t.time, t.steps, ratio);
    const totalResult = { time: t.time, steps: t.steps, shards: t.shards, grade: tGrade };
    const totalRec = recordTotal(totalResult);
    game.clearInfo = { ...totalResult, shardsTotal: t.shardsTotal, best: totalRec.record, isNewBest: totalRec.isNewBest };
    game.state = 'allclear';
    setStatus(`Expedition complete! Grade ${tGrade}.`);
  } else {
    game.clearInfo = { ...result, best: record, isNewBest };
    game.state = 'clear';
    setStatus(`Level clear! Grade ${grade}. Press Enter for the next level.`);
  }
  if (shotPlan && shotPlan.kind === 'clear') markShotReady();
}

function updatePlayer(dt) {
  const p = game.player;
  if (p.invuln > 0) p.invuln -= dt;
  if (p.moving) {
    const dx = p.tx - p.px;
    const dy = p.ty - p.py;
    const dist = Math.hypot(dx, dy);
    const travel = PLAYER_SPEED * TILE * dt;
    p.walkPhase += dt * 11;
    if (travel >= dist) {
      p.px = p.tx;
      p.py = p.ty;
      p.cx = p.tcx;
      p.cy = p.tcy;
      p.moving = false;
      onArrive();
    } else {
      p.px += (dx / dist) * travel;
      p.py += (dy / dist) * travel;
      updateExplored();
    }
    return;
  }
  // idle: decide the next step
  if (shotPlan && !shotPlan.done) {
    shotDrive();
    return;
  }
  if (autoPath && autoPath.length > 0) {
    const next = autoPath[0];
    if (next.x === p.cx && next.y === p.cy) {
      autoPath.shift();
      return;
    }
    if (stepToward(next)) {
      autoPath.shift();
    } else {
      autoPath = null;
    }
    return;
  }
  const held = input.heldDirection();
  if (held !== null) {
    const d = input.dirs[held];
    tryStep(d.dx, d.dy);
  }
}

function updatePatrols(dt) {
  for (const patrol of game.patrols) {
    const route = patrol.route;
    if (route.length < 2) continue;
    const targetCell = route[patrol.seg + patrol.dirSign] || route[patrol.seg];
    const c = cellCenterPx(targetCell.x, targetCell.y);
    const dx = c.x - patrol.px;
    const dy = c.y - patrol.py;
    const dist = Math.hypot(dx, dy);
    const travel = patrol.speed * TILE * dt;
    if (travel >= dist) {
      patrol.px = c.x;
      patrol.py = c.y;
      patrol.seg += patrol.dirSign;
      if (patrol.seg >= route.length - 1) patrol.dirSign = -1;
      if (patrol.seg <= 0) patrol.dirSign = 1;
    } else {
      patrol.px += (dx / dist) * travel;
      patrol.py += (dy / dist) * travel;
    }
    // ember trail: remember recent positions for the renderer
    const lastTrail = patrol.trail[patrol.trail.length - 1];
    if (!lastTrail || Math.hypot(patrol.px - lastTrail.x, patrol.py - lastTrail.y) > 7) {
      patrol.trail.push({ x: patrol.px, y: patrol.py });
      if (patrol.trail.length > 9) patrol.trail.shift();
    }
    // collision with the player
    const p = game.player;
    if (game.state === 'playing' && p.invuln <= 0) {
      const pd = Math.hypot(p.px - patrol.px, p.py - patrol.py);
      if (pd < TILE * 0.55) {
        game.time += 5;
        p.invuln = 1.2;
        sfx.hit();
        spawnParticles(p.px, p.py, ['#9660ff', '#e9dcff'], 16, 100, 0.6, 4);
        setStatus('A shadow caught you: +5 seconds!');
        // knockback one cell away from the shadow, if that cell is open
        p.moving = false;
        p.px = cellCenterPx(p.cx, p.cy).x;
        p.py = cellCenterPx(p.cx, p.cy).y;
        const kx = Math.abs(p.px - patrol.px) >= Math.abs(p.py - patrol.py) ? Math.sign(p.px - patrol.px) : 0;
        const ky = kx === 0 ? Math.sign(p.py - patrol.py) : 0;
        if (kx !== 0 || ky !== 0) tryStep(kx, ky, true);
      }
    }
  }
}

// ---------------------------------------------------------------- shot mode

function markShotReady() {
  if (!shotPlan) return;
  shotPlan.done = true;
  window.__shotReady = true;
}

/** BFS path from the player to a target under current door/key rules. */
function routeTo(tx, ty) {
  const p = game.player;
  return findPath(game.level, p.cx, p.cy, tx, ty, passableForPlayer);
}

/** Walk one step along the BFS route to a target; false when already there. */
function walkToward(tx, ty) {
  const p = game.player;
  if (p.cx === tx && p.cy === ty) return false;
  const path = routeTo(tx, ty);
  if (!path || path.length < 2) return false;
  return stepToward(path[1]);
}

/** The next key/door objective, or the exit when all doors are open. */
function nextObjective() {
  for (const door of game.level.doors) {
    if (door.open) continue;
    if (!game.keysHeld.has(door.color.id)) {
      const key = game.level.keys.find((k) => k.color.id === door.color.id);
      return { kind: 'key', x: key.x, y: key.y, door };
    }
    return { kind: 'door', x: door.x, y: door.y, door };
  }
  return { kind: 'exit', x: game.level.exit.x, y: game.level.exit.y };
}

function exploredRatio() {
  return game.explored.size / (game.level.w * game.level.h);
}

/**
 * Stage the patrol whose route comes closest to the player: advance it along
 * its own route to the nearest route point and hold it there (still wobbling
 * in place) so the screenshot can frame player and shadow together.
 */
function stagePatrolForShot() {
  const p = game.player;
  let best = null;
  for (const patrol of game.patrols) {
    patrol.route.forEach((cell, i) => {
      const c = cellCenterPx(cell.x, cell.y);
      const d = Math.hypot(c.x - p.px, c.y - p.py);
      if (!best || d < best.d) best = { patrol, d, i };
    });
  }
  if (!best) return null;
  const { patrol, i } = best;
  const c = cellCenterPx(patrol.route[i].x, patrol.route[i].y);
  patrol.px = c.x;
  patrol.py = c.y;
  patrol.seg = i;
  patrol.dirSign = i >= patrol.route.length - 1 ? -1 : 1;
  patrol.speed = 1.0; // keeps drifting so its ember trail shows in the shot
  // pre-fill the trail from the route behind it, as if it just walked here
  patrol.trail = [];
  for (let k = Math.max(0, i - 5); k < i; k++) {
    const tc = cellCenterPx(patrol.route[k].x, patrol.route[k].y);
    patrol.trail.push({ x: tc.x, y: tc.y });
  }
  return patrol;
}

function shotDrive() {
  const p = game.player;
  const plan = shotPlan;
  if (plan.kind === 'door') {
    // First key, first door, then one step onward so the open door frame
    // stays in shot with the keeper beside it.
    const door = game.level.doors[0];
    if (plan.phase === 'objectives') {
      if (!door.open) {
        if (!game.keysHeld.has(door.color.id)) {
          const key = game.level.keys.find((k) => k.color.id === door.color.id);
          walkToward(key.x, key.y);
        } else {
          walkToward(door.x, door.y);
        }
      } else {
        plan.phase = 'stepOut';
        // Step to the neighbouring cell that leads toward the exit
        // (distances ignore doors, since later doors may still be shut).
        const toExit = bfs(game.level, game.level.exit.x, game.level.exit.y, null);
        let bestCell = null;
        let bestDist = Infinity;
        for (const d of [{ dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }]) {
          const nx = p.cx + d.dx;
          const ny = p.cy + d.dy;
          if (nx === door.x && ny === door.y) continue;
          const dist = toExit.dist.get(keyOf(nx, ny));
          if (dist !== undefined && dist < bestDist) {
            bestDist = dist;
            bestCell = { x: nx, y: ny };
          }
        }
        if (bestCell) stepToward(bestCell);
        else markShotReady();
      }
    } else if (plan.phase === 'stepOut') {
      const c = cellCenterPx(door.x, door.y);
      spawnParticles(c.x, c.y, [door.color.main, '#ffffff', '#ffd166'], 22, 110, 0.9, 4.5);
      markShotReady();
    }
    return;
  }
  if (plan.kind === 'play') {
    // Mid-expedition scene: walk the key/door route only until the map is
    // roughly two-thirds filled and the portal has been glimpsed, so the
    // fog boundary and the half-drawn map stay visible in the shot.
    const portalSeen = game.explored.has(keyOf(game.level.exit.x, game.level.exit.y));
    const doorsOpen = game.level.doors.filter((d) => d.open).length;
    const readyToStage = doorsOpen >= 1 && portalSeen && exploredRatio() >= 0.55;
    if (!plan.stagedPatrol) {
      if (readyToStage) {
        plan.stagedPatrol = stagePatrolForShot();
      } else {
        const obj = nextObjective();
        if (obj.kind !== 'exit') {
          walkToward(obj.x, obj.y);
        } else {
          // head for the exit but never step onto it
          const path = routeTo(game.level.exit.x, game.level.exit.y);
          if (path && path.length > 2) stepToward(path[1]);
          else if (portalSeen) plan.stagedPatrol = stagePatrolForShot();
          else {
            // beside the exit yet somehow not seen: nudge to a neighbour
            const reach = bfs(game.level, p.cx, p.cy, passableForPlayer);
            let bestCell = null;
            let bestDist = Infinity;
            for (const [k, d] of reach.dist) {
              if (game.explored.has(k)) continue;
              const [xs, ys] = k.split(',');
              const cx = Number(xs);
              const cy = Number(ys);
              if (cx === game.level.exit.x && cy === game.level.exit.y) continue;
              if (d < bestDist) {
                bestDist = d;
                bestCell = { x: cx, y: cy };
              }
            }
            if (bestCell) walkToward(bestCell.x, bestCell.y);
            else plan.stagedPatrol = stagePatrolForShot();
          }
        }
        return;
      }
    }
    // frame the keeper with a shadow: walk toward the staged patrol until
    // it is inside the lantern light, then spend an echo so the minimap
    // pulse is caught in the shot too
    const patrol = plan.stagedPatrol;
    if (!patrol) {
      markShotReady();
      return;
    }
    const dCells = Math.hypot(patrol.px - p.px, patrol.py - p.py) / TILE;
    if (dCells <= 3.6) {
      useEcho();
      markShotReady();
      return;
    }
    const pc = { x: Math.floor(patrol.px / TILE), y: Math.floor(patrol.py / TILE) };
    if (!walkToward(pc.x, pc.y)) {
      useEcho();
      markShotReady();
    }
    return;
  }
  if (plan.kind === 'clear') {
    const obj = nextObjective();
    if (obj.kind !== 'exit') {
      walkToward(obj.x, obj.y);
      return;
    }
    if (game.shardsGot < 4) {
      // detour to the nearest remaining shard (4 of 5 = the S-grade share)
      let bestShard = null;
      let bestLen = Infinity;
      for (const shard of game.level.shards) {
        if (shard.taken) continue;
        const path = routeTo(shard.x, shard.y);
        if (path && path.length < bestLen) {
          bestLen = path.length;
          bestShard = shard;
        }
      }
      if (bestShard) {
        walkToward(bestShard.x, bestShard.y);
        return;
      }
    }
    walkToward(game.level.exit.x, game.level.exit.y);
  }
}

// ------------------------------------------------------------------- input

function beginExpedition() {
  game.daily = null;
  resetTotals();
  startLevel(0, shotMode ? shotSeed : freshSeed());
  game.state = 'playing';
  sfx.start();
}

/** Today's Rift: the seed is the local date (YYYYMMDD), chained +1 per level. */
function dailySeedFor(date) {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function beginDaily() {
  const now = new Date();
  const seed = dailySeedFor(now);
  const label = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  game.daily = { seed, label };
  resetTotals();
  startLevel(0, seed);
  game.state = 'playing';
  sfx.start();
  setStatus(`Today's Rift ${label}: three mazes from today's seed.`);
}

function nextAfterClear() {
  if (game.state === 'allclear') {
    if (game.daily) beginDaily();
    else beginExpedition();
    return;
  }
  if (game.state === 'clear') {
    startLevel(game.levelIndex + 1, game.seed + 1);
    game.state = 'playing';
    sfx.start();
  }
}

/** Pause freezes the clock, the keeper and the shadows; P/Esc resumes. */
function setPaused(value) {
  if (game.state !== 'playing') return;
  if (game.paused === value) return;
  game.paused = value;
  setStatus(value ? 'Paused. Press P or Esc to resume.' : 'Resumed.');
}

const input = createInput(canvas, {
  onAnyGesture: () => unlockAudio(),
  onDirection: () => {
    autoPath = null;
  },
  onEcho: () => {
    if (!game.paused) useEcho();
  },
  onPause: () => {
    setPaused(!game.paused);
  },
  onBlur: () => {
    if (!shotPlan) setPaused(true);
  },
  onRestart: () => {
    if (game.state === 'playing' || game.state === 'clear') {
      startLevel(game.levelIndex, game.seed);
      game.state = 'playing';
    }
  },
  onMute: () => {
    setMuted(!isMuted());
    game.muted = isMuted();
  },
  onConfirm: () => {
    if (game.paused) return;
    if (game.state === 'title') beginExpedition();
    else if (game.state === 'clear' || game.state === 'allclear') nextAfterClear();
  },
  onClick: (x, y) => {
    const inRect = (r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    if (game.paused && inRect(BUTTONS.resume)) {
      setPaused(false);
      return;
    }
    if (game.state === 'title' && inRect(BUTTONS.start)) {
      beginExpedition();
      return;
    }
    if (game.state === 'title' && inRect(BUTTONS.daily)) {
      beginDaily();
      return;
    }
    if ((game.state === 'clear' || game.state === 'allclear') && inRect(BUTTONS.next)) {
      nextAfterClear();
      return;
    }
    if (game.state !== 'playing' || shotPlan) return;
    const cell = screenToCell(game, x, y);
    if (!cell) return;
    if (!game.explored.has(keyOf(cell.x, cell.y))) return;
    const path = routeTo(cell.x, cell.y);
    if (path && path.length > 1) autoPath = path.slice(1);
  },
});

// -------------------------------------------------------------------- boot

resetTotals();
function showTitlePreview(levelIndex, seed) {
  startLevel(levelIndex, seed);
  // Title backdrop: reveal the whole preview maze (dimmed by the title
  // overlay) so the screen reads as a maze game at a glance. Starting the
  // expedition rebuilds the level with proper fog.
  for (let y = 0; y < game.level.h; y++) {
    for (let x = 0; x < game.level.w; x++) game.explored.add(keyOf(x, y));
  }
  game.state = 'title';
}
if (shotMode === 'title') {
  showTitlePreview(0, shotSeed);
  window.__shotReady = true;
} else if (shotMode === 'play' || shotMode === 'door' || shotMode === 'clear') {
  startLevel(shotLevel, shotSeed);
  game.state = 'playing';
  shotPlan = { kind: shotMode, phase: 'objectives', done: false };
} else {
  showTitlePreview(0, freshSeed());
}
window.__game = game;

let lastNow = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastNow) / 1000);
  lastNow = now;
  if (game.state === 'playing' && !game.paused) {
    if (game.timerStarted) game.time += dt;
    if (game.intro) {
      game.intro.age += dt;
      if (game.intro.age > 1.35) game.intro = null;
    }
    if (game.echoPulse) {
      game.echoPulse.ttl -= dt;
      if (game.echoPulse.ttl <= 0) game.echoPulse = null;
    }
    updatePlayer(dt);
    updatePatrols(dt);
  }
  if ((game.state === 'clear' || game.state === 'allclear') && confettiTimer > 0) {
    confettiTimer -= dt;
    if (Math.random() < 0.5) {
      spawnParticles(
        game.player.px + (Math.random() - 0.5) * 220,
        game.player.py - 120,
        ['#ffd166', '#4de8ff', '#7dff9a', '#ff9ad5'],
        3, 40, 1.2, 4, 120,
      );
    }
  }
  if (!game.paused) updateParticles(dt);
  drawGame(ctx, game, now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
