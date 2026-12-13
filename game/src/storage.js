// storage.js — best-record persistence for Lantern Rift Maze.
//
// Records live in localStorage: one best per level (fastest clear, with its
// steps/shards/grade) and one best full-expedition total. Every access is
// guarded so private-mode or file:// quirks degrade to "no records" instead
// of breaking play. Replacement rule: a record wins when it is faster, or
// equally fast with a strictly better grade.

import { GRADE_RANK } from './maze.js';

const KEY = 'lantern-rift-maze-best-v1';

function load() {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return { levels: {}, total: null };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { levels: {}, total: null };
    return { levels: parsed.levels || {}, total: parsed.total || null };
  } catch {
    return { levels: {}, total: null };
  }
}

function save(data) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* records are a nicety, not a requirement */
  }
}

export function bestForLevel(levelIndex) {
  return load().levels[levelIndex] || null;
}

export function bestTotal() {
  return load().total;
}

/**
 * Record a level clear. A record replaces the old one when it is faster, or
 * equally fast with a better grade. Returns { record, isNewBest }.
 */
export function recordLevel(levelIndex, result) {
  const data = load();
  const old = data.levels[levelIndex];
  const better =
    !old ||
    result.time < old.time - 0.001 ||
    (Math.abs(result.time - old.time) <= 0.001 && GRADE_RANK[result.grade] > GRADE_RANK[old.grade]);
  if (better) {
    data.levels[levelIndex] = { ...result };
    save(data);
  }
  return { record: data.levels[levelIndex], isNewBest: better };
}

export function recordTotal(result) {
  const data = load();
  const old = data.total;
  const better = !old || result.time < old.time - 0.001;
  if (better) {
    data.total = { ...result };
    save(data);
  }
  return { record: data.total, isNewBest: better };
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
