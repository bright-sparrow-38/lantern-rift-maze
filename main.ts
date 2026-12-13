// Lantern Rift Maze — make.fun entry program (Node 22, standard library only).
//
// The game itself is the static site under game/ (open game/index.html in a
// desktop browser; no network, no build step). This program hands the entry
// in: it copies game/ and screenshots/ beside this file into the output
// directory and writes dossier.json — the summary the AI judge reads — with
// the vendored make.fun library in vendor/makefun-game.ts.
//
// Run locally exactly as the grader does:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play locally with:  node serve.ts   (then open http://localhost:8080)

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps for game entries: dossier text budget, at most 4
// screenshots of at most 256 KiB each, and generous game-tree limits.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('dossier.json written');
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  for (const line of explainRefusals(out)) console.error(`  ${line}`);
  process.exitCode = 1;
}

/**
 * Plain-language list of the common reasons buildDossier refuses an entry,
 * so a local run tells you exactly what to fix before you submit.
 */
function explainRefusals(dir: string): string[] {
  const found: string[] = [];
  const gameDir = join(dir, 'game');
  const shotsDir = join(dir, 'screenshots');
  const isDir = (p: string) => {
    try {
      return lstatSync(p).isDirectory();
    } catch {
      return false;
    }
  };

  if (!isDir(gameDir)) {
    found.push('game/ is missing (the playable static site, index.html at its root)');
  } else {
    let files = 0;
    let bytes = 0;
    const stack = [gameDir];
    while (stack.length > 0) {
      const at = stack.pop()!;
      for (const e of readdirSync(at, { withFileTypes: true })) {
        const p = join(at, e.name);
        if (e.isDirectory()) stack.push(p);
        else if (e.isFile()) {
          files++;
          bytes += lstatSync(p).size;
        }
      }
    }
    if (!existsSync(join(gameDir, 'index.html'))) found.push('game/index.html is missing');
    if (files > (caps.game_max_files ?? Infinity)) found.push(`game/ has ${files} files (max ${caps.game_max_files})`);
    if (bytes > (caps.game_max_bytes ?? Infinity)) found.push(`game/ files total ${bytes} bytes (max ${caps.game_max_bytes})`);
  }

  if (!isDir(shotsDir)) {
    found.push('screenshots/ is missing (3 or 4 PNG/JPEG renders; the first by name is the cover)');
  } else {
    const shots = readdirSync(shotsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    const maxShots = caps.screenshots?.max ?? 4;
    const maxBytes = caps.screenshots?.max_bytes ?? 262144;
    if (shots.length === 0) found.push('screenshots/ holds no image');
    if (shots.length > maxShots) found.push(`screenshots/ has ${shots.length} files (max ${maxShots}): ${shots.join(', ')}`);
    for (const name of shots) {
      const size = lstatSync(join(shotsDir, name)).size;
      if (size > maxBytes) found.push(`screenshots/${name} is ${size} bytes (max ${maxBytes})`);
      if (!/\.(png|jpe?g)$/i.test(name)) found.push(`screenshots/${name} is not a PNG or JPEG name`);
    }
  }
  return found;
}
