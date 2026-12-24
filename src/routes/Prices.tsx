import { lazy, Suspense, useMemo, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useHistory, useSparklines, useSpotMap } from '../hooks/queries';
import { usePageMeta } from '../hooks/usePageMeta';
import { useWebGoldOffer } from '../hooks/useWebGoldOffer';
import { useTrial } from '../contexts/TrialContext';
import SEO from '../lib/seo.json';
import { isMetal, METALS, METAL_LABEL, METAL_SYMBOL, METAL_VAR } from '../lib/metals';
import { money, signedMoney, signedPercent } from '../lib/format';
import { whenET } from '../lib/text';
import type { HistoryRange } from '../lib/marketApi';
import type { Metal } from '../types/holding';
import { cx } from '../lib/cx';
import { PURITIES, WEIGHTS, perGram } from '../lib/purity';
import { ChangeBadge, MarketStatus, PriceSource } from '../ui/Market';
import { AppStoreButton } from '../ui/AppStore';
import { isAndroid } from '../lib/appStore';
import { Button, Card, ErrorNote, LinkButton, Segmented, Skeleton } from '../ui/primitives';
import type { ChartPoint } from '../ui/PriceChart';
import { holdThroughClose } from '../lib/sparkline';

const PriceChart = lazy(() => import('../ui/PriceChart'));

type Range = '24H' | HistoryRange;
const RANGES: Array<{ value: Range; label: string }> = [
  { value: '24H', label: '24H' },
  { value: '1M', label: '1M' },
  { value: '3M', label: '3M' },
  { value: '6M', label: '6M' },
  { value: '1Y', label: '1Y' },
  { value: '5Y', label: '5Y' },
  { value: 'ALL', label: 'All' },
];

const ABOUT: Record<Metal, string> = {
  gold: 'Spot is the price for one troy ounce of gold for immediate delivery, set by trading in the futures and wholesale markets. Coins and bars sell above spot, and that extra is the premium. A troy ounce is 31.1 grams, a little heavier than the ounce on a kitchen scale.',
  silver: 'Spot is the price for one troy ounce of silver for immediate delivery. Physical silver carries a bigger premium than gold, often several dollars an ounce on coins, because it costs about as much to mint and ship as gold does for far less value.',
  platinum: 'Spot is the price for one troy ounce of platinum for immediate delivery. Most platinum goes into catalytic converters and industry, so it moves with car sales and mining supply out of South Africa as much as with gold.',
  palladium: 'Spot is the price for one troy ounce of palladium for immediate delivery. Most of it goes into catalysts for gasoline cars, and most of the supply comes from Russia and South Africa, so the price can swing hard on news from either.',
};

/**
 * The Gold card on a price page. Most visits here come from a search for the
 * price, so this is where a visitor first hears what Gold adds. Only the web
 * free week shows here. An iPhone already has the alerts card's App Store
 * button below, and Android without the free week gets nothing, so this card
 * never doubles an App Store door. It holds its place while the plan loads.
 */
function PricesGoldCard({ label }: { label: string }) {
  const { openTrial } = useTrial();
  const { webGold, pending } = useWebGoldOffer();
  if (pending) {
    return (
      <div aria-hidden="true" data-testid="prices-gold-pending">
        <Card className="mt-4 p-5">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="mt-2.5 h-4 w-full" />
          <Skeleton className="mt-1.5 h-4 w-full" />
          <Skeleton className="mt-1.5 h-4 w-2/3" />
          <Skeleton className="mt-4 h-8 w-56" />
        </Card>
      </div>
    );
  }
  if (!webGold) return null;
  return (
    <Card className="mt-4 p-5">
      <h2 className="text-[15px] font-semibold text-fg">See what your stack is worth at today's {label.toLowerCase()} price</h2>
      <p className="mt-1 text-[14px] text-fg-2">
        Add your coins and bars once and TroyStack values them live, free. Gold adds a brief Troy writes around your stack each morning and 30 questions a day with him. The first week is free if you're new to Gold.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={() => openTrial({ reason: 'Gold adds a morning brief from Troy written around your stack.', campaign: 'webapp-prices' })}>
          Try Gold free for a week
        </Button>
        <LinkButton to="/stack?add=1" variant="secondary" size="sm">
          Start your stack
        </LinkButton>
      </div>
    </Card>
  );
}

