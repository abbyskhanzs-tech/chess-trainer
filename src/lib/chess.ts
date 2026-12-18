// Thin helpers over chessops: the rules core. Everything else in the app talks
// to positions only through FEN strings and UCI moves, so the rules library can
// be swapped without touching the trainers.
import { Chess } from 'chessops/chess';
import { parseFen, makeFen } from 'chessops/fen';
import { makeSan, parseSan } from 'chessops/san';
import { parseUci, makeUci, parseSquare } from 'chessops/util';
import { chessgroundDests } from 'chessops/compat';
import type { NormalMove } from 'chessops/types';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export type Color = 'white' | 'black';

export function position(fen: string): Chess {
  return Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
}

export function turn(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

export function opposite(c: Color): Color {
  return c === 'white' ? 'black' : 'white';
}

/** Legal destinations for chessground. */
export function dests(fen: string): Map<string, string[]> {
  return chessgroundDests(position(fen)) as Map<string, string[]>;
}

/** Play a UCI move, returning the new FEN, or null if illegal. */
export function playUci(fen: string, uci: string): string | null {
  const pos = position(fen);
  const move = parseUci(uci);
  if (!move || !pos.isLegal(move)) return null;
  pos.play(move);
  return makeFen(pos.toSetup());
}

export function uciToSan(fen: string, uci: string): string {
  const pos = position(fen);
  const move = parseUci(uci);
  return move ? makeSan(pos, move) : uci;
}

export function sanToUci(fen: string, san: string): string | null {
  const pos = position(fen);
  const move = parseSan(pos, san);
  return move ? makeUci(move) : null;
}

/** Convert a sequence of UCI moves to SAN with move numbers. */
export function lineToSan(fen: string, ucis: string[], max = 99): string {
  const pos = position(fen);
  const out: string[] = [];
  let ply = 0;
  for (const u of ucis.slice(0, max)) {
    const m = parseUci(u);
    if (!m || !pos.isLegal(m)) break;
    const num = pos.fullmoves;
    if (pos.turn === 'white') out.push(`${num}.`);
    else if (ply === 0) out.push(`${num}...`);
    out.push(makeSan(pos, m));
    pos.play(m);
    ply++;
  }
  return out.join(' ');
}

/**
 * Normalise a move typed on the board to UCI. Chessground reports castling as
 * king-to-rook or king-two-squares depending on settings, and promotions need a piece.
 */
export function boardMoveToUci(fen: string, orig: string, dest: string, promotion = 'q'): string {
  const pos = position(fen);
  const from = parseSquare(orig)!;
  const to = parseSquare(dest)!;
  const piece = pos.board.get(from);
  let uci = orig + dest;
  if (piece?.role === 'pawn' && (dest[1] === '8' || dest[1] === '1')) uci += promotion;
  // chessops represents castling as king takes own rook; chessground dests include both forms.
  const m = parseUci(uci) as NormalMove;
  if (!pos.isLegal(m) && piece?.role === 'king') {
    const alt = normaliseCastle(orig, dest);
    if (alt) return alt;
  }
  return uci;
}

const CASTLE_ALIASES: Record<string, string> = {
  e1g1: 'e1h1', e1c1: 'e1a1', e8g8: 'e8h8', e8c8: 'e8a8',
  e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8'
};

function normaliseCastle(orig: string, dest: string): string | null {
  return CASTLE_ALIASES[orig + dest] ?? null;
}

/** Engines and PGNs use e1g1 for castling; chessops accepts both. Compare moves loosely. */
export function sameMove(a: string, b: string): boolean {
  if (a === b) return true;
  return CASTLE_ALIASES[a] === b;
}

export function isCheckmateAfter(fen: string, uci: string): boolean {
  const next = playUci(fen, uci);
  return !!next && position(next).isCheckmate();
}

export function inCheck(fen: string): boolean {
  return position(fen).isCheck();
}

export function pieceCount(fen: string): number {
  return fen.split(' ')[0].replace(/[^a-zA-Z]/g, '').length;
}

/** Last-move squares for highlighting. */
export function moveSquares(uci: string): [string, string] {
  return [uci.slice(0, 2), uci.slice(2, 4)];
}

/** Flip side to move (a "null move"), for threat detection. Null if that leaves a king in check. */
export function nullMove(fen: string): string | null {
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  const f = parts.join(' ');
  try {
    const setup = parseFen(f).unwrap();
    const res = Chess.fromSetup(setup);
    if (res.isErr) return null;
    return f;
  } catch {
    return null;
  }
}

const VALUES: Record<string, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };

/** Material balance from White's point of view. */
export function material(fen: string): number {
  const pos = position(fen);
  let sum = 0;
  for (const [, p] of pos.board) sum += (p.color === 'white' ? 1 : -1) * VALUES[p.role];
  return sum;
}
