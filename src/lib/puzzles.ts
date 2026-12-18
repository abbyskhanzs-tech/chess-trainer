// Puzzle content packs, built from the public-domain Lichess puzzle database by
// scripts/build-puzzles.mjs, and the player's puzzle ratings.
import { kvGet, kvSet } from './db';
import { playUci, position } from './chess';
import { parsePgn, startingPosition } from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import { makeFen } from 'chessops/fen';
import { makeUci } from 'chessops/util';

export interface Puzzle {
  id: string;
  /** Position before the opponent's move that sets up the puzzle (Lichess CSV convention). */
  fen: string;
  /** moves[0] is the opponent's move; the rest alternate solver / opponent. */
  moves: string[];
  rating: number;
  themes: string[];
}

export interface PackIndex {
  version: number;
  builtAt: string;
  source: string;
  bands: { file: string; min: number; max: number; count: number }[];
  themes: Record<string, number>;
}

type Row = [string, string, string, number, string];

const bandCache = new Map<string, Puzzle[]>();
let indexPromise: Promise<PackIndex | null> | null = null;

export function packIndex(): Promise<PackIndex | null> {
  if (!indexPromise) {
    indexPromise = fetch(new URL('puzzles/index.json', document.baseURI))
      .then((r) => (r.ok ? (r.json() as Promise<PackIndex>) : null))
      .catch(() => null);
  }
  return indexPromise;
}

async function loadBand(file: string): Promise<Puzzle[]> {
  const hit = bandCache.get(file);
  if (hit) return hit;
  const res = await fetch(new URL(`puzzles/${file}`, document.baseURI));
  if (!res.ok) throw new Error(`Puzzle pack ${file} missing`);
  const rows = (await res.json()) as Row[];
  const list = rows.map(([id, fen, moves, rating, themes]) => ({
    id,
    fen,
    moves: moves.split(' '),
    rating,
    themes: themes.split(' ')
  }));
  bandCache.set(file, list);
  return list;
}

export interface PickOptions {
  rating: number;
  theme?: string;
  /** Themes to exclude, e.g. no mates when training endgames. */
  exclude?: string[];
  window?: number;
  avoid?: Set<string>;
}

/** Pick a random puzzle near a rating from the bundled packs. */
export async function pickPuzzle(o: PickOptions): Promise<Puzzle | null> {
  const idx = await packIndex();
  if (!idx) return null;
  let window = o.window ?? 100;
  for (let attempt = 0; attempt < 5; attempt++) {
    const lo = o.rating - window;
    const hi = o.rating + window;
    const bands = idx.bands.filter((b) => b.max >= lo && b.min <= hi);
    const pool: Puzzle[] = [];
    for (const b of bands) {
      for (const p of await loadBand(b.file)) {
        if (p.rating < lo || p.rating > hi) continue;
        if (o.theme && !p.themes.includes(o.theme)) continue;
        if (o.exclude && p.themes.some((t) => o.exclude!.includes(t))) continue;
        if (o.avoid?.has(p.id)) continue;
        pool.push(p);
      }
    }
    if (pool.length) return pool[Math.floor(Math.random() * pool.length)];
    window *= 2;
  }
  return null;
}

/**
 * Online fallback when no pack is installed: Lichess's public puzzle API.
 * Returns the puzzle in the same shape as the packs.
 */
