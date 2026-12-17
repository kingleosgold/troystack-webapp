import { whenET } from './text';

/**
 * The feeds the API reads prices from, by the name it gives them. Yahoo
 * Finance's quotes are the front-month COMEX and NYMEX futures contracts, so
 * the line says so rather than calling them spot. A feed not named here, the
 * last price held when every feed missed or the built-in fallback, gets no
 * name, only its time.
 */
const FEEDS: Record<string, string> = {
  yahoo_finance: 'front-month futures via Yahoo Finance',
  metalpriceapi: 'spot via MetalpriceAPI',
};

/**
 * One plain line saying where the prices on screen came from and when they
 * were read, such as "Front-month futures via Yahoo Finance. Updated 6:41 AM ET."
 * A weekend's Friday close says it's the last close.
 */
export function priceSourceLine(spot: { source?: string; timestamp: string }, now = new Date()): string {
  const raw = (spot.source ?? '').trim();
  const fridayClose = /\(friday-close\)\s*$/.test(raw);
  const feed = FEEDS[raw.replace(/\s*\(friday-close\)\s*$/, '')];
  const when = whenET(spot.timestamp, now);
  const parts: string[] = [];
  if (feed) parts.push(`${fridayClose ? "Friday's close, " : ''}${feed}.`.replace(/^./, (c) => c.toUpperCase()));
  else if (fridayClose) parts.push("Friday's close.");
  if (when) parts.push(`${fridayClose ? 'Read' : 'Updated'} ${when}.`);
  return parts.join(' ');
}
