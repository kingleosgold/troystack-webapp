import { describe, expect, it } from 'vitest';
import { priceSourceLine } from './priceSource';

const now = new Date('2026-12-17T15:00:00Z');

describe('the price source line', () => {
  it('names Yahoo Finance futures and the time the feed answered, in ET', () => {
    expect(
      priceSourceLine({ source: 'yahoo_finance', timestamp: '2026-12-17T11:45:00Z', quotedAt: '2026-12-17T11:41:00Z' }, now),
    ).toBe('Front-month futures via Yahoo Finance. Updated 6:41 AM ET.');
  });

  it('names MetalpriceAPI as spot', () => {
    expect(priceSourceLine({ source: 'metalpriceapi', timestamp: '2026-12-17T11:41:00Z', quotedAt: '2026-12-17T11:41:00Z' }, now)).toBe(
      'Spot via MetalpriceAPI. Updated 6:41 AM ET.',
    );
  });

  it('falls back to the timestamp when the API sends no quote time', () => {
    expect(priceSourceLine({ source: 'yahoo_finance', timestamp: '2026-12-17T11:41:00Z' }, now)).toBe(
      'Front-month futures via Yahoo Finance. Updated 6:41 AM ET.',
    );
  });

  it("calls a weekend's price Friday's close with its date", () => {
    expect(
      priceSourceLine({ source: 'yahoo_finance (friday-close)', timestamp: '2026-12-12T15:00:00Z', quotedAt: '2026-12-11T21:59:00Z' }, now),
    ).toBe("Friday's close, front-month futures via Yahoo Finance. Read Dec 11, 4:59 PM ET.");
  });

  it("names the day a holiday weekend's close was read, Thursday before a Friday Christmas", () => {
    expect(
      priceSourceLine({ source: 'yahoo_finance (friday-close)', timestamp: '2026-12-26T15:00:00Z', quotedAt: '2026-12-24T21:30:00Z' }, new Date('2026-12-26T15:00:00Z')),
    ).toBe("Thursday's close, front-month futures via Yahoo Finance. Read Dec 24, 4:30 PM ET.");
  });

  it('calls a close read on a weekend the last close', () => {
    expect(
      priceSourceLine({ source: 'yahoo_finance (friday-close)', timestamp: '2026-12-26T15:00:00Z', quotedAt: '2026-12-26T15:00:00Z' }, new Date('2026-12-26T16:00:00Z')),
    ).toBe('Last close, front-month futures via Yahoo Finance. Read 10:00 AM ET.');
  });

  it("names the day by New York's calendar, not UTC's", () => {
    // 8 PM ET Thursday is 1 AM Friday in UTC.
    expect(
      priceSourceLine({ source: 'yahoo_finance (friday-close)', timestamp: '2026-12-25T01:00:00Z', quotedAt: '2026-12-25T01:00:00Z' }, now),
    ).toBe("Thursday's close, front-month futures via Yahoo Finance. Read Dec 24, 8:00 PM ET.");
  });

  it('says when a held price was last read, not when the API last tried, and names no feed', () => {
    expect(
      priceSourceLine({ source: 'cached-fallback', timestamp: '2026-12-17T16:41:00Z', quotedAt: '2026-12-17T14:00:00Z' }, new Date('2026-12-17T16:45:00Z')),
    ).toBe('Last read 9:00 AM ET.');
    expect(
      priceSourceLine({ source: 'cached-fallback (friday-close)', timestamp: '2026-12-12T15:00:00Z', quotedAt: '2026-12-10T20:00:00Z' }, now),
    ).toBe('Last read Dec 10, 3:00 PM ET.');
  });

  it('gives no line for built-in prices or prices never quoted', () => {
    expect(priceSourceLine({ source: 'static-fallback', timestamp: '2026-12-17T11:41:00Z', quotedAt: null }, now)).toBe('');
    expect(priceSourceLine({ source: 'static-fallback (friday-close)', timestamp: '2026-12-17T11:41:00Z' }, now)).toBe('');
    expect(priceSourceLine({ source: 'yahoo_finance', timestamp: '2026-12-17T11:41:00Z', quotedAt: null }, now)).toBe('');
  });

  it('says nothing for a time it cannot read', () => {
    expect(priceSourceLine({ source: 'cached-fallback', timestamp: 'nope' }, now)).toBe('');
  });
});
