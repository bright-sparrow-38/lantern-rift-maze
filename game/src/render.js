// render.js — all drawing for Lantern Rift Maze.
//
// The whole 1280x800 screen is one canvas: a HUD strip on top, the maze view
// on the left (camera follows the lantern keeper, fog of war outside the
// lantern radius, explored cells kept dim), and a sidebar on the right with
// the expedition minimap, the current objective, legend and controls. Title
// and clear screens are panels over the dimmed maze. Everything is drawn
// with code — pixel-style sprites, neon wall lines, a pulsing rift portal —
// so the game needs zero image assets.
//
// Fog is composited in three passes inside the maze view: (1) unexplored
// cells are painted as near-black fog with faint dust, (2) explored cells
// draw their floors and neon walls, then cells outside the lantern radius
// get a translucent dark veil so memory reads dimmer than sight, and
// (3) entities, particles and the keeper draw on top, finished with a warm
// radial lantern gradient. The minimap mirrors the same three states.

import { cellHash } from './random.js';
import { hasWall, keyOf } from './maze.js';
import { formatTime, bestForLevel, bestTotal } from './storage.js';

export const SCREEN_W = 1280;
export const SCREEN_H = 800;
export const TILE = 42;
export const VIEW_RADIUS = 4.2;

export const VIEW = { x: 14, y: 66, w: 900, h: 720 };
const SIDE = { x: 928, y: 66, w: 338 };

export const BUTTONS = {
  start: { x: 490, y: 600, w: 300, h: 54 },
  daily: { x: 490, y: 664, w: 300, h: 44 },
  next: { x: 490, y: 560, w: 300, h: 56 },
  resume: { x: 490, y: 452, w: 300, h: 54 },
};

const GRADE_COLORS = { S: '#ffd166', A: '#4de8ff', B: '#7dff9a', C: '#9aa7c7' };

export function cellCenterPx(cx, cy) {
  return { x: (cx + 0.5) * TILE, y: (cy + 0.5) * TILE };
}

export function cameraFor(game) {
  const mazeW = game.level.w * TILE;
  const mazeH = game.level.h * TILE;
  const over = TILE * 2;
  let camX = game.player.px - VIEW.w / 2;
  let camY = game.player.py - VIEW.h / 2;
  camX = mazeW <= VIEW.w ? (mazeW - VIEW.w) / 2 : Math.max(-over, Math.min(mazeW - VIEW.w + over, camX));
  camY = mazeH <= VIEW.h ? (mazeH - VIEW.h) / 2 : Math.max(-over, Math.min(mazeH - VIEW.h + over, camY));
  return { camX, camY };
}

/** Convert a canvas click to a maze cell, or null outside the view/maze. */
export function screenToCell(game, sx, sy) {
  if (sx < VIEW.x || sy < VIEW.y || sx > VIEW.x + VIEW.w || sy > VIEW.y + VIEW.h) return null;
  const { camX, camY } = cameraFor(game);
  const wx = sx - VIEW.x + camX;
  const wy = sy - VIEW.y + camY;
  const cx = Math.floor(wx / TILE);
  const cy = Math.floor(wy / TILE);
  if (cx < 0 || cy < 0 || cx >= game.level.w || cy >= game.level.h) return null;
  return { x: cx, y: cy };
}

function panel(ctx, x, y, w, h, fill = 'rgba(10,16,36,0.92)') {
  ctx.fillStyle = fill;
  ctx.strokeStyle = 'rgba(77,232,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.stroke();
}

function text(ctx, str, x, y, { font = '15px ui-monospace, monospace', color = '#dbe7ff', align = 'left' } = {}) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

export function objectiveFor(game) {
  for (const door of game.level.doors) {
    if (door.open) continue;
    if (game.keysHeld.has(door.color.id)) return `Open the ${door.color.label} Door`;
    return `Find the ${door.color.label} Key`;
  }
  return 'Reach the Rift Portal';
}

function isVisible(game, cx, cy) {
  const fx = game.player.px / TILE - 0.5;
  const fy = game.player.py / TILE - 0.5;
  const dx = cx - fx;
  const dy = cy - fy;
  return dx * dx + dy * dy <= (VIEW_RADIUS + 0.45) * (VIEW_RADIUS + 0.45);
}

