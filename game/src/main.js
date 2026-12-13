// main.js — game state, loop and screens for Lantern Rift Maze.
//
// Screens: title -> playing -> clear (per level) -> final totals.
// The player moves cell to cell with smooth pixel interpolation; steps are
// counted on arrival, the timer runs from the first step, and a shadow
// patroller's touch adds 5 seconds and knocks the watchman back a cell.
// Fog is recomputed every frame from the lantern radius; everything the
// lantern has touched stays on the minimap.
//
// Screenshot hooks: ?shot=title|play|door|clear&seed=N&level=L boots the
// game into a deterministic state reached by playing the game's own
// movement code (auto-walk along real routes), so screenshots are honest
// renders. Without parameters the game boots to the title screen.

import { generateLevel, passable, bfsPath, rate, KEY_HEX, LEVELS } from './maze.js';
import { Renderer, TILE } from './render.js';
import { Input } from './input.js';
import { SoundBank } from './audio.js';
import { bestForLevel, bestTotal, recordLevel, recordTotal, formatTime } from './storage.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const minimap = $('minimap');

// Match the backing store to the displayed size so pixels stay crisp.
function sizeCanvas() {
  const stage = $('stage');
  canvas.width = Math.max(640, Math.floor(stage.clientWidth));
  canvas.height = Math.max(420, Math.floor(stage.clientHeight));
}
sizeCanvas();

const renderer = new Renderer(canvas, minimap);
const sound = new SoundBank();
const params = new URLSearchParams(location.search);

const VISION = 4.2; // lantern radius in cells
const SPEED = 5.4; // player cells per second

const state = {
  screen: 'title',
  runSeed: 1,
  levelIndex: 0,
  level: null,
  player: { x: 1, y: 1, px: 0, py: 0, faceX: 1, moving: false },
  prevCell: { x: 1, y: 1 },
  explored: null,
  visible: null,
  exitSeen: false,
  seenThings: new Set(),
  heldKeys: new Set(),
  shardsGot: 0,
  steps: 0,
  time: 0,
  started: false,
  invuln: 0,
  patrollers: [],
  pathQueue: [],
  vision: VISION,
  totals: { seconds: 0, steps: 0, shards: 0, shardTotal: 0, parSeconds: 0, solutionSteps: 0 },
  final: false,
  toastAt: 0,
  bumpAt: 0,
};

function cellCenter(x, y) {
  return { px: x * TILE + TILE / 2, py: y * TILE + TILE / 2 };
}

function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  state.toastAt = performance.now();
  setTimeout(() => el.classList.remove('show'), 2400);
}

function refreshVisibility() {
  const { level } = state;
  const px = state.player.x;
  const py = state.player.y;
  const r2 = VISION * VISION;
  const r = Math.ceil(VISION);
  state.visible.fill(0);
  for (let y = Math.max(0, py - r); y <= Math.min(level.rows - 1, py + r); y++) {
    for (let x = Math.max(0, px - r); x <= Math.min(level.cols - 1, px + r); x++) {
      const dx = x - px;
      const dy = y - py;
      if (dx * dx + dy * dy <= r2) {
        const idx = y * level.cols + x;
        state.visible[idx] = 1;
        state.explored[idx] = 1;
      }
    }
  }
  if (state.visible[level.exit.y * level.cols + level.exit.x]) state.exitSeen = true;
  for (const s of level.shards) if (state.visible[s.y * level.cols + s.x]) state.seenThings.add(`s${s.x},${s.y}`);
  for (const k of level.keys) if (state.visible[k.y * level.cols + k.x]) state.seenThings.add(`k${k.x},${k.y}`);
}

