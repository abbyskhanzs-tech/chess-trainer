import { describe, it, expect } from 'vitest';
import { newSrs, schedule, gradeFor, Rating } from '../src/lib/srs';

describe('scheduler', () => {
  it('pushes a correct card further out and brings a failed one back soon', () => {
    const now = new Date('2026-12-18T10:00:00Z');
    let c = newSrs(now);
    c = schedule(c, Rating.Good, now);
    const good = schedule(c, Rating.Good, new Date(c.due));
    const again = schedule(c, Rating.Again, new Date(c.due));
    expect(+new Date(good.due)).toBeGreaterThan(+new Date(again.due));
    expect(+new Date(again.due) - +new Date(c.due)).toBeLessThan(864e5);
  });
  it('grades from correctness and time', () => {
    expect(gradeFor(false, 1000)).toBe(Rating.Again);
    expect(gradeFor(true, 3000)).toBe(Rating.Easy);
    expect(gradeFor(true, 20000)).toBe(Rating.Good);
    expect(gradeFor(true, 20000, true)).toBe(Rating.Hard);
  });
});
