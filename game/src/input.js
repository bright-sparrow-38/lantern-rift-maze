// input.js — keyboard and mouse for Lantern Rift Maze.
// Held arrow/WASD keys give a movement direction; a click on the canvas is
// converted to a world cell by the game (click-to-walk). R restarts the
// level, M mutes, Enter/Space confirms on menus.

const KEY_DIRS = {
  ArrowUp: { x: 0, y: -1 },
  KeyW: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  KeyS: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  KeyA: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  KeyD: { x: 1, y: 0 },
};

export class Input {
  /**
   * hooks: { onClickCell(px, py), onRestart(), onMute(), onConfirm(), onAnyKey() }
   * onClickCell receives canvas pixel coordinates; the game maps them to a
   * maze cell through its camera.
   */
  constructor(canvas, hooks) {
    this.canvas = canvas;
    this.hooks = hooks;
    this.held = new Set();
    this.lastDir = null;

    window.addEventListener('keydown', (e) => {
      if (KEY_DIRS[e.code] || e.code === 'Space') e.preventDefault();
      this.hooks.onAnyKey?.();
      if (KEY_DIRS[e.code]) {
        this.held.add(e.code);
        this.lastDir = KEY_DIRS[e.code];
      } else if (e.code === 'KeyR') {
        this.hooks.onRestart?.();
      } else if (e.code === 'KeyM') {
        this.hooks.onMute?.();
      } else if (e.code === 'Enter' || e.code === 'Space') {
        this.hooks.onConfirm?.();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.held.delete(e.code);
    });
    window.addEventListener('blur', () => this.held.clear());

    canvas.addEventListener('pointerdown', (e) => {
      this.hooks.onAnyKey?.();
      const rect = canvas.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
      this.hooks.onClickCell?.(px, py);
    });
  }

  /** Current held direction (most recent key wins), or null. */
  dir() {
    if (this.lastDir) {
      const still = [...this.held].some((code) => KEY_DIRS[code] === this.lastDir);
      if (still) return this.lastDir;
    }
    for (const code of this.held) {
      if (KEY_DIRS[code]) return KEY_DIRS[code];
    }
    return null;
  }
}