export async function fetchOnlinePuzzle(theme?: string): Promise<Puzzle | null> {
  const params = new URLSearchParams();
  if (theme) params.set('angle', theme);
  const res = await fetch(`https://lichess.org/api/puzzle/next?${params}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  const data = await res.json();
  return fromLichessApi(data);
}

export function fromLichessApi(data: {
  game: { pgn: string };
  puzzle: { id: string; rating: number; solution: string[]; themes: string[] };
}): Puzzle | null {
  const game = parsePgn(data.game.pgn)[0];
  if (!game) return null;
  const pos = startingPosition(game.headers).unwrap();
  const ucis: string[] = [];
  let fenBeforeLast = makeFen(pos.toSetup());
  for (const node of game.moves.mainline()) {
    fenBeforeLast = makeFen(pos.toSetup());
    const m = parseSan(pos, node.san);
    if (!m) return null;
    ucis.push(makeUci(m));
    pos.play(m);
  }
  if (!ucis.length) return null;
  return {
    id: data.puzzle.id,
    fen: fenBeforeLast,
    moves: [ucis[ucis.length - 1], ...data.puzzle.solution],
    rating: data.puzzle.rating,
    themes: data.puzzle.themes
  };
}

/** Position the solver sees: after the opponent's setup move. */
export function puzzleStart(p: Puzzle): string {
  return playUci(p.fen, p.moves[0])!;
}

export function solverColor(p: Puzzle): 'white' | 'black' {
  return position(puzzleStart(p)).turn;
}

// ---- Ratings -------------------------------------------------------------

export interface SkillRating {
  r: number;
  n: number;
}

export interface Ratings {
  tactics: SkillRating;
  endgame: SkillRating;
  blunder: SkillRating;
  themes: Record<string, SkillRating>;
  placed: boolean;
}

const DEFAULT_RATINGS: Ratings = {
  tactics: { r: 1500, n: 0 },
  endgame: { r: 1400, n: 0 },
  blunder: { r: 1400, n: 0 },
  themes: {},
  placed: false
};

export async function getRatings(): Promise<Ratings> {
  return { ...DEFAULT_RATINGS, ...(await kvGet<Ratings>('ratings', DEFAULT_RATINGS)) };
}

export async function saveRatings(r: Ratings): Promise<void> {
  await kvSet('ratings', r);
}

export function expected(player: number, puzzle: number): number {
  return 1 / (1 + Math.pow(10, (puzzle - player) / 400));
}

/** Elo update with a K that starts large and settles, so placement converges fast. */
export function updateRating(s: SkillRating, puzzleRating: number, solved: boolean): SkillRating {
  const k = Math.max(16, 80 / Math.sqrt(s.n + 1));
  const r = s.r + k * ((solved ? 1 : 0) - expected(s.r, puzzleRating));
  return { r: Math.round(Math.max(400, Math.min(3000, r))), n: s.n + 1 };
}

/** Puzzle rating that gives the target success rate for a player of this rating. */
export function targetPuzzleRating(player: number, successRate: number): number {
  const p = Math.min(0.95, Math.max(0.3, successRate));
  return Math.round(player + 400 * Math.log10(1 / p - 1));
}

export const THEME_GROUPS: { name: string; themes: string[] }[] = [
  { name: 'Core motifs', themes: ['fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'hangingPiece', 'trappedPiece'] },
  {
    name: 'Ideas',
    themes: ['deflection', 'attraction', 'capturingDefender', 'interference', 'clearance', 'xRayAttack', 'intermezzo', 'quietMove', 'sacrifice', 'defensiveMove', 'zugzwang']
  },
  { name: 'Mates', themes: ['mateIn1', 'mateIn2', 'mateIn3', 'backRankMate', 'smotheredMate', 'kingsideAttack', 'exposedKing'] },
  { name: 'Endgames', themes: ['endgame', 'pawnEndgame', 'rookEndgame', 'bishopEndgame', 'knightEndgame', 'queenEndgame', 'advancedPawn', 'promotion'] },
  { name: 'Phase', themes: ['opening', 'middlegame'] }
];

export const ENDGAME_THEMES = ['pawnEndgame', 'rookEndgame', 'bishopEndgame', 'knightEndgame', 'queenEndgame', 'endgame'];

const THEME_NAMES: Record<string, string> = {
  fork: 'Fork', pin: 'Pin', skewer: 'Skewer', discoveredAttack: 'Discovered attack', doubleCheck: 'Double check',
  hangingPiece: 'Hanging piece', trappedPiece: 'Trapped piece', deflection: 'Deflection', attraction: 'Attraction',
  capturingDefender: 'Remove the defender', interference: 'Interference', clearance: 'Clearance', xRayAttack: 'X-ray',
  intermezzo: 'In-between move', quietMove: 'Quiet move', sacrifice: 'Sacrifice', defensiveMove: 'Defensive move',
  zugzwang: 'Zugzwang', mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', backRankMate: 'Back-rank mate',
  smotheredMate: 'Smothered mate', kingsideAttack: 'Kingside attack', exposedKing: 'Exposed king', endgame: 'Any endgame',
  pawnEndgame: 'Pawn endgame', rookEndgame: 'Rook endgame', bishopEndgame: 'Bishop endgame', knightEndgame: 'Knight endgame',
  queenEndgame: 'Queen endgame', advancedPawn: 'Advanced pawn', promotion: 'Promotion', opening: 'Opening', middlegame: 'Middlegame',
  mix: 'Mixed (interleaved)'
};

export function themeName(t: string): string {
  return THEME_NAMES[t] ?? t.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}


