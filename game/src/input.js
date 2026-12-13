// input.js — keyboard and mouse handling for Lantern Rift Maze.
//
// Keyboard: arrows/WASD move (held keys keep walking, the most recent press
// wins), H spends a lantern echo, P/Esc pauses, R restarts the level, M
// mutes, Enter confirms (start / next level). Losing window focus pauses
// the game so a run is never lost to an alt-tab.
// Mouse: clicking an explored, reachable cell auto-walks there along a BFS
// path; buttons on the title/clear screens are hit-tested by the renderer
// layout. Input only reports intent — main.js owns the game state.

import { DIRS } from './maze.js';

const KEY_TO_DIR = {
  ArrowUp: 0, KeyW: 0,
  ArrowRight: 1, KeyD: 1,
  ArrowDown: 2, KeyS: 2,
  ArrowLeft: 3, KeyA: 3,
};

/**
 * Wire DOM events to callbacks:
 *   onDirection(dirIndex)  a movement key was pressed
 *   onEcho()               H (spend a lantern echo)
 *   onPause()              P / Esc (toggle pause)
 *   onBlur()               window lost focus (auto-pause)
 *   onRestart()            R
 *   onMute()               M
 *   onConfirm()            Enter
 *   onClick(x, y)          canvas click in canvas pixel coordinates
 *   onAnyGesture()         any key/click (used to unlock audio)
 * Returns a controller with heldDirection() for continuous walking.
 */
export function createInput(canvas, callbacks) {
  const held = new Set();
  let lastDir = null;

  function heldDirection() {
    if (lastDir !== null && held.has(lastDir)) return lastDir;
    for (const d of held) return d;
    return null;
  }

  window.addEventListener('keydown', (ev) => {
    callbacks.onAnyGesture();
    if (ev.code in KEY_TO_DIR) {
      ev.preventDefault();
      const d = KEY_TO_DIR[ev.code];
      held.add(d);
      lastDir = d;
      if (!ev.repeat) callbacks.onDirection(d);
      return;
    }
    if (ev.code === 'KeyH') callbacks.onEcho();
    else if (ev.code === 'KeyP' || ev.code === 'Escape') callbacks.onPause();
    else if (ev.code === 'KeyR') callbacks.onRestart();
    else if (ev.code === 'KeyM') callbacks.onMute();
    else if (ev.code === 'Enter' || ev.code === 'Space') {
      ev.preventDefault();
      callbacks.onConfirm();
    }
  });

  window.addEventListener('keyup', (ev) => {
    if (ev.code in KEY_TO_DIR) held.delete(KEY_TO_DIR[ev.code]);
  });

  window.addEventListener('blur', () => {
    held.clear();
    callbacks.onBlur();
  });

  canvas.addEventListener('pointerdown', (ev) => {
    callbacks.onAnyGesture();
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((ev.clientY - rect.top) / rect.height) * canvas.height;
    callbacks.onClick(x, y);
  });

  return { heldDirection, dirs: DIRS };
}