function drawFloorAndWalls(ctx, game, camX, camY) {
  const level = game.level;
  const x0 = Math.max(0, Math.floor(camX / TILE) - 1);
  const y0 = Math.max(0, Math.floor(camY / TILE) - 1);
  const x1 = Math.min(level.w - 1, Math.ceil((camX + VIEW.w) / TILE) + 1);
  const y1 = Math.min(level.h - 1, Math.ceil((camY + VIEW.h) / TILE) + 1);
  const sx = (wx) => VIEW.x + wx - camX;
  const sy = (wy) => VIEW.y + wy - camY;

  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const px = sx(cx * TILE);
      const py = sy(cy * TILE);
      const explored = game.explored.has(keyOf(cx, cy));
      if (!explored) {
        ctx.fillStyle = '#04060f';
        ctx.fillRect(px, py, TILE, TILE);
        if (cellHash(cx, cy, 31) > 0.72) {
          ctx.fillStyle = 'rgba(70,90,150,0.25)';
          ctx.fillRect(px + 8 + cellHash(cx, cy, 32) * 24, py + 8 + cellHash(cx, cy, 33) * 24, 2, 2);
        }
        continue;
      }
      ctx.fillStyle = (cx + cy) % 2 === 0 ? '#101c3a' : '#0d1730';
      ctx.fillRect(px, py, TILE, TILE);
      // floor speckle
      for (let i = 0; i < 3; i++) {
        if (cellHash(cx, cy, 40 + i) > 0.55) {
          ctx.fillStyle = 'rgba(120,160,230,0.10)';
          ctx.fillRect(px + 4 + cellHash(cx, cy, 50 + i) * 32, py + 4 + cellHash(cx, cy, 60 + i) * 32, 3, 2);
        }
      }
    }
  }

  const drawWallBar = (x, y, w, h, cx, cy, salt) => {
    ctx.fillStyle = '#1b2c57';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#37e0ff';
    if (w >= h) ctx.fillRect(x, y, w, 2);
    else ctx.fillRect(x, y, 2, h);
    ctx.fillStyle = 'rgba(8,12,26,0.55)';
    const ticks = 3;
    for (let i = 0; i < ticks; i++) {
      const t = cellHash(cx, cy, salt + i);
      if (w >= h) ctx.fillRect(x + 4 + t * (w - 10), y + 4, 5, 2);
      else ctx.fillRect(x + 4, y + 4 + t * (h - 10), 2, 5);
    }
    // moss patches, denser in damp corners
    if (cellHash(cx, cy, salt + 9) > 0.66) {
      ctx.fillStyle = 'rgba(90,220,140,0.5)';
      ctx.fillRect(x + w / 2 - 2, y + h / 2 - 1, 4, 3);
      if (cellHash(cx, cy, salt + 10) > 0.5) ctx.fillRect(x + w / 2 + 3, y + h / 2 + 1, 3, 2);
    }
    // hairline cracks on some stones
    if (cellHash(cx, cy, salt + 11) > 0.84) {
      ctx.strokeStyle = 'rgba(5,8,18,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (w >= h) {
        const cxp = x + 6 + cellHash(cx, cy, salt + 12) * (w - 14);
        ctx.moveTo(cxp, y + 2);
        ctx.lineTo(cxp + 3, y + h - 2);
      } else {
        const cyp = y + 6 + cellHash(cx, cy, salt + 12) * (h - 14);
        ctx.moveTo(x + 2, cyp);
        ctx.lineTo(x + w - 2, cyp + 3);
      }
      ctx.stroke();
    }
  };

  const T = 10;
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (!game.explored.has(keyOf(cx, cy))) continue;
      const px = sx(cx * TILE);
      const py = sy(cy * TILE);
      if (hasWall(level, cx, cy, 0)) drawWallBar(px - 2, py - T / 2, TILE + 4, T, cx, cy, 100);
      if (hasWall(level, cx, cy, 3)) drawWallBar(px - T / 2, py - 2, T, TILE + 4, cx, cy, 200);
      if (cx === level.w - 1 && hasWall(level, cx, cy, 1)) drawWallBar(px + TILE - T / 2, py - 2, T, TILE + 4, cx, cy, 300);
      if (cy === level.h - 1 && hasWall(level, cx, cy, 2)) drawWallBar(px - 2, py + TILE - T / 2, TILE + 4, T, cx, cy, 400);
    }
  }

  // dim explored-but-outside-lantern cells
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (!game.explored.has(keyOf(cx, cy))) continue;
      if (isVisible(game, cx, cy)) continue;
      ctx.fillStyle = 'rgba(3,5,16,0.58)';
      ctx.fillRect(sx(cx * TILE), sy(cy * TILE), TILE, TILE);
    }
  }
}

