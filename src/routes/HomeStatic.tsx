// The home page as the build writes it into index.html, read by search
// engines, AI crawlers and link previews that don't run JavaScript, and seen
// by a visitor for the moment before the app loads and replaces it. It holds
// nothing that goes stale between deploys except dated Signal items, so it
// never shows a price. Live prices, the stack and the chat come with the app.
import { Link } from 'react-router-dom';
import { goldPagePlans } from '../lib/checkout';
import { GOLD } from '../lib/appStore';
import { Card, LinkButton, SectionHeader } from '../ui/primitives';
import { HomeIntro, ToolsSection } from './homeParts';

export type HomeStaticItem = { slug: string; title: string; date: string };
export type HomeStaticTake = HomeStaticItem & { line: string; excerpt: string };
export type HomeStaticData = { take: HomeStaticTake | null; headlines: HomeStaticItem[] };

const ASKS = ['What moved gold and silver today?', 'What is the gold to silver ratio telling us right now?', "What is pre-1965 junk silver worth at today's spot?"];

export default function HomeStatic({ take, headlines }: HomeStaticData) {
  const plans = goldPagePlans().map((p) => `${p.price} ${p.per}`);
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-6 sm:pt-8">
      {/* Holds the line the app fills with the greeting, so nothing moves when it mounts. */}
      <HomeIntro above={<div className="text-[13px] text-fg-3" aria-hidden="true">&nbsp;</div>} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {take && (
            <Card className="p-5 sm:p-6">
              <div className="text-[13px] font-semibold text-gold">Troy's take</div>
              <div className="text-[12px] text-fg-3">{take.date}</div>
              <h2 className="mt-4 text-[20px] sm:text-[22px] font-semibold leading-snug tracking-tight text-fg">{take.line || take.title}</h2>
              {take.excerpt && <p className="mt-3 text-[15px] leading-relaxed text-fg-2">{take.excerpt}</p>}
              <div className="mt-5">
                <LinkButton to={`/signal/${take.slug}`} variant="secondary" size="md">Read all of it</LinkButton>
              </div>
            </Card>
          )}
        </div>
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold text-fg">Ask Troy</h2>
          <p className="mt-2 text-[14px] text-fg-2">He follows the metals all day. Ask what moved, what a coin is worth, or how your stack is doing.</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {ASKS.map((q) => (
              <li key={q}>
                <Link to={`/troy?q=${encodeURIComponent(q)}`} rel="nofollow" className="inline-block rounded-full border border-line px-3 py-1.5 text-[12px] font-medium text-fg-2 hover:border-gold hover:text-gold">
                  {q}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {headlines.length > 0 && (
        <Card className="mt-4 px-5 pt-5 pb-3">
          <SectionHeader title="Latest from the Signal" subtitle="News that moves metals, with Troy's read on each" action={<Link to="/signal" className="text-[13px] font-semibold text-gold hover:text-gold-2">See all</Link>} />
          <ul className="divide-y divide-line">
            {headlines.map((a) => (
              <li key={a.slug} className="py-2.5">
                <Link to={`/signal/${a.slug}`} className="group block">
                  <span className="block text-[14px] font-medium text-fg group-hover:text-gold">{a.title}</span>
                  <span className="text-[12px] text-fg-3">{a.date}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <ToolsSection />

      <Card className="mt-8 p-6 sm:p-8">
        <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-gold">TroyStack Gold</div>
        <h2 className="mt-2 text-[22px] font-semibold tracking-tight text-fg leading-tight">More of Troy, on the web and on your iPhone</h2>
        <p className="mt-2 text-[15px] text-fg-2 max-w-2xl">
          Monthly and yearly start with a free {GOLD.trialDays}-day week. Plans are {plans.join(', ')}. The free plan stays free.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <LinkButton to="/gold" size="sm">See Gold</LinkButton>
          <LinkButton to="/app" size="sm" variant="secondary">Get the iPhone app</LinkButton>
        </div>
      </Card>
    </div>
  );
}
