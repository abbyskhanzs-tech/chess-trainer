import { useEffect, useState } from 'preact/hooks';
import { getSettings, saveSettings, defaults, type Settings } from '../lib/settings';
import { exportAll, importAll } from '../lib/db';
import { packIndex } from '../lib/puzzles';
import { JUDGE_VERSION } from '../lib/judge';

export function SettingsScreen() {
  const [s, setS] = useState<Settings | null>(null);
  const [msg, setMsg] = useState('');
  const [pack, setPack] = useState('');

  useEffect(() => {
    getSettings().then(setS);
    packIndex().then((i) => setPack(i ? `${i.bands.reduce((n, b) => n + b.count, 0).toLocaleString()} puzzles, built ${i.builtAt.slice(0, 10)}` : 'Not installed (online fallback)'));
  }, []);
  if (!s) return <div class="loading">Loading…</div>;

  const set = async (patch: Partial<Settings>) => {
    const next = { ...s, ...patch };
    setS(next);
    await saveSettings(next);
  };
  const num = (k: keyof Settings, label: string, min: number, max: number, step = 1, hint = '') => (
    <label class="field">
      <span>{label}</span>
      <input type="number" min={min} max={max} step={step} value={s[k] as number} onChange={(e) => set({ [k]: Number((e.target as HTMLInputElement).value) } as Partial<Settings>)} />
      {hint && <small class="muted">{hint}</small>}
    </label>
  );

  const backup = async () => {
    const blob = new Blob([await exportAll()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `chess-trainer-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setMsg('Backup downloaded.');
  };
  const restore = async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      await importAll(await f.text());
      setMsg('Backup restored. Reloading…');
      setTimeout(() => location.reload(), 800);
    } catch (err) {
      setMsg(`Restore failed: ${(err as Error).message}`);
    }
  };

  return (
    <div class="stack">
      <h1>More</h1>
      <nav class="links">
        <a class="card" href="#/placement">Placement test</a>
        <a class="card" href="#/blunder">Blunder check</a>
        <a class="card" href="#/import">Import games</a>
      </nav>
      <h3>Training</h3>
      {num('targetSuccess', 'Target puzzle success rate', 0.5, 0.95, 0.05, 'Puzzles are picked so you solve about this share. 0.8 to 0.85 is a good range.')}
      {num('fastSeconds', 'Seconds per puzzle in fast mode', 10, 120)}
      <h3>Engine review</h3>
      {num('depth', 'Engine depth, first pass', 8, 22, 1, 'Lower is faster on phones.')}
      {num('recheckExtra', 'Extra depth when re-checking a flagged move', 0, 10)}
      {num('importMax', 'Games per import', 5, 200)}
      <label class="field check">
        <input type="checkbox" checked={s.skipBullet} onChange={(e) => set({ skipBullet: (e.target as HTMLInputElement).checked })} />
        <span>Skip bullet games when importing</span>
      </label>
      <details>
        <summary>Mistake thresholds (win-chance points lost)</summary>
        {(['inaccuracy', 'mistake', 'blunder'] as const).map((k) => (
          <label class="field">
            <span>{k}</span>
            <input type="number" min={1} max={50} value={s.thresholds[k]} onChange={(e) => set({ thresholds: { ...s.thresholds, [k]: Number((e.target as HTMLInputElement).value) } })} />
          </label>
        ))}
        <button class="btn ghost small" onClick={() => set({ thresholds: defaults().thresholds })}>Reset to Lichess defaults</button>
      </details>
      <h3>Your data</h3>
      <p class="muted small">Everything is stored on this device only. Back up now and then.</p>
      <div class="row wrap">
        <button class="btn" onClick={backup}>Download backup</button>
        <label class="btn">
          Restore backup
          <input type="file" accept="application/json,.json" hidden onChange={restore} />
        </label>
      </div>
      {msg && <p class="muted">{msg}</p>}
      <h3>About</h3>
      <p class="small muted">
        Engine: Stockfish 19 lite (WebAssembly, GPL-3.0). Board: Chessground (GPL-3.0). Rules: chessops. Scheduler: FSRS (ts-fsrs, MIT).
        Puzzles: Lichess puzzle database (CC0). Puzzle pack: {pack}. Judge version {JUDGE_VERSION}. This app is GPL-3.0 open source and
        needs no account or AI service.
      </p>
    </div>
  );
}