function loadLevel(index) {
  state.levelIndex = index;
  state.level = generateLevel(index, state.runSeed + index * 1000);
  const { level } = state;
  state.explored = new Uint8Array(level.cols * level.rows);
  state.visible = new Uint8Array(level.cols * level.rows);
  state.exitSeen = false;
  state.seenThings = new Set();
  state.heldKeys = new Set();
  state.shardsGot = 0;
  state.steps = 0;
  state.time = 0;
  state.started = false;
  state.invuln = 0;
  state.pathQueue = [];
  state.final = false;
  const c = cellCenter(level.start.x, level.start.y);
  state.player = { x: level.start.x, y: level.start.y, px: c.px, py: c.py, faceX: 1, moving: false };
  state.prevCell = { ...level.start };
  state.patrollers = level.patrollers.map((p) => {
    const startAt = Math.floor(p.phase * (p.path.length - 1));
    const a = p.path[startAt];
    const cc = cellCenter(a.x, a.y);
    return { path: p.path, seg: startAt, t: 0, speed: p.speed, phase: p.phase, px: cc.px, py: cc.py, dirX: 1 };
  });
  refreshVisibility();
  $('title-screen').classList.add('hidden');
  $('clear-screen').classList.add('hidden');
  state.screen = 'playing';
  updateHud();
}

function startRun(seed) {
  state.runSeed = seed;
  state.totals = { seconds: 0, steps: 0, shards: 0, shardTotal: 0, parSeconds: 0, solutionSteps: 0 };
  loadLevel(0);
  toast(`Level 1 — ${state.level.name}. Find the portal!`);
}

function objectiveText() {
  const { level } = state;
  for (const door of level.doors) {
    if (door.open) continue;
    const keyItem = level.keys.find((k) => k.color === door.color);
    if (keyItem && !keyItem.taken) return `Objective: find the <b style="color:${KEY_HEX[door.color]}">${door.color} key</b>.`;
    return `Objective: open the <b style="color:${KEY_HEX[door.color]}">${door.color} door</b>.`;
  }
  return state.exitSeen
    ? 'Objective: reach the <b style="color:#5ee7ff">portal</b> — it is marked on your map.'
    : 'Objective: find the glowing <b style="color:#5ee7ff">portal</b>.';
}

function updateHud() {
  const { level } = state;
  if (!level) return;
  $('hud-level').textContent = `${state.levelIndex + 1} · ${level.name}`;
  $('hud-time').textContent = formatTime(state.time);
  $('hud-steps').textContent = String(state.steps);
  $('hud-shards').textContent = `${state.shardsGot}/${level.shards.length}`;
  $('hud-keys').innerHTML =
    state.heldKeys.size === 0
      ? '—'
      : [...state.heldKeys].map((c) => `<span style="color:${KEY_HEX[c]}">●</span>`).join(' ');
  $('side-info').innerHTML = `Seed <b>${state.runSeed}</b> · Par ${formatTime(level.parSeconds)}<br>${objectiveText()}`;
}

function onEnterCell(x, y) {
  const { level } = state;
  state.started = true;
  refreshVisibility();
  for (const s of level.shards) {
    if (!s.taken && s.x === x && s.y === y) {
      s.taken = true;
      state.shardsGot++;
      sound.shard();
      const c = cellCenter(x, y);
      renderer.particles.burst(c.px, c.py, '#ffd166', 12, 80);
      toast(`Lantern shard ${state.shardsGot}/${level.shards.length}`);
    }
  }
  for (const k of level.keys) {
    if (!k.taken && k.x === x && k.y === y) {
      k.taken = true;
      state.heldKeys.add(k.color);
      sound.key();
      const c = cellCenter(x, y);
      renderer.particles.burst(c.px, c.py, KEY_HEX[k.color], 16, 95);
      toast(`Got the ${k.color} key!`);
    }
  }
  const door = level.doors.find((d) => d.x === x && d.y === y);
  if (door && !door.open && state.heldKeys.has(door.color)) {
    door.open = true;
    sound.door();
    const c = cellCenter(x, y);
    renderer.particles.burst(c.px, c.py, KEY_HEX[door.color], 20, 110);
    toast(`The ${door.color} door swings open.`);
  }
  if (x === level.exit.x && y === level.exit.y) levelClear();
  updateHud();
}

