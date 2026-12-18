import { useEffect, useRef, useState } from 'preact/hooks';
import { Board } from './Board';
import { getEngine } from '../lib/engine';
import { playUci, uciToSan, turn, opposite, nullMove, inCheck, sameMove, lineToSan, material } from '../lib/chess';
import { acceptable } from '../lib/judge';
import { puzzleStart, type Puzzle } from '../lib/puzzles';

export type BlunderKind = 'safe' | 'threat';

export interface BlunderResult {
  correct: boolean;
  ms: number;
}

/**
 * Blunder-check drill built from a puzzle.
 * - "safe": you are the side about to blunder. A candidate move is shown; decide whether it is safe.
 *   Half the time the candidate is the puzzle's blunder, half the time the engine's best move.
 * - "threat": the opponent just played an attacking move. Show what they threaten by playing it for them.
 */
export function BlunderItem({ puzzle, kind, onDone }: { puzzle: Puzzle; kind: BlunderKind; onDone: (r: BlunderResult) => void }) {
  return kind === 'threat' ? <Threat puzzle={puzzle} onDone={onDone} /> : <Safe puzzle={puzzle} onDone={onDone} />;
}

function Safe({ puzzle, onDone }: { puzzle: Puzzle; onDone: (r: BlunderResult) => void }) {
  const me = turn(puzzle.fen);
  const [candidate, setCandidate] = useState<{ uci: string; bad: boolean } | null>(null);
  const [answer, setAnswer] = useState<null | { said: boolean; correct: boolean }>(null);
  const t0 = useRef(Date.now());

  useEffect(() => {
    (async () => {
      if (Math.random() < 0.5) {
        setCandidate({ uci: puzzle.moves[0], bad: true });
      } else {
        try {
          const a = await getEngine().analyze(puzzle.fen, { depth: 12 });
          const best = a.best;
          if (best && !sameMove(best, puzzle.moves[0])) setCandidate({ uci: best, bad: false });
          else setCandidate({ uci: puzzle.moves[0], bad: true });
        } catch {
          setCandidate({ uci: puzzle.moves[0], bad: true });
        }
      }
      t0.current = Date.now();
    })();
  }, [puzzle.id]);

  if (!candidate) return <div class="loading">Setting up…</div>;
  const say = (bad: boolean) => {
    const correct = bad === candidate.bad;
    setAnswer({ said: bad, correct });
    onDone({ correct, ms: Date.now() - t0.current });
  };
  const refutation = puzzle.moves.slice(1);
  const after = playUci(puzzle.fen, puzzle.moves[0])!;

  return (
    <div class="solver">
      <div class="status solving"><span>You ({me}) are thinking of playing <b>{uciToSan(puzzle.fen, candidate.uci)}</b>. Blunder check: is it safe?</span></div>
      <Board
        fen={answer && candidate.bad ? after : puzzle.fen}
        orientation={me}
        movable="none"
        lastMove={answer && candidate.bad ? candidate.uci : undefined}
        arrows={answer && candidate.bad ? [{ from: refutation[0].slice(0, 2), to: refutation[0].slice(2, 4), brush: 'red' }] : [{ from: candidate.uci.slice(0, 2), to: candidate.uci.slice(2, 4), brush: 'blue' }]}
      />
      {!answer ? (
        <div class="grades">
          <button class="btn" onClick={() => say(false)}>Safe, play it</button>
          <button class="btn danger" onClick={() => say(true)}>Not safe</button>
        </div>
      ) : (
        <div class={`solver-msg ${answer.correct ? 'ok' : 'bad'}`}>
          {answer.correct ? 'Right. ' : 'Not quite. '}
          {candidate.bad
            ? `It loses to ${lineToSan(after, refutation, 5)}.`
            : 'It was safe: this is the engine’s choice here.'}
          <p class="small muted">Before every move: what does my move leave undefended, and what can they check, capture or threaten next?</p>
        </div>
      )}
    </div>
  );
}

function Threat({ puzzle, onDone }: { puzzle: Puzzle; onDone: (r: BlunderResult) => void }) {
  // Position after the solver's first move: the defender (you) to move, facing a threat.
  const start = puzzleStart(puzzle);
  const afterAttack = playUci(start, puzzle.moves[1])!;
  const you = turn(afterAttack);
  const them = opposite(you);
  const passed = !inCheck(afterAttack) ? nullMove(afterAttack) : null;
  const [threat, setThreat] = useState<{ uci: string; gain: number } | null | 'none'>(null);
  const [answer, setAnswer] = useState<null | { uci: string; correct: boolean }>(null);
  const t0 = useRef(Date.now());

  useEffect(() => {
    if (!passed) {
      setThreat('none');
      return;
    }
    (async () => {
      try {
        const a = await getEngine().analyze(passed, { depth: 12, multipv: 1 });
        setThreat(a.lines.length ? { uci: a.best, gain: 0 } : 'none');
      } catch {
        setThreat('none');
      }
      t0.current = Date.now();
    })();
  }, [puzzle.id]);

  if (threat === null) return <div class="loading">Setting up…</div>;
  if (threat === 'none') {
    // In check: the threat is obvious; fall back to the safe/unsafe drill.
    return <Safe puzzle={puzzle} onDone={onDone} />;
  }

  const onMove = async (uci: string) => {
    if (answer || !passed) return;
    let correct = sameMove(uci, threat.uci);
    if (!correct) {
      try {
        const eng = getEngine();
        const [mine, best] = await Promise.all([eng.analyze(playUci(passed, uci)!, { depth: 12 }), eng.analyze(playUci(passed, threat.uci)!, { depth: 12 })]);
        // Accept another move if it wins about as much, and wins material or mates.
        const ok = mine.lines.length && best.lines.length && acceptable(best.lines[0].score, mine.lines[0].score, them === 'white', 6);
        const gains = Math.abs(material(playUci(passed, uci)!) - material(passed)) >= 1 || (mine.lines[0]?.score.mate ?? 0) !== 0;
        correct = !!ok && gains;
      } catch {
        /* keep wrong */
      }
    }
    setAnswer({ uci, correct });
    onDone({ correct, ms: Date.now() - t0.current });
  };

  return (
    <div class="solver">
      <div class="status solving">
        <span>Your opponent just played <b>{uciToSan(start, puzzle.moves[1])}</b>. If you ignore it, what would {them} do? Play their move.</span>
      </div>
      <Board
        fen={passed!}
        orientation={you}
        movable={answer ? 'none' : them}
        lastMove={puzzle.moves[1]}
        onMove={onMove}
        arrows={answer ? [{ from: threat.uci.slice(0, 2), to: threat.uci.slice(2, 4), brush: 'red' }] : []}
      />
      {answer && (
        <div class={`solver-msg ${answer.correct ? 'ok' : 'bad'}`}>
          {answer.correct ? 'Right, that is the threat.' : `The threat was ${uciToSan(passed!, threat.uci)}.`} In the game, the best defence was{' '}
          {lineToSan(afterAttack, puzzle.moves.slice(2, 3), 1) || 'to limit the damage'}.
        </div>
      )}
    </div>
  );
}
