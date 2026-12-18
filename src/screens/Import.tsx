import { useEffect, useState } from 'preact/hooks';
import { fetchChessCom, fetchLichess, toStoredGames, ImportError, type Source } from '../lib/importers';
import { db } from '../lib/db';
import { getSettings, saveSettings, type Settings } from '../lib/settings';

export function ImportScreen() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [source, setSource] = useState<Source>('chesscom');
  const [user, setUser] = useState('');
  const [pgn, setPgn] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    getSettings().then((s) => {
      setSettings(s);
      setUser(s.chesscomUser || s.lichessUser);
      if (!s.chesscomUser && s.lichessUser) setSource('lichess');
    });
  }, []);

  const run = async () => {
    if (!settings) return;
    setBusy(true);
    setMsg('');
    try {
      let text = pgn;
      const opts = { max: settings.importMax, skipBullet: settings.skipBullet, onProgress: setMsg };
      if (source === 'chesscom') text = await fetchChessCom(user, opts);
      else if (source === 'lichess') text = await fetchLichess(user, opts);
      const games = toStoredGames(text, source, source === 'pgn' ? user : user);
      const d = await db();
      let added = 0;
      for (const g of games) {
        if (!(await d.get('games', g.id))) {
          await d.put('games', g);
          added++;
        }
      }
      const s = { ...settings };
      if (source === 'chesscom') s.chesscomUser = user.trim();
      if (source === 'lichess') s.lichessUser = user.trim();
      await saveSettings(s);
      setSettings(s);
      setMsg(
        games.length
          ? `Imported ${added} new game${added === 1 ? '' : 's'} (${games.length - added} already here).`
          : 'No games found. Check the username, or turn off "skip bullet" in More.'
      );
    } catch (e) {
      setMsg(e instanceof ImportError ? e.message : `Import failed: ${(e as Error).message}. Are you online?`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="stack">
      <h1>Import games</h1>
      <div class="seg">
        {(['chesscom', 'lichess', 'pgn'] as Source[]).map((s) => (
          <button class={source === s ? 'on' : ''} onClick={() => { setSource(s); if (settings) setUser(s === 'lichess' ? settings.lichessUser : s === 'chesscom' ? settings.chesscomUser : ''); }}>
            {s === 'chesscom' ? 'Chess.com' : s === 'lichess' ? 'Lichess' : 'Paste PGN'}
          </button>
        ))}
      </div>
      <label class="field">
        <span>{source === 'pgn' ? 'Your name in the PGN (optional, sets which side you played)' : 'Username'}</span>
        <input value={user} onInput={(e) => setUser((e.target as HTMLInputElement).value)} autocapitalize="off" autocomplete="off" spellcheck={false} />
      </label>
      {source === 'pgn' && (
        <label class="field">
          <span>PGN</span>
          <textarea rows={8} value={pgn} onInput={(e) => setPgn((e.target as HTMLTextAreaElement).value)} />
        </label>
      )}
      <button class="btn primary" disabled={busy || (source !== 'pgn' && !user.trim()) || (source === 'pgn' && !pgn.trim())} onClick={run}>
        {busy ? 'Importing…' : `Import latest ${settings?.importMax ?? ''} games`}
      </button>
      {msg && <p class="muted">{msg}</p>}
      <p class="muted small">
        Uses the public Chess.com and Lichess APIs; no login or password. Games stay on this device. Bullet games are skipped by default
        because slower games teach more.
      </p>
      <a href="#/games" class="btn ghost">See your games</a>
    </div>
  );
}
