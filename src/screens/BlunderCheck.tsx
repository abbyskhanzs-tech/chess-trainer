import { useEffect, useRef, useState } from 'preact/hooks';
import { BlunderItem, type BlunderKind, type BlunderResult } from '../ui/BlunderItem';
import { getRatings, saveRatings, updateRating, pickPuzzle, targetPuzzleRating, packIndex, fetchOnlinePuzzle, type Puzzle } from '../lib/puzzles';
import { db } from '../lib/db';
import { addMissedPuzzle } from '../lib/cards';
import { getSettings } from '../lib/settings';

const SESSION = 10;

export async function blunderPuzzle(rating: number, avoid: Set<string>, needLong: boolean): Promise<Puzzle | null> {
  if (await packIndex()) {
    for (let i = 0; i < 6; i++) {
      const p = await pickPuzzle({ rating, avoid, exclude: ['mateIn1'] });
      if (!p) return null;
      if (!needLong || p.moves.length >= 4) return p;
      avoid.add(p.id);
    }
    return null;
  }
  return fetchOnlinePuzzle().catch(() => null);
}

export async function recordBlunder(p: Puzzle, r: BlunderResult) {
  const ratings = await getRatings();
  ratings.blunder = updateRating(ratings.blunder, p.rating, r.correct);
  await saveRatings(ratings);
  await (await db()).add('attempts', { puzzleId: p.id, themes: p.themes, rating: p.rating, solved: r.correct, ms: r.ms, mode: 'blundercheck', at: Date.now() });
  if (!r.correct) await addMissedPuzzle(p);
  return ratings.blunder.r;
}

export function BlunderCheck() {
  const [item, setItem] = useState<{ p: Puzzle; kind: BlunderKind } | null | undefined>(undefined);
  const [res, setRes] = useState<BlunderResult | null>(null);
  const [score, setScore] = useState({ n: 0, ok: 0 });
  const [rating, setRating] = useState<number | null>(null);
  const seen = useRef(new Set<string>());

  const load = async () => {
    setRes(null);
    setItem(undefined);
    const [r, s] = await Promise.all([getRatings(), getSettings()]);
    const kind: BlunderKind = Math.random() < 0.5 ? 'safe' : 'threat';
    const p = await blunderPuzzle(targetPuzzleRating(r.blunder.r, s.targetSuccess), seen.current, kind === 'threat');
    if (p) seen.current.add(p.id);
    setItem(p ? { p, kind } : null);
  };

  useEffect(() => {
    load();
  }, []);

  const done = async (r: BlunderResult) => {
    setRes(r);
    if (!item) return;
    setRating(await recordBlunder(item.p, r));
    setScore((s) => ({ n: s.n + 1, ok: s.ok + (r.correct ? 1 : 0) }));
  };

  if (score.n >= SESSION && !res) {
    return (
      <div class="stack">
        <h1>Blunder check</h1>
        <div class="card">
          <p>
            Session done: <b>{score.ok}/{score.n}</b> right. Blunder-check rating {rating}.
          </p>
          <p class="muted small">The habit to carry into games: after their move, ask what it threatens. Before yours, ask what it leaves hanging.</p>
        </div>
        <button class="btn primary" onClick={() => { setScore({ n: 0, ok: 0 }); load(); }}>Another 10</button>
      </div>
    );
  }

  return (
    <div class="stack">
      <div class="row between">
        <h2>Blunder check</h2>
        <span class="muted small">{score.n + (res ? 0 : 1)}/{SESSION} · {score.ok} right{rating ? ` · ${rating}` : ''}</span>
      </div>
      {item === undefined && <div class="loading">Finding a position…</div>}
      {item === null && <div class="card warn">No positions available. Install the puzzle pack or go online.</div>}
      {item && <BlunderItem key={item.p.id} puzzle={item.p} kind={item.kind} onDone={done} />}
      {res && <button class="btn primary" onClick={load}>{score.n >= SESSION ? 'See results' : 'Next'}</button>}
    </div>
  );
}
