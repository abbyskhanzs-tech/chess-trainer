// PGN parsing into the flat move list the reviewer works on.
import { parsePgn, startingPosition, parseComment } from 'chessops/pgn';
import { parseSan, makeSan } from 'chessops/san';
import { makeFen } from 'chessops/fen';
import { makeUci } from 'chessops/util';

export interface PlyRecord {
  /** FEN before the move. */
  fen: string;
  uci: string;
  san: string;
  /** Seconds left on the mover's clock after the move, when the PGN has %clk. */
  clock?: number;
}

export interface ParsedGame {
  headers: Record<string, string>;
  startFen: string;
  plies: PlyRecord[];
  finalFen: string;
}

export function parseGames(pgn: string): ParsedGame[] {
  const out: ParsedGame[] = [];
  for (const game of parsePgn(pgn)) {
    const headers: Record<string, string> = {};
    for (const [k, v] of game.headers) headers[k] = v;
    const variant = (headers.Variant || 'Standard').toLowerCase();
    if (variant !== 'standard' && variant !== 'from position') continue;
    const start = startingPosition(game.headers);
    if (start.isErr) continue;
    const pos = start.value;
    const startFen = makeFen(pos.toSetup());
    const plies: PlyRecord[] = [];
    let node = game.moves;
    let ok = true;
    while (node.children.length) {
      const child = node.children[0];
      const fen = makeFen(pos.toSetup());
      const move = parseSan(pos, child.data.san);
      if (!move) {
        ok = false;
        break;
      }
      const san = makeSan(pos, move);
      let clock: number | undefined;
      for (const c of child.data.comments ?? []) {
        const parsed = parseComment(c);
        if (parsed.clock !== undefined) clock = parsed.clock;
      }
      plies.push({ fen, uci: makeUci(move), san, clock });
      pos.play(move);
      node = child;
    }
    if (!ok && plies.length < 2) continue;
    out.push({ headers, startFen, plies, finalFen: makeFen(pos.toSetup()) });
  }
  return out;
}

/** Seconds spent on each ply, from clock readings and the increment in TimeControl. */
export function timeSpent(game: ParsedGame): (number | undefined)[] {
  const tc = game.headers.TimeControl || '';
  const m = /^(\d+)(?:\+(\d+))?$/.exec(tc);
  const base = m ? Number(m[1]) : undefined;
  const inc = m && m[2] ? Number(m[2]) : 0;
  const last: (number | undefined)[] = [base, base];
  return game.plies.map((p, i) => {
    const side = i % 2;
    const prev = last[side];
    last[side] = p.clock;
    if (p.clock === undefined || prev === undefined) return undefined;
    return Math.max(0, prev - p.clock + inc);
  });
}
