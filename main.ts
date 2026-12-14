import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildDossier, DossierError, readGameTree, type DossierCaps } from './vendor/makefun-game.ts';

const ROOT = resolve(import.meta.dirname);
const OUT_DIR = resolve(process.env.MAKEFUN_OUTPUT_DIR || '/output');

const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyDirClean(src: string, dest: string): void {
  rmSync(dest, { recursive: true, force: true });
  cpSync(src, dest, { recursive: true });
}

function main(): void {
  mkdirSync(OUT_DIR, { recursive: true });
  copyDirClean(join(ROOT, 'game'), join(OUT_DIR, 'game'));
  copyDirClean(join(ROOT, 'screenshots'), join(OUT_DIR, 'screenshots'));

  try {
    const tree = readGameTree(join(OUT_DIR, 'game'), CAPS);
    const dossierBytes = buildDossier(OUT_DIR, CAPS);
    writeFileSync(join(OUT_DIR, 'dossier.json'), dossierBytes);
    console.log(
      `Dossier OK: ${tree.count} game entries (${tree.totalBytes} B), dossier.json ${dossierBytes.byteLength} B`
    );
  } catch (err) {
    if (err instanceof DossierError) {
      console.error(`DossierError${err.limit ? ` [${err.limit}]` : ''}: ${err.message}`);
      process.exit(1);
    }
    throw err;
  }
}

main();
