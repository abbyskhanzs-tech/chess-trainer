// Content-pack check: every bundled puzzle must be legal from its FEN, and
// every puzzle tagged as mate must end in checkmate. Set PACK_DIR to check another folder.
import { it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { playUci, position } from '../src/lib/chess';

const dir = process.env.PACK_DIR || join(__dirname, '..', 'public', 'puzzles');
const hasPack = existsSync(join(dir, 'index.json'));

it.skipIf(!hasPack)('puzzle packs are legal and mates are mates', () => {
  const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  let checked = 0;
  for (const band of index.bands) {
    const rows = JSON.parse(readFileSync(join(dir, band.file), 'utf8')) as [string, string, string, number, string][];
    expect(rows.length).toBe(band.count);
    for (const [id, fen, moves, rating, themes] of rows) {
      expect(rating, id).toBeGreaterThanOrEqual(band.min);
      expect(rating, id).toBeLessThanOrEqual(band.max);
      let p = fen;
      for (const m of moves.split(' ')) {
        const next = playUci(p, m);
        expect(next, `${id} ${m}`).not.toBeNull();
        p = next!;
      }
      if (themes.split(' ').includes('mate')) expect(position(p).isCheckmate(), id).toBe(true);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(0);
}, 600_000);
