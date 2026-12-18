import { describe, it, expect } from 'vitest';
import { parseGames, timeSpent } from '../src/lib/pgn';
import { toStoredGames, splitPgn, gameId } from '../src/lib/importers';

const LICHESS = `[Event "Rated Rapid game"]
[Site "https://lichess.org/AbCdEfGh"]
[Date "2026.12.01"]
[White "abby"]
[Black "opp"]
[Result "0-1"]
[UTCDate "2026.12.01"]
[UTCTime "10:00:00"]
[WhiteElo "1500"]
[BlackElo "1520"]
[TimeControl "600+5"]
[Opening "King's Pawn Game"]

1. e4 { [%clk 0:10:00] } 1... e5 { [%clk 0:10:00] } 2. Qh5 { [%clk 0:09:50] } 2... Nc6 { [%clk 0:09:58] } 3. Bc4 { [%clk 0:09:40] } 3... Nf6 { [%clk 0:09:30] } 4. Qxf7# { [%clk 0:09:35] } 1-0

[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.12.02"]
[White "opp2"]
[Black "Abby"]
[Result "1-0"]
[TimeControl "180"]
[Link "https://www.chess.com/game/live/123456789"]

1. f3 e5 2. g4 Qh4# 0-1
`;

describe('pgn and importers', () => {
  it('splits multi-game PGN', () => {
    expect(splitPgn(LICHESS)).toHaveLength(2);
  });
  it('parses moves, FENs and clocks', () => {
    const [g] = parseGames(LICHESS);
    expect(g.plies.map((p) => p.san)).toEqual(['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#']);
    expect(g.plies[2].uci).toBe('d1h5');
    expect(g.plies[2].clock).toBe(590);
    const t = timeSpent(g);
    // White: 600 -> 600 (+5) = 5s?; 600 -> 590 (+5) = 15s
    expect(t[2]).toBe(15);
  });
  it('stores games for the right player and side, with stable ids', () => {
    const games = toStoredGames(LICHESS, 'lichess', 'Abby');
    expect(games).toHaveLength(2);
    expect(games[0].color).toBe('white');
    expect(games[0].id).toBe('lichess:AbCdEfGh');
    expect(games[1].color).toBe('black');
    expect(games[1].id).toBe('lichess:123456789');
    // Re-parse the stored PGN to make sure it round-trips with clocks.
    const again = parseGames(games[0].pgn)[0];
    expect(again.plies).toHaveLength(7);
    expect(again.plies[2].clock).toBe(590);
    expect(gameId('lichess', again)).toBe(games[0].id);
  });
  it('skips games of other players when a username is given', () => {
    expect(toStoredGames(LICHESS, 'chesscom', 'nobody')).toHaveLength(0);
  });
});