function drawDoor(ctx, door, px, py, now) {
  const c = door.color;
  if (door.open) {
    ctx.strokeStyle = c.glow + '0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 5, py + 5, TILE - 10, TILE - 10);
    return;
  }
  ctx.fillStyle = '#241a10';
  ctx.fillRect(px + 4, py + 3, TILE - 8, TILE - 6);
  ctx.strokeStyle = c.main;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(px + 4, py + 3, TILE - 8, TILE - 6);
  ctx.fillStyle = c.dark;
  for (let i = 0; i < 3; i++) ctx.fillRect(px + 11 + i * 9, py + 6, 4, TILE - 12);
  const pulse = 0.75 + Math.sin(now / 300) * 0.25;
  ctx.fillStyle = c.main;
  ctx.beginPath();
  ctx.arc(px + TILE / 2, py + TILE / 2, 6 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#101828';
  ctx.fillRect(px + TILE / 2 - 1.5, py + TILE / 2 - 1, 3, 6);
}

function drawKey(ctx, key, px, py, now) {
  const bob = Math.sin(now / 280 + key.x) * 2.5;
  const cx = px + TILE / 2;
  const cy = py + TILE / 2 + bob;
  ctx.fillStyle = key.color.glow + '0.22)';
  ctx.beginPath();
  ctx.arc(cx, cy, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = key.color.main;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx - 5, cy, 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 1, cy);
  ctx.lineTo(cx + 11, cy);
  ctx.stroke();
  ctx.fillStyle = key.color.main;
  ctx.fillRect(cx + 6, cy, 3, 5);
  ctx.fillRect(cx + 10, cy, 3, 4);
}

function drawShard(ctx, shard, px, py, now) {
  const cx = px + TILE / 2;
  const cy = py + TILE / 2 + Math.sin(now / 240 + shard.x * 2 + shard.y) * 2;
  // breathing halo: the shard swells and settles like a tiny lantern heart
  const breath = 1 + Math.sin(now / 420 + shard.x + shard.y * 1.3) * 0.28;
  ctx.fillStyle = 'rgba(255,220,140,0.20)';
  ctx.beginPath();
  ctx.arc(cx, cy, 10 * breath, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = `rgba(255,233,168,${0.35 * breath})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 13 * breath, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 8);
  ctx.lineTo(cx + 5, cy);
  ctx.lineTo(cx, cy + 8);
  ctx.lineTo(cx - 5, cy);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff7dd';
  ctx.fillRect(cx - 1, cy - 4, 2, 4);
}

function drawPortal(ctx, px, py, now) {
  const cx = px + TILE / 2;
  const cy = py + TILE / 2;
  const pulse = 1 + Math.sin(now / 260) * 0.12;
  const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 30 * pulse);
  grad.addColorStop(0, 'rgba(190,250,255,0.85)');
  grad.addColorStop(0.45, 'rgba(77,232,255,0.35)');
  grad.addColorStop(1, 'rgba(77,232,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 30 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#aef4ff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 12 * pulse, 17 * pulse, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 7, 11, Math.sin(now / 500) * 0.4, 0, Math.PI * 2);
  ctx.stroke();
  // rising motes, thick enough to read as rift sparks
  for (let i = 0; i < 11; i++) {
    const t = ((now / 800 + cellHash(i, 7, 77)) % 1 + 1) % 1;
    ctx.fillStyle = `rgba(180,245,255,${0.85 * (1 - t)})`;
    ctx.fillRect(cx - 13 + cellHash(i, 8, 78) * 26, cy + 15 - t * 34, 2.5, 2.5);
  }
  // sparks orbiting the ring
  for (let i = 0; i < 3; i++) {
    const a = now / 420 + (i * Math.PI * 2) / 3;
    ctx.fillStyle = 'rgba(255,209,102,0.9)';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 15 * pulse, cy + Math.sin(a) * 19 * pulse, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPlayer(ctx, game, sx, sy, now) {
  const p = game.player;
  const bob = p.moving ? Math.abs(Math.sin(p.walkPhase)) * 3 : Math.sin(now / 600) * 0.9;
  const blink = p.invuln > 0 && Math.floor(now / 90) % 2 === 0;
  ctx.save();
  if (blink) ctx.globalAlpha = 0.35;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + 20, 13, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  const top = sy - 26 - bob;
  // scarf trailing behind, fluttering with the walk cycle
  const sway = p.moving ? Math.sin(p.walkPhase) * 3 : Math.sin(now / 500) * 1.2;
  const back = p.dir === 1 ? -1 : p.dir === 3 ? 1 : 0;
  ctx.fillStyle = '#d94f3d';
  ctx.beginPath();
  ctx.moveTo(sx + back * 6, top + 15);
  ctx.lineTo(sx + back * (15 + sway * 0.4), top + 21 + sway);
  ctx.lineTo(sx + back * 13, top + 26 + sway);
  ctx.lineTo(sx + back * 5, top + 20);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f0715c';
  ctx.fillRect(sx - 7, top + 13, 14, 4);
  // feet (two-frame walk)
  ctx.fillStyle = '#0b2233';
  const step = p.moving ? Math.sin(p.walkPhase) * 4.5 : 0;
  ctx.fillRect(sx - 9 + step, sy + 15, 7, 5.5);
  ctx.fillRect(sx + 2 - step, sy + 15, 7, 5.5);
  // cloak
  ctx.fillStyle = '#175263';
  ctx.beginPath();
  ctx.moveTo(sx - 13, sy + 17);
  ctx.lineTo(sx - 9, top + 14);
  ctx.lineTo(sx + 9, top + 14);
  ctx.lineTo(sx + 13, sy + 17);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(sx - 10.5, sy + 14, 21, 2.5);
  // hood + face
  ctx.fillStyle = '#1d6a80';
  ctx.fillRect(sx - 9.5, top, 19, 15);
  ctx.fillStyle = '#f2c99a';
  ctx.fillRect(sx - 6, top + 4.5, 12, 10.5);
  ctx.fillStyle = '#22304a';
  const look = p.dir === 1 ? 1.8 : p.dir === 3 ? -1.8 : 0;
  ctx.fillRect(sx - 4 + look, top + 9, 2.4, 3);
  ctx.fillRect(sx + 1.8 + look, top + 9, 2.4, 3);
  // lantern on the facing side, swinging from the hand as she walks
  const swing = p.moving ? Math.sin(p.walkPhase) * 2.6 : Math.sin(now / 700) * 0.8;
  const lx = sx + (p.dir === 3 ? -17 : 17) + swing * 0.4;
  const ly = sy + 2 - bob + Math.abs(swing) * 0.5;
  ctx.strokeStyle = '#8a6a2a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(sx + (p.dir === 3 ? -9 : 9), top + 18);
  ctx.lineTo(lx, ly - 6);
  ctx.stroke();
  const flick = 0.9 + Math.sin(now / 90) * 0.06 + Math.sin(now / 37) * 0.04;
  const grad = ctx.createRadialGradient(lx, ly, 1, lx, ly, 17 * flick);
  grad.addColorStop(0, 'rgba(255,214,120,0.8)');
  grad.addColorStop(1, 'rgba(255,180,60,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(lx, ly, 17 * flick, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3a2a12';
  ctx.fillRect(lx - 4, ly - 6, 8, 11);
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(lx - 2.5, ly - 4, 5, 7);
  ctx.restore();
}

function drawPatrol(ctx, patrol, sx, sy, now, toScreen) {
  const wob = Math.sin(now / 180 + patrol.phase) * 1.6;
  // ember trail fading behind the direction of travel
  if (patrol.trail) {
    patrol.trail.forEach((tp, i) => {
      const a = (i + 1) / patrol.trail.length;
      const s = toScreen(tp.x, tp.y);
      ctx.fillStyle = `rgba(255,90,80,${0.20 * a})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 3 + a * 4, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + 13, 11, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#170d2e';
  ctx.beginPath();
  ctx.ellipse(sx, sy + wob * 0.3, 12, 15 + wob, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(150,90,255,0.65)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // ember-red eyes with a soft glow
  ctx.save();
  ctx.shadowColor = 'rgba(255,70,60,0.9)';
  ctx.shadowBlur = 7;
  ctx.fillStyle = '#ff6a5e';
  ctx.fillRect(sx - 5, sy - 4 + wob * 0.3, 3, 4);
  ctx.fillRect(sx + 2.5, sy - 4 + wob * 0.3, 3, 4);
  ctx.restore();
  ctx.fillStyle = '#ffd9d4';
  ctx.fillRect(sx - 4.2, sy - 3.4 + wob * 0.3, 1.4, 1.8);
  ctx.fillRect(sx + 3.3, sy - 3.4 + wob * 0.3, 1.4, 1.8);
}

function drawMazeView(ctx, game, now) {
  const { camX, camY } = cameraFor(game);
  const sx = (wx) => VIEW.x + wx - camX;
  const sy = (wy) => VIEW.y + wy - camY;
  ctx.save();
  ctx.beginPath();
  ctx.rect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  ctx.clip();
  ctx.fillStyle = '#04060f';
  ctx.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  drawFloorAndWalls(ctx, game, camX, camY);

  const level = game.level;
  // start marker
  if (game.explored.has(keyOf(level.start.x, level.start.y))) {
    const c = cellCenterPx(level.start.x, level.start.y);
    ctx.strokeStyle = 'rgba(160,190,255,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(sx(c.x), sy(c.y), 9, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const door of level.doors) {
    if (!game.explored.has(keyOf(door.x, door.y))) continue;
    drawDoor(ctx, door, sx(door.x * TILE), sy(door.y * TILE), now);
  }
  for (const key of level.keys) {
    if (key.taken || !game.explored.has(keyOf(key.x, key.y))) continue;
    drawKey(ctx, key, sx(key.x * TILE), sy(key.y * TILE), now);
  }
  for (const shard of level.shards) {
    if (shard.taken || !game.explored.has(keyOf(shard.x, shard.y))) continue;
    drawShard(ctx, shard, sx(shard.x * TILE), sy(shard.y * TILE), now);
  }
  if (game.explored.has(keyOf(level.exit.x, level.exit.y))) {
    drawPortal(ctx, sx(level.exit.x * TILE), sy(level.exit.y * TILE), now);
  }
  for (const patrol of game.patrols) {
    const pcx = Math.floor(patrol.px / TILE);
    const pcy = Math.floor(patrol.py / TILE);
    if (!isVisible(game, pcx, pcy)) continue;
    drawPatrol(ctx, patrol, sx(patrol.px), sy(patrol.py), now, (wx, wy) => ({ x: sx(wx), y: sy(wy) }));
  }
  // particles under the player glow (gold ones sparkle as stars)
  for (const pt of game.particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, pt.life / pt.maxLife));
    ctx.fillStyle = pt.color;
    const px = sx(pt.x);
    const py = sy(pt.y);
    if (pt.star) {
      const r = pt.size * 1.5;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(pt.spin + pt.life * 3);
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.28, -r * 0.28);
      ctx.lineTo(r, 0);
      ctx.lineTo(r * 0.28, r * 0.28);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.28, r * 0.28);
      ctx.lineTo(-r, 0);
      ctx.lineTo(-r * 0.28, -r * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillRect(px - pt.size / 2, py - pt.size / 2, pt.size, pt.size);
    }
  }
  ctx.globalAlpha = 1;

  drawPlayer(ctx, game, sx(game.player.px), sy(game.player.py), now);

  // warm lantern light over the scene
  const lx = sx(game.player.px);
  const ly = sy(game.player.py);
  const flick = 1 + Math.sin(now / 110) * 0.02 + Math.sin(now / 43) * 0.015;
  const grad = ctx.createRadialGradient(lx, ly, 10, lx, ly, VIEW_RADIUS * TILE * flick);
  grad.addColorStop(0, 'rgba(255,196,96,0.16)');
  grad.addColorStop(0.6, 'rgba(255,180,80,0.06)');
  grad.addColorStop(1, 'rgba(255,170,60,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  ctx.restore();

  ctx.strokeStyle = 'rgba(77,232,255,0.4)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
}

function drawHud(ctx, game) {
  panel(ctx, 14, 10, SCREEN_W - 28, 46, 'rgba(8,13,30,0.95)');
  const level = game.level;
  text(ctx, 'LANTERN RIFT MAZE', 28, 33, { font: 'bold 17px Georgia, serif', color: '#ffd166' });
  text(ctx, `Level ${game.levelIndex + 1}/3 · ${level.spec.name}`, 252, 33, { font: '14px ui-monospace, monospace', color: '#aef4ff' });
  text(ctx, `TIME ${formatTime(game.time)}`, 520, 33, { font: 'bold 16px ui-monospace, monospace' });
  text(ctx, `STEPS ${game.steps}`, 665, 33, { font: 'bold 16px ui-monospace, monospace' });
  text(ctx, `SHARDS ${game.shardsGot}/${level.shards.length}`, 790, 33, { font: 'bold 16px ui-monospace, monospace', color: '#ffe9a8' });
  // key icons
  let kx = 928;
  for (const door of level.doors) {
    const held = game.keysHeld.has(door.color.id);
    ctx.strokeStyle = held ? door.color.main : 'rgba(140,160,200,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(kx, 33, 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(kx + 4, 33);
    ctx.lineTo(kx + 13, 33);
    ctx.stroke();
    kx += 28;
  }
  // lantern echoes remaining
  const echoColor = game.echoesLeft > 0 ? '#aef4ff' : '#5a6c94';
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = i < game.echoesLeft ? echoColor : 'rgba(120,140,180,0.3)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(1006 + i * 13, 33, 3 + i * 0.7, -0.9, 0.9);
    ctx.stroke();
  }
  text(ctx, `ECHO ×${game.echoesLeft} (H)`, 1052, 33, { font: 'bold 13px ui-monospace, monospace', color: echoColor });
  text(ctx, `SEED ${game.seed}`, 1138, 33, { font: '11.5px ui-monospace, monospace', color: '#8fa5cf' });
  text(ctx, game.muted ? 'MUTE' : 'SOUND', 1234, 33, { font: '10.5px ui-monospace, monospace', color: '#8fa5cf' });
}

