import { useAsync } from '../ui/hooks';
import { db } from '../lib/db';
import { dueCards } from '../lib/srs';
import { getRatings, packIndex } from '../lib/puzzles';

async function load() {
  const d = await db();
  const [due, ratings, games, reviews, cards, idx] = await Promise.all([
    dueCards(new Date(), 500),
    getRatings(),
    d.count('games'),
    d.getAll('reviews'),
    d.count('cards'),
    packIndex()
  ]);
  const reviewed = reviews.filter((r) => r.revealed).length;
  const since = Date.now() - 7 * 864e5;
  const attempts = await d.getAllFromIndex('attempts', 'at', IDBKeyRange.lowerBound(since));
  const solved = attempts.filter((a) => a.solved).length;
  return { due: due.length, ratings, games, reviewed, cards, idx, week: attempts.length, solved };
}

export function Home() {
  const [s] = useAsync(load);
  if (!s) return <div class="loading">Loading…</div>;

  // A visible, simple plan: due reviews first, then your own games, then tactics.
  const steps: { href: string; title: string; why: string; done?: boolean }[] = [];
  if (!s.ratings.placed) steps.push({ href: '#/placement', title: 'Take the placement test', why: 'About 20 minutes. Sets your starting level for tactics, endgames and blunder checks.' });
  if (s.due) steps.push({ href: '#/deck', title: `Review ${s.due} due card${s.due === 1 ? '' : 's'}`, why: 'Spaced repetition works best when reviews happen on the day they are due.' });
  if (!s.games) steps.push({ href: '#/import', title: 'Import your games', why: 'Your own mistakes are the best curriculum. Chess.com or Lichess, no login.' });
  else if (s.reviewed < s.games) steps.push({ href: '#/games', title: 'Review a recent game', why: 'Mark where you think it went wrong before the engine tells you.' });
  steps.push({ href: '#/blunder', title: 'Blunder check: 10 positions', why: 'Practise the habit of checking threats before every move.' });
  steps.push({ href: '#/tactics', title: 'Tactics: 15 minutes', why: 'Fast mode for recognition, slow mode for calculation.' });

  return (
    <div class="stack">
      <header class="hero">
        <h1>Today</h1>
        <p class="muted">Due reviews first, then your games, then new material.</p>
      </header>
      <ol class="plan">
        {steps.map((st, i) => (
          <li>
            <a class="card plan-item" href={st.href}>
              <span class="num">{i + 1}</span>
              <span>
                <strong>{st.title}</strong>
                <small>{st.why}</small>
              </span>
            </a>
          </li>
        ))}
      </ol>
      <section class="stats">
        <div class="stat"><b>{s.ratings.tactics.r}</b><small>Tactics</small></div>
        <div class="stat"><b>{s.ratings.endgame.r}</b><small>Endgames</small></div>
        <div class="stat"><b>{s.ratings.blunder.r}</b><small>Blunder check</small></div>
        <div class="stat"><b>{s.cards}</b><small>Cards in deck</small></div>
        <div class="stat"><b>{s.week ? Math.round((100 * s.solved) / s.week) + '%' : '–'}</b><small>Solved this week ({s.week})</small></div>
        <div class="stat"><b>{s.reviewed}/{s.games}</b><small>Games reviewed</small></div>
      </section>
      {!s.idx && (
        <div class="card warn">
          <strong>No puzzle pack installed.</strong> Tactics and blunder checks will fetch puzzles from Lichess while you are online.
          Building the offline pack is described in the README.
        </div>
      )}
      <p class="muted small">Ratings here are this app's own puzzle ratings, not your Chess.com rating.</p>
    </div>
  );
}