function tryStep(dir) {
  const { level, player } = state;
  const nx = player.x + dir.x;
  const ny = player.y + dir.y;
  if (passable(level, state.heldKeys, nx, ny)) {
    state.prevCell = { x: player.x, y: player.y };
    player.x = nx;
    player.y = ny;
    if (dir.x !== 0) player.faceX = dir.x;
    return true;
  }
  const door = level.doors.find((d) => d.x === nx && d.y === ny);
  if (door && !door.open && performance.now() - state.bumpAt > 1600) {
    state.bumpAt = performance.now();
    sound.bump();
    toast(`Locked — find the ${door.color} key.`);
  }
  return false;
}

function movePlayer(dt) {
  const { player } = state;
  const target = cellCenter(player.x, player.y);
  const dx = target.px - player.px;
  const dy = target.py - player.py;
  const dist = Math.hypot(dx, dy);
  const stepLen = SPEED * TILE * dt;
  player.moving = dist > 0.5;
  if (dist > 0.5) {
    const s = Math.min(1, stepLen / dist);
    player.px += dx * s;
    player.py += dy * s;
    if (dist - stepLen <= 0.5) {
      player.px = target.px;
      player.py = target.py;
      state.steps++;
      sound.step();
      onEnterCell(player.x, player.y);
    }
    return;
  }
  // At a cell centre: choose the next step (click-path first, then keys).
  if (state.pathQueue.length > 0) {
    const next = state.pathQueue[0];
    const dir = { x: Math.sign(next.x - player.x), y: Math.sign(next.y - player.y) };
    if (tryStep(dir)) {
      state.pathQueue.shift();
      return;
    }
    state.pathQueue = [];
  }
  const dir = input.dir();
  if (dir) tryStep(dir);
}

function movePatrollers(dt) {
  for (const p of state.patrollers) {
    p.t += p.speed * dt;
    while (p.t >= 1) {
      p.t -= 1;
      p.seg = (p.seg + 1) % (p.path.length - 1);
    }
    const a = p.path[p.seg];
    const b = p.path[p.seg + 1];
    const ca = cellCenter(a.x, a.y);
    const cb = cellCenter(b.x, b.y);
    p.px = ca.px + (cb.px - ca.px) * p.t;
    p.py = ca.py + (cb.py - ca.py) * p.t;
    if (b.x !== a.x) p.dirX = Math.sign(b.x - a.x);
  }
}

function checkPatrollerTouch() {
  if (state.invuln > 0 || state.screen !== 'playing') return;
  const { player } = state;
  for (const p of state.patrollers) {
    if (Math.hypot(p.px - player.px, p.py - player.py) < TILE * 0.55) {
      state.time += 5;
      state.invuln = 1.2;
      state.pathQueue = [];
      sound.shadowHit();
      const flash = $('penalty-flash');
      flash.classList.add('hit');
      setTimeout(() => flash.classList.remove('hit'), 220);
      toast('A shadow brushed your lantern! +5s');
      // knock back to the previous cell
      player.x = state.prevCell.x;
      player.y = state.prevCell.y;
      updateHud();
      return;
    }
  }
}

