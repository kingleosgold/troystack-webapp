import { describe, expect, it } from 'vitest';
import { MARKET_POOL, STACK_CHIP, STACK_POOL, localDay, rotate, troyStarters } from './troyStarters';

// Monday 12/21/2026 noon ET is open. Saturday 12/19/2026 noon ET is closed.
const OPEN = new Date('2026-12-21T17:00:00Z');
const CLOSED = new Date('2026-12-19T17:00:00Z');

describe('troyStarters', () => {
  it('rotates the same way as the app', () => {
    const pool = [0, 1, 2, 3, 4, 5, 6, 7];
    expect(rotate(pool, 0, 3)).toEqual([0, 1, 2]);
    expect(rotate(pool, 1, 3)).toEqual([3, 4, 5]);
    expect(rotate(pool, 7, 3)).toEqual([6, 7, 0]); // 21 + 1 = 22, 22 % 8 = 6
    expect(rotate([], 3, 2)).toEqual([]);
    expect(rotate(pool, 3, 0)).toEqual([]);
    expect(rotate([1, 2], 5, 4)).toHaveLength(2);
  });

  it('reads a bad date as day 0', () => {
    expect(localDay(new Date('nope'))).toBe(0);
  });

  it('gives a stack How is my stack first and two questions on metals it holds', () => {
    for (let d = 0; d < 14; d++) {
      const now = new Date(OPEN.getTime() + d * 86400000);
      const chips = troyStarters({ hasStack: true, heldMetals: ['silver'], now });
      expect(chips[0]).toBe(STACK_CHIP);
      expect(chips).toHaveLength(3);
      for (const c of chips.slice(1)) {
        expect(STACK_POOL).toContain(c);
        expect(c.metal === undefined || c.metal === 'silver').toBe(true);
      }
    }
  });

  it('gives guests and empty stacks three market questions with no weekend ones while open', () => {
    const chips = troyStarters({ hasStack: false, now: OPEN });
    expect(chips).toHaveLength(3);
    for (const c of chips) {
      expect(MARKET_POOL).toContain(c);
      expect(c.closed).toBeUndefined();
    }
    // A stack flag with nothing held still reads as an empty stack.
    expect(troyStarters({ hasStack: true, heldMetals: [], now: OPEN })).toEqual(chips);
  });

  it('leads with the week and drops today questions while closed', () => {
    const chips = troyStarters({ hasStack: false, now: CLOSED });
    expect(chips).toHaveLength(3);
    expect(chips[0].label).toBe('Metals this week');
    expect(chips.some((c) => c.open)).toBe(false);
  });

  it('changes the set from one day to the next', () => {
    const a = troyStarters({ hasStack: false, now: OPEN }).map((c) => c.label);
    const b = troyStarters({ hasStack: false, now: new Date(OPEN.getTime() + 86400000) }).map((c) => c.label);
    expect(a).not.toEqual(b);
  });

  it('carries no em dash', () => {
    for (const c of [...STACK_POOL, ...MARKET_POOL, STACK_CHIP]) expect(`${c.label}${c.q}`).not.toMatch(/\u2014/);
  });
});