function useChartData(metal: Metal, range: Range) {
  const sparks = useSparklines();
  const history = useHistory(range === '24H' ? '1M' : range, range === 'ALL' || range === '5Y' ? 600 : 260, range !== '24H');
  return useMemo(() => {
    if (range === '24H') {
      // Each price comes with the time it was taken, so the chart shows each move when it happened.
      const values = sparks.data?.series[metal] ?? [];
      const times = sparks.data?.times[metal] ?? [];
      const points: ChartPoint[] = values.map((v, i) => ({ t: times[i], v }));
      return { points: holdThroughClose(points), startsLate: false, loading: sparks.isLoading, error: sparks.isError, refetch: sparks.refetch };
    }
    const all = history.data ?? [];
    const points: ChartPoint[] = all
      .map((p) => ({ t: Date.parse(`${p.date}T12:00:00Z`), v: p[metal] }))
      .filter((p) => Number.isFinite(p.t) && p.v > 0);
    // True when the metal's prices begin after the range does, as platinum and palladium's do.
    const startsLate = points.length > 1 && all.length > 0 && points[0].t > Date.parse(`${all[0].date}T12:00:00Z`);
    return { points, startsLate, loading: history.isLoading, error: history.isError, refetch: history.refetch };
  }, [range, metal, sparks.data, sparks.isLoading, sparks.isError, sparks.refetch, history.data, history.isLoading, history.isError, history.refetch]);
}

