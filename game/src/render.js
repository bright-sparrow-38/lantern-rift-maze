// render.js — all drawing for Lantern Rift Maze (Canvas 2D, pixel style).
//
// The world is drawn tile by tile with a camera that follows the player.
// Fog of war is three-state per cell: unexplored rift-dark, explored but
// out of lantern light (dim), and inside the lantern radius (full colour).
// A radial lantern gradient with a gentle flicker sits on top. The minimap
// mirrors the same explored set, so the map visibly fills as you walk.
// All art is code-drawn: brick-and-moss walls, a two-frame watchman sprite,
// a pulsing portal, wispy shadow patrollers. No image assets anywhere.

import { WALL, DOOR, KEY_HEX } from './maze.js';
import { cellHash } from './random.js';

export const TILE = 42;

// --- pixel sprites (string maps; '.' is transparent) ----------------------
const WATCHMAN_A = [
  '....HHHH....',
  '...HHHHHH...',
  '...HFFFFH...',
  '....FFFF....',
  '...CCCCCC...',
  '..CCCCCCCC..',
  '..CGCCCCGL..',
  '..CCCCCCCCL.',
  '...CCCCCC...',
  '...CCCCCC...',
  '....C..C....',
  '...BB..BB...',
];
const WATCHMAN_B = [
  '....HHHH....',
  '...HHHHHH...',
  '...HFFFFH...',
  '....FFFF....',
  '...CCCCCC...',
  '..CCCCCCCC..',
  '..CGCCCCGL..',
  '..CCCCCCCCL.',
  '...CCCCCC...',
  '...CCCCCC...',
  '...C....C...',
  '..BB....BB..',
];
const WATCHMAN_COLORS = {
  H: '#1d5f6e', // hood
  F: '#f2c79b', // face
  C: '#2b3a8f', // cloak
  G: '#ffd166', // belt trim
  L: '#ffe9a8', // lantern glass
  B: '#141c33', // boots
};

const SHADOW = [
  '...SSSSSS...',
  '.SSSSSSSSSS.',
  'SSSSSSSSSSSS',
  'SSEESSSSEESS',
  'SSSSSSSSSSSS',
  '.SSSSSSSSSS.',
  '..SSSSSSSS..',
  '.S.S.S.S.S..',
];
const SHADOW_COLORS = { S: '#0b1026', E: '#aef3ff' };

function drawSprite(ctx, map, colors, cx, cy, px, flip) {
  const w = map[0].length;
  const h = map.length;
  const x0 = cx - (w * px) / 2;
  const y0 = cy - (h * px) / 2;
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const ch = map[r][flip ? w - 1 - c : c];
      if (ch === '.') continue;
      ctx.fillStyle = colors[ch];
      ctx.fillRect(x0 + c * px, y0 + r * px, px, px);
    }
  }
}

