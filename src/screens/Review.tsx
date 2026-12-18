import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { db, type Review, type StoredGame, type PlyAnalysis } from '../lib/db';
import { parseGames, timeSpent, type PlyRecord } from '../lib/pgn';
import { analyzeGame, acceptedMoves } from '../lib/analysis';
import { getSettings } from '../lib/settings';
import { JUDGE_VERSION, formatScore, moveAccuracy } from '../lib/judge';
import { lineToSan, playUci, uciToSan } from '../lib/chess';
import { mistakeCard } from '../lib/cards';
import { addCard } from '../lib/srs';
import { Board, type Arrow } from '../ui/Board';
import { EvalGraph } from '../ui/EvalGraph';
import { Solver } from '../ui/Solver';

const LABEL_TEXT: Record<string, string> = { blunder: '??', mistake: '?', inaccuracy: '?!', best: '', good: '' };

function emptyReview(gameId: string): Review {
  return { gameId, judgeVersion: JUDGE_VERSION, guesses: [], notes: {}, revealed: false, betterGuesses: {}, updatedAt: Date.now() };
}

export function ReviewScreen({ id }: { id: string }) {
  const [game, setGame] = useState<StoredGame | null>(null);
  const [plies, setPlies] = useState<PlyRecord[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [index, setIndex] = useState(0);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [engineError, setEngineError] = useState('');
  const [fixing, setFixing] = useState<number | null>(null);
  const [showBetter, setShowBetter] = useState(false);
  const cancel = useRef({ cancelled: false });

  useEffect(() => {
    (async () => {
      const d = await db();
      const g = await d.get('games', id);
      if (!g) return;
      setGame(g);
      const parsed = parseGames(g.pgn)[0];
      setPlies(parsed?.plies ?? []);
      setReview((await d.get('reviews', id)) ?? emptyReview(id));
    })();
    return () => {
      cancel.current.cancelled = true;
    };
  }, [id]);

  const save = async (r: Review) => {
    r.updatedAt = Date.now();
    setReview({ ...r });
    await (await db()).put('reviews', r);
  };

  // Start analysis in the background as soon as the game opens.
  useEffect(() => {
    if (!review || review.analysis || !plies.length || progress) return;
    (async () => {
      const s = await getSettings();
      setProgress([0, plies.length + 1]);
      try {
        const analysis = await analyzeGame(plies, {
          depth: s.depth,
          recheckExtra: s.recheckExtra,
          thresholds: s.thresholds,
          onProgress: (a, b) => setProgress([a, b]),
          signal: cancel.current
        });
        const fresh = (await (await db()).get('reviews', id)) ?? review;
        await save({ ...fresh, analysis, judgeVersion: JUDGE_VERSION });
      } catch (e) {
        if ((e as Error).message !== 'cancelled') setEngineError((e as Error).message);
      } finally {
        setProgress(null);
      }
    })();
  }, [review?.gameId, plies.length]);

  const fens = useMemo(() => {
    if (!plies.length) return [];
    const f = plies.map((p) => p.fen);
    const last = plies[plies.length - 1];
    f.push(playUci(last.fen, last.uci)!);
    return f;
  }, [plies]);
  const spent = useMemo(() => (game && plies.length ? timeSpent({ headers: { TimeControl: game.timeControl }, startFen: fens[0], plies, finalFen: '' }) : []), [plies]);

  if (!game || !review) return <div class="loading">Loading…</div>;
  if (!plies.length) return <div class="card error">This game has no moves to review.</div>;

  const myColor = game.color;
  const isMine = (ply: number) => (plies[ply].fen.split(' ')[1] === 'w') === (myColor === 'white');
  const a = review.analysis;
  const sel = index - 1; // the move just played
  const myMistakes = a ? a.map((x, i) => (isMine(i) && (x.label === 'mistake' || x.label === 'blunder') ? i : -1)).filter((i) => i >= 0) : [];

  const toggleGuess = () => {
    if (sel < 0 || !isMine(sel)) return;
    const has = review.guesses.includes(sel);
    save({ ...review, guesses: has ? review.guesses.filter((g) => g !== sel) : [...review.guesses, sel].sort((x, y) => x - y) });
  };

  const reveal = async () => {
    if (!a) return;
    const r = { ...review, revealed: true };
    await save(r);
    // Every mistake of yours becomes a drill card.
    for (const i of myMistakes) await addCard(mistakeCard(game, plies, i, a[i], review.notes[i]));
    if (myMistakes.length) setFixing(0);
  };

  // ---- Fix mode: guess the better move for each mistake before seeing it.
  if (review.revealed && a && fixing !== null && fixing < myMistakes.length) {
    const i = myMistakes[fixing];
    const x = a[i];
    const prior = review.betterGuesses[i];
    return (
      <div class="stack">
        <div class="row between">
          <h2>Mistake {fixing + 1} of {myMistakes.length}</h2>
          <button class="btn ghost" onClick={() => setFixing(null)}>Skip to game</button>
        </div>
        <p class="muted">
          Move {plies[i].fen.split(' ')[5]}: you played <b>{plies[i].san}</b> ({x.label}, −{Math.round(x.loss)}% win chance)
          {x.unsure ? ', engine unsure' : ''}. What was better?
        </p>
        {review.notes[i] && <p class="note">Your note: {review.notes[i]}</p>}
        {prior ? (
          <FixResult x={x} fen={plies[i].fen} prior={prior} onNext={() => setFixing(fixing + 1)} />
        ) : (
          <Solver
            key={i}
            fen={plies[i].fen}
            line={[x.best]}
            acceptedFirst={acceptedMoves(x, plies[i].fen.split(' ')[1] === 'w')}
            engineCheck
            prompt="Find a better move."
            onDone={(res) => save({ ...review, betterGuesses: { ...review.betterGuesses, [i]: { uci: res.alternative ?? res.wrong ?? x.best, ok: res.correct } } })}
          />
        )}
      </div>
    );
  }

  const boardFen = showBetter && sel >= 0 ? plies[sel].fen : fens[index];
  const arrows: Arrow[] = [];
  if (review.revealed && a && sel >= 0 && showBetter) {
    arrows.push({ from: plies[sel].uci.slice(0, 2), to: plies[sel].uci.slice(2, 4), brush: 'red' });
    arrows.push({ from: a[sel].best.slice(0, 2), to: a[sel].best.slice(2, 4), brush: 'green' });
  }

  const caught = review.guesses.filter((g) => myMistakes.includes(g)).length;
  const myLoss = a ? a.filter((_, i) => isMine(i)) : [];
  const accuracy = myLoss.length ? Math.round(myLoss.reduce((s, x) => s + moveAccuracy(x.loss), 0) / myLoss.length) : 0;

  return (
    <div class="stack review">
      <div class="row between">
        <h2>vs {myColor === 'white' ? game.black : game.white}</h2>
        <span class="muted small">{game.result} · {game.timeControl}</span>
      </div>
      {review.revealed && a && <EvalGraph analysis={a} index={index} onPick={(i) => { setIndex(i); setShowBetter(false); }} mine={isMine} />}
      <Board fen={boardFen} orientation={myColor} movable="none" lastMove={showBetter ? undefined : plies[sel]?.uci} arrows={arrows} />
      <div class="nav-row">
        <button class="btn" onClick={() => { setIndex(0); setShowBetter(false); }} aria-label="Start">⏮</button>
        <button class="btn" onClick={() => { setIndex(Math.max(0, index - 1)); setShowBetter(false); }} aria-label="Back">◀</button>
        <button class="btn" onClick={() => { setIndex(Math.min(plies.length, index + 1)); setShowBetter(false); }} aria-label="Forward">▶</button>
        <button class="btn" onClick={() => { setIndex(plies.length); setShowBetter(false); }} aria-label="End">⏭</button>
      </div>

      {sel >= 0 && (
        <div class="card move-detail">
          <div class="row between">
            <strong>
              {plies[sel].fen.split(' ')[5]}{plies[sel].fen.split(' ')[1] === 'w' ? '.' : '...'} {plies[sel].san}
              {review.revealed && a ? ` ${LABEL_TEXT[a[sel].label]}` : ''}
            </strong>
            {spent[sel] !== undefined && <span class="muted small">{Math.round(spent[sel]!)}s spent</span>}
          </div>
          {!review.revealed && isMine(sel) && (
            <>
              <button class={`btn ${review.guesses.includes(sel) ? 'primary' : ''}`} onClick={toggleGuess}>
                {review.guesses.includes(sel) ? '✓ Marked as a mistake' : 'I think this move was a mistake'}
              </button>
              {review.guesses.includes(sel) && (
                <textarea
                  rows={2}
                  placeholder="Why? What did you miss? (one line)"
                  value={review.notes[sel] ?? ''}
                  onChange={(e) => save({ ...review, notes: { ...review.notes, [sel]: (e.target as HTMLTextAreaElement).value } })}
                />
              )}
            </>
          )}
          {review.revealed && a && (
            <>
              <p class="small">
                Eval {formatScore(a[sel].before)} → {formatScore(a[sel].after)} · {a[sel].label}
                {a[sel].loss >= 1 ? `, −${Math.round(a[sel].loss)}% win chance` : ''} · depth {a[sel].depth}
                {a[sel].unsure && <span class="tag warn"> engine unsure</span>}
              </p>
              {a[sel].label !== 'best' && a[sel].label !== 'good' && (
                <>
                  <p class="small">Best: <b>{lineToSan(plies[sel].fen, a[sel].lines[0]?.pv ?? [a[sel].best], 8)}</b></p>
                  <button class="btn ghost" onClick={() => setShowBetter(!showBetter)}>{showBetter ? 'Back to game' : 'Show on board'}</button>
                </>
              )}
              {review.notes[sel] && <p class="note">Your note: {review.notes[sel]}</p>}
            </>
          )}
        </div>
      )}

      {!review.revealed && (
        <div class="card">
          <p>
            <b>Guess first.</b> Step through the game and mark the moves of yours you think went wrong, with a short note on why.
            Then reveal the engine. You have marked {review.guesses.length}.
          </p>
          {progress && <progress max={progress[1]} value={progress[0]} />}
          {progress && <p class="muted small">Engine analysing in the background: {progress[0]}/{progress[1]} positions.</p>}
          {engineError && <p class="error small">Engine problem: {engineError}</p>}
          <button class="btn primary" disabled={!a} onClick={reveal}>{a ? 'Reveal engine review' : 'Waiting for the engine…'}</button>
        </div>
      )}

      {review.revealed && a && (
        <div class="card">
          <p>
            Accuracy {accuracy}%. The engine found <b>{myMistakes.length}</b> mistake{myMistakes.length === 1 ? '' : 's'} of yours; you spotted{' '}
            <b>{caught}</b> of them{review.guesses.length - caught > 0 ? `, plus ${review.guesses.length - caught} the engine thought were fine` : ''}.
            {myMistakes.length ? ' They are in your deck now.' : ''}
          </p>
          {myMistakes.length > 0 && <button class="btn" onClick={() => setFixing(0)}>Practise the mistakes</button>}
        </div>
      )}

      <MoveList plies={plies} analysis={review.revealed ? a : undefined} guesses={review.guesses} index={index} onPick={(i) => { setIndex(i); setShowBetter(false); }} />
    </div>
  );
}

function FixResult({ x, fen, prior, onNext }: { x: PlyAnalysis; fen: string; prior: { uci: string; ok: boolean }; onNext: () => void }) {
  return (
    <div class="stack">
      <Board fen={fen} movable="none" orientation={fen.split(' ')[1] === 'w' ? 'white' : 'black'} arrows={[{ from: x.best.slice(0, 2), to: x.best.slice(2, 4), brush: 'green' }, ...(!prior.ok ? [{ from: prior.uci.slice(0, 2), to: prior.uci.slice(2, 4), brush: 'red' as const }] : [])]} />
      <p>{prior.ok ? `Yes: ${uciToSan(fen, prior.uci)} works.` : `Not quite.`} Engine line: <b>{lineToSan(fen, x.lines[0]?.pv ?? [x.best], 8)}</b></p>
      {x.lines.length > 1 && <p class="small muted">Other moves: {x.lines.slice(1).map((l) => `${uciToSan(fen, l.uci)} (${formatScore(l.score)})`).join(', ')}</p>}
      <button class="btn primary" onClick={onNext}>Next</button>
    </div>
  );
}

function MoveList({ plies, analysis, guesses, index, onPick }: { plies: PlyRecord[]; analysis?: PlyAnalysis[]; guesses: number[]; index: number; onPick: (i: number) => void }) {
  return (
    <div class="movelist">
      {plies.map((p, i) => {
        const white = p.fen.split(' ')[1] === 'w';
        const lab = analysis?.[i]?.label;
        return (
          <>
            {(white || i === 0) && <span class="mn">{p.fen.split(' ')[5]}{white ? '.' : '...'}</span>}
            <button class={`mv ${index === i + 1 ? 'cur' : ''} ${lab ?? ''} ${guesses.includes(i) ? 'guessed' : ''}`} onClick={() => onPick(i + 1)}>
              {p.san}
              {lab ? LABEL_TEXT[lab] : ''}
            </button>
          </>
        );
      })}
    </div>
  );
}