export default function Prices() {
  const params = useParams<{ metal?: string }>();
  const metal: Metal = isMetal(params.metal) ? params.metal : 'gold';
  const [range, setRange] = useState<Range>('1M');
  const spot = useSpotMap();
  // The App Store can't open on Android, so its alerts card has no button there.
  const android = isAndroid();
  const chart = useChartData(metal, range);

  const label = METAL_LABEL[metal];
  usePageMeta({ ...SEO[`/prices/${metal}` as keyof typeof SEO], canonical: `/prices/${metal}` });

  const stats = useMemo(() => {
    const pts = chart.points;
    if (pts.length < 2) return null;
    const first = pts[0].v;
    const last = pts[pts.length - 1].v;
    const high = Math.max(...pts.map((p) => p.v));
    const low = Math.min(...pts.map((p) => p.v));
    return { change: last - first, pct: first > 0 ? ((last - first) / first) * 100 : 0, high, low };
  }, [chart.points]);

  if (params.metal && !isMetal(params.metal)) return <Navigate to="/prices" replace />;

  const price = spot.data?.prices[metal];
  const priced = spot.priced(metal);
  // Platinum and palladium history only goes back to early 2025, so their
  // longest ranges are measured from there.
  const historyStart = chart.startsLate
    ? new Date(chart.points[0].t).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    : null;
  const ratio = spot.priced('gold') && spot.priced('silver') ? spot.prices.gold / spot.prices.silver : null;

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-6 sm:pt-8">
      <div className="flex gap-2 overflow-x-auto scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
        {METALS.map((m) => (
          <Link
            key={m}
            to={`/prices/${m}`}
            aria-current={m === metal ? 'page' : undefined}
            className={cx(
              'flex shrink-0 items-center gap-2 rounded-full border px-3.5 h-9 text-[13px] font-semibold transition-colors',
              m === metal ? 'border-transparent bg-gold-soft text-gold' : 'border-line text-fg-2 hover:text-fg hover:bg-surface-2',
            )}
          >
            <span className="h-2 w-2 rounded-full" style={{ background: METAL_VAR[m] }} aria-hidden="true" />
            {METAL_LABEL[m]}
          </Link>
        ))}
      </div>

      <header className="mt-5 flex flex-col gap-1">
        <h1 className="text-[15px] font-semibold text-fg-2">
          {label} spot price <span className="text-fg-3 font-medium">· {METAL_SYMBOL[metal]} · USD per troy ounce</span>
        </h1>
        {!spot.live && !spot.isLoading && !spot.refreshing ? (
          <div className="max-w-md">
            <ErrorNote onRetry={() => void spot.refetch()}>
              {spot.stale ? `Prices haven't updated since ${whenET(spot.dataUpdatedAt)}.` : "Live prices didn't load."}
            </ErrorNote>
          </div>
        ) : !spot.live ? (
          <Skeleton className="h-11 w-56" />
        ) : price != null && price > 0 ? (
          <div className="text-[40px] sm:text-[48px] font-semibold tracking-tight text-fg tnum leading-none">{money(price)}</div>
        ) : (
          <div className="max-w-md"><ErrorNote onRetry={() => void spot.refetch()}>There's no live {label.toLowerCase()} price right now.</ErrorNote></div>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1">
          {/* A move needs a price to move from, so a metal with none shows none. */}
          {priced && spot.data && (
            <>
              <ChangeBadge pct={spot.data.changePct[metal]} amount={spot.data.changeAmt[metal]} />
              <span className="text-[13px] text-fg-3">since the last close</span>
            </>
          )}
          <MarketStatus closed={spot.marketsClosed} />
          <PriceSource spot={spot} />
        </div>
      </header>

      <Card className="mt-5 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <Segmented<Range> label="Chart range" value={range} options={RANGES} onChange={setRange} size="sm" />
          {stats && (
            <div className="text-[13px] tnum">
              <span className={cx('font-semibold', stats.change > 0 ? 'text-up' : stats.change < 0 ? 'text-down' : 'text-fg-3')}>
                {signedMoney(stats.change)} ({signedPercent(stats.pct)})
              </span>
              <span className="text-fg-3">{historyStart ? ` since ${historyStart}` : ` over ${range === 'ALL' ? 'the full history' : range === '24H' ? '24 hours' : range}`}</span>
            </div>
          )}
        </div>
        {chart.error ? (
          <ErrorNote onRetry={() => chart.refetch()}>The chart didn't load.</ErrorNote>
        ) : chart.loading ? (
          <Skeleton className="h-[280px] w-full" />
        ) : chart.points.length < 2 ? (
          <div className="flex h-[280px] items-center justify-center px-6 text-center text-[14px] text-fg-3">
            There aren't enough {label.toLowerCase()} prices in this range to draw a chart.
          </div>
        ) : (
          <Suspense fallback={<Skeleton className="h-[280px] w-full" />}>
            <PriceChart data={chart.points} color={METAL_VAR[metal]} height={280} granularity={range === '24H' ? 'intraday' : 'daily'} valueLabel={label} />
          </Suspense>
        )}
        {historyStart && <p className="mt-2 text-[12px] text-fg-3">{label} prices on TroyStack go back to {historyStart}.</p>}
        {stats && (
          <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-line pt-4">
            <div>
              <dt className="text-[12px] text-fg-3">High in range</dt>
              <dd className="text-[15px] font-semibold text-fg tnum">{money(stats.high)}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-fg-3">Low in range</dt>
              <dd className="text-[15px] font-semibold text-fg tnum">{money(stats.low)}</dd>
            </div>
            {ratio && (
              <div>
                <dt className="text-[12px] text-fg-3">Gold/silver ratio</dt>
                <dd className="text-[15px] font-semibold text-fg tnum">
                  <Link to="/tools/ratio" className="hover:text-gold">{ratio.toFixed(1)}</Link>
                </dd>
              </div>
            )}
            {priced && (
              <div>
                <dt className="text-[12px] text-fg-3">Per gram</dt>
                <dd className="text-[15px] font-semibold text-fg tnum">{money(spot.prices[metal] * 0.0321507466)}</dd>
              </div>
            )}
          </dl>
        )}
      </Card>

      {spot.priced(metal) && (
        <Card className="mt-4 p-5">
          <h2 className="text-[15px] font-semibold text-fg">{label} price by weight and purity</h2>
          <div className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <div role="group" aria-labelledby="by-weight">
              <h3 id="by-weight" className="text-[12px] font-semibold uppercase tracking-[0.06em] text-fg-3">By weight</h3>
              <dl className="divide-y divide-line text-[14px]">
                {WEIGHTS.map((w) => (
                  <div key={w.label} className="flex justify-between gap-3 py-2.5">
                    <dt className="text-fg-3">{w.label}</dt>
                    <dd className="font-semibold text-fg tnum">{money(spot.prices[metal] * w.ozt)}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div role="group" aria-labelledby="by-purity">
              <h3 id="by-purity" className="text-[12px] font-semibold uppercase tracking-[0.06em] text-fg-3">By purity, per gram</h3>
              <dl className="divide-y divide-line text-[14px]">
                {PURITIES[metal].map((p) => (
                  <div key={p.label} className="flex justify-between gap-3 py-2.5">
                    <dt className="text-fg-3">{p.label}</dt>
                    <dd className="font-semibold text-fg tnum">{money(perGram(spot.prices[metal], p.fineness))}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
          <p className="mt-3 text-[12px] text-fg-3">These are melt values at spot. Jewelry buyers and pawn shops pay less than melt, and coins and bars sell for more.</p>
        </Card>
      )}

      <PricesGoldCard label={label} />

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold-soft text-gold">
              <Bell size={16} aria-hidden="true" />
            </span>
            <div>
              {android ? (
                <>
                  <h2 className="text-[15px] font-semibold text-fg">Price alerts are iPhone only for now</h2>
                  <p className="mt-1 text-[14px] text-fg-2">In TroyStack's iPhone app you set a price above or below spot and the phone buzzes when {label.toLowerCase()} crosses it. The Android app isn't out yet.</p>
                </>
              ) : (
                <>
                  <h2 className="text-[15px] font-semibold text-fg">Get a push when {label.toLowerCase()} hits your number</h2>
                  <p className="mt-1 text-[14px] text-fg-2">Price alerts live in the iPhone app. Set a price above or below spot and your phone buzzes when it crosses. Alerts are free.</p>
                  <div className="mt-3">
                    <AppStoreButton campaign="webapp-alerts" size="sm" label="Set an alert in the app" />
                  </div>
                </>
              )}
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold text-fg">What spot means</h2>
          <p className="mt-1.5 text-[14px] text-fg-2 leading-relaxed">{ABOUT[metal]}</p>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
            <Link to="/tools/melt" className="text-[13px] font-semibold text-gold hover:text-gold-2">Work out what a coin or bar is worth</Link>
            <Link to="/coins" className="text-[13px] font-semibold text-gold hover:text-gold-2">Popular coins and bars at spot</Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