function drawMinimap(ctx, game) {
  const level = game.level;
  const box = { x: SIDE.x, y: SIDE.y, w: SIDE.w, h: 292 };
  panel(ctx, box.x, box.y, box.w, box.h);
  const exploredRatio = game.explored.size / (level.w * level.h);
  text(ctx, 'EXPEDITION MAP', box.x + 16, box.y + 22, { font: 'bold 14px ui-monospace, monospace', color: '#aef4ff' });
  text(ctx, `${Math.round(exploredRatio * 100)}% explored`, box.x + box.w - 16, box.y + 22, { font: '12px ui-monospace, monospace', color: '#8fa5cf', align: 'right' });
  const mapX = box.x + 14;
  const mapY = box.y + 38;
  const mapW = box.w - 28;
  const mapH = box.h - 52;
  const cell = Math.min(mapW / level.w, mapH / level.h);
  const ox = mapX + (mapW - cell * level.w) / 2;
  const oy = mapY + (mapH - cell * level.h) / 2;
  ctx.fillStyle = '#05080f';
  ctx.fillRect(ox - 3, oy - 3, cell * level.w + 6, cell * level.h + 6);
  for (let cy = 0; cy < level.h; cy++) {
    for (let cx = 0; cx < level.w; cx++) {
      if (!game.explored.has(keyOf(cx, cy))) continue;
      ctx.fillStyle = isVisible(game, cx, cy) ? '#2b4a86' : '#16264d';
      ctx.fillRect(ox + cx * cell + 0.5, oy + cy * cell + 0.5, cell - 1, cell - 1);
    }
  }
  const dot = (cx, cy, color, r = 3) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(ox + (cx + 0.5) * cell, oy + (cy + 0.5) * cell, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const door of level.doors) {
    if (!game.explored.has(keyOf(door.x, door.y))) continue;
    ctx.fillStyle = door.open ? 'rgba(120,140,180,0.6)' : door.color.main;
    ctx.fillRect(ox + door.x * cell + 1, oy + door.y * cell + 1, cell - 2, cell - 2);
  }
  for (const key of level.keys) {
    if (!key.taken && game.explored.has(keyOf(key.x, key.y))) dot(key.x, key.y, key.color.main, 3.2);
  }
  for (const shard of level.shards) {
    if (!shard.taken && game.explored.has(keyOf(shard.x, shard.y))) dot(shard.x, shard.y, '#ffe9a8', 2.2);
  }
  if (game.explored.has(keyOf(level.exit.x, level.exit.y))) dot(level.exit.x, level.exit.y, '#aef4ff', 4);
  // lantern echo pulse: rings closing on a hidden shard, with a bearing line
  if (game.echoPulse) {
    const pulse = game.echoPulse;
    const progress = 1 - pulse.ttl / pulse.max;
    const tx = ox + (pulse.x + 0.5) * cell;
    const ty = oy + (pulse.y + 0.5) * cell;
    const px = ox + (game.player.cx + 0.5) * cell;
    const py = oy + (game.player.cy + 0.5) * cell;
    ctx.strokeStyle = `rgba(174,244,255,${0.45 * (1 - progress)})`;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 3; i++) {
      const r = 3 + ((progress + i / 3) % 1) * 22;
      ctx.strokeStyle = `rgba(255,233,168,${0.85 * (1 - progress)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(tx, ty, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(255,233,168,${0.95 * (1 - progress * 0.6)})`;
    ctx.beginPath();
    ctx.moveTo(tx, ty - 5);
    ctx.lineTo(tx + 4, ty);
    ctx.lineTo(tx, ty + 5);
    ctx.lineTo(tx - 4, ty);
    ctx.closePath();
    ctx.fill();
  }
  dot(game.player.cx, game.player.cy, '#ffd166', 3.6);
  ctx.strokeStyle = '#fff3cf';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(ox + (game.player.cx + 0.5) * cell, oy + (game.player.cy + 0.5) * cell, 5, 0, Math.PI * 2);
  ctx.stroke();
}

