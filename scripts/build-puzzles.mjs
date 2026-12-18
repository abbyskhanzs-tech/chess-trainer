// Builds the bundled puzzle packs from the Lichess puzzle database (CC0).
//
//   1. Download https://database.lichess.org/lichess_db_puzzle.csv.zst
//   2. zstd -d --long=31 lichess_db_puzzle.csv.zst   (Node's built-in zstd can't read it)
//   3. node scripts/build-puzzles.mjs lichess_db_puzzle.csv
//
// Keeps well-tested puzzles only (low rating deviation, high popularity, many
// plays), caps each theme per rating band so rare themes are still covered,
// and writes one JSON file per 200-point band to public/puzzles/.
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { createZstdDecompress, createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const input = process.argv[2];
if (!input) {
  console.error('usage: node scripts/build-puzzles.mjs lichess_db_puzzle.csv[.zst|.gz] [perThemePerBand]');
  process.exit(1);
}
const PER_THEME_PER_BAND = Number(process.argv[3] || 220);
const MIN_RATING = 600;
const MAX_RATING = 2600;
const BAND = 200;
const MIN_POPULARITY = 80;
const MAX_DEVIATION = 90;
const MIN_PLAYS = 300;

// Themes we train. A puzzle is kept if it helps fill any of these buckets.
const THEMES = [
  'fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'hangingPiece', 'trappedPiece',
  'deflection', 'attraction', 'capturingDefender', 'interference', 'clearance', 'xRayAttack', 'intermezzo',
  'quietMove', 'sacrifice', 'defensiveMove', 'zugzwang',
  'mateIn1', 'mateIn2', 'mateIn3', 'backRankMate', 'smotheredMate', 'kingsideAttack', 'exposedKing',
  'endgame', 'pawnEndgame', 'rookEndgame', 'bishopEndgame', 'knightEndgame', 'queenEndgame', 'advancedPawn', 'promotion',
  'opening', 'middlegame'
];
const KEEP_TAGS = new Set([...THEMES, 'short', 'long', 'veryLong', 'oneMove', 'mate', 'crushing', 'advantage', 'equality']);

let stream = createReadStream(input);
if (input.endsWith('.zst')) stream = stream.pipe(createZstdDecompress());
else if (input.endsWith('.gz')) stream = stream.pipe(createGunzip());
const rl = createInterface({ input: stream, crlfDelay: Infinity });

const buckets = new Map(); // `${band}|${theme}` -> count
const bands = new Map(); // band -> rows
const themeCounts = {};
let seen = 0;
let kept = 0;
let header = null;

for await (const line of rl) {
  if (!header) {
    header = line.split(',');
    continue;
  }
  seen++;
  // PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
  const f = line.split(',');
  const rating = Number(f[3]);
  if (rating < MIN_RATING || rating >= MAX_RATING) continue;
  if (Number(f[4]) > MAX_DEVIATION || Number(f[5]) < MIN_POPULARITY || Number(f[6]) < MIN_PLAYS) continue;
  const themes = f[7].split(' ');
  const band = Math.floor(rating / BAND) * BAND;
  let useful = false;
  for (const t of themes) {
    if (!THEMES.includes(t)) continue;
    const key = `${band}|${t}`;
    if ((buckets.get(key) || 0) < PER_THEME_PER_BAND) useful = true;
  }
  if (!useful) continue;
  for (const t of themes) {
    if (!THEMES.includes(t)) continue;
    const key = `${band}|${t}`;
    buckets.set(key, (buckets.get(key) || 0) + 1);
    themeCounts[t] = (themeCounts[t] || 0) + 1;
  }
  const tags = themes.filter((t) => KEEP_TAGS.has(t)).join(' ');
  if (!bands.has(band)) bands.set(band, []);
  bands.get(band).push([f[0], f[1], f[2], rating, tags]);
  kept++;
  if (seen % 500000 === 0) console.log(`${seen} read, ${kept} kept`);
}

const out = join(root, 'public', 'puzzles');
mkdirSync(out, { recursive: true });
const index = {
  version: 1,
  builtAt: new Date().toISOString(),
  source: 'Lichess puzzle database (CC0), https://database.lichess.org/#puzzles',
  bands: [],
  themes: themeCounts
};
for (const [band, rows] of [...bands].sort((a, b) => a[0] - b[0])) {
  const file = `band-${band}.json`;
  writeFileSync(join(out, file), JSON.stringify(rows));
  index.bands.push({ file, min: band, max: band + BAND - 1, count: rows.length });
}
writeFileSync(join(out, 'index.json'), JSON.stringify(index, null, 1));
console.log(`Done: ${seen} read, ${kept} kept in ${index.bands.length} bands.`);
