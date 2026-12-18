import type { PlyAnalysis } from '../lib/db';
import { winChance } from '../lib/judge';

/** Win chance for White over the game, with mistakes marked. Tap to jump to a move. */
export function EvalGraph({ analysis, index, onPick, mine }: { analysis: PlyAnalysis[]; index: number; onPick: (i: number) => void; mine: (ply: number) => boolean }) {
  const w = 320;
  const h = 80;
  const n = analysis.length;
  if (!n) return null;
  const x = (i: number) => (i / n) * w;
  const y = (wc: number) => h - (wc / 100) * h;
  const pts = [`0,${y(winChance(analysis[0].before))}`, ...analysis.map((a, i) => `${x(i + 1)},${y(winChance(a.after))}`)];
  const area = `0,${h} ${pts.join(' ')} ${w},${h}`;
  const click = (e: MouseEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * n);
    onPick(Math.max(0, Math.min(n, i)));
  };
  return (
    <svg class="evalgraph" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" onClick={click} role="img" aria-label="Evaluation graph">
      <rect width={w} height={h} class="eg-bg" />
      <polygon points={area} class="eg-white" />
      <line x1="0" x2={w} y1={h / 2} y2={h / 2} class="eg-mid" />
      {analysis.map((a, i) =>
        (a.label === 'mistake' || a.label === 'blunder') && mine(i) ? (
          <circle cx={x(i + 1)} cy={y(winChance(a.after))} r="3.5" class={`eg-dot ${a.label}`} />
        ) : null
      )}
      <line x1={x(index)} x2={x(index)} y1="0" y2={h} class="eg-cursor" />
    </svg>
  );
}
