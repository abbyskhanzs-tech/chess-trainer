// Storage: one IndexedDB database, everything local. Export and import to a
// JSON file is the backup. Schema changes go through the upgrade callback.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Card as FsrsCard } from 'ts-fsrs';
import type { Score, Label } from './judge';

export interface StoredGame {
  id: string;
  source: 'chesscom' | 'lichess' | 'pgn';
  pgn: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: string;
  timeControl: string;
  opening: string;
  playedAt: number;
  color: 'white' | 'black';
  plies: number;
  importedAt: number;
}

export interface PlyAnalysis {
  /** Best-line score before this ply (White POV). */
  before: Score;
  /** Score after the played move (White POV). */
  after: Score;
  /** Engine's best move in the position before, UCI. */
  best: string;
  /** Top lines before the move: each a first move and its score. */
  lines: { uci: string; score: Score; pv: string[] }[];
  label: Label;
  loss: number;
  depth: number;
  /** Label changed on a deeper re-check. */
  unsure?: boolean;
}

export interface Review {
  gameId: string;
  judgeVersion: string;
  /** Ply indexes the player marked as critical before seeing the engine. */
  guesses: number[];
  /** The player's own notes per ply ("why I think it went wrong"). */
  notes: Record<number, string>;
  analysis?: PlyAnalysis[];
  revealed: boolean;
  /** Ply -> the move the player guessed as better, and whether it was acceptable. */
  betterGuesses: Record<number, { uci: string; ok: boolean }>;
  updatedAt: number;
}

export type CardKind = 'mistake' | 'puzzle' | 'blundercheck';

export interface DrillCard {
  id: string;
  kind: CardKind;
  /** Position the player must answer from. */
  fen: string;
  /** Moves that count as correct (UCI). For mistakes: engine moves that keep the result. */
  accepted: string[];
  /** Full solution line from fen, for multi-move puzzles (UCI, alternating sides). */
  line?: string[];
  /** Move the player actually chose in the game, shown after answering. */
  played?: string;
  /** Opponent's move that led to the position, highlighted. */
  lastMove?: string;
  /** Opponent's move played on the board first (puzzles): fen is the position before it. */
  setup?: string;
  prompt: string;
  note?: string;
  themes: string[];
  source: string;
  /** Score of best line, for live checking of moves not in `accepted`. */
  bestScore?: Score;
  srs: FsrsCard;
  suspended: boolean;
  /** Marked as a slip (mouse slip, time scramble), not a misunderstanding. */
  slip?: boolean;
  createdAt: number;
}

export interface ReviewLogEntry {
  id?: number;
  cardId: string;
  at: number;
  grade: number;
  ms: number;
}

export interface PuzzleAttempt {
  id?: number;
  puzzleId: string;
  themes: string[];
  rating: number;
  solved: boolean;
  ms: number;
  mode: 'fast' | 'slow' | 'placement' | 'blundercheck';
  at: number;
}

interface Schema extends DBSchema {
  games: { key: string; value: StoredGame; indexes: { playedAt: number } };
  reviews: { key: string; value: Review };
  cards: { key: string; value: DrillCard; indexes: { due: number; kind: string } };
  log: { key: number; value: ReviewLogEntry; indexes: { at: number } };
  attempts: { key: number; value: PuzzleAttempt; indexes: { at: number } };
  kv: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;

export function db(): Promise<IDBPDatabase<Schema>> {
  if (!dbp) {
    dbp = openDB<Schema>('chess-trainer', 1, {
      upgrade(d, oldVersion) {
        if (oldVersion < 1) {
          d.createObjectStore('games', { keyPath: 'id' }).createIndex('playedAt', 'playedAt');
          d.createObjectStore('reviews', { keyPath: 'gameId' });
          const cards = d.createObjectStore('cards', { keyPath: 'id' });
          cards.createIndex('due', 'srs.due');
          cards.createIndex('kind', 'kind');
          d.createObjectStore('log', { keyPath: 'id', autoIncrement: true }).createIndex('at', 'at');
          d.createObjectStore('attempts', { keyPath: 'id', autoIncrement: true }).createIndex('at', 'at');
          d.createObjectStore('kv');
        }
      }
    });
  }
  return dbp;
}

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const v = (await (await db()).get('kv', key)) as T | undefined;
  return v === undefined ? fallback : v;
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  await (await db()).put('kv', value, key);
}

const STORES = ['games', 'reviews', 'cards', 'log', 'attempts'] as const;

export async function exportAll(): Promise<string> {
  const d = await db();
  const data: Record<string, unknown> = { app: 'chess-trainer', version: 1, exportedAt: new Date().toISOString() };
  for (const s of STORES) data[s] = await d.getAll(s);
  const kv: Record<string, unknown> = {};
  for (const k of await d.getAllKeys('kv')) kv[k] = await d.get('kv', k);
  data.kv = kv;
  return JSON.stringify(data);
}

export async function importAll(json: string): Promise<void> {
  const data = JSON.parse(json);
  if (data.app !== 'chess-trainer') throw new Error('This file is not a Chess Trainer backup.');
  const d = await db();
  const tx = d.transaction([...STORES, 'kv' as const], 'readwrite');
  for (const s of STORES) {
    const store = tx.objectStore(s);
    await store.clear();
    for (const row of data[s] ?? []) {
      if (s === 'cards') reviveCard(row);
      await store.put(row);
    }
  }
  const kv = tx.objectStore('kv');
  await kv.clear();
  for (const [k, v] of Object.entries(data.kv ?? {})) await kv.put(v, k);
  await tx.done;
}

/** JSON turns Dates into strings; FSRS needs Dates back. */
function reviveCard(c: DrillCard) {
  c.srs.due = new Date(c.srs.due);
  if (c.srs.last_review) c.srs.last_review = new Date(c.srs.last_review);
}
