import { useEffect, useState } from 'preact/hooks';

/** Load async data once (or when deps change). */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []): [T | undefined, () => void, Error | null] {
  const [value, setValue] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fn().then(
      (v) => live && setValue(v),
      (e) => live && setError(e)
    );
    return () => {
      live = false;
    };
  }, [...deps, tick]);
  return [value, () => setTick((t) => t + 1), error];
}

export function pct(n: number, d: number): string {
  return d ? `${Math.round((100 * n) / d)}%` : '–';
}
