// Pieces of the home page that read no live data, shared by the app's Home
// and by the static copy the build writes into index.html (HomeStatic), so a
// visitor sees the same words before and after the app loads.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Calculator, Coins, LineChart, Scale, TrendingUp, Warehouse } from 'lucide-react';
import { LinkButton } from '../ui/primitives';

const HOME_HEADLINE = 'Your gold and silver, valued live, with Troy on call';
const HOME_PITCH = "Track every coin and bar at today's spot, and ask Troy what moved the market. Free, no account needed to start.";

/** The page's heading, pitch and first two buttons. `above` is the line over the heading, which only the live app shows. */
export function HomeIntro({ above }: { above?: ReactNode }) {
  return (
    <header className="mb-6">
      {above}
      <h1 className="mt-1 text-[28px] sm:text-[34px] font-semibold tracking-tight text-fg leading-tight">{HOME_HEADLINE}</h1>
      <p className="mt-1.5 text-[15px] text-fg-2 max-w-2xl">{HOME_PITCH}</p>
      <p className="mt-1.5 text-[14px] text-fg-3">Troy reads the market every day.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <LinkButton to="/stack?add=1">Add your first coin</LinkButton>
        <LinkButton to="/troy" variant="secondary">Ask Troy</LinkButton>
      </div>
    </header>
  );
}

const TOOLS = [
  { to: '/tools/melt', title: 'Melt value', body: 'What any coin or bar is worth at spot', icon: <Coins size={18} /> },
  { to: '/tools/junk-silver', title: 'Junk silver', body: 'Pre-1965 dimes, quarters and halves', icon: <Scale size={18} /> },
  { to: '/tools/what-if', title: 'What if', body: 'Your stack at the prices you pick', icon: <TrendingUp size={18} /> },
  { to: '/tools/stacking-history', title: 'Stacking history', body: 'Monthly buying, back to the 1970s', icon: <LineChart size={18} /> },
  { to: '/tools/ratio', title: 'Gold/silver ratio', body: 'Where it sits against history', icon: <Calculator size={18} /> },
  { to: '/vault', title: 'Vault Watch', body: 'COMEX registered and eligible metal', icon: <Warehouse size={18} /> },
];

export function ToolsSection() {
  return (
    <section className="mt-8" aria-labelledby="tools-heading">
      <div className="flex items-end justify-between mb-3">
        <h2 id="tools-heading" className="text-[15px] font-semibold text-fg">Tools</h2>
        <Link to="/tools" className="text-[13px] font-semibold text-gold hover:text-gold-2">All tools</Link>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {TOOLS.map((t) => (
          <Link key={t.to} to={t.to} className="group rounded-2xl border border-line bg-surface p-4 hover:border-line-strong hover:bg-surface-2 transition-colors">
            <span className="text-gold" aria-hidden="true">{t.icon}</span>
            <div className="mt-2 text-[14px] font-semibold text-fg group-hover:text-gold transition-colors">{t.title}</div>
            <div className="text-[12px] text-fg-3 mt-0.5">{t.body}</div>
          </Link>
        ))}
      </div>
    </section>
  );
}
