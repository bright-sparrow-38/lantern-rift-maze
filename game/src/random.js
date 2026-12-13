// random.js — deterministic randomness for Lantern Rift Maze.
//
// Everything random in the game flows through a seeded generator so a run can
// be reproduced from the seed number shown in the HUD. The cell hash gives
// stable per-cell decoration (brick ticks, moss, floor speckle) that does not
// flicker between frames. Key algorithm: Mulberry32 — a 32-bit state advanced
// by a fixed odd increment and scrambled with multiply-xorshift rounds, fast
// and good enough for level generation.

/** Mulberry32: a tiny, fast seeded PRNG returning floats in [0, 1). */
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [0, n) from an rng. */
export function randInt(rng, n) {
  return Math.floor(rng() * n);
}

/** Pick one element of a non-empty array. */
export function pick(rng, arr) {
  return arr[randInt(rng, arr.length)];
}

/** Fisher-Yates shuffle in place; returns the array. */
export function shuffle(rng, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Stable hash of a cell coordinate (and a salt) in [0, 1). Used for purely
 * decorative variation so the same cell always draws the same bricks/moss.
 */
export function cellHash(x, y, salt = 0) {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(salt + 7, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A fresh run seed when the player does not supply one. */
export function freshSeed() {
  return (Date.now() % 900000) + 1000;
}
