/**
 * Starter prompts in Troy's empty chat, kept the same as the app's
 * (troystack-mobile, mobile-app/src/utils/troyStarters.js) so a question
 * offered on the phone is offered here on the same day.
 *
 * The chips rotate once per calendar day on the visitor's own date, so a set
 * stays put while someone is reading it and a new one is there tomorrow. A
 * signed-in stack keeps "How's my stack?" first and gets two questions from a
 * pool about its own metals. A question about one metal shows only when that
 * metal is held. Guests and empty stacks get market questions, and while the
 * market is closed for the weekend "today" questions give way to the week.
 *
 * Today's brief and Scan a receipt aren't questions, so the page places them
 * itself around these chips.
 */
import type { Metal } from '../types/holding';
import { marketsClosedET } from './market';

export type StarterChip = { label: string; q: string; metal?: Metal; open?: boolean; closed?: boolean };

const send = (label: string, q: string, extra: Partial<StarterChip> = {}): StarterChip => ({ label, q, ...extra });

export const STACK_CHIP: StarterChip = send("How's my stack?", "How's my stack performing?");

/** Questions about the user's own stack. `metal` limits one to stacks holding it. */
export const STACK_POOL: StarterChip[] = [
  send('Gold/Silver Ratio', 'Analyze my gold-to-silver ratio'),
  send('Purchasing Power', 'What can my stack buy in real terms? Show me purchasing power.'),
  send('Paid vs spot', "How does what I paid compare with today's spot prices?"),
  send('My biggest mover', 'Which of my holdings moved the most this week?'),
  send('My gold', 'How has the gold in my stack done this month?', { metal: 'gold' }),
  send('My silver', 'How has the silver in my stack done this month?', { metal: 'silver' }),
  send('My platinum', 'How has the platinum in my stack done this month?', { metal: 'platinum' }),
  send('My palladium', 'How has the palladium in my stack done this month?', { metal: 'palladium' }),
];

/** Market questions. `open` ones read "today" and `closed` ones stand in for them over the weekend. */
export const MARKET_POOL: StarterChip[] = [
  send("What's moving gold today?", "What's moving gold today?", { open: true }),
  send('Metals this week', 'What happened in precious metals this week?', { closed: true }),
  send('Gold/Silver Ratio', 'What is the gold-to-silver ratio telling us right now?'),
  send('Silver this week', 'How has silver done this week?'),
  send('Coins or bars?', 'For a first buy, what are the trade-offs between coins and bars?'),
  send('Premiums over spot', 'What premium over spot is normal for a 1 oz Silver Eagle?'),
  send('Platinum and palladium', 'How are platinum and palladium doing lately?'),
  send('Gold vs its high', 'How far is gold from its all-time high?'),
];

/** Days since 1970 on the visitor's own calendar, so the rotation turns at local midnight. A bad date is day 0. */
export function localDay(now: Date = new Date()): number {
  const t = now instanceof Date ? now.getTime() : NaN;
  if (!Number.isFinite(t)) return 0;
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
}

/**
 * `count` items from `pool`, starting at the day's slot and wrapping. The
 * start moves `count` places a day and drifts one more place each week, the
 * same arithmetic as the app, so both show the same set on the same day.
 */
export function rotate<T>(pool: T[], day: number, count: number): T[] {
  if (!pool.length || count <= 0) return [];
  const n = Math.min(count, pool.length);
  const raw = day * n + Math.floor(day / 7);
  const start = ((raw % pool.length) + pool.length) % pool.length;
  return Array.from({ length: n }, (_, i) => pool[(start + i) % pool.length]);
}

/** The question chips for Troy's empty chat. */
export function troyStarters({ hasStack, heldMetals = [], now = new Date() }: { hasStack: boolean; heldMetals?: Metal[]; now?: Date }): StarterChip[] {
  const day = localDay(now);
  const held = new Set(heldMetals);
  if (hasStack && held.size > 0) {
    const pool = STACK_POOL.filter((p) => !p.metal || held.has(p.metal));
    return [STACK_CHIP, ...rotate(pool, day, 2)];
  }
  let closed = false;
  try {
    closed = marketsClosedET(now);
  } catch {
    closed = false;
  }
  const lead = closed ? MARKET_POOL.filter((p) => p.closed) : [];
  const pool = closed ? MARKET_POOL.filter((p) => !p.open && !p.closed) : MARKET_POOL.filter((p) => !p.closed);
  return [...lead, ...rotate(pool, day, 3 - lead.length)];
}
