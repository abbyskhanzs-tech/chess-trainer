// Builds drill cards from game mistakes and missed puzzles.
import type { DrillCard, PlyAnalysis, StoredGame } from './db';
import type { PlyRecord } from './pgn';
import type { Puzzle } from './puzzles';
import { acceptedMoves } from './analysis';
import { newSrs, addCard } from './srs';

export function mistakeCard(game: StoredGame, plies: PlyRecord[], i: number, a: PlyAnalysis, note?: string): DrillCard {
  const p = plies[i];
  const white = p.fen.split(' ')[1] === 'w';
  const opp = game.color === 'white' ? game.black : game.white;
  const moveNo = Number(p.fen.split(' ')[5]);
  return {
    id: `mistake:${game.id}:${i}`,
    kind: 'mistake',
    fen: p.fen,
    accepted: acceptedMoves(a, white),
    line: [a.best],
    played: p.uci,
    lastMove: i > 0 ? plies[i - 1].uci : undefined,
    prompt: `From your game vs ${opp}, move ${moveNo}. Find a better move than the one you played.`,
    note,
    themes: [],
    source: game.id,
    bestScore: a.lines[0]?.score ?? a.before,
    srs: newSrs(),
    suspended: false,
    createdAt: Date.now()
  };
}

/** A missed puzzle joins the deck so its pattern comes back. */
export async function addMissedPuzzle(p: Puzzle): Promise<boolean> {
  const card: DrillCard = {
    id: `puzzle:${p.id}`,
    kind: 'puzzle',
    fen: p.fen,
    accepted: [],
    line: p.moves.slice(1),
    setup: p.moves[0],
    prompt: 'A puzzle you missed. Find the whole line.',
    themes: p.themes,
    source: `lichess:${p.id}`,
    srs: newSrs(),
    suspended: false,
    createdAt: Date.now()
  };
  return addCard(card);
}
