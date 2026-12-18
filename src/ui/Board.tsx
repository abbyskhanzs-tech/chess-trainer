import { useEffect, useRef, useState } from 'preact/hooks';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Key } from '@lichess-org/chessground/types';
import type { DrawShape } from '@lichess-org/chessground/draw';
import { dests, turn, inCheck, boardMoveToUci, position, type Color } from '../lib/chess';
import { parseSquare } from 'chessops/util';

export interface Arrow {
  from: string;
  to?: string;
  brush?: 'green' | 'red' | 'blue' | 'yellow' | 'paleGrey';
}

export interface BoardProps {
  fen: string;
  orientation?: Color;
  /** Which side the user may move: a colour, 'both', or none (view only). */
  movable?: Color | 'both' | 'none';
  lastMove?: string;
  arrows?: Arrow[];
  onMove?: (uci: string) => void;
}

/** Chessground wrapper. The board is fully controlled: the parent owns the FEN. */
export function Board(p: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [promo, setPromo] = useState<{ orig: string; dest: string; color: Color } | null>(null);
  const propsRef = useRef(p);
  propsRef.current = p;

  const config = () => {
    const pr = propsRef.current;
    const fen = pr.fen;
    const t = turn(fen);
    const mov = pr.movable ?? 'none';
    const canMove = mov === 'both' || mov === t;
    return {
      fen: fen.split(' ')[0],
      orientation: pr.orientation ?? 'white',
      turnColor: t,
      check: inCheck(fen) ? t : false,
      lastMove: pr.lastMove ? ([pr.lastMove.slice(0, 2), pr.lastMove.slice(2, 4)] as Key[]) : undefined,
      movable: {
        free: false,
        color: canMove ? (mov === 'both' ? 'both' : t) : undefined,
        dests: canMove ? (dests(fen) as Map<Key, Key[]>) : new Map(),
        showDests: true
      },
      drawable: {
        enabled: true,
        autoShapes: (pr.arrows ?? []).map(
          (a): DrawShape => ({ orig: a.from as Key, dest: a.to as Key | undefined, brush: a.brush ?? 'green' })
        )
      }
    } as const;
  };

  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, {
      ...config(),
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
      coordinates: true,
      blockTouchScroll: true,
      movable: {
        ...config().movable,
        events: {
          after: (orig: Key, dest: Key) => {
            const pr = propsRef.current;
            const pos = position(pr.fen);
            const piece = pos.board.get(parseSquare(orig)!);
            if (piece?.role === 'pawn' && (dest[1] === '8' || dest[1] === '1')) {
              setPromo({ orig, dest, color: piece.color });
              return;
            }
            pr.onMove?.(boardMoveToUci(pr.fen, orig, dest));
          }
        }
      }
    });
    return () => api.current?.destroy();
  }, []);

  useEffect(() => {
    if (!api.current) return;
    const c = config();
    api.current.set({ ...c, movable: { ...c.movable } });
    api.current.setAutoShapes(c.drawable.autoShapes);
  }, [p.fen, p.orientation, p.movable, p.lastMove, JSON.stringify(p.arrows ?? [])]);

  const choose = (role: string) => {
    if (!promo) return;
    const uci = promo.orig + promo.dest + role;
    setPromo(null);
    propsRef.current.onMove?.(uci);
  };

  return (
    <div class="board-wrap">
      <div class="cg-board" ref={el} />
      {promo && (
        <div class="promo" onClick={() => { setPromo(null); api.current?.set(config()); }}>
          <div class="promo-box" onClick={(e) => e.stopPropagation()}>
            {(['q', 'r', 'b', 'n'] as const).map((r) => (
              <button class={`promo-piece ${promo.color} ${r}`} onClick={() => choose(r)} aria-label={r}>
                {promo.color === 'white' ? { q: '♕', r: '♖', b: '♗', n: '♘' }[r] : { q: '♛', r: '♜', b: '♝', n: '♞' }[r]}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
