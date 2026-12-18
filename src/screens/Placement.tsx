import { useRef, useState } from 'preact/hooks';
import { Solver, type SolveResult } from '../ui/Solver';
import { BlunderItem, type BlunderResult } from '../ui/BlunderItem';
import { getRatings, saveRatings, updateRating, pickPuzzle, packIndex, fetchOnlinePuzzle, ENDGAME_THEMES, type Puzzle, type SkillRating } from '../lib/puzzles';
import { blunderPuzzle } from './BlunderCheck';
import { db } from '../lib/db';

// 20 items, interleaved: 10 tactics, 5 endgames, 5 blunder checks.
// Each skill starts at 1200 and moves fast (large K early), so the test adapts.
const PLAN: ('tactics' | 'endgame' | 'blunder')[] = [
  'tactics', 'blunder', 'tactics', 'endgame', 'tactics', 'blunder', 'tactics', 'endgame', 'tactics', 'blunder',
  'tactics', 'endgame', 'tactics', 'blunder', 'tactics', 'endgame', 'tactics', 'blunder', 'tactics', 'endgame'
];
const LIMIT = 90;

type Skill = 'tactics' | 'endgame' | 'blunder';

export function Placement() {
  const [started, setStarted] = useState(false);
  const [i, setI] = useState(0);
  const [item, setItem] = useState<Puzzle | null | undefined>(undefined);
  const [answered, setAnswered] = useState(false);
  const [skills, setSkills] = useState<Record<Skill, SkillRating>>({
    tactics: { r: 1200, n: 0 },
    endgame: { r: 1200, n: 0 },
    blunder: { r: 1200, n: 0 }
  });
  const [right, setRight] = useState<Record<Skill, number>>({ tactics: 0, endgame: 0, blunder: 0 });
  const [finished, setFinished] = useState(false);
  const seen = useRef(new Set<string>());

  const load = async (k: number, sk = skills) => {
    setAnswered(false);
    setItem(undefined);
    const kind = PLAN[k];
    const rating = sk[kind].r;
    let p: Puzzle | null = null;
    if (kind === 'blunder') p = await blunderPuzzle(rating, seen.current, false);
    else if (await packIndex()) {
      p = kind === 'endgame'
        ? await pickPuzzle({ rating, theme: ENDGAME_THEMES[Math.floor(Math.random() * 5)], avoid: seen.current }) ?? (await pickPuzzle({ rating, theme: 'endgame', avoid: seen.current }))
        : await pickPuzzle({ rating, exclude: ENDGAME_THEMES, avoid: seen.current });
    } else p = await fetchOnlinePuzzle(kind === 'endgame' ? 'endgame' : undefined).catch(() => null);
    if (p) seen.current.add(p.id);
    setItem(p);
  };

  const answer = async (correct: boolean, ms: number) => {
    if (!item) return;
    setAnswered(true);
    const kind = PLAN[i];
    const next = { ...skills, [kind]: updateRating(skills[kind], item.rating, correct) };
    setSkills(next);
    if (correct) setRight({ ...right, [kind]: right[kind] + 1 });
    await (await db()).add('attempts', { puzzleId: item.id, themes: item.themes, rating: item.rating, solved: correct, ms, mode: 'placement', at: Date.now() });
  };

  const advance = async () => {
    if (i + 1 >= PLAN.length) {
      const r = await getRatings();
      await saveRatings({ ...r, tactics: { r: skills.tactics.r, n: 5 }, endgame: { r: skills.endgame.r, n: 5 }, blunder: { r: skills.blunder.r, n: 5 }, placed: true });
      setFinished(true);
      return;
    }
    setI(i + 1);
    load(i + 1);
  };

  if (!started) {
    return (
      <div class="stack">
        <h1>Placement test</h1>
        <div class="card">
          <p>20 positions, about 20 minutes: 10 tactics, 5 endgames and 5 blunder checks, mixed together. Each one adapts to how you did on the last.</p>
          <p class="muted small">You get {LIMIT} seconds per puzzle. Don't guess wildly: a wrong answer here only sets a lower starting level.</p>
        </div>
        <button class="btn primary" onClick={() => { setStarted(true); load(0); }}>Start</button>
      </div>
    );
  }

  if (finished) {
    const rows: [Skill, string, number][] = [['tactics', 'Tactics', 10], ['endgame', 'Endgames', 5], ['blunder', 'Blunder check', 5]];
    const weakest = rows.reduce((a, b) => (right[b[0]] / b[2] < right[a[0]] / a[2] ? b : a));
    return (
      <div class="stack">
        <h1>Your starting level</h1>
        <section class="stats">
          {rows.map(([k, name, total]) => (
            <div class="stat"><b>{skills[k].r}</b><small>{name} · {right[k]}/{total}</small></div>
          ))}
        </section>
        <div class="card">
          <p>Your weakest area on this test: <b>{weakest[1]}</b>. Puzzles now start from these levels and adjust as you train.</p>
          <p class="muted small">A 20-item test is a rough first estimate. It firms up after a few sessions.</p>
        </div>
        <a class="btn primary" href={weakest[0] === 'blunder' ? '#/blunder' : '#/tactics'}>Train {weakest[1].toLowerCase()}</a>
        <a class="btn" href="#/import">Import your games</a>
      </div>
    );
  }

  const kind = PLAN[i];
  return (
    <div class="stack">
      <div class="row between">
        <h2>Placement {i + 1}/{PLAN.length}</h2>
        <span class="muted small">{kind === 'blunder' ? 'Blunder check' : kind === 'endgame' ? 'Endgame' : 'Tactic'}</span>
      </div>
      <progress max={PLAN.length} value={i} />
      {item === undefined && <div class="loading">Loading…</div>}
      {item === null && (
        <div class="card warn">
          Couldn't load a position. <button class="btn ghost small" onClick={advance}>Skip</button>
        </div>
      )}
      {item && kind === 'blunder' && <BlunderItem key={item.id} puzzle={item} kind="safe" onDone={(r: BlunderResult) => answer(r.correct, r.ms)} />}
      {item && kind !== 'blunder' && (
        <Solver key={item.id} fen={item.fen} setupMove={item.moves[0]} line={item.moves.slice(1)} limit={LIMIT} onDone={(r: SolveResult) => answer(r.correct && !r.hinted, r.ms)} />
      )}
      {answered && <button class="btn primary" onClick={advance}>{i + 1 >= PLAN.length ? 'See results' : 'Next'}</button>}
    </div>
  );
}
