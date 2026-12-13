// storage.js — best-record persistence for Lantern Rift Maze.
// Records live in localStorage; when it is unavailable (private mode, file
// restrictions) the game falls back to an in-memory store so nothing breaks.

const STORAGE_KEY = 'lantern-rift-maze.records.v1';
const RATING_RANK = { S: 4, A: 3, B: 2, C: 1 };

let memoryFallback = null;

function readAll() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* fall through to memory */
  }
  return memoryFallback ?? { levels: {}, bestTotal: null };
}

function writeAll(data) {
  memoryFallback = data;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* memory copy already kept */
  }
}

/** Best record for one level: { seconds, steps, shards, rating } or null. */
export function bestForLevel(levelIndex) {
  return readAll().levels[levelIndex] ?? null;
}

/** Best full-run total: { seconds, rating } or null. */
export function bestTotal() {
  return readAll().bestTotal ?? null;
}

/**
 * Record a finished level. A record improves when the rating is higher, or
 * the rating ties and the time is lower. Returns true when a new best set.
 */
export function recordLevel(levelIndex, result) {
  const data = readAll();
  const prev = data.levels[levelIndex];
  const better =
    !prev ||
    RATING_RANK[result.rating] > RATING_RANK[prev.rating] ||
    (result.rating === prev.rating && result.seconds < prev.seconds);
  if (better) {
    data.levels[levelIndex] = result;
    writeAll(data);
  }
  return better;
}

/** Record a finished three-level run; returns true on a new best total. */
export function recordTotal(total) {
  const data = readAll();
  const prev = data.bestTotal;
  const better =
    !prev ||
    RATING_RANK[total.rating] > RATING_RANK[prev.rating] ||
    (total.rating === prev.rating && total.seconds < prev.seconds);
  if (better) {
    data.bestTotal = total;
    writeAll(data);
  }
  return better;
}

/** Format seconds as m:ss.t for HUD and records. */
export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
