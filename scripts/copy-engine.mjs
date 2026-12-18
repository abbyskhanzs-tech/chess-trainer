// Copies the single-threaded "lite" Stockfish build into public/engine.
// Single-threaded means no SharedArrayBuffer, so it runs on any static host
// without cross-origin isolation headers.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'stockfish', 'bin');
const dst = join(root, 'public', 'engine');
if (!existsSync(src)) {
  console.warn('stockfish package not installed; skipping engine copy');
  process.exit(0);
}
mkdirSync(dst, { recursive: true });
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  copyFileSync(join(src, f), join(dst, f.replace('stockfish-19-lite-single', 'stockfish')));
}
console.log('Stockfish copied to public/engine');
