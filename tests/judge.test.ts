import { describe, it, expect } from 'vitest';
import { winChance, classify, acceptable, unsure, formatScore, moveAccuracy } from '../src/lib/judge';

describe('judge', () => {
  it('win chance is 50 at equality and symmetric', () => {
    expect(winChance({ cp: 0 })).toBeCloseTo(50);
    expect(winChance({ cp: 300 }) + winChance({ cp: -300 })).toBeCloseTo(100);
    expect(winChance({ mate: 3 })).toBe(100);
    expect(winChance({ mate: -2 })).toBe(0);
  });
  it('dropping from +8 to +5 is not a mistake', () => {
    expect(['good', 'inaccuracy']).toContain(classify({ cp: 800 }, { cp: 500 }, true).label);
  });
  it('dropping from +1 to -2 is a blunder', () => {
    expect(classify({ cp: 100 }, { cp: -200 }, true).label).toBe('blunder');
  });
  it('judges from the mover point of view', () => {
    // Black moves, eval goes from -1 (good for black) to +2: black blundered.
    expect(classify({ cp: -100 }, { cp: 200 }, false).label).toBe('blunder');
    // Same swing but White moved: White improved, fine.
    expect(classify({ cp: -100 }, { cp: 200 }, true).label).toBe('good');
  });
  it('a slower mate is not a blunder', () => {
    expect(classify({ mate: 2 }, { mate: 5 }, true).label).toBe('good');
  });
  it('missing a mate for a lost position is a blunder', () => {
    expect(classify({ mate: 2 }, { cp: -300 }, true).label).toBe('blunder');
  });
  it('best move label wins', () => {
    expect(classify({ cp: 0 }, { cp: -50 }, true, true).label).toBe('best');
  });
  it('accepts equally good alternatives and still-winning moves', () => {
    expect(acceptable({ cp: 150 }, { cp: 130 }, true)).toBe(true);
    expect(acceptable({ cp: 1200 }, { cp: 900 }, true)).toBe(true);
    expect(acceptable({ cp: 150 }, { cp: -100 }, true)).toBe(false);
    expect(acceptable({ cp: -150 }, { cp: -130 }, false)).toBe(true);
  });
  it('flags unsure when the label flips between depths', () => {
    const a = classify({ cp: 50 }, { cp: -300 }, true);
    const b = classify({ cp: 50 }, { cp: 20 }, true);
    expect(unsure(a, b)).toBe(true);
    expect(unsure(a, a)).toBe(false);
  });
  it('formats scores', () => {
    expect(formatScore({ cp: 123 })).toBe('+1.2');
    expect(formatScore({ mate: -3 })).toBe('#-3');
  });
  it('accuracy is 100 for no loss and falls with loss', () => {
    expect(moveAccuracy(0)).toBeCloseTo(100, 0);
    expect(moveAccuracy(30)).toBeLessThan(40);
  });
});