function drawSidebar(ctx, game) {
  drawMinimap(ctx, game);
  const x = SIDE.x;
  // objective
  panel(ctx, x, 370, SIDE.w, 86);
  text(ctx, 'OBJECTIVE', x + 16, 392, { font: 'bold 13px ui-monospace, monospace', color: '#aef4ff' });
  text(ctx, objectiveFor(game), x + 16, 418, { font: 'bold 17px ui-monospace, monospace', color: '#ffd166' });
  text(ctx, `Shards boost your grade — ${game.shardsGot}/${game.level.shards.length} found`, x + 16, 440, { font: '12px ui-monospace, monospace', color: '#8fa5cf' });
  // expedition info
  panel(ctx, x, 468, SIDE.w, 118);
  text(ctx, 'EXPEDITION', x + 16, 490, { font: 'bold 13px ui-monospace, monospace', color: '#aef4ff' });
  const best = bestForLevel(game.levelIndex);
  const lines = [
    `Seed        ${game.seed}`,
    `Par time    ${formatTime(game.level.parSeconds)}  (route ${game.level.solutionSteps} steps)`,
    `Best        ${best ? `${formatTime(best.time)} · grade ${best.grade}` : 'no clear yet'}`,
    `Shadows     ${game.patrols.length} patrolling (+5s if caught)`,
    `Echoes      ${game.echoesLeft} left — H pings a hidden shard`,
  ];
  lines.forEach((ln, i) => text(ctx, ln, x + 16, 510 + i * 17, { font: '12.5px ui-monospace, monospace', color: '#c9d8f5' }));
  // legend + controls
  panel(ctx, x, 598, SIDE.w, 188);
  text(ctx, 'LEGEND', x + 16, 620, { font: 'bold 13px ui-monospace, monospace', color: '#aef4ff' });
  const legend = [
    ['#ffd166', 'You, the lantern keeper'],
    ['#aef4ff', 'Rift portal (exit)'],
    ['#ffe9a8', 'Lantern shard'],
    ['#4de8ff', 'Key / door (match colors)'],
    ['#9660ff', 'Shadow patrol — avoid!'],
  ];
  legend.forEach(([color, label], i) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x + 24, 644 + i * 20, 4.5, 0, Math.PI * 2);
    ctx.fill();
    text(ctx, label, x + 38, 644 + i * 20, { font: '13px ui-monospace, monospace', color: '#c9d8f5' });
  });
  text(ctx, 'Arrows/WASD move · Click auto-walk · H echo', x + 16, 752, { font: '11.5px ui-monospace, monospace', color: '#8fa5cf' });
  text(ctx, 'P pause · R restart · M mute · Enter confirm', x + 16, 770, { font: '11.5px ui-monospace, monospace', color: '#8fa5cf' });
}

