// The judge turns engine scores into labels. It works on win chance, not raw
// centipawns, so dropping from +8 to +5 is not called a mistake while
// dropping from +1 to -2 is. Thresholds follow Lichess's published values.
// The version string is stored with every review so old labels stay explainable.

export const JUDGE_VERSION = 'wc-1';

export interface Score {
  /** Centipawns from White's point of view. Ignored when mate is set. */
  cp?: number;
  /** Moves to mate from White's point of view (+ White mates, - Black mates). */
  mate?: number;
}

export type Label = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export interface Thresholds {
  inaccuracy: number;
  mistake: number;
  blunder: number;
}

/** Win-chance drop, in percentage points (0-100 scale). Lichess uses 0.1/0.2/0.3 on a -1..1 scale. */
export const DEFAULT_THRESHOLDS: Thresholds = { inaccuracy: 5, mistake: 10, blunder: 15 };

const CP_CEILING = 1000;

/** Win chance for White, 0-100, from the Lichess logistic model. */
export function winChance(s: Score): number {
  if (s.mate !== undefined && s.mate !== null) {
    if (s.mate === 0) return 50; // should not happen for a scored position
    return s.mate > 0 ? 100 : 0;
  }
  const cp = Math.max(-CP_CEILING, Math.min(CP_CEILING, s.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** Win chance for the given side. */
export function winChanceFor(s: Score, white: boolean): number {
  const w = winChance(s);
  return white ? w : 100 - w;
}

export interface MoveJudgement {
  label: Label;
  /** Win-chance points lost by the mover. */
  loss: number;
  before: number;
  after: number;
}

/**
 * Judge one move.
 * @param before best-line score of the position before the move (White POV)
 * @param after score of the position after the move (White POV)
 * @param whiteMoved who played the move
 * @param playedBest whether the move was the engine's top choice
 */
export function classify(
  before: Score,
  after: Score,
  whiteMoved: boolean,
  playedBest = false,
  t: Thresholds = DEFAULT_THRESHOLDS
): MoveJudgement {
  const b = winChanceFor(before, whiteMoved);
  const a = winChanceFor(after, whiteMoved);
  const loss = Math.max(0, b - a);
  let label: Label;
  if (playedBest) label = 'best';
  else if (loss >= t.blunder) label = 'blunder';
  else if (loss >= t.mistake) label = 'mistake';
  else if (loss >= t.inaccuracy) label = 'inaccuracy';
  else label = 'good';
  // A mate the mover still delivers is never a blunder, even if slower.
  if (label !== 'best' && before.mate !== undefined && after.mate !== undefined) {
    const mateFor = (m: number) => (whiteMoved ? m > 0 : m < 0);
    if (mateFor(before.mate) && mateFor(after.mate)) label = 'good';
  }
  return { label, loss, before: b, after: a };
}

/**
 * Whether a move is acceptable as an answer in a drill: it keeps the result.
 * Any move within `tolerance` win-chance points of the best one counts, so a
 * drill never rejects an equally good move just because the engine picked another.
 */
export function acceptable(best: Score, candidate: Score, white: boolean, tolerance = 4): boolean {
  const b = winChanceFor(best, white);
  const c = winChanceFor(candidate, white);
  if (b - c <= tolerance) return true;
  // Still completely winning (e.g. +9 instead of +12): accept.
  if (b >= 90 && c >= 90) return true;
  return false;
}

/** Engine unsure: the label changed between a shallow and a deeper search. */
export function unsure(shallow: MoveJudgement, deep: MoveJudgement): boolean {
  const severe = (l: Label) => l === 'mistake' || l === 'blunder';
  return severe(shallow.label) !== severe(deep.label) || Math.abs(shallow.loss - deep.loss) > 15;
}

/** Accuracy per move, Lichess-style formula, 0-100. */
export function moveAccuracy(loss: number): number {
  const a = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.max(0, Math.min(100, a));
}

export function formatScore(s: Score | undefined): string {
  if (!s) return '';
  if (s.mate !== undefined) return (s.mate > 0 ? '#' : '#-') + Math.abs(s.mate);
  const p = (s.cp ?? 0) / 100;
  return (p > 0 ? '+' : '') + p.toFixed(1);
}
