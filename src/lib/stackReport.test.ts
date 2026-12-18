import { describe, expect, it } from 'vitest';
import { preparedLine, reportRows, reportTitle } from './stackReport';
import type { Holding } from '../types/holding';

function holding(over: Partial<Holding>): Holding {
  return {
    id: 'h',
    metal: 'silver',
    type: 'American Silver Eagle',
    weight: 1,
    weightUnit: 'oz',
    quantity: 10,
    purchasePrice: 35,
    purchaseDate: '2026-01-15',
    createdAt: '2026-01-15T00:00:00Z',
    updatedAt: '2026-01-15T00:00:00Z',
    ...over,
  };
}

const SPOT = { gold: 4000, silver: 50, platinum: 1600, palladium: 1100 };

describe('printed stack report', () => {
  it('lists gold first, then silver, and by value within a metal', () => {
    const rows = reportRows(
      [
        holding({ id: 'a', metal: 'silver', quantity: 1 }),
        holding({ id: 'b', metal: 'gold', weight: 0.1, quantity: 1, purchasePrice: 300 }),
        holding({ id: 'c', metal: 'silver', quantity: 20 }),
        holding({ id: 'd', metal: 'palladium', quantity: 1, purchasePrice: 1000 }),
      ],
      SPOT,
    );
    expect(rows.map((r) => r.id)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('values a line with the same math as My Stack, taxes, shipping and the app override included', () => {
    const [r] = reportRows([holding({ taxes: 10, shipping: 5 })], SPOT);
    expect(r.oz).toBe(10);
    expect(r.value).toBe(500);
    expect(r.cost).toBe(365);
    expect(r.gain).toBe(135);
    const [o] = reportRows([holding({ costBasisOverride: 400 })], SPOT);
    expect(o.cost).toBe(400);
    expect(o.gain).toBe(100);
  });

  it("doesn't call the whole value a gain when no cost was recorded", () => {
    const [r] = reportRows([holding({ purchasePrice: 0 })], SPOT);
    expect(r.cost).toBe(0);
    expect(r.gain).toBeNull();
  });

  it('dates the file name in New York time', () => {
    expect(reportTitle(new Date('2026-12-18T03:00:00Z'))).toBe('TroyStack stack report 2026-12-17');
  });

  it('prints the full date and time in New York, so a paper copy keeps the day', () => {
    expect(preparedLine(new Date('2026-12-18T03:30:00Z'))).toBe('Prepared December 17, 2026, 10:30 PM ET');
  });
});