function drawLanternIcon(ctx, cx, cy, scale, now) {
  const flick = 1 + Math.sin(now / 130) * 0.05 + Math.sin(now / 47) * 0.02;
  const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 78 * scale * flick);
  grad.addColorStop(0, 'rgba(255,224,150,0.75)');
  grad.addColorStop(0.35, 'rgba(255,196,96,0.32)');
  grad.addColorStop(1, 'rgba(255,180,60,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 78 * scale * flick, 0, Math.PI * 2);
  ctx.fill();
  // halo rings breathing around the flame
  for (let i = 0; i < 2; i++) {
    const r = (30 + i * 13) * scale * (1 + Math.sin(now / 600 + i) * 0.05);
    ctx.strokeStyle = `rgba(255,214,120,${0.22 - i * 0.08})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#3a2a12';
  ctx.fillRect(cx - 11 * scale, cy - 16 * scale, 22 * scale, 30 * scale);
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(cx - 7 * scale, cy - 11 * scale, 14 * scale, 20 * scale);
  ctx.fillStyle = '#fff3cf';
  ctx.fillRect(cx - 3 * scale, cy - 7 * scale, 6 * scale, 11 * scale);
  ctx.strokeStyle = '#8a6a2a';
  ctx.lineWidth = 2 * scale;
  ctx.beginPath();
  ctx.arc(cx, cy - 20 * scale, 7 * scale, Math.PI, 0);
  ctx.stroke();
}

function drawButton(ctx, rect, label, now) {
  const pulse = 0.85 + Math.sin(now / 350) * 0.15;
  ctx.fillStyle = `rgba(255,180,70,${0.16 * pulse})`;
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 12);
  ctx.fill();
  ctx.stroke();
  text(ctx, label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 1, { font: 'bold 21px Georgia, serif', color: '#ffd166', align: 'center' });
}

function drawTitle(ctx, game, now) {
  // the revealed preview maze glows through a lighter veil, under stardust
  ctx.fillStyle = 'rgba(3,5,14,0.52)';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  for (let i = 0; i < 130; i++) {
    const sx = cellHash(i, 3, 901) * SCREEN_W;
    const sy = cellHash(i, 5, 902) * SCREEN_H;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(now / 900 + i * 1.7));
    ctx.fillStyle = `rgba(200,225,255,${0.5 * tw})`;
    const s = cellHash(i, 7, 903) > 0.85 ? 2.4 : 1.4;
    ctx.fillRect(sx, sy, s, s);
  }
  panel(ctx, 290, 88, 700, 640, 'rgba(8,13,32,0.94)');
  drawLanternIcon(ctx, 640, 186, 1.5, now);
  // gilded title: dark outline, gold gradient face, soft outer glow
  ctx.save();
  ctx.font = 'bold 50px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(255,190,80,0.55)';
  ctx.shadowBlur = 22;
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#4a3208';
  ctx.strokeText('LANTERN RIFT MAZE', 640, 272);
  const gold = ctx.createLinearGradient(0, 248, 0, 298);
  gold.addColorStop(0, '#ffeeb8');
  gold.addColorStop(0.5, '#ffd166');
  gold.addColorStop(1, '#d99a2b');
  ctx.fillStyle = gold;
  ctx.fillText('LANTERN RIFT MAZE', 640, 272);
  ctx.restore();
  text(ctx, 'Carry the light. Map the dark. Find the rift portal.', 640, 312, { font: 'italic 17px Georgia, serif', color: '#aef4ff', align: 'center' });
  text(ctx, 'Three mazes · keys & doors · lantern shards · shadow patrols', 640, 338, { font: '14px ui-monospace, monospace', color: '#8fa5cf', align: 'center' });
  // best records as three expedition cards
  text(ctx, 'BEST EXPEDITIONS', 640, 372, { font: 'bold 14px ui-monospace, monospace', color: '#aef4ff', align: 'center' });
  for (let i = 0; i < 3; i++) {
    const best = bestForLevel(i);
    const cx = 640 - 315 + i * 215;
    panel(ctx, cx, 388, 200, 104, 'rgba(13,22,48,0.9)');
    text(ctx, `LEVEL ${i + 1}`, cx + 100, 406, { font: 'bold 12px ui-monospace, monospace', color: '#8fa5cf', align: 'center' });
    if (best) {
      text(ctx, best.grade, cx + 100, 436, { font: 'bold 34px Georgia, serif', color: GRADE_COLORS[best.grade], align: 'center' });
      text(ctx, formatTime(best.time), cx + 100, 464, { font: 'bold 15px ui-monospace, monospace', color: '#dbe7ff', align: 'center' });
      text(ctx, `${best.steps} steps · shards ${best.shards}`, cx + 100, 482, { font: '11.5px ui-monospace, monospace', color: '#8fa5cf', align: 'center' });
    } else {
      text(ctx, '—', cx + 100, 436, { font: 'bold 30px Georgia, serif', color: '#46587f', align: 'center' });
      text(ctx, 'not cleared yet', cx + 100, 466, { font: '12px ui-monospace, monospace', color: '#62739c', align: 'center' });
    }
  }
  const total = bestTotal();
  if (total) {
    text(ctx, `Full expedition best: ${formatTime(total.time)} · grade ${total.grade}`, 640, 516, { font: '14px ui-monospace, monospace', color: '#ffd166', align: 'center' });
  }
  text(ctx, 'Move: Arrows / WASD or click a mapped cell to auto-walk', 640, 540, { font: '13.5px ui-monospace, monospace', color: '#c9d8f5', align: 'center' });
  text(ctx, 'H echo pings a hidden shard · P pause · R restart · M mute', 640, 564, { font: '13.5px ui-monospace, monospace', color: '#c9d8f5', align: 'center' });
  drawButton(ctx, BUTTONS.start, 'Begin Expedition  (Enter)', now);
  const today = new Date();
  const dailyLabel = `Today's Rift · ${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  ctx.save();
  ctx.fillStyle = 'rgba(77,232,255,0.10)';
  ctx.strokeStyle = '#4de8ff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(BUTTONS.daily.x, BUTTONS.daily.y, BUTTONS.daily.w, BUTTONS.daily.h, 10);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  text(ctx, dailyLabel, 640, BUTTONS.daily.y + BUTTONS.daily.h / 2 + 1, { font: 'bold 16px Georgia, serif', color: '#aef4ff', align: 'center' });
}

/** Level intro card: name + first objective, fades out in ~1.2s. */
function drawIntro(ctx, game) {
  const age = game.intro.age;
  const alpha = age < 0.15 ? age / 0.15 : age > 0.95 ? Math.max(0, 1 - (age - 0.95) / 0.35) : 1;
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const w = 480;
  const h = 118;
  const x = VIEW.x + (VIEW.w - w) / 2;
  const y = VIEW.y + 96;
  panel(ctx, x, y, w, h, 'rgba(8,13,32,0.92)');
  text(ctx, `LEVEL ${game.levelIndex + 1} · ${game.level.spec.name.toUpperCase()}`, x + w / 2, y + 34, { font: 'bold 23px Georgia, serif', color: '#ffd166', align: 'center' });
  text(ctx, objectiveFor(game), x + w / 2, y + 66, { font: 'bold 16px ui-monospace, monospace', color: '#aef4ff', align: 'center' });
  const seedLine = game.daily
    ? `Today's Rift ${game.daily.label} · Par ${formatTime(game.level.parSeconds)} · Echoes ×3 (H)`
    : `Seed ${game.seed} · Par ${formatTime(game.level.parSeconds)} · Echoes ×3 (H)`;
  text(ctx, seedLine, x + w / 2, y + 92, { font: '12.5px ui-monospace, monospace', color: '#8fa5cf', align: 'center' });
  ctx.restore();
}

function drawClear(ctx, game, now) {
  ctx.fillStyle = 'rgba(3,5,14,0.6)';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  const info = game.clearInfo;
  panel(ctx, 340, 150, 600, 470, 'rgba(8,13,32,0.96)');
  const allDone = game.state === 'allclear';
  text(ctx, allDone ? 'EXPEDITION COMPLETE!' : `LEVEL ${game.levelIndex + 1} CLEAR!`, 640, 208, { font: 'bold 34px Georgia, serif', color: '#ffd166', align: 'center' });
  if (game.daily) {
    text(ctx, `DAILY RIFT · ${game.daily.label}`, 640, 240, { font: 'bold 14px ui-monospace, monospace', color: '#aef4ff', align: 'center' });
  }
  text(ctx, info.grade, 640, 292, { font: 'bold 92px Georgia, serif', color: GRADE_COLORS[info.grade], align: 'center' });
  text(ctx, 'GRADE', 640, 348, { font: 'bold 13px ui-monospace, monospace', color: '#8fa5cf', align: 'center' });
  const rows = allDone
    ? [
        `Total time    ${formatTime(info.time)}`,
        `Total steps   ${info.steps}`,
        `Shards        ${info.shards}/${info.shardsTotal}`,
        `Best total    ${info.best ? `${formatTime(info.best.time)} · grade ${info.best.grade}` : '—'}`,
      ]
    : [
        `Time          ${formatTime(info.time)}   (par ${formatTime(game.level.parSeconds)})`,
        `Steps         ${info.steps}   (route ${game.level.solutionSteps})`,
        `Shards        ${info.shards}/${game.level.shards.length}`,
        `Best          ${info.best ? `${formatTime(info.best.time)} · grade ${info.best.grade}` : '—'}`,
      ];
  rows.forEach((row, i) => text(ctx, row, 640, 392 + i * 28, { font: '16px ui-monospace, monospace', color: '#dbe7ff', align: 'center' }));
  if (info.isNewBest) {
    text(ctx, '★ New best record! ★', 640, 512, { font: 'bold 16px ui-monospace, monospace', color: '#ffd166', align: 'center' });
  }
  drawButton(ctx, BUTTONS.next, allDone ? 'Play Again  (Enter)' : 'Next Level  (Enter)', now);
}

/** Pause overlay: the maze holds its breath behind a dim veil. */
function drawPause(ctx, game, now) {
  ctx.fillStyle = 'rgba(3,5,14,0.62)';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  panel(ctx, 390, 290, 500, 240, 'rgba(8,13,32,0.96)');
  drawLanternIcon(ctx, 640, 352, 0.8, now);
  text(ctx, 'PAUSED', 640, 404, { font: 'bold 32px Georgia, serif', color: '#ffd166', align: 'center' });
  text(ctx, `Level ${game.levelIndex + 1} · ${formatTime(game.time)} · ${game.steps} steps · shards ${game.shardsGot}/${game.level.shards.length}`, 640, 432, { font: '13.5px ui-monospace, monospace', color: '#8fa5cf', align: 'center' });
  drawButton(ctx, BUTTONS.resume, 'Resume  (P)', now);
}

/** Draw the whole screen for the current game state. */
export function drawGame(ctx, game, now) {
  const grad = ctx.createLinearGradient(0, 0, 0, SCREEN_H);
  grad.addColorStop(0, '#0a1128');
  grad.addColorStop(1, '#05070f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  drawMazeView(ctx, game, now);
  drawHud(ctx, game);
  drawSidebar(ctx, game);
  if (game.state === 'playing' && game.intro) drawIntro(ctx, game);
  if (game.state === 'playing' && game.paused) drawPause(ctx, game, now);
  if (game.state === 'title') drawTitle(ctx, game, now);
  else if (game.state === 'clear' || game.state === 'allclear') drawClear(ctx, game, now);
}