// --- particle system --------------------------------------------------------
export class Particles {
  constructor() {
    this.items = [];
  }
  burst(x, y, color, n = 14, speed = 90) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.9);
      this.items.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 40,
        life: 0,
        ttl: 0.5 + Math.random() * 0.5,
        color,
        size: 2 + Math.random() * 2.5,
        gravity: 160,
      });
    }
  }
  mote(x, y, color) {
    this.items.push({
      x: x + (Math.random() - 0.5) * 22,
      y,
      vx: (Math.random() - 0.5) * 8,
      vy: -18 - Math.random() * 22,
      life: 0,
      ttl: 1.1 + Math.random() * 0.8,
      color,
      size: 1.6 + Math.random() * 1.8,
      gravity: -12,
    });
  }
  update(dt) {
    for (const p of this.items) {
      p.life += dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.items = this.items.filter((p) => p.life < p.ttl);
  }
  draw(ctx, camX, camY) {
    for (const p of this.items) {
      const a = 1 - p.life / p.ttl;
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - camX - p.size / 2, p.y - camY - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }
}

// --- tile painters ----------------------------------------------------------
function paintFloor(ctx, sx, sy, cx, cy) {
  const alt = (cx + cy) % 2 === 0;
  ctx.fillStyle = alt ? '#0a1830' : '#0c1c38';
  ctx.fillRect(sx, sy, TILE, TILE);
  // faint stone speckles, stable per cell
  ctx.fillStyle = 'rgba(120,170,230,0.10)';
  const h1 = cellHash(cx, cy, 3);
  ctx.fillRect(sx + 4 + h1 * 26, sy + 6 + cellHash(cx, cy, 4) * 24, 2, 2);
  ctx.fillRect(sx + 6 + cellHash(cx, cy, 5) * 24, sy + 4 + cellHash(cx, cy, 6) * 26, 2, 2);
}

function paintWall(ctx, sx, sy, cx, cy, aboveIsFloor) {
  const shade = cellHash(cx, cy, 7);
  ctx.fillStyle = shade > 0.5 ? '#122a4d' : '#10263f';
  ctx.fillRect(sx, sy, TILE, TILE);
  // brick courses
  ctx.fillStyle = 'rgba(4,10,22,0.55)';
  ctx.fillRect(sx, sy + 11, TILE, 2);
  ctx.fillRect(sx, sy + 23, TILE, 2);
  const off = (cy % 2 === 0 ? 9 : 21) + Math.floor(shade * 4);
  ctx.fillRect(sx + off, sy, 2, 11);
  ctx.fillRect(sx + ((off + 18) % TILE), sy + 12, 2, 11);
  ctx.fillRect(sx + off, sy + 24, 2, 12);
  // neon rim where the wall meets open floor above
  if (aboveIsFloor) {
    ctx.fillStyle = 'rgba(94,231,255,0.35)';
    ctx.fillRect(sx, sy, TILE, 3);
  }
  // moss flecks
  if (cellHash(cx, cy, 8) > 0.62) {
    ctx.fillStyle = 'rgba(96,200,140,0.5)';
    ctx.fillRect(sx + 5 + cellHash(cx, cy, 9) * 22, sy + 20 + cellHash(cx, cy, 10) * 10, 3, 2);
    ctx.fillRect(sx + 8 + cellHash(cx, cy, 11) * 20, sy + 24 + cellHash(cx, cy, 12) * 8, 2, 2);
  }
}

function paintDoor(ctx, sx, sy, door) {
  const hex = KEY_HEX[door.color];
  ctx.fillStyle = '#0a1830';
  ctx.fillRect(sx, sy, TILE, TILE);
  if (door.open) {
    // open doorway: dark passage between two glowing posts, lit threshold
    ctx.fillStyle = '#081426';
    ctx.fillRect(sx + 5, sy + 2, TILE - 10, TILE - 2);
    ctx.save();
    ctx.shadowColor = hex;
    ctx.shadowBlur = 7;
    ctx.fillStyle = hex;
    ctx.fillRect(sx + 3, sy + 1, 4, TILE - 1);
    ctx.fillRect(sx + TILE - 7, sy + 1, 4, TILE - 1);
    ctx.fillRect(sx + 3, sy + 1, TILE - 6, 3);
    ctx.restore();
    ctx.fillStyle = hex;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(sx + 7, sy + TILE - 5, TILE - 14, 3);
    ctx.globalAlpha = 1;
    return;
  }
  // closed door: barred slab in the key colour
  ctx.fillStyle = '#16294a';
  ctx.fillRect(sx + 3, sy + 1, TILE - 6, TILE - 1);
  ctx.strokeStyle = hex;
  ctx.lineWidth = 2;
  ctx.strokeRect(sx + 4, sy + 2, TILE - 8, TILE - 3);
  ctx.fillStyle = hex;
  for (let i = 0; i < 3; i++) ctx.fillRect(sx + 9 + i * 8, sy + 5, 3, TILE - 9);
  ctx.beginPath();
  ctx.arc(sx + TILE / 2, sy + TILE / 2, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#0a1830';
  ctx.fill();
  ctx.strokeStyle = hex;
  ctx.stroke();
}

function paintKey(ctx, sx, sy, color, now) {
  const bob = Math.sin(now / 300 + sx) * 2;
  const cx = sx + TILE / 2;
  const cy = sy + TILE / 2 + bob;
  ctx.save();
  ctx.shadowColor = KEY_HEX[color];
  ctx.shadowBlur = 10;
  ctx.strokeStyle = KEY_HEX[color];
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx - 5, cy, 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + 10, cy);
  ctx.moveTo(cx + 7, cy);
  ctx.lineTo(cx + 7, cy + 5);
  ctx.moveTo(cx + 11, cy);
  ctx.lineTo(cx + 11, cy + 4);
  ctx.stroke();
  ctx.restore();
}

function paintShard(ctx, sx, sy, now) {
  const cx = sx + TILE / 2;
  const cy = sy + TILE / 2 + Math.sin(now / 260 + sx * 0.7) * 2.5;
  ctx.save();
  ctx.shadowColor = '#ffd166';
  ctx.shadowBlur = 9;
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 7);
  ctx.lineTo(cx + 5, cy);
  ctx.lineTo(cx, cy + 7);
  ctx.lineTo(cx - 5, cy);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff7d6';
  ctx.fillRect(cx - 1, cy - 3, 2, 3);
  ctx.restore();
}

