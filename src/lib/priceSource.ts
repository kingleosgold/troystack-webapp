import { whenET } from './text';

/**
 * The feeds the API reads prices from, by the name it gives them. Yahoo
 * Finance's quotes are the front-month COMEX and NYMEX futures contracts, so
 * the line says so rather than calling them spot.
 */
const FEEDS: Record<string, string> = {
  yahoo_finance: 'Front-month futures via Yahoo Finance',
  metalpriceapi: 'Spot via MetalpriceAPI',
};

/**
 * One plain line saying where the prices on screen came from and when the
 * feed last answered with them, such as "Front-month futures via Yahoo
 * Finance. Updated 6:41 AM ET." The time is the feed's own, `quotedAt`, since
 * the API's `timestamp` moves on every try, failed ones included. A price held
 * after every feed missed says when it was last read and names no feed. The
 * built-in prices, never read from a feed, get no line at all.
 */
export function priceSourceLine(spot: { source?: string; timestamp: string; quotedAt?: string | null }, now = new Date()): string {
  const raw = (spot.source ?? '').trim();
  const fridayClose = /\(friday-close\)\s*$/.test(raw);
  const base = raw.replace(/\s*\(friday-close\)\s*$/, '');
  if (base === 'static-fallback' || spot.quotedAt === null) return '';
  const when = whenET(spot.quotedAt ?? spot.timestamp, now);
  const feed = FEEDS[base];
  if (!feed) return when ? `Last read ${when}.` : '';
  const lead = fridayClose ? `Friday's close, ${feed.charAt(0).toLowerCase()}${feed.slice(1)}.` : `${feed}.`;
  return when ? `${lead} ${fridayClose ? 'Read' : 'Updated'} ${when}.` : lead;
}
