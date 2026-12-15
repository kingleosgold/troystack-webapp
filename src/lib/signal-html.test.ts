import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JS Vercel function
import handler from '../../api/signal-html.js';

const HOME = '<html><head><title>TroyStack</title></head><body><div id="root"><h1>Your gold and silver, valued live, with Troy on call</h1></div></body></html>';
const SHELL = '<html><head><title>TroyStack</title><meta name="description" content="home" /><link rel="canonical" href="https://troystack.com/" /><meta property="og:url" content="x" /><meta property="og:title" content="x" /><meta property="og:description" content="x" /><meta property="og:image" content="x" /><meta property="og:type" content="website" /><meta name="twitter:title" content="x" /><meta name="twitter:description" content="x" /><meta name="twitter:image" content="x" /></head><body></body></html>';

type Upstream = (url: string) => Promise<Response> | Response;

function run(slug: string, upstream: Upstream) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.startsWith('https://troystack.com/')) {
      return new Response(url.endsWith('/404.html') ? '<title>Page not found</title>' : url.endsWith('/_shell') ? SHELL : HOME, { status: 200 });
    }
    return upstream(url);
  }));
  const res = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    body: '',
    setHeader(k: string, v: string) { this.headers[k] = v; },
    end(b: string) { this.body = b; },
  };
  // req.query is Vercel's url.parse() getter, so the handler must read req.url instead.
  const req = {
    url: `/api/signal-html?${new URLSearchParams({ slug })}`,
    get query(): never { throw new Error('req.query read'); },
    headers: { host: 'troystack.com', 'x-forwarded-proto': 'https' },
  };
  return (handler(req, res) as Promise<void>).then(() => res);
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('signal-html', () => {
  it('fills in the article and caches for five minutes', async () => {
    const res = await run('gold-2026-10-20', () => json({ article: { slug: 'gold-2026-10-20', title: 'Gold — higher', troy_one_liner: 'Central banks keep buying gold every single month', troy_commentary: 'Long body.' } }));
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('public, max-age=300');
    expect(res.body).toContain('<title>Gold, higher | TroyStack</title>');
    expect(res.body).toContain('<meta name="description" content="Central banks keep buying gold every single month" />');
    expect(res.body).toContain('<link rel="canonical" href="https://troystack.com/signal/gold-2026-10-20" />');
  });

  it("builds on the bare shell, not the home page's copy in index.html", async () => {
    const res = await run('gold-2026-10-20', () => json({ article: { slug: 'gold-2026-10-20', title: 'Gold', troy_commentary: 'Body.' } }));
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('valued live, with Troy on call');
    const down = await run('gold-2026-10-21', () => json({ error: 'boom' }, 500));
    expect(down.body).not.toContain('valued live, with Troy on call');
  });

  it('keeps a news item out of the index and lets a recap in', async () => {
    const news = await run('gold-2026-10-20', () => json({ article: { slug: 'gold-2026-10-20', title: 'Gold', troy_commentary: 'Body.' } }));
    expect(news.body).toContain('<meta name="robots" content="noindex, follow" />');
    const recap = await run('stack-signal-2026-10-20', () => json({ article: { slug: 'stack-signal-2026-10-20', title: 'The Stack Signal', is_stack_signal: true, troy_commentary: 'Body.' } }));
    expect(recap.statusCode).toBe(200);
    expect(recap.body).not.toContain('noindex');
  });

  it("keeps a news item folded into its day's recap on its own page, since the app's recap doesn't show it", async () => {
    const res = await run('fed-2026-10-08', () => json({ article: { slug: 'fed-2026-10-08', title: 'Fed', home_slug: 'stack-signal-2026-10-08' } }));
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<meta name="robots" content="noindex, follow" />');
  });

  it('skips a one-liner cut to a word or two', async () => {
    const res = await run('fed-2026-10-08', () => json({ article: { slug: 'fed-2026-10-08', title: 'Fed minutes', troy_one_liner: 'Gold shines as', troy_commentary: 'Gold fell after the minutes.' } }));
    expect(res.body).toContain('<meta name="description" content="Gold fell after the minutes." />');
    expect(res.body).not.toContain('Gold shines as');
  });

  it('answers 404 for a slug the API does not know', async () => {
    const res = await run('nope', () => json({ error: 'not found' }, 404));
    expect(res.statusCode).toBe(404);
    expect(res.headers['Cache-Control']).toBe('no-store');
  });

  it('keeps crawlers off the plain 404 page used when the site 404 cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.startsWith('https://troystack.com/')
      ? new Response('no', { status: 500 })
      : json({ error: 'not found' }, 404))));
    const res = {
      statusCode: 0,
      headers: {} as Record<string, string>,
      body: '',
      setHeader(k: string, v: string) { this.headers[k] = v; },
      end(b: string) { this.body = b; },
    };
    await (handler({ url: '/api/signal-html?slug=nope', headers: { host: 'troystack.com', 'x-forwarded-proto': 'https' } }, res) as Promise<void>);
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain("That page isn't here");
    expect(res.body).toContain('<meta name="robots" content="noindex, follow" />');
    expect(res.headers['Cache-Control']).toBe('no-store');
  });

  it("answers 404 without asking the API when a visitor's own ?slug= repeats the address's", async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      return url.startsWith('https://troystack.com/') ? new Response(SHELL) : json({ error: 'not found' }, 404);
    }));
    const res = {
      statusCode: 0,
      headers: {} as Record<string, string>,
      body: '',
      setHeader(k: string, v: string) { this.headers[k] = v; },
      end(b: string) { this.body = b; },
    };
    await (handler({ url: '/api/signal-html?slug=fed-2026-10-08&slug=other-2026-10-08', headers: { host: 'troystack.com', 'x-forwarded-proto': 'https' } }, res) as Promise<void>);
    expect(res.statusCode).toBe(404);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(calls.some((u) => u.includes('fed-2026-10-08') || u.includes('other-2026-10-08'))).toBe(false);
  });

  it('answers a retryable 503 that is never cached when the API fails', async () => {
    const failures: Upstream[] = [
      () => json({ error: 'boom' }, 500),
      () => new Response('not json', { status: 200 }),
      () => { throw new Error('timeout'); },
    ];
    for (const upstream of failures) {
      const res = await run('gold-2026-10-20', upstream);
      expect(res.statusCode).toBe(503);
      expect(res.headers['Cache-Control']).toBe('no-store');
      expect(res.headers['Retry-After']).toBe('60');
      expect(res.body).toBe(SHELL);
    }
  });
});

describe('signal-html with odd article text', () => {
  it("keeps a $ in the title as text and takes the API's slug for the canonical", async () => {
    const res = await run('Gold-2026-10-20', () => json({ article: { slug: 'gold-2026-10-20', title: "Gold at $' and $& and $`", troy_commentary: 'Body.' } }));
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("<title>Gold at $' and $&amp; and $` | TroyStack</title>");
    expect(res.body).toContain('<link rel="canonical" href="https://troystack.com/signal/gold-2026-10-20" />');
  });
});