function paintPortal(ctx, sx, sy, now) {
  const cx = sx + TILE / 2;
  const cy = sy + TILE / 2;
  const pulse = 1 + Math.sin(now / 280) * 0.09;
  ctx.save();
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 30 * pulse);
  glow.addColorStop(0, 'rgba(190,250,255,0.95)');
  glow.addColorStop(0.35, 'rgba(94,231,255,0.55)');
  glow.addColorStop(1, 'rgba(94,231,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 30 * pulse, 0, Math.PI * 2);
  ctx.fill();
  // arch ring
  ctx.strokeStyle = '#aef3ff';
  ctx.lineWidth = 3;
  ctx.shadowColor = '#5ee7ff';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 11 * pulse, 15 * pulse, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy, 6 * pulse, 10 * pulse, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(220,252,255,0.85)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

// --- renderer ----------------------------------------------------------------
export class Renderer {
  constructor(gameCanvas, minimapCanvas) {
    this.ctx = gameCanvas.getContext('2d');
    this.mctx = minimapCanvas.getContext('2d');
    this.W = gameCanvas.width;
    this.H = gameCanvas.height;
    this.particles = new Particles();
  }

  camera(state) {
    const worldW = state.level.cols * TILE;
    const worldH = state.level.rows * TILE;
    // Keep the watchman centred; allow a little overscroll past the world
    // edge so the lantern light, not the level border, frames the view.
    const clampAxis = (want, world, view) => {
      const lo = Math.min(0, world - view) - 150;
      const hi = Math.max(0, world - view) + 150;
      return Math.max(lo, Math.min(hi, want));
    };
    return {
      camX: clampAxis(state.player.px - this.W / 2, worldW, this.W),
      camY: clampAxis(state.player.py - this.H / 2, worldH, this.H),
    };
  }

  draw(state, now) {
    const { ctx } = this;
    const { level } = state;
    const { camX, camY } = this.camera(state);
    ctx.fillStyle = '#03060d';
    ctx.fillRect(0, 0, this.W, this.H);

    const x0 = Math.max(0, Math.floor(camX / TILE));
    const y0 = Math.max(0, Math.floor(camY / TILE));
    const x1 = Math.min(level.cols - 1, Math.ceil((camX + this.W) / TILE));
    const y1 = Math.min(level.rows - 1, Math.ceil((camY + this.H) / TILE));
    const doorAt = new Map(level.doors.map((d) => [`${d.x},${d.y}`, d]));

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const sx = Math.round(x * TILE - camX);
        const sy = Math.round(y * TILE - camY);
        const idx = y * level.cols + x;
        if (!state.explored[idx]) {
          // rift-dark: near black with faint drifting speckles
          ctx.fillStyle = '#040913';
          ctx.fillRect(sx, sy, TILE, TILE);
          if (cellHash(x, y, 21) > 0.78) {
            ctx.fillStyle = 'rgba(94,160,255,0.16)';
            ctx.fillRect(sx + cellHash(x, y, 22) * 36, sy + cellHash(x, y, 23) * 36, 2, 2);
          }
          if (cellHash(x, y, 24) > 0.93) {
            ctx.fillStyle = 'rgba(255,209,102,0.10)';
            ctx.fillRect(sx + cellHash(x, y, 25) * 36, sy + cellHash(x, y, 26) * 36, 2, 2);
          }
          continue;
        }
        const cell = level.grid[idx];
        if (cell === WALL) {
          const aboveFloor = y > 0 && level.grid[(y - 1) * level.cols + x] !== WALL;
          paintWall(ctx, sx, sy, x, y, aboveFloor);
        } else if (cell === DOOR) {
          paintDoor(ctx, sx, sy, doorAt.get(`${x},${y}`));
        } else {
          paintFloor(ctx, sx, sy, x, y);
        }
        if (!state.visible[idx]) {
          ctx.fillStyle = 'rgba(3,8,18,0.47)';
          ctx.fillRect(sx, sy, TILE, TILE);
        }
      }
    }

    // entities (only where the lantern currently reaches)
    const seen = (x, y) => state.visible[y * level.cols + x];
    if (seen(level.exit.x, level.exit.y)) {
      paintPortal(ctx, Math.round(level.exit.x * TILE - camX), Math.round(level.exit.y * TILE - camY), now);
      if (Math.random() < 0.35) {
        this.particles.mote(level.exit.x * TILE + TILE / 2, level.exit.y * TILE + TILE - 4, '#8ef2ff');
      }
    } else if (state.exitSeen) {
      // remembered portal: a dim echo in explored darkness
      ctx.save();
      ctx.globalAlpha = 0.4;
      paintPortal(ctx, Math.round(level.exit.x * TILE - camX), Math.round(level.exit.y * TILE - camY), now);
      ctx.restore();
    }
    for (const shard of level.shards) {
      if (!shard.taken && seen(shard.x, shard.y)) {
        paintShard(ctx, Math.round(shard.x * TILE - camX), Math.round(shard.y * TILE - camY), now);
      }
    }
    for (const k of level.keys) {
      if (!k.taken && seen(k.x, k.y)) {
        paintKey(ctx, Math.round(k.x * TILE - camX), Math.round(k.y * TILE - camY), k.color, now);
      }
    }
    for (const p of state.patrollers) {
      const cx = Math.floor(p.px / TILE);
      const cy = Math.floor(p.py / TILE);
      if (cx >= 0 && cy >= 0 && cx < level.cols && cy < level.rows && seen(cx, cy)) {
        const bob = Math.sin(now / 180 + p.phase * 9) * 1.6;
        ctx.save();
        ctx.shadowColor = '#5ee7ff';
        ctx.shadowBlur = 6;
        drawSprite(ctx, SHADOW, SHADOW_COLORS, p.px - camX, p.py - camY + bob, 4, p.dirX < 0);
        ctx.restore();
      }
    }

    // player
    const pl = state.player;
    const walking = pl.moving;
    const frame = walking && Math.floor(now / 160) % 2 === 0 ? WATCHMAN_A : WATCHMAN_B;
    const blink = state.invuln > 0 && Math.floor(now / 90) % 2 === 0;
    if (!blink) {
      drawSprite(ctx, frame, WATCHMAN_COLORS, pl.px - camX, pl.py - camY - 2, 4, pl.faceX < 0);
    }

    this.particles.draw(ctx, camX, camY);

    // lantern light: warm core + darkness falloff
    const sx = pl.px - camX;
    const sy = pl.py - camY;
    const flicker = 1 + 0.03 * Math.sin(now / 90) + 0.02 * Math.sin(now / 37 + 1.7);
    const radius = state.vision * TILE * flicker;
    const warm = ctx.createRadialGradient(sx, sy, 4, sx, sy, radius);
    warm.addColorStop(0, 'rgba(255,196,92,0.20)');
    warm.addColorStop(0.6, 'rgba(255,180,80,0.07)');
    warm.addColorStop(1, 'rgba(255,180,80,0)');
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, this.W, this.H);
    const dark = ctx.createRadialGradient(sx, sy, radius * 0.5, sx, sy, radius * 1.45);
    dark.addColorStop(0, 'rgba(2,5,12,0)');
    dark.addColorStop(0.62, 'rgba(2,5,12,0.10)');
    dark.addColorStop(1, 'rgba(2,5,12,0.52)');
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, this.W, this.H);
  }

  drawMinimap(state, now) {
    const { mctx } = this;
    const { level } = state;
    const W = 272;
    const H = 216;
    mctx.fillStyle = '#04080f';
    mctx.fillRect(0, 0, W, H);
    const cell = Math.max(3, Math.floor(Math.min(W / level.cols, H / level.rows)));
    const ox = Math.floor((W - cell * level.cols) / 2);
    const oy = Math.floor((H - cell * level.rows) / 2);
    for (let y = 0; y < level.rows; y++) {
      for (let x = 0; x < level.cols; x++) {
        const idx = y * level.cols + x;
        if (!state.explored[idx]) continue;
        const c = level.grid[idx];
        mctx.fillStyle = c === WALL ? '#132c4e' : '#2a5285';
        if (c === DOOR) {
          const door = level.doors.find((d) => d.x === x && d.y === y);
          mctx.fillStyle = door.open ? '#2a5285' : KEY_HEX[door.color];
        }
        mctx.fillRect(ox + x * cell, oy + y * cell, cell - 1, cell - 1);
      }
    }
    const dot = (x, y, color, r = 2.6) => {
      mctx.fillStyle = color;
      mctx.beginPath();
      mctx.arc(ox + (x + 0.5) * cell, oy + (y + 0.5) * cell, r, 0, Math.PI * 2);
      mctx.fill();
    };
    for (const s of level.shards) if (!s.taken && state.seenThings.has(`s${s.x},${s.y}`)) dot(s.x, s.y, '#ffe9a8', 1.8);
    for (const k of level.keys) if (!k.taken && state.seenThings.has(`k${k.x},${k.y}`)) dot(k.x, k.y, KEY_HEX[k.color], 2.4);
    if (state.exitSeen) dot(level.exit.x, level.exit.y, '#5ee7ff', 3.2);
    // player with a soft pulse ring
    const pulse = 3.4 + Math.sin(now / 240) * 0.9;
    mctx.strokeStyle = 'rgba(255,209,102,0.65)';
    mctx.lineWidth = 1.6;
    mctx.beginPath();
    mctx.arc(ox + (state.player.x + 0.5) * cell, oy + (state.player.y + 0.5) * cell, pulse, 0, Math.PI * 2);
    mctx.stroke();
    dot(state.player.x, state.player.y, '#ffd166', 2.6);
  }
}
