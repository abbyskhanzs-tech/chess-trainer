import { useEffect, useRef, useState } from 'preact/hooks';
import { Board, type Arrow } from './Board';
import { playUci, sameMove, isCheckmateAfter, turn, uciToSan, type Color } from '../lib/chess';
import { getEngine } from '../lib/engine';
import { acceptable, type Score } from '../lib/judge';

export interface SolveResult {
  correct: boolean;
  ms: number;
  hinted: boolean;
  /** A different move than the stored answer that the engine or mate check accepted. */
  alternative?: string;
  /** First wrong move, if any. */
  wrong?: string;
}

export interface SolverProps {
  /** Position before the setup move (or the drill position if there is none). */
  fen: string;
  /** Opponent move that creates the drill position, animated first. */
  setupMove?: string;
  /** Solution from the drill position: solver, opponent, solver, ... (UCI). */
  line: string[];
  /** Other first moves that count as correct. */
  acceptedFirst?: string[];
  /** Ask the engine about moves that are not in the stored answer. */
  engineCheck?: boolean;
  /** Time limit in seconds (fast mode). */
  limit?: number;
  prompt?: string;
  /** Highlight the move that led to the drill position (when there is no setup move). */
  lastMove?: string;
  onDone: (r: SolveResult) => void;
  /** Extra buttons under the board. */
  footer?: preact.ComponentChildren;
}

type Phase = 'setup' | 'solving' | 'checking' | 'solved' | 'failed';

export function Solver(p: SolverProps) {
  const start = p.setupMove ? playUci(p.fen, p.setupMove)! : p.fen;
  const me: Color = turn(start);
  const [fen, setFen] = useState(p.setupMove ? p.fen : start);
  const [last, setLast] = useState<string | undefined>(p.setupMove ? undefined : p.lastMove);
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<Phase>(p.setupMove ? 'setup' : 'solving');
  const [arrows, setArrows] = useState<Arrow[]>([]);
  const [msg, setMsg] = useState('');
  const [hinted, setHinted] = useState(false);
  const [left, setLeft] = useState(p.limit ?? 0);
  const t0 = useRef(Date.now());
  const done = useRef(false);
  const wrongRef = useRef<string | undefined>(undefined);

  // Animate the opponent's setup move.
  useEffect(() => {
    if (!p.setupMove) return;
    const id = setTimeout(() => {
      setFen(start);
      setLast(p.setupMove);
      setPhase('solving');
      t0.current = Date.now();
    }, 600);
    return () => clearTimeout(id);
  }, []);

  // Fast-mode countdown.
  useEffect(() => {
    if (!p.limit || phase !== 'solving') return;
    const id = setInterval(() => {
      const remaining = p.limit! - Math.floor((Date.now() - t0.current) / 1000);
      setLeft(remaining);
      if (remaining <= 0) fail(undefined, 'Time is up.');
    }, 250);
    return () => clearInterval(id);
  }, [phase]);

  const finish = (r: Omit<SolveResult, 'ms' | 'hinted'>) => {
    if (done.current) return;
    done.current = true;
    p.onDone({ ...r, ms: Date.now() - t0.current, hinted });
  };

  const fail = (wrong: string | undefined, why: string) => {
    wrongRef.current = wrongRef.current ?? wrong;
    setPhase('failed');
    setMsg(why);
    const ans = p.line[step];
    setArrows([
      ...(wrong ? [{ from: wrong.slice(0, 2), to: wrong.slice(2, 4), brush: 'red' as const }] : []),
      ...(ans ? [{ from: ans.slice(0, 2), to: ans.slice(2, 4), brush: 'green' as const }] : [])
    ]);
    finish({ correct: false, wrong: wrongRef.current });
  };

  const succeed = (alternative?: string) => {
    setPhase('solved');
    setArrows([]);
    setMsg(alternative ? `Also works: ${uciToSan(fen, alternative)}. Solved.` : 'Solved.');
    finish({ correct: true, alternative });
  };

  const onMove = async (uci: string) => {
    if (phase !== 'solving') return;
    const expected = p.line[step];
    const next = playUci(fen, uci);
    if (!next) return;
    if (expected && sameMove(uci, expected)) {
      setFen(next);
      setLast(uci);
      setArrows([]);
      const reply = p.line[step + 1];
      if (step + 1 >= p.line.length) return succeed();
      setMsg('Good. Keep going.');
      setTimeout(() => {
        setFen(playUci(next, reply)!);
        setLast(reply);
        setStep(step + 2);
        if (step + 2 >= p.line.length) succeed();
      }, 350);
      return;
    }
    if (isCheckmateAfter(fen, uci)) {
      setFen(next);
      setLast(uci);
      return succeed(uci);
    }
    if (step === 0 && p.acceptedFirst?.some((m) => sameMove(m, uci))) {
      setFen(next);
      setLast(uci);
      return succeed(uci);
    }
    if (p.engineCheck && expected) {
      setFen(next);
      setLast(uci);
      setPhase('checking');
      setMsg('Checking your move with the engine…');
      try {
        const eng = getEngine();
        const [mine, theirs] = await Promise.all([
          eng.analyze(next, { depth: 14 }),
          eng.analyze(playUci(fen, expected)!, { depth: 14 })
        ]);
        const s = (a: typeof mine): Score => (a.lines[0]?.score ?? { cp: 0 });
        if (mine.lines.length && theirs.lines.length && acceptable(s(theirs), s(mine), me === 'white')) {
          return succeed(uci);
        }
      } catch {
        /* engine unavailable: fall through to wrong */
      }
      setFen(fen);
      setLast(last);
    }
    fail(uci, `${uciToSan(fen, uci)} is not it.`);
  };

  const showSolution = () => {
    // Step through the rest of the line.
    let f = fen;
    let i = step;
    const tick = () => {
      if (i >= p.line.length) return;
      const m = p.line[i];
      f = playUci(f, m)!;
      setFen(f);
      setLast(m);
      setArrows([]);
      i++;
      setTimeout(tick, 700);
    };
    tick();
    setMsg('Solution: ' + p.line.slice(step).map((m, k) => {
      let ff = fen;
      for (let j = step; j < step + k; j++) ff = playUci(ff, p.line[j])!;
      return uciToSan(ff, m);
    }).join(' '));
  };

  const hint = () => {
    setHinted(true);
    const m = p.line[step];
    if (m) setArrows([{ from: m.slice(0, 2), brush: 'blue' }]);
  };

  return (
    <div class="solver">
      <div class={`status ${phase}`}>
        <span>{phase === 'setup' ? 'Watch the last move…' : phase === 'solved' ? 'Solved' : phase === 'failed' ? 'Missed' : p.prompt ?? `${me === 'white' ? 'White' : 'Black'} to move.`}</span>
        {p.limit && phase === 'solving' ? <span class={`timer ${left <= 5 ? 'low' : ''}`}>{Math.max(0, left)}s</span> : null}
      </div>
      <Board fen={fen} orientation={me} movable={phase === 'solving' ? me : 'none'} lastMove={last} arrows={arrows} onMove={onMove} />
      <div class="solver-msg" aria-live="polite">{msg}</div>
      <div class="row">
        {phase === 'solving' && !hinted && <button class="btn ghost" onClick={hint}>Hint</button>}
        {phase === 'failed' && <button class="btn ghost" onClick={showSolution}>Show solution</button>}
        {p.footer}
      </div>
    </div>
  );
}
