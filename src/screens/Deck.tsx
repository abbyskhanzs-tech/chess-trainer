import { useEffect, useState } from 'preact/hooks';
import { db, type DrillCard } from '../lib/db';
import { dueCards, review, gradeFor, intervalLabel, Rating } from '../lib/srs';
import { Solver, type SolveResult } from '../ui/Solver';
import { uciToSan } from '../lib/chess';
import { pickPuzzle, getRatings, themeName, type Puzzle } from '../lib/puzzles';
import { useAsync } from '../ui/hooks';

const MOTIF_ORDER = ['fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'hangingPiece', 'trappedPiece', 'deflection', 'attraction', 'capturingDefender', 'backRankMate', 'mateIn2', 'mateIn3', 'mateIn1', 'rookEndgame', 'pawnEndgame'];

/**
 * A puzzle card that has been seen before is sometimes shown as a sibling: a
 * different position with the same motif, so you learn the pattern, not the answer.
 */
async function sibling(card: DrillCard): Promise<Puzzle | null> {
  if (card.kind !== 'puzzle' || card.srs.reps < 1 || Math.random() < 0.5) return null;
  const motif = MOTIF_ORDER.find((m) => card.themes.includes(m));
  if (!motif) return null;
  const r = await getRatings();
  return pickPuzzle({ rating: r.themes[motif]?.r ?? r.tactics.r, theme: motif, window: 150 });
}

export function Deck() {
  const [queue, setQueue] = useState<DrillCard[] | null>(null);
  const [current, setCurrent] = useState<{ card: DrillCard; sib: Puzzle | null } | null>(null);
  const [result, setResult] = useState<SolveResult | null>(null);
  const [doneCount, setDoneCount] = useState(0);
  const [browse, setBrowse] = useState(false);

  useEffect(() => {
    dueCards().then((c) => setQueue(shuffle(c)));
  }, []);

  useEffect(() => {
    if (!queue || current || !queue.length) return;
    const card = queue[0];
    sibling(card).then((sib) => setCurrent({ card, sib }));
  }, [queue, current]);

  if (browse) return <Browse onBack={() => setBrowse(false)} />;
  if (!queue) return <div class="loading">Loading…</div>;

  if (!queue.length) {
    return (
      <div class="stack">
        <h1>Deck</h1>
        <div class="card">
          <p>{doneCount ? `Done: ${doneCount} reviews. ` : ''}Nothing is due right now.</p>
          <p class="muted small">Mistakes from your reviewed games and puzzles you miss are added here and come back on a schedule.</p>
        </div>
        <button class="btn" onClick={() => setBrowse(true)}>Browse all cards</button>
      </div>
    );
  }
  if (!current) return <div class="loading">Loading…</div>;
  const { card, sib } = current;

  const next = async (grade: number) => {
    await review(card, grade as never, result?.ms ?? 0);
    setResult(null);
    setCurrent(null);
    setDoneCount(doneCount + 1);
    setQueue(queue.slice(1));
  };

  const edit = async (change: Partial<DrillCard> | 'delete') => {
    const d = await db();
    if (change === 'delete') await d.delete('cards', card.id);
    else await d.put('cards', { ...card, ...change });
    setResult(null);
    setCurrent(null);
    setQueue(queue.slice(1));
  };

  const solverProps = sib
    ? { fen: sib.fen, setupMove: sib.moves[0], line: sib.moves.slice(1), prompt: `Same idea, new position: ${themeName(MOTIF_ORDER.find((m) => card.themes.includes(m))!)}.` }
    : { fen: card.fen, setupMove: card.setup, line: card.line ?? card.accepted.slice(0, 1), acceptedFirst: card.accepted, engineCheck: card.kind === 'mistake', prompt: card.prompt };

  return (
    <div class="stack">
      <div class="row between">
        <h2>Deck · {queue.length} due</h2>
        <button class="btn ghost small" onClick={() => setBrowse(true)}>Browse</button>
      </div>
      <Solver key={card.id + (sib?.id ?? '')} {...solverProps} lastMove={sib ? undefined : card.lastMove} onDone={setResult} />
      {result && (
        <div class="card">
          {card.kind === 'mistake' && card.played && !sib && (
            <p class="small">In the game you played <b>{uciToSan(card.fen, card.played)}</b>.{card.note ? ` Your note: “${card.note}”` : ''}</p>
          )}
          <p class="small muted">How did that feel? This sets when you see it again.</p>
          <div class="grades">
            {result.correct ? (
              <>
                <button class="btn" onClick={() => next(Rating.Hard)}>Hard</button>
                <button class="btn primary" onClick={() => next(gradeFor(true, result.ms, result.hinted))}>Good</button>
                <button class="btn" onClick={() => next(Rating.Easy)}>Easy</button>
              </>
            ) : (
              <button class="btn primary" onClick={() => next(Rating.Again)}>Again (soon)</button>
            )}
          </div>
          <details>
            <summary class="small">Edit this card</summary>
            <div class="row wrap">
              {card.kind === 'mistake' && <button class="btn ghost small" onClick={() => edit({ slip: true, suspended: true })}>It was a slip, not a misunderstanding</button>}
              <button class="btn ghost small" onClick={() => edit({ suspended: true })}>Suspend</button>
              <button class="btn ghost small danger" onClick={() => edit('delete')}>Delete</button>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}

function Browse({ onBack }: { onBack: () => void }) {
  const [cards, reload] = useAsync(async () => (await (await db()).getAll('cards')).sort((a, b) => +new Date(a.srs.due) - +new Date(b.srs.due)));
  if (!cards) return <div class="loading">Loading…</div>;
  const toggle = async (c: DrillCard) => {
    await (await db()).put('cards', { ...c, suspended: !c.suspended });
    reload();
  };
  return (
    <div class="stack">
      <div class="row between">
        <h2>All cards ({cards.length})</h2>
        <button class="btn ghost" onClick={onBack}>Back</button>
      </div>
      <ul class="list">
        {cards.map((c) => (
          <li class="card row between">
            <span class="grow">
              <strong>{c.kind === 'mistake' ? 'Game mistake' : c.kind === 'puzzle' ? 'Missed puzzle' : 'Blunder check'}</strong>
              <small>
                {c.themes.slice(0, 3).map(themeName).join(', ')} {c.slip ? '· slip' : ''} · {c.suspended ? 'suspended' : intervalLabel(c.srs)} · {c.srs.reps} reviews
              </small>
            </span>
            <button class="btn ghost small" onClick={() => toggle(c)}>{c.suspended ? 'Resume' : 'Suspend'}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}
