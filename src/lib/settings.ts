// Settings over hard-coding: every threshold the app relies on lives here and
// can be changed from the Settings screen.
import { kvGet, kvSet } from './db';
import { DEFAULT_THRESHOLDS, type Thresholds } from './judge';
import { defaultDepth } from './engine';

export interface Settings {
  chesscomUser: string;
  lichessUser: string;
  /** First-pass engine depth for game review. */
  depth: number;
  /** Extra depth for the second pass on flagged moves. */
  recheckExtra: number;
  thresholds: Thresholds;
  /** Target puzzle success rate (0.85 from the learning-theory rule of thumb). */
  targetSuccess: number;
  /** Seconds per puzzle in fast mode. */
  fastSeconds: number;
  skipBullet: boolean;
  importMax: number;
  sound: boolean;
}

export function defaults(): Settings {
  return {
    chesscomUser: '',
    lichessUser: '',
    depth: defaultDepth(),
    recheckExtra: 4,
    thresholds: { ...DEFAULT_THRESHOLDS },
    targetSuccess: 0.8,
    fastSeconds: 30,
    skipBullet: true,
    importMax: 30,
    sound: true
  };
}

let cached: Settings | null = null;

export async function getSettings(): Promise<Settings> {
  if (!cached) cached = { ...defaults(), ...(await kvGet<Partial<Settings>>('settings', {})) };
  return cached;
}

export async function saveSettings(s: Settings): Promise<void> {
  cached = s;
  await kvSet('settings', s);
}
