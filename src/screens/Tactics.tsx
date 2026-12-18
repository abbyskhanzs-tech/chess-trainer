import { useEffect, useRef, useState } from 'preact/hooks';
import { Solver, type SolveResult } from '../ui/Solver';
import { THEME_GROUPS, ENDGAME_THEMES, themeName, getRatings, type Puzzle, type Ratings } from '../lib/puzzles';
import { nextPuzzle, recordPuzzle } from '../lib/training';
import { getSettings, type Settings } from '../lib/settings';

type Mode = 'fast' | 'slow';

export function Tactics() {
  const [theme, setTheme] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('fast');
  const [ratings, setRatings] = useState<Ratings | null>(null);

  useEffect(() => {
    getRatings().then(setRatings);
  }, [theme]);

  if (theme !== null) return <Session theme={theme} mode={mode} onExit={() => setTheme(null)} />;

  return (
    <div class="stack">
      <h1>Tactics</h1>
      <div class="seg">
        <button class={mode === 'fast' ? 'on' : ''} onClick={() => setMode('fast')}>Fast · recognition</button>
        <button class={mode === 'slow' ? 'on' : ''} onClick={() => setMode('slow')}>Slow · calculation</button>
      </div>
      <p class="muted small">
        {mode === 'fast'
          ? 'A timer per puzzle. Trust your first idea: this trains seeing patterns at a glance.'
          : 'No timer. Work out the whole line, including the best defence, before you touch a piece.'}
      </p>
      <button class="card theme-btn mix" onClick={() => setTheme('')}>
        <strong>Mixed themes</strong>
        <small>Interleaved: you must recognise which idea it is. Best for most sessions.</small>
      </button>
      {THEME_GROUPS.map((g) => (
        <section>
          <h3>{g.name}</h3>
          <div class="theme-grid">
            {g.themes.map((t) => (
              <button class="theme-btn" onClick={() => setTheme(t)}>
                {themeName(t)}
                {ratings?.themes[t] && <small>{ratings.themes[t].r} · {ratings.themes[t].n}</small>}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Session({ theme, mode, onExit }: { theme: string; mode: Mode; onExit: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [puzzle, setPuzzle] = useState<Puzzle | null | undefined>(undefined);
  const [result, setResult] = useState<SolveResult | null>(null);
  const [stats, setStats] = useState({ n: 0, ok: 0, delta: 0 });
  const [rating, setRating] = useState<number | null>(null);
  const seen = useRef(new Set<string>());

  const load = async (s: Settings) => {
    setResult(null);
    setPuzzle(undefined);
    const p = await nextPuzzle(theme || undefined, s.targetSuccess, seen.current);
    if (p) seen.current.add(p.id);
    setPuzzle(p);
  };

  useEffect(() => {
    getSettings().then((s) => {
      setSettings(s);
      load(s);
    });
  }, []);

  const done = async (r: SolveResult) => {
    setResult(r);
    if (!puzzle) return;
    const { before, after } = await recordPuzzle(puzzle, r.correct, r.ms, mode);
    const isEnd = puzzle.themes.some((t) => ENDGAME_THEMES.includes(t));
    const pick = (x: Ratings) => (theme && x.themes[theme] ? x.themes[theme].r : isEnd ? x.endgame.r : x.tactics.r);
    const a = pick(after);
    const b = theme && !before.themes[theme] ? a : pick(before);
    setRating(a);
    setStats((s) => ({ n: s.n + 1, ok: s.ok + (r.correct ? 1 : 0), delta: s.delta + (a - b) }));
    if (r.correct && mode === 'fast' && settings) setTimeout(() => load(settings), 900);
  };

  return (
    <div class="stack">
      <div class="row between">
        <button class="btn ghost" onClick={onExit}>← Themes</button>
        <span class="muted small">
          {theme ? themeName(theme) : 'Mixed'} · {stats.ok}/{stats.n} · {stats.delta >= 0 ? '+' : ''}{Math.round(stats.delta)}
          {rating ? ` · ${rating}` : ''}
        </span>
      </div>
      {puzzle === undefined && <div class="loading">Finding a puzzle…</div>}
      {puzzle === null && (
        <div class="card warn">
          No puzzle found for this theme. If you are offline and no puzzle pack is installed, puzzles cannot load.
        </div>
      )}
      {puzzle && settings && (
        <Solver
          key={puzzle.id}
          fen={puzzle.fen}
          setupMove={puzzle.moves[0]}
          line={puzzle.moves.slice(1)}
          limit={mode === 'fast' ? settings.fastSeconds : undefined}
          engineCheck={mode === 'slow'}
          onDone={done}
          footer={
            result && (
              <>
                <button class="btn primary" onClick={() => load(settings)}>Next</button>
                <a class="btn ghost small" href={`https://lichess.org/training/${puzzle.id}`} target="_blank" rel="noopener">Puzzle {puzzle.rating} ↗</a>
              </>
            )
          }
        />
      )}
      {result && !result.correct && <p class="muted small">Added to your deck. It will come back, sometimes as a new position with the same idea.</p>}
    </div>
  );
}