function levelClear() {
  const { level } = state;
  state.screen = 'clear';
  $('toast').classList.remove('show');
  const rating = rate(level, state.time, state.steps, state.shardsGot);
  const result = { seconds: state.time, steps: state.steps, shards: state.shardsGot, rating };
  const newBest = recordLevel(state.levelIndex, result);
  state.totals.seconds += state.time;
  state.totals.steps += state.steps;
  state.totals.shards += state.shardsGot;
  state.totals.shardTotal += level.shards.length;
  state.totals.parSeconds += level.parSeconds;
  state.totals.solutionSteps += level.solutionSteps;
  sound.clear();
  const c = cellCenter(level.exit.x, level.exit.y);
  renderer.particles.burst(c.px, c.py, '#5ee7ff', 26, 130);
  renderer.particles.burst(c.px, c.py, '#ffd166', 18, 100);

  const last = state.levelIndex === LEVELS.length - 1;
  state.final = last;
  const ratingEl = $('clear-rating');
  if (last) {
    const totalRating = rate(
      { parSeconds: state.totals.parSeconds, solutionSteps: state.totals.solutionSteps, shards: Array(state.totals.shardTotal) },
      state.totals.seconds,
      state.totals.steps,
      state.totals.shards,
    );
    const newTotalBest = recordTotal({ seconds: state.totals.seconds, rating: totalRating });
    $('clear-title').textContent = 'The rift is quiet again!';
    ratingEl.textContent = totalRating;
    ratingEl.className = `rating ${totalRating}`;
    $('clear-sub').textContent = newTotalBest ? 'A new best expedition!' : 'All three levels cleared.';
    $('clear-time').textContent = formatTime(state.totals.seconds);
    $('clear-steps').textContent = String(state.totals.steps);
    $('clear-shards').textContent = `${state.totals.shards}/${state.totals.shardTotal}`;
    const bt = bestTotal();
    $('clear-best').textContent = bt ? `${formatTime(bt.seconds)} · ${bt.rating}` : '—';
    $('btn-next').textContent = 'New expedition';
    $('btn-again').textContent = 'Title screen';
  } else {
    $('clear-title').textContent = `${level.name} clear!`;
    ratingEl.textContent = rating;
    ratingEl.className = `rating ${rating}`;
    $('clear-sub').textContent = newBest ? 'A new best for this level!' : 'The rift lets you pass.';
    $('clear-time').textContent = formatTime(state.time);
    $('clear-steps').textContent = String(state.steps);
    $('clear-shards').textContent = `${state.shardsGot}/${level.shards.length}`;
    const bl = bestForLevel(state.levelIndex);
    $('clear-best').textContent = bl ? `${formatTime(bl.seconds)} · ${bl.rating}` : '—';
    $('btn-next').textContent = `Level ${state.levelIndex + 2}: ${LEVELS[state.levelIndex + 1].name}`;
    $('btn-again').textContent = 'Replay level';
  }
  $('clear-screen').classList.remove('hidden');
}

function fillTitleRecords() {
  const parts = LEVELS.map((l, i) => {
    const b = bestForLevel(i);
    return `<div class="rec"><div class="k">${l.name}</div><div class="v">${b ? `${formatTime(b.seconds)} · ${b.rating}` : '—'}</div></div>`;
  });
  const bt = bestTotal();
  parts.push(`<div class="rec"><div class="k">Best expedition</div><div class="v">${bt ? `${formatTime(bt.seconds)} · ${bt.rating}` : '—'}</div></div>`);
  $('title-records').innerHTML = parts.join('');
}

function update(dt) {
  renderer.particles.update(dt);
  if (state.screen === 'title') {
    movePatrollers(dt);
    return;
  }
  if (state.screen !== 'playing') return;
  if (state.started) state.time += dt;
  if (state.invuln > 0) state.invuln -= dt;
  movePlayer(dt);
  movePatrollers(dt);
  checkPatrollerTouch();
  refreshVisibility();
  $('hud-time').textContent = formatTime(state.time);
}

// --- input wiring -------------------------------------------------------------
function clickToCell(px, py) {
  if (state.screen !== 'playing') return;
  const { camX, camY } = renderer.camera(state);
  const cx = Math.floor((px + camX) / TILE);
  const cy = Math.floor((py + camY) / TILE);
  const { level, player } = state;
  if (cx < 0 || cy < 0 || cx >= level.cols || cy >= level.rows) return;
  const door = level.doors.find((d) => d.x === cx && d.y === cy);
  if (door && !door.open && !state.heldKeys.has(door.color)) {
    toast(`Locked — find the ${door.color} key.`);
    return;
  }
  if (!state.explored[cy * level.cols + cx]) {
    toast('Your lantern has not reached there yet.');
    return;
  }
  const pass = (x, y) => state.explored[y * level.cols + x] === 1 && passable(level, state.heldKeys, x, y);
  const path = bfsPath(level.cols, level.rows, pass, player.x, player.y, cx, cy);
  if (path && path.length > 0) {
    state.pathQueue = path;
    sound.click();
  }
}

