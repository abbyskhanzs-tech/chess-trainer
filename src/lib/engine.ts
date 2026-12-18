// Analysis provider: Stockfish 19 lite (single-threaded WebAssembly) in a Web Worker.
// analyze() is the only interface the rest of the app uses, so the engine
// build can be changed without touching the trainers.
import type { Score } from './judge';

export interface EngineLine {
  /** Score from White's point of view. */
  score: Score;
  pv: string[];
  depth: number;
}

export interface Analysis {
  fen: string;
  depth: number;
  lines: EngineLine[];
  best: string;
}

export interface AnalyzeOptions {
  depth?: number;
  multipv?: number;
  /** Hard cap on thinking time per position, ms. */
  movetime?: number;
}

type Job = {
  fen: string;
  opts: Required<AnalyzeOptions>;
  resolve: (a: Analysis) => void;
  reject: (e: Error) => void;
};

const cache = new Map<string, Analysis>();

class Engine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private queue: Job[] = [];
  private busy = false;
  private listener: ((line: string) => void) | null = null;

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      try {
        const url = new URL('engine/stockfish.js', document.baseURI).href;
        this.worker = new Worker(url);
      } catch (e) {
        reject(e as Error);
        return;
      }
      this.worker.onmessage = (e: MessageEvent) => {
        const line = String(e.data);
        if (line === 'uciok') this.send('isready');
        else if (line === 'readyok' && this.listener === null) resolve();
        this.listener?.(line);
      };
      this.worker.onerror = (e) => reject(new Error('Engine failed to load: ' + e.message));
      this.send('uci');
    });
    return this.ready;
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  analyze(fen: string, opts: AnalyzeOptions = {}): Promise<Analysis> {
    const o: Required<AnalyzeOptions> = { depth: 14, multipv: 1, movetime: 8000, ...opts };
    const key = `${fen}|${o.depth}|${o.multipv}`;
    const hit = cache.get(key) ?? findDeeper(fen, o);
    if (hit) return Promise.resolve(hit);
    return new Promise((resolve, reject) => {
      this.queue.push({ fen, opts: o, resolve, reject });
      this.pump();
    });
  }

  /** Drop queued jobs (e.g. when leaving a screen). The running one finishes. */
  clearQueue() {
    for (const j of this.queue) j.reject(new Error('cancelled'));
    this.queue = [];
  }

  private async pump() {
    if (this.busy) return;
    const job = this.queue.shift();
    if (!job) return;
    this.busy = true;
    try {
      await this.start();
      const result = await this.run(job);
      cache.set(`${job.fen}|${job.opts.depth}|${job.opts.multipv}`, result);
      job.resolve(result);
    } catch (e) {
      job.reject(e as Error);
    } finally {
      this.busy = false;
      this.pump();
    }
  }

  private run(job: Job): Promise<Analysis> {
    const whiteToMove = job.fen.split(' ')[1] !== 'b';
    const lines: EngineLine[] = [];
    let maxDepth = 0;
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.send('stop'), job.opts.movetime);
      this.listener = (line) => {
        if (line.startsWith('info') && line.includes(' pv ')) {
          const parsed = parseInfo(line, whiteToMove);
          if (parsed) {
            lines[parsed.multipv - 1] = parsed.line;
            maxDepth = Math.max(maxDepth, parsed.line.depth);
          }
        } else if (line.startsWith('bestmove')) {
          clearTimeout(timer);
          this.listener = null;
          const best = line.split(' ')[1];
          const clean = lines.filter(Boolean);
          if (!clean.length) {
            // No legal moves: mate or stalemate. Callers handle terminal positions.
            resolve({ fen: job.fen, depth: 0, lines: [], best: '(none)' });
          } else {
            resolve({ fen: job.fen, depth: maxDepth, lines: clean, best: best || clean[0].pv[0] });
          }
        }
      };
      this.send('ucinewgame');
      this.send(`setoption name MultiPV value ${job.opts.multipv}`);
      this.send(`position fen ${job.fen}`);
      this.send(`go depth ${job.opts.depth}`);
    });
  }
}

function findDeeper(fen: string, o: Required<AnalyzeOptions>): Analysis | undefined {
  for (const [k, v] of cache) {
    const [f, d, m] = k.split('|');
    if (f === fen && Number(d) >= o.depth && Number(m) >= o.multipv) return v;
  }
  return undefined;
}

export function parseInfo(line: string, whiteToMove: boolean): { multipv: number; line: EngineLine } | null {
  const tok = line.split(' ');
  let depth = 0;
  let multipv = 1;
  let score: Score | null = null;
  let pv: string[] = [];
  for (let i = 0; i < tok.length; i++) {
    const t = tok[i];
    if (t === 'depth') depth = Number(tok[++i]);
    else if (t === 'multipv') multipv = Number(tok[++i]);
    else if (t === 'score') {
      const kind = tok[++i];
      const v = Number(tok[++i]);
      const sign = whiteToMove ? 1 : -1;
      score = kind === 'mate' ? { mate: v * sign } : { cp: v * sign };
      if (tok[i + 1] === 'lowerbound' || tok[i + 1] === 'upperbound') return null;
    } else if (t === 'pv') {
      pv = tok.slice(i + 1);
      break;
    }
  }
  if (!score || !pv.length) return null;
  return { multipv, line: { score, pv, depth } };
}

let engine: Engine | null = null;

export function getEngine(): Engine {
  if (!engine) engine = new Engine();
  return engine;
}

/** Score of the side to move having no moves (mate or stalemate), White POV. */
export function terminalScore(fen: string, isMate: boolean): Score {
  if (!isMate) return { cp: 0 };
  // Side to move is already mated; treat as "mate in 1" for the other side so only the sign matters.
  return fen.split(' ')[1] === 'w' ? { mate: -1 } : { mate: 1 };
}

/** Default search depth: phones get a shallower first pass. */
export function defaultDepth(): number {
  const mobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad/i.test(navigator.userAgent);
  return mobile ? 12 : 15;
}
