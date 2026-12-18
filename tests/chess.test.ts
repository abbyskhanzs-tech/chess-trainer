import { describe, it, expect } from 'vitest';
import { START_FEN, playUci, uciToSan, sanToUci, lineToSan, boardMoveToUci, sameMove, isCheckmateAfter, nullMove, material, turn, dests } from '../src/lib/chess';
import { Chess } from 'chessops/chess';

function perft(pos: Chess, depth: number): number {
  if (depth === 0) return 1;
  let n = 0;
  for (const [from, tos] of pos.allDests()) {
    for (const to of tos) {
      const roles = pos.board.get(from)?.role === 'pawn' && (to >> 3 === 7 || to >> 3 === 0) ? ['queen', 'rook', 'bishop', 'knight'] : [undefined];
      for (const promotion of roles) {
        const c = pos.clone();
        c.play({ from, to, promotion: promotion as never });
        n += perft(c, depth - 1);
      }
    }
  }
  return n;
}

describe('rules core', () => {
  it('perft from the start position matches known counts', () => {
    const pos = Chess.default();
    expect(perft(pos, 1)).toBe(20);
    expect(perft(pos, 2)).toBe(400);
    expect(perft(pos, 3)).toBe(8902);
  });
  it('plays and converts moves', () => {
    const f = playUci(START_FEN, 'e2e4')!;
    expect(turn(f)).toBe('black');
    expect(uciToSan(START_FEN, 'g1f3')).toBe('Nf3');
    expect(sanToUci(START_FEN, 'Nc3')).toBe('b1c3');
    expect(playUci(START_FEN, 'e2e5')).toBeNull();
    expect(lineToSan(START_FEN, ['e2e4', 'e7e5', 'g1f3'])).toBe('1. e4 e5 2. Nf3');
    expect(lineToSan(f, ['e7e5', 'g1f3'])).toBe('1... e5 2. Nf3');
  });
  it('handles castling in both notations', () => {
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    expect(playUci(fen, 'e1g1')).not.toBeNull();
    expect(playUci(fen, 'e1h1')).not.toBeNull();
    expect(sameMove('e1g1', 'e1h1')).toBe(true);
    expect(uciToSan(fen, 'e1g1')).toBe('O-O');
    const ok = boardMoveToUci(fen, 'e1', 'g1');
    expect(playUci(fen, ok)).not.toBeNull();
    expect(dests(fen).get('e1')).toContain('g1');
  });
  it('adds promotion piece for board moves', () => {
    const fen = '8/P7/8/8/8/8/8/k6K w - - 0 1';
    expect(boardMoveToUci(fen, 'a7', 'a8')).toBe('a7a8q');
  });
  it('detects mate and null moves', () => {
    const fools = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2';
    expect(isCheckmateAfter(fools, 'd8h4')).toBe(true);
    expect(nullMove(START_FEN)!.split(' ')[1]).toBe('b');
    expect(material(START_FEN)).toBe(0);
  });
});
