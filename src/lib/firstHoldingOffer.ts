/**
 * The free week offered once, right after an account saves its first
 * holding (ideas item 7, Jon's yes of 12/13). The offer is kept per account
 * in this browser: pending once the first holding lands, done once it's
 * taken up or put away. Storage that's blocked or full just means no card.
 */

const PREFIX = 'troystack:first-holding-offer:';

type OfferState = 'pending' | 'done';

function key(userId: string): string {
  return `${PREFIX}${userId}`;
}

function read(userId: string, store: Storage | undefined): OfferState | null {
  try {
    const v = store?.getItem(key(userId));
    return v === 'pending' || v === 'done' ? v : null;
  } catch {
    return null;
  }
}

function write(userId: string, state: OfferState, store: Storage | undefined): boolean {
  if (!store) return false;
  try {
    store.setItem(key(userId), state);
    return true;
  } catch {
    // storage blocked; the card just doesn't show
    return false;
  }
}

function browserStore(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Called when a save started on an empty stack lands. Marks the offer
 * pending only the first time, so an account that already saw it, or
 * emptied its stack and started again, isn't asked twice.
 */
export function markFirstHolding(userId: string, store: Storage | undefined = browserStore()): boolean {
  if (read(userId, store) !== null) return false;
  return write(userId, 'pending', store);
}

/**
 * Called when the account's stack reads back with holdings in it. An account
 * that already had holdings is never new to its stack, so a later empty
 * stack, say after deleting the last holding, doesn't count as a first one.
 * A pending offer is left alone.
 */
export function markHadHoldings(userId: string, store: Storage | undefined = browserStore()): void {
  if (read(userId, store) === null) void write(userId, 'done', store);
}

/** Whether the card is waiting for this account. */
export function firstHoldingOfferPending(userId: string, store: Storage | undefined = browserStore()): boolean {
  return read(userId, store) === 'pending';
}

/** Taken up or put away. Either way it never shows again for this account here. */
export function closeFirstHoldingOffer(userId: string, store: Storage | undefined = browserStore()): void {
  void write(userId, 'done', store);
}

export const FIRST_HOLDING_REASON = 'Your stack is in. Gold adds its value history day by day and a morning brief from Troy written around it.';
