// Full-game analysis: a first pass on every position, then a deeper second
// pass on every flagged move. If the label changes between passes the move is
// marked "engine unsure" rather than silently trusted.
import { getEngine, terminalScore, type Analysis } from './engine';
import { classify, unsure, winChanceFor, type Score, DEFAULT_THRESHOLDS, type Thresholds } from './judge';
import { playUci, position, sameMove } from './chess';
import type { PlyRecord } from './pgn';
import type { PlyAnalysis } from './db';

export interface AnalyzeGameOptions {
  depth: number;
  recheckExtra: number;
  thresholds?: Thresholds;
  onProgress?: (done: number, total: number) => void;
  signal?: { cancelled: boolean };
}

function scoreOf(a: Analysis, fen: string): Score {
  if (a.lines.length) return a.lines[0].score;
  return terminalScore(fen, position(fen).isCheckmate());
}

export async function analyzeGame(plies: PlyRecord[], opts: AnalyzeGameOptions): Promise<PlyAnalysis[]> {
  const eng = getEngine();
  const fens = plies.map((p) => p.fen);
  const last = plies[plies.length - 1];
  fens.push(playUci(last.fen, last.uci)!);
  const total = fens.length;
  const first: Analysis[] = [];
  for (let i = 0; i < fens.length; i++) {
    if (opts.signal?.cancelled) throw new Error('cancelled');
    first.push(await eng.analyze(fens[i], { depth: opts.depth, multipv: 3 }));
    opts.onProgress?.(i + 1, total);
  }
  const t = opts.thresholds ?? DEFAULT_THRESHOLDS;
  const out: PlyAnalysis[] = plies.map((p, i) => {
    const before = scoreOf(first[i], fens[i]);
    const after = scoreOf(first[i + 1], fens[i + 1]);
    const best = first[i].best;
    const white = p.fen.split(' ')[1] === 'w';
    const j = classify(before, after, white, sameMove(best, p.uci), t);
    return {
      before,
      after,
      best,
      lines: first[i].lines.map((l) => ({ uci: l.pv[0], score: l.score, pv: l.pv.slice(0, 10) })),
      label: j.label,
      loss: j.loss,
      depth: first[i].depth
    };
  });

  // Second pass on flagged moves.
  const flagged = out.map((a, i) => (a.label === 'mistake' || a.label === 'blunder' ? i : -1)).filter((i) => i >= 0);
  for (const i of flagged) {
    if (opts.signal?.cancelled) throw new Error('cancelled');
    const deep = opts.depth + opts.recheckExtra;
    const b = await eng.analyze(fens[i], { depth: deep, multipv: 3 });
    const a = await eng.analyze(fens[i + 1], { depth: deep, multipv: 1 });
    const white = plies[i].fen.split(' ')[1] === 'w';
    const shallow = classify(out[i].before, out[i].after, white, false, t);
    const before = scoreOf(b, fens[i]);
    const after = scoreOf(a, fens[i + 1]);
    const dj = classify(before, after, white, sameMove(b.best, plies[i].uci), t);
    out[i] = {
      ...out[i],
      before,
      after,
      best: b.best,
      lines: b.lines.map((l) => ({ uci: l.pv[0], score: l.score, pv: l.pv.slice(0, 10) })),
      label: dj.label,
      loss: dj.loss,
      depth: b.depth,
      unsure: unsure(shallow, dj)
    };
  }
  return out;
}

/** Engine moves that keep the result, used as the accepted answers for a mistake card. */
export function acceptedMoves(a: PlyAnalysis, white: boolean, tolerance = 4): string[] {
  if (!a.lines.length) return [a.best];
  const wc = (s: Score) => winChanceFor(s, white);
  const top = wc(a.lines[0].score);
  return a.lines.filter((l) => top - wc(l.score) <= tolerance || (top >= 90 && wc(l.score) >= 90)).map((l) => l.uci);
}
