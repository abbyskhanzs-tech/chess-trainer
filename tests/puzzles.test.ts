import { describe, it, expect } from 'vitest';
import { updateRating, targetPuzzleRating, expected, fromLichessApi, puzzleStart, solverColor } from '../src/lib/puzzles';
import { parseInfo } from '../src/lib/engine';
import { acceptedMoves } from '../src/lib/analysis';

describe('puzzle ratings', () => {
  it('moves up on success, down on failure, and settles', () => {
    const s = { r: 1500, n: 0 };
    expect(updateRating(s, 1500, true).r).toBeGreaterThan(1500);
    expect(updateRating(s, 1500, false).r).toBeLessThan(1500);
    const late = { r: 1500, n: 100 };
    expect(updateRating(late, 1500, true).r - 1500).toBeLessThan(updateRating(s, 1500, true).r - 1500);
  });
  it('targets the requested success rate', () => {
    const p = targetPuzzleRating(1500, 0.8);
    expect(expected(1500, p)).toBeCloseTo(0.8, 2);
    expect(targetPuzzleRating(1500, 0.5)).toBe(1500);
  });
  it('converts the Lichess API format to the pack format', () => {
    const p = fromLichessApi({
      game: { pgn: 'e4 e5 Nf3 Nc6 Bc4 Nd4' },
      puzzle: { id: 'x1', rating: 1200, solution: ['f3e5', 'd8g5'], themes: ['fork'] }
    })!;
    expect(p.moves[0]).toBe('c6d4');
    expect(solverColor(p)).toBe('white');
    expect(puzzleStart(p).split(' ')[1]).toBe('w');
  });
});

describe('engine output parsing', () => {
  it('reads scores from the side to move and converts to White POV', () => {
    const l = parseInfo('info depth 12 seldepth 18 multipv 2 score cp 35 nodes 1 nps 1 pv e7e5 g1f3', false)!;
    expect(l.multipv).toBe(2);
    expect(l.line.score.cp).toBe(-35);
    expect(l.line.pv).toEqual(['e7e5', 'g1f3']);
    expect(parseInfo('info depth 10 score mate 3 pv a1a8', true)!.line.score.mate).toBe(3);
    expect(parseInfo('info depth 10 score cp 20 lowerbound pv a1a8', true)).toBeNull();
  });
  it('accepts every engine line that keeps the result', () => {
    const a = {
      before: { cp: 100 }, after: { cp: -200 }, best: 'e2e4', label: 'blunder' as const, loss: 20, depth: 12,
      lines: [
        { uci: 'e2e4', score: { cp: 100 }, pv: [] },
        { uci: 'd2d4', score: { cp: 90 }, pv: [] },
        { uci: 'g2g4', score: { cp: -150 }, pv: [] }
      ]
    };
    expect(acceptedMoves(a, true)).toEqual(['e2e4', 'd2d4']);
  });
});
