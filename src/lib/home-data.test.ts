import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS shared with the build
import { homeData } from '../../scripts/home-data.mjs';

const recap = (slug: string, at: string, extra: Record<string, unknown> = {}) => ({
  slug,
  title: `Recap ${slug}`,
  is_stack_signal: true,
  published_at: at,
  troy_one_liner: 'Gold held its ground while silver ran ahead of it today.',
  troy_commentary: '**Silver** led the day — gold followed.',
  ...extra,
});
const news = (slug: string, at: string, title = `News ${slug}`) => ({ slug, title, is_stack_signal: false, published_at: at });

describe('homeData', () => {
  it("takes the newest recap as Troy's take and the next five news items as headlines", () => {
    const list = [
      news('n1', '2026-12-15T13:00:00Z'),
      recap('r1', '2026-12-15T12:00:00Z'),
      news('n2', '2026-12-15T11:00:00Z'),
      recap('r0', '2026-12-14T12:00:00Z'),
      ...['n3', 'n4', 'n5', 'n6'].map((s, i) => news(s, `2026-12-1${4 - (i % 2)}T10:00:00Z`)),
    ];
    const data = homeData(list);
    expect(data.take.slug).toBe('r1');
    expect(data.take.date).toBe('Tuesday, December 15, 2026');
    expect(data.headlines.map((h: { slug: string }) => h.slug)).toEqual(['n1', 'n2', 'n3', 'n4', 'n5']);
  });

  it('writes no em dash and drops markdown from the excerpt', () => {
    const data = homeData([recap('r1', '2026-12-15T12:00:00Z'), news('n1', '2026-12-15T13:00:00Z', 'Gold — up again')]);
    const text = JSON.stringify(data);
    expect(text).not.toContain('—');
    expect(data.take.excerpt).toBe('Silver led the day, gold followed.');
    expect(data.headlines[0].title).toBe('Gold, up again');
  });

  it('dates in Eastern time, so a late evening recap keeps its own day', () => {
    const data = homeData([recap('late', '2026-12-16T02:30:00Z')]);
    expect(data.take.date).toBe('Tuesday, December 15, 2026');
  });

  it('skips items with an unsafe slug or no title, and has no take without a recap', () => {
    const data = homeData([news('../x', '2026-12-15T13:00:00Z'), { slug: 'blank', title: '', published_at: '2026-12-15T13:00:00Z' }, news('ok', 'not a date')]);
    expect(data.take).toBeNull();
    expect(data.headlines).toEqual([{ slug: 'ok', title: 'News ok', date: '' }]);
  });

  it('falls back to the title when the one-liner is too short to use', () => {
    const data = homeData([recap('r1', '2026-12-15T12:00:00Z', { troy_one_liner: 'Up.' })]);
    expect(data.take.line).toBe('');
    expect(data.take.title).toBe('Recap r1');
  });
});
