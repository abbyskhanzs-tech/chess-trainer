# Chess Trainer

A free, offline chess learning tool that turns your own game mistakes into drills.
It runs entirely in the browser: no account, no server, no AI subscription.
Install it on your phone from the browser menu ("Add to Home screen") and it keeps working offline.

## What's in phase 1

| Feature | What it does |
| --- | --- |
| Placement test | 20 adaptive positions (10 tactics, 5 endgames, 5 blunder checks) that set your starting level per skill. |
| Game import | Pulls your latest games from Chess.com or Lichess by username, or from pasted PGN. Keeps clock times. Skips bullet by default. |
| Guess-first review | You step through the game and mark the moves you think went wrong, with a short "why", while Stockfish analyses in the background. Then you reveal the engine, see which mistakes you caught, and try to find the better move before seeing it. |
| Mistake deck | Every mistake and blunder of yours becomes a card, scheduled with FSRS spaced repetition. Any move that keeps the result counts as correct. Cards can be suspended, deleted or marked as a slip. |
| Tactics trainer | Lichess puzzles by theme or mixed (interleaved). Fast mode (timer, recognition) and slow mode (no timer, calculation; equally good alternative moves are accepted after an engine check). Difficulty adapts to keep you near your target success rate (default 80%). Missed puzzles join the deck, and often come back as a *sibling*: a new position with the same motif. |
| Blunder check | Two drills: "is this move safe?" (half are real blunders, half are the engine's move) and "what does their last move threaten?" (play the threat for them). |

### How judgements are guarded

- Moves are judged by **win-chance lost**, not raw centipawns (Lichess's model and thresholds), so +8 → +5 is not called a mistake but +1 → -2 is a blunder. Thresholds are editable in More.
- Every flagged move gets a **second, deeper search**. If the label changes between depths the move is marked *engine unsure*.
- Drills accept **any move that keeps the result**, not only the engine's top choice. Mate-in-one alternatives are always accepted.
- The judge has a version (`wc-1`) saved with each review, so old labels stay explainable when rules change.

## Run it

```sh
npm install        # also copies Stockfish into public/engine
npm run dev        # http://localhost:5173
npm test           # unit tests, including move-generation (perft) checks
npm run build      # static site in dist/
```

`dist/` is a plain static site: host it on GitHub Pages, Netlify, Cloudflare Pages or any web server. No special headers are needed, because the engine is the single-threaded Stockfish build.

## Puzzle packs

The tactics and blunder-check trainers use the [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0, public domain).
The app ships a trimmed pack of 54,040 puzzles (about 7.5 MB, 10 rating bands), rebuilt like this:

```sh
curl -LO https://database.lichess.org/lichess_db_puzzle.csv.zst
zstd -d --long=31 lichess_db_puzzle.csv.zst     # or: pip install zstandard and decompress in Python
npm run puzzles -- lichess_db_puzzle.csv        # writes public/puzzles/
npm test                                         # checks every puzzle is legal and every mate is a mate
```

The script keeps well-tested puzzles only (rating deviation ≤ 90, popularity ≥ 80, ≥ 300 plays), rated 600 to 2600, capped per theme per 200-point band so rare themes are covered. Each band is a separate file, so a phone only downloads the bands near your level; the service worker caches them for offline use.

Without a pack the app falls back to Lichess's public puzzle API while online.

## Architecture

Small modules behind plain interfaces, so any part can be swapped:

| Module | File | Interface |
| --- | --- | --- |
| Rules core | `src/lib/chess.ts` (chessops) | FEN strings and UCI moves |
| Analysis provider | `src/lib/engine.ts` (Stockfish 19 lite WASM in a Worker) | `analyze(fen, {depth, multipv})` |
| Judge | `src/lib/judge.ts` | `classify(before, after, whiteMoved)` |
| Game analysis | `src/lib/analysis.ts` | `analyzeGame(plies, opts)` with deep re-check |
| Importers | `src/lib/importers.ts` | `fetchChessCom`, `fetchLichess`, `toStoredGames` |
| Content packs | `src/lib/puzzles.ts`, `scripts/build-puzzles.mjs` | versioned JSON bands |
| Scheduler | `src/lib/srs.ts` (ts-fsrs) | `review(card, grade)` |
| Storage | `src/lib/db.ts` (IndexedDB) | one database, JSON backup and restore |
| Screens | `src/screens/*` | Preact, each behind an error boundary |

Your data lives in the browser's IndexedDB. Use **More → Download backup** now and then; **Restore backup** loads it on another device.

## Licence

GPL-3.0-or-later, because Stockfish and Chessground are GPL. Puzzle data is CC0 from Lichess.
