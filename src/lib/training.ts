// Shared bookkeeping for puzzle attempts: ratings, history, and missed puzzles to the deck.
import { db, type PuzzleAttempt } from './db';
import { getRatings, saveRatings, updateRating, ENDGAME_THEMES, THEME_GROUPS, type Puzzle, type Ratings, pickPuzzle, fetchOnlinePuzzle, packIndex, targetPuzzleRating } from './puzzles';
import { addMissedPuzzle } from './cards';

const TRAINED = new Set(THEME_GROUPS.flatMap((g) => g.themes));

export async function recordPuzzle(p: Puzzle, solved: boolean, ms: number, mode: PuzzleAttempt['mode']): Promise<{ before: Ratings; after: Ratings }> {
  const before = await getRatings();
  const after: Ratings = { ...before, themes: { ...before.themes } };
  const isEnd = p.themes.some((t) => ENDGAME_THEMES.includes(t));
  if (isEnd) after.endgame = updateRating(before.endgame, p.rating, solved);
  else after.tactics = updateRating(before.tactics, p.rating, solved);
  for (const t of p.themes) {
    if (!TRAINED.has(t)) continue;
    const base = after.themes[t] ?? { r: isEnd ? before.endgame.r : before.tactics.r, n: 0 };
    after.themes[t] = updateRating(base, p.rating, solved);
  }
  await saveRatings(after);
  await (await db()).add('attempts', { puzzleId: p.id, themes: p.themes, rating: p.rating, solved, ms, mode, at: Date.now() });
  if (!solved) await addMissedPuzzle(p);
  return { before, after };
}

/** Next puzzle for a theme at the difficulty that keeps you near the target success rate. */
export async function nextPuzzle(theme: string | undefined, target: number, avoid: Set<string>): Promise<Puzzle | null> {
  const r = await getRatings();
  const isEnd = theme ? ENDGAME_THEMES.includes(theme) : false;
  const base = theme && r.themes[theme] ? r.themes[theme].r : isEnd ? r.endgame.r : r.tactics.r;
  const rating = targetPuzzleRating(base, target);
  if (await packIndex()) return pickPuzzle({ rating, theme, avoid });
  try {
    return await fetchOnlinePuzzle(theme);
  } catch {
    return null;
  }
}
