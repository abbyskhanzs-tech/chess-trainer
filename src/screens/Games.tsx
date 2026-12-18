import { useAsync } from '../ui/hooks';
import { db } from '../lib/db';

async function load() {
  const d = await db();
  const games = (await d.getAllFromIndex('games', 'playedAt')).reverse();
  const reviews = new Map((await d.getAll('reviews')).map((r) => [r.gameId, r]));
  return { games, reviews };
}

function resultFor(result: string, color: 'white' | 'black'): 'win' | 'loss' | 'draw' | '' {
  if (result === '1/2-1/2') return 'draw';
  if (result === '1-0') return color === 'white' ? 'win' : 'loss';
  if (result === '0-1') return color === 'black' ? 'win' : 'loss';
  return '';
}

export function Games() {
  const [s] = useAsync(load);
  if (!s) return <div class="loading">Loading…</div>;
  return (
    <div class="stack">
      <div class="row between">
        <h1>Your games</h1>
        <a class="btn" href="#/import">Import</a>
      </div>
      {!s.games.length && <p class="muted">No games yet. Import some from Chess.com or Lichess.</p>}
      <ul class="list">
        {s.games.map((g) => {
          const r = s.reviews.get(g.id);
          const res = resultFor(g.result, g.color);
          const opp = g.color === 'white' ? `${g.black}${g.blackElo ? ` (${g.blackElo})` : ''}` : `${g.white}${g.whiteElo ? ` (${g.whiteElo})` : ''}`;
          const mistakes = r?.analysis?.filter((a, i) => (i % 2 === 0) === (g.color === 'white') && (a.label === 'mistake' || a.label === 'blunder')).length;
          return (
            <li>
              <a class="card game" href={`#/review/${encodeURIComponent(g.id)}`}>
                <span class={`dot ${res}`} title={res} />
                <span class="grow">
                  <strong>vs {opp}</strong>
                  <small>
                    {new Date(g.playedAt).toLocaleDateString()} · {g.timeControl} · {g.color} · {g.opening || 'Unknown opening'}
                  </small>
                </span>
                <span class="badge">{r?.revealed ? `${mistakes ?? 0} errors` : r?.guesses.length ? 'In review' : 'Review'}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
