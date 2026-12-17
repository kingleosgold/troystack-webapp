import { describe, expect, it } from 'vitest';
import { priceSourceLine } from './priceSource';

const now = new Date('2026-12-17T15:00:00Z');

describe('the price source line', () => {
  it('names Yahoo Finance futures and the time in ET', () => {
    expect(priceSourceLine({ source: 'yahoo_finance', timestamp: '2026-12-17T11:41:00Z' }, now)).toBe(
      'Front-month futures via Yahoo Finance. Updated 6:41 AM ET.',
    );
  });

  it('names MetalpriceAPI as spot', () => {
    expect(priceSourceLine({ source: 'metalpriceapi', timestamp: '2026-12-17T11:41:00Z' }, now)).toBe(
      'Spot via MetalpriceAPI. Updated 6:41 AM ET.',
    );
  });

  it("calls a weekend's price Friday's close with its date", () => {
    expect(priceSourceLine({ source: 'yahoo_finance (friday-close)', timestamp: '2026-12-11T21:59:00Z' }, now)).toBe(
      "Friday's close, front-month futures via Yahoo Finance. Read Dec 11, 4:59 PM ET.",
    );
  });

  it('gives only the time for a held or unknown price', () => {
    for (const source of ['cached-fallback', 'static-fallback', 'unknown', undefined]) {
      expect(priceSourceLine({ source, timestamp: '2026-12-17T11:41:00Z' }, now)).toBe('Updated 6:41 AM ET.');
    }
  });

  it('says nothing for a time it cannot read', () => {
    expect(priceSourceLine({ source: 'cached-fallback', timestamp: 'nope' }, now)).toBe('');
  });
});
