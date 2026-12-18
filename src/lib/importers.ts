// Game importers. Both sites serve public games without a login.
// Each importer returns raw PGN text; parsing and storage happen elsewhere,
// so a changed API breaks only its own importer.
import { parseGames, type ParsedGame } from './pgn';
import type { StoredGame } from './db';

export type Source = 'chesscom' | 'lichess' | 'pgn';

export interface ImportOptions {
  /** How many of the most recent games to fetch. */
  max: number;
  /** Skip bullet games, which mostly rehearse habits. */
  skipBullet: boolean;
  onProgress?: (msg: string) => void;
  signal?: AbortSignal;
}

export class ImportError extends Error {}

/** Chess.com: monthly archives, newest first. Requests are sequential because the API may refuse parallel ones. */
export async function fetchChessCom(user: string, opts: ImportOptions): Promise<string> {
  const u = encodeURIComponent(user.trim().toLowerCase());
  const res = await fetch(`https://api.chess.com/pub/player/${u}/games/archives`, { signal: opts.signal });
  if (res.status === 404) throw new ImportError(`No Chess.com player called "${user}".`);
  if (!res.ok) throw new ImportError(`Chess.com answered ${res.status}. Try again in a minute.`);
  const { archives } = (await res.json()) as { archives: string[] };
  const pgns: string[] = [];
  let count = 0;
  for (const url of [...archives].reverse()) {
    if (count >= opts.max) break;
    opts.onProgress?.(`Fetching ${url.split('/').slice(-2).join('-')}…`);
    const r = await fetch(`${url}/pgn`, { signal: opts.signal });
    if (r.status === 429) {
      await new Promise((ok) => setTimeout(ok, 2000));
      continue;
    }
    if (!r.ok) continue;
    const text = await r.text();
    // Monthly PGN is oldest first; take games from the end.
    const games = splitPgn(text).reverse();
    for (const g of games) {
      if (count >= opts.max) break;
      if (opts.skipBullet && isBullet(g)) continue;
      pgns.push(g);
      count++;
    }
  }
  return pgns.join('\n\n');
}

/** Lichess: one streamed export, with clocks. */
export async function fetchLichess(user: string, opts: ImportOptions): Promise<string> {
  const u = encodeURIComponent(user.trim());
  const params = new URLSearchParams({
    max: String(opts.max),
    clocks: 'true',
    evals: 'false',
    opening: 'true',
    moves: 'true'
  });
  if (opts.skipBullet) params.set('perfType', 'blitz,rapid,classical,correspondence');
  opts.onProgress?.('Fetching from Lichess…');
  const res = await fetch(`https://lichess.org/api/games/user/${u}?${params}`, {
    headers: { Accept: 'application/x-chess-pgn' },
    signal: opts.signal
  });
  if (res.status === 404) throw new ImportError(`No Lichess player called "${user}".`);
  if (res.status === 429) throw new ImportError('Lichess asked us to slow down. Wait a minute and try again.');
  if (!res.ok) throw new ImportError(`Lichess answered ${res.status}.`);
  return res.text();
}

export function splitPgn(text: string): string[] {
  return text
    .split(/\n\s*\n(?=\[Event )/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isBullet(pgn: string): boolean {
  const m = /\[TimeControl "(\d+)(?:\+(\d+))?"\]/.exec(pgn);
  if (!m) return false;
  const est = Number(m[1]) + 40 * Number(m[2] || 0);
  return est < 180;
}

/** Stable id for a game so re-importing never duplicates it. */
export function gameId(source: Source, g: ParsedGame): string {
  const h = g.headers;
  const link = h.Link || h.Site || '';
  const m = /lichess\.org\/(\w{8})/.exec(link) || /chess\.com\/game\/\w+\/(\d+)/.exec(link);
  if (m) return `${source}:${m[1]}`;
  const key = [h.White, h.Black, h.UTCDate || h.Date, h.UTCTime || h.Time, g.plies.map((p) => p.uci).join('')].join('|');
  return `${source}:${hash(key)}`;
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** Turn PGN text into storable games for the given player. */
export function toStoredGames(pgnText: string, source: Source, username: string): StoredGame[] {
  const name = username.trim().toLowerCase();
  const out: StoredGame[] = [];
  for (const g of parseGames(pgnText)) {
    const h = g.headers;
    const white = (h.White || '').toLowerCase();
    const black = (h.Black || '').toLowerCase();
    let color: 'white' | 'black' = 'white';
    if (name && black === name) color = 'black';
    else if (name && white !== name && source !== 'pgn') continue;
    const date = (h.UTCDate || h.Date || '').replace(/\./g, '-');
    const time = h.UTCTime || h.StartTime || '00:00:00';
    out.push({
      id: gameId(source, g),
      source,
      pgn: pgnFromParsed(g),
      white: h.White || '?',
      black: h.Black || '?',
      whiteElo: Number(h.WhiteElo) || undefined,
      blackElo: Number(h.BlackElo) || undefined,
      result: h.Result || '*',
      timeControl: h.TimeControl || '',
      opening: h.Opening || h.ECOUrl?.split('/').pop()?.replace(/-/g, ' ') || '',
      playedAt: Date.parse(`${date}T${time}Z`) || Date.now(),
      color,
      plies: g.plies.length,
      importedAt: Date.now()
    });
  }
  return out;
}

function pgnFromParsed(g: ParsedGame): string {
  // Keep the original headers plus a clean move list with clocks.
  const head = Object.entries(g.headers)
    .map(([k, v]) => `[${k} "${v.replace(/"/g, "'")}"]`)
    .join('\n');
  const startColor = g.startFen.split(' ')[1];
  let moveNo = Number(g.startFen.split(' ')[5]) || 1;
  const parts: string[] = [];
  g.plies.forEach((p, i) => {
    const white = (i % 2 === 0) === (startColor === 'w');
    if (white) parts.push(`${moveNo}.`);
    else if (i === 0) parts.push(`${moveNo}...`);
    parts.push(p.san);
    if (p.clock !== undefined) parts.push(`{ [%clk ${fmtClock(p.clock)}] }`);
    if (!white) moveNo++;
  });
  parts.push(g.headers.Result || '*');
  return `${head}\n\n${parts.join(' ')}\n`;
}

function fmtClock(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = (s % 60).toFixed(1).padStart(4, '0');
  return `${h}:${String(m).padStart(2, '0')}:${sec}`;
}