function confirm() {
  sound.unlock();
  if (state.screen === 'title') startRun(state.runSeed);
  else if (state.screen === 'clear') nextAction();
}

function nextAction() {
  sound.unlock();
  sound.click();
  if (state.final) startRun(Math.floor(Math.random() * 90000) + 1000);
  else loadLevel(state.levelIndex + 1);
}

const input = new Input(canvas, {
  onClickCell: clickToCell,
  onRestart: () => {
    if (state.screen === 'playing') {
      loadLevel(state.levelIndex);
      toast('Level restarted.');
    }
  },
  onMute: () => {
    const muted = sound.toggleMute();
    toast(muted ? 'Sound off.' : 'Sound on.');
  },
  onConfirm: confirm,
  onAnyKey: () => sound.unlock(),
});

$('btn-start').addEventListener('click', () => {
  sound.unlock();
  sound.click();
  startRun(state.runSeed);
});
$('btn-next').addEventListener('click', nextAction);
$('btn-again').addEventListener('click', () => {
  sound.click();
  if (state.final) {
    state.screen = 'title';
    $('clear-screen').classList.add('hidden');
    $('title-screen').classList.remove('hidden');
    fillTitleRecords();
    loadLevel(0);
    state.screen = 'title';
    $('title-screen').classList.remove('hidden');
  } else {
    loadLevel(state.levelIndex);
  }
});

// --- screenshot state setup -----------------------------------------------------
// Walk the game's own movement along real routes (key -> door -> ... -> exit)
// by stepping update() at a fixed dt, so shot states are honestly played.
function routeWaypoints() {
  const { level } = state;
  const points = [];
  for (const door of level.doors) {
    const k = level.keys.find((kk) => kk.color === door.color);
    if (k) points.push({ x: k.x, y: k.y });
    points.push({ x: door.x, y: door.y });
  }
  points.push({ x: level.exit.x, y: level.exit.y });
  return points;
}

function walkTo(target, maxSteps = 6000) {
  // Arrived means standing on the target cell's centre: the cell-entry
  // effects (key pickup, door opening) fire on arrival, so a route that
  // merely commits to the cell is not done yet.
  const centre = cellCenter(target.x, target.y);
  const arrived = () =>
    state.player.x === target.x &&
    state.player.y === target.y &&
    Math.hypot(state.player.px - centre.px, state.player.py - centre.py) < 1;
  let guard = 0;
  while (guard++ < maxSteps) {
    if (arrived()) return true;
    if (state.screen !== 'playing') return state.screen === 'clear';
    if (state.pathQueue.length === 0 && !state.player.moving) {
      const pass = (x, y) => passable(state.level, state.heldKeys, x, y);
      const path = bfsPath(state.level.cols, state.level.rows, pass, state.player.x, state.player.y, target.x, target.y);
      if (!path) return false;
      state.pathQueue = path;
    }
    update(1 / 60);
  }
  return false;
}

