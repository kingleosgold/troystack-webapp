import { describe, expect, it } from 'vitest';
import { closeFirstHoldingOffer, firstHoldingOfferPending, markFirstHolding, markHadHoldings } from './firstHoldingOffer';

function memoryStore(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

const blocked: Storage = {
  length: 0,
  clear: () => {},
  getItem: () => {
    throw new Error('blocked');
  },
  key: () => null,
  removeItem: () => {},
  setItem: () => {
    throw new Error('blocked');
  },
};

describe('first holding offer', () => {
  it('is pending after the first holding and gone once closed', () => {
    const s = memoryStore();
    expect(firstHoldingOfferPending('u1', s)).toBe(false);
    expect(markFirstHolding('u1', s)).toBe(true);
    expect(firstHoldingOfferPending('u1', s)).toBe(true);
    closeFirstHoldingOffer('u1', s);
    expect(firstHoldingOfferPending('u1', s)).toBe(false);
  });

  it('never comes back for an account that already had it', () => {
    const s = memoryStore();
    markFirstHolding('u1', s);
    closeFirstHoldingOffer('u1', s);
    expect(markFirstHolding('u1', s)).toBe(false);
    expect(firstHoldingOfferPending('u1', s)).toBe(false);
  });

  it('never comes for an account seen with holdings, and leaves a pending one alone', () => {
    const s = memoryStore();
    markHadHoldings('u1', s);
    expect(markFirstHolding('u1', s)).toBe(false);
    expect(firstHoldingOfferPending('u1', s)).toBe(false);
    markFirstHolding('u2', s);
    markHadHoldings('u2', s);
    expect(firstHoldingOfferPending('u2', s)).toBe(true);
  });

  it('keeps each account apart', () => {
    const s = memoryStore();
    markFirstHolding('u1', s);
    expect(firstHoldingOfferPending('u2', s)).toBe(false);
  });

  it('shows nothing when storage is blocked', () => {
    expect(markFirstHolding('u1', blocked)).toBe(false);
    expect(firstHoldingOfferPending('u1', blocked)).toBe(false);
    expect(() => closeFirstHoldingOffer('u1', blocked)).not.toThrow();
  });
});
