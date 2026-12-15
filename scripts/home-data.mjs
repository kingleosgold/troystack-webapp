// What the home page's static copy shows, worked out from the Signal list
// the build already reads. Kept apart from prerender.mjs so tests can call it.
import { isRecap, plainDashes, usableOneLiner } from '../api/_lib/signal-text.js';

export function plainExcerpt(text, max = 160) {
  const plain = String(text || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\s+/g, ' ').trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > max * 0.6 ? lastSpace : max).replace(/[,;:.\s]+$/, '')}…`;
}

const etDate = (value) => {
  const d = new Date(value || '');
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
};

/** What the home page's static copy shows, from the Signal list the build already read. */
export function homeData(articles) {
  const usable = articles.filter((a) => /^[a-z0-9-]{1,120}$/i.test(String(a.slug || '')) && plainDashes(a.title));
  const item = (a) => ({ slug: String(a.slug), title: plainDashes(a.title), date: etDate(a.published_at || a.created_at) });
  const recap = usable.find((a) => isRecap(a));
  const take = recap
    ? { ...item(recap), line: plainDashes(usableOneLiner(recap.troy_one_liner)), excerpt: plainExcerpt(plainDashes(recap.troy_commentary || ''), 650) }
    : null;
  const headlines = usable.filter((a) => !isRecap(a)).slice(0, 5).map(item);
  return { take, headlines };
}