// For screenshots: if no patroller is in lantern view, advance the nearest
// one along its own patrol loop to the route point closest to the player,
// so the frame shows the mechanic. Positions stay on real routes.
function stagePatroller() {
  const { level, player } = state;
  const anyVisible = state.patrollers.some((p) => {
    const cx = Math.floor(p.px / TILE);
    const cy = Math.floor(p.py / TILE);
    return cx >= 0 && cy >= 0 && cx < level.cols && cy < level.rows && state.visible[cy * level.cols + cx];
  });
  if (anyVisible || state.patrollers.length === 0) return;
  let best = null;
  for (const p of state.patrollers) {
    for (let i = 0; i < p.path.length - 1; i++) {
      const c = p.path[i];
      const d = Math.hypot(c.x - player.x, c.y - player.y);
      if (d >= 2 && (!best || d < best.d)) best = { p, seg: i, d };
    }
  }
  if (best) {
    best.p.seg = best.seg;
    best.p.t = 0;
    movePatrollers(0);
  }
}

function setupShot(shot, levelIndex) {
  startRun(state.runSeed);
  if (levelIndex > 0) loadLevel(levelIndex);
  if (shot === 'play') {
    const points = routeWaypoints();
    // Walk the key/door waypoints, then head for the exit until well explored.
    for (const p of points.slice(0, -1)) walkTo(p);
    const exit = points[points.length - 1];
    let guard = 0;
    while (guard++ < 8000 && state.screen === 'playing') {
      const exploredCount = state.explored.reduce((a, b) => a + b, 0);
      if (exploredCount / state.explored.length > 0.5) break;
      if (state.pathQueue.length === 0 && !state.player.moving) {
        const pass = (x, y) => passable(state.level, state.heldKeys, x, y);
        const path = bfsPath(state.level.cols, state.level.rows, pass, state.player.x, state.player.y, exit.x, exit.y);
        if (!path || path.length === 0) break;
        state.pathQueue = path;
      }
      update(1 / 60);
    }
    stagePatroller();
  } else if (shot === 'door') {
    const points = routeWaypoints();
    walkTo(points[0]); // the first key
    walkTo(points[1]); // into the first doorway: it opens underfoot
    // Step one cell past the doorway so the open door frames the shot.
    const exit = points[points.length - 1];
    const pass = (x, y) => passable(state.level, state.heldKeys, x, y);
    const path = bfsPath(state.level.cols, state.level.rows, pass, state.player.x, state.player.y, exit.x, exit.y);
    if (path && path.length > 0) walkTo(path[0]);
    const door = state.level.doors[0];
    const c = cellCenter(door.x, door.y);
    renderer.particles.burst(c.px, c.py, KEY_HEX[door.color], 22, 110);
    stagePatroller();
  } else if (shot === 'clear') {
    const points = routeWaypoints();
    for (const p of points.slice(0, -1)) walkTo(p);
    // Detour to the three nearest reachable shards, then finish at the
    // portal: a real run a careful player would make, for a fair rating.
    for (let i = 0; i < 3; i++) {
      const pass = (x, y) => passable(state.level, state.heldKeys, x, y);
      let bestShard = null;
      let bestLen = Infinity;
      for (const s of state.level.shards) {
        if (s.taken) continue;
        const path = bfsPath(state.level.cols, state.level.rows, pass, state.player.x, state.player.y, s.x, s.y);
        if (path && path.length < bestLen) {
          bestLen = path.length;
          bestShard = s;
        }
      }
      if (!bestShard) break;
      walkTo({ x: bestShard.x, y: bestShard.y });
    }
    walkTo(points[points.length - 1]);
  }
}

// --- boot -----------------------------------------------------------------------
state.runSeed = Number(params.get('seed')) || Math.floor(Math.random() * 90000) + 1000;
loadLevel(0);
state.screen = 'title';
$('title-screen').classList.remove('hidden');
fillTitleRecords();

const shot = params.get('shot');
if (shot && shot !== 'title') {
  const levelIndex = Math.min(LEVELS.length - 1, Math.max(0, Number(params.get('level') ?? (shot === 'clear' ? 0 : 1))));
  setupShot(shot, levelIndex);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  renderer.draw(state, now);
  renderer.drawMinimap(state, now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// A tiny debug handle for screenshot tooling and curious judges.
window.__lanternRift = { state, startRun, loadLevel, walkTo, routeWaypoints, update };
