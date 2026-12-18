import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, FileSpreadsheet, Plus, Printer } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { useHoldings } from '../hooks/useHoldings';
import { SPOT_LIVE_MS, spotIsLive, useSpotMap, type SpotMap } from '../hooks/queries';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAccountChange } from '../hooks/useAccountChange';
import SEO from '../lib/seo.json';
import { signedInAs, signedInOnceLoaded, stillSignedInAs } from '../lib/account';
import { useSubscription } from '../hooks/useSubscription';
import { METALS, METAL_LABEL, METAL_VAR, OZT_PER_GRAM, OZT_PER_KG } from '../lib/metals';
import { lineCostBasis, lineOz, lineValue, stackTotals } from '../lib/stackMath';
import { money, num, oz as fmtOz, signedMoney, signedPercent } from '../lib/format';
import { getJson, postJson } from '../lib/apiClient';
import { sessionToken } from '../lib/supabase';
import { parseSpreadsheet } from '../lib/parseSpreadsheet';
import { holdingsToCSV } from '../services/holdings';
import type { Holding, HoldingFormData, Metal } from '../types/holding';
import { cx } from '../lib/cx';
import { downloadText } from '../lib/download';
import { formatDate, whenET } from '../lib/text';
import { HoldingEditor } from '../ui/HoldingEditor';
import type { HoldingStart } from '../ui/HoldingEditor';
import { ImportSheet, type ImportRow } from '../ui/ImportSheet';
import { GoldLock } from '../ui/GoldLock';
import { FirstHoldingOffer } from '../ui/FirstHoldingOffer';
import { markFirstHolding, markHadHoldings } from '../lib/firstHoldingOffer';
import { AppStoreButton } from '../ui/AppStore';
import { Button, Card, EmptyState, ErrorNote, PageHeader, Segmented, Skeleton } from '../ui/primitives';
import { SpotNotice } from '../ui/SpotNotice';
import { PriceSource } from '../ui/Market';
import { StackReport } from '../ui/StackReport';
import type { ChartPoint } from '../ui/PriceChart';

const PriceChart = lazy(() => import('../ui/PriceChart'));

type HistRange = '1M' | '3M' | '6M' | '1Y' | 'ALL';

interface Snapshot {
  snapshot_date?: string;
  date?: string;
  total_value: number;
}

function StackHistory({ userId }: { userId: string }) {
  const [range, setRange] = useState<HistRange>('3M');
  const { isGold } = useSubscription();
  const q = useQuery({
    queryKey: ['snapshots', userId, range],
    queryFn: async ({ signal }) =>
      getJson<{ snapshots?: Snapshot[] }>(`/v1/snapshots/${userId}?range=${range}`, { signal, token: await sessionToken() }),
    enabled: isGold,
    staleTime: 10 * 60_000,
  });
  const points: ChartPoint[] = useMemo(
    () =>
      (q.data?.snapshots ?? [])
        .map((s) => ({ t: Date.parse(`${(s.snapshot_date || s.date || '').slice(0, 10)}T12:00:00Z`), v: Number(s.total_value) }))
        .filter((p) => Number.isFinite(p.t) && p.v > 0)
        .sort((a, b) => a.t - b.t),
    [q.data],
  );
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 className="text-[15px] font-semibold text-fg">Your stack over time</h2>
        {isGold && (
          <Segmented<HistRange>
            label="Range"
            size="sm"
            value={range}
            onChange={setRange}
            options={(['1M', '3M', '6M', '1Y', 'ALL'] as HistRange[]).map((r) => ({ value: r, label: r === 'ALL' ? 'All' : r }))}
          />
        )}
      </div>
      <GoldLock title="Your stack's value history" reason="Your stack's value over time is part of Gold." campaign="webapp-stack" teaser={<div className="h-[220px] rounded-xl bg-surface-2" />}>
        {q.isLoading ? (
          <Skeleton className="h-[220px] w-full" />
        ) : q.isError ? (
          <ErrorNote onRetry={() => void q.refetch()}>Your stack's history didn't load.</ErrorNote>
        ) : points.length < 2 ? (
          <p className="py-10 text-center text-[14px] text-fg-3">Your history fills in a day at a time from when you start tracking.</p>
        ) : (
          <Suspense fallback={<Skeleton className="h-[220px] w-full" />}>
            <PriceChart data={points} color="var(--gold)" height={220} granularity="daily" valueLabel="Stack value" />
          </Suspense>
        )}
      </GoldLock>
    </Card>
  );
}

/**
 * The day a snapshot is filed under. The API files each one under the UTC
 * date, and the app checks the same date before it sends, so the site does
 * too and every day the API keeps gets one.
 */
function snapshotDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** That day, kept current while the page stays open. */
function useSnapshotDay(): string {
  const [day, setDay] = useState(() => snapshotDay());
  useEffect(() => {
    const check = () => setDay(snapshotDay());
    const timer = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return day;
}

interface StackRead {
  /** The stack came from the account, not the copy shown while it can't be reached. */
  live: boolean;
  /** When the account's stack was last read. */
  readAt: number;
  reading: boolean;
  reread: () => unknown;
}

/**
 * Record today's value once a day, the way the app does, so history fills in
 * for web users too. It goes from prices that count as live everywhere else
 * on the site, read on the same day and not being read again right now, and
 * from a read of the account's stack made today within the same few minutes.
 * A tab in the background or a laptop asleep past midnight still holds the
 * day before's prices and stack, so the new day's waits for fresh prices and
 * reads the stack again, which brings in changes made in the app or another
 * tab since it was last read.
 */
function useDailySnapshot(userId: string | undefined, holdings: Holding[], spot: SpotMap, stack: StackRead) {
  const day = useSnapshotDay();
  // The account and day the last snapshot went for, so a page left open
  // overnight sends the new day's.
  const sentFor = useRef<string | null>(null);
  // When the stack was last asked for again, so a read that keeps failing
  // isn't asked for on every render.
  const rereadAt = useRef(0);
  const { prices, live, dataUpdatedAt, isFetching } = spot;
  const { live: stackLive, readAt, reading, reread } = stack;
  useEffect(() => {
    // Every metal in the stack needs a price. One missing from the prices
    // read would go into history at zero. Gold and silver also go in as the
    // day's spot.
    const priced = (m: Metal) => live && prices[m] > 0;
    if (!userId || !stackLive || holdings.length === 0 || !priced('gold') || !priced('silver') || holdings.some((h) => !priced(h.metal))) return;
    if (isFetching || snapshotDay(new Date(dataUpdatedAt)) !== day || snapshotDay() !== day) return;
    const mark = `${userId}:${day}`;
    if (sentFor.current === mark) return;
    const key = `troystack_snapshot_${userId}`;
    try {
      if (localStorage.getItem(key) === day) return;
    } catch {
      // Storage is blocked. The stack lives in the account, so the snapshot
      // still goes, and the ref keeps it to one post a day.
    }
    if (reading) return;
    if (snapshotDay(new Date(readAt)) !== day || !spotIsLive(readAt)) {
      if (Date.now() - rereadAt.current > SPOT_LIVE_MS) {
        rereadAt.current = Date.now();
        void reread();
      }
      return;
    }
    sentFor.current = mark;
    const totals = stackTotals(holdings, prices);
    sessionToken()
      .then((token) =>
        postJson(
          '/v1/snapshots',
          {
            userId,
            totalValue: totals.value,
            goldValue: totals.byMetal.gold.value,
            silverValue: totals.byMetal.silver.value,
            platinumValue: totals.byMetal.platinum.value,
            palladiumValue: totals.byMetal.palladium.value,
            goldOz: totals.byMetal.gold.oz,
            silverOz: totals.byMetal.silver.oz,
            platinumOz: totals.byMetal.platinum.oz,
            palladiumOz: totals.byMetal.palladium.oz,
            goldSpot: prices.gold,
            silverSpot: prices.silver,
            platinumSpot: prices.platinum,
            palladiumSpot: prices.palladium,
          },
          { token },
        ),
      )
      .then(() => {
        try {
          localStorage.setItem(key, day);
        } catch {
          // fine, it will just send again next visit
        }
      })
      .catch(() => {
        if (sentFor.current === mark) sentFor.current = null;
      });
  }, [userId, holdings, prices, stackLive, day, live, isFetching, dataUpdatedAt, readAt, reading, reread]);
}

function rowToForm(r: ImportRow): HoldingFormData | null {
  if (!r.metal || !r.weight || !(r.weight > 0)) return null;
  return {
    metal: r.metal,
    type: r.description || `${METAL_LABEL[r.metal]} ${r.weight} oz`,
    weight: r.weight,
    weightUnit: 'oz',
    quantity: r.quantity && r.quantity > 0 ? r.quantity : 1,
    purchasePrice: r.purchasePrice && r.purchasePrice > 0 ? r.purchasePrice : 0,
    purchaseDate: r.purchaseDate || '',
    dealer: r.dealer,
    taxes: r.taxes,
    shipping: r.shipping,
    note: r.note,
  };
}

/** "20 × 1 oz · APMEX · Feb 11, 2026", with the total ounces when it isn't obvious. */
function holdingDetail(h: Holding): string {
  const shown = h.weightUnit === 'oz' ? h.weight : h.weight / (h.weightUnit === 'g' ? OZT_PER_GRAM : OZT_PER_KG);
  const unit = h.weightUnit === 'oz' ? 'oz' : h.weightUnit;
  const parts = [`${num(h.quantity, 2)} × ${num(shown, 4)} ${unit}`];
  if (h.quantity !== 1 || h.weightUnit !== 'oz') parts.push(fmtOz(lineOz(h)));
  if (h.dealer) parts.push(h.dealer);
  if (h.purchaseDate) parts.push(formatDate(`${h.purchaseDate}T12:00:00Z`, { month: 'short', day: 'numeric', year: 'numeric' }));
  return parts.join(' · ');
}

export default function Stack() {
  usePageMeta({ ...SEO['/stack'], canonical: '/stack' });
  const { user, isConfigured } = useAuth();
  const { holdings, loading, error, isGuest, add, addMany, update, remove, refresh, readAt, reading, leftInBrowser, moveBrowserStackIn, clearBrowserStack, pendingCount, offlineSince, refused, dismissRefused } = useHoldings();
  const spot = useSpotMap();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<Holding | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [start, setStart] = useState<HoldingStart | null>(null);
  // A coin page's hand-off whose lookup is still loading. Opening or closing
  // the form by hand, or another account signing in, cancels it, so a late
  // lookup never reopens the form.
  const pendingCoinRef = useRef<string | null>(null);
  const openEditor = (holding: Holding | null) => {
    pendingCoinRef.current = null;
    setEditing(holding);
    setEditorOpen(true);
  };
  const [filter, setFilter] = useState<'all' | Metal>('all');
  // Rows from a spreadsheet waiting to be added, for the account, or the
  // browser's own stack, that picked the file.
  const [importRows, setImportRows] = useState<{ owner: string | null; rows: ImportRow[]; source: string } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Bumped when an account's first holding lands, so the free week card reads
  // its stored state again.
  const [offerTick, setOfferTick] = useState(0);
  // Only a stack that read back empty counts, never one still loading or one
  // whose read failed or fell back to this browser's copy, since any of them can
  // show no holdings for an account that has some.
  const stackReadEmpty = () => !loading && !error && !reading && !offlineSince && holdings.length === 0;
  // Set while a save onto an empty stack is on its way, so the check below
  // doesn't take that first holding for one the account already had.
  const savingFirst = useRef(false);
  const afterSave = (owner: string | null, wasEmpty: boolean) => {
    savingFirst.current = false;
    if (owner && wasEmpty && stillSignedInAs(owner) && markFirstHolding(owner)) setOfferTick((n) => n + 1);
  };
  // An account whose stack reads back with holdings isn't new to it, so
  // emptying it later and adding again doesn't bring the offer.
  const stackReadFull = !isGuest && !loading && !error && !reading && !offlineSince && holdings.length > 0;
  useEffect(() => {
    if (stackReadFull && user && !savingFirst.current) markHadHoldings(user.id);
  }, [stackReadFull, user]);

  // A holding open in the editor, rows waiting to be added and notes about
  // them all belong to the account they came from. When another account
  // signs in, here or in another tab, or this one signs out, they go, so
  // nothing from one account is shown to or saved into another.
  useAccountChange(() => {
    pendingCoinRef.current = null;
    setEditorOpen(false);
    setEditing(null);
    setImportRows(null);
    setImportError(null);
    setMoveError(null);
    setMoving(false);
  });

  const totals = useMemo(() => stackTotals(holdings, spot.prices, spot.changePct), [holdings, spot.prices, spot.changePct]);
  useDailySnapshot(user?.id, holdings, spot, { live: !loading && !offlineSince, readAt, reading, reread: refresh });

  // Links from elsewhere on the site: /stack?add=1 and /stack?import=1. A
  // coin page adds &coin=<slug>, and the form starts filled in for that coin.
  useEffect(() => {
    if (params.get('add') === '1') {
      const slug = params.get('coin');
      params.delete('add');
      params.delete('coin');
      setParams(params, { replace: true });
      setEditing(null);
      const open = (s: HoldingStart | null) => {
        setStart(s);
        setEditorOpen(true);
      };
      if (!slug) open(null);
      else {
        pendingCoinRef.current = slug;
        import('../lib/coins')
          .then(({ coinBySlug }) => {
            if (pendingCoinRef.current !== slug) return;
            pendingCoinRef.current = null;
            const c = coinBySlug(slug);
            open(c ? { metal: c.metal, type: c.name, weightOzt: c.fineOzt } : null);
          })
          .catch(() => {
            if (pendingCoinRef.current !== slug) return;
            pendingCoinRef.current = null;
            open(null);
          });
      }
    } else if (params.get('import') === '1') {
      params.delete('import');
      setParams(params, { replace: true });
      setTimeout(() => fileRef.current?.click(), 50);
    }
  }, [params, setParams]);

  const visible = useMemo(() => {
    const list = filter === 'all' ? holdings : holdings.filter((h) => h.metal === filter);
    return [...list].sort((a, b) => lineValue(b, spot.prices) - lineValue(a, spot.prices));
  }, [holdings, filter, spot.prices]);

  const metalsHeld = METALS.filter((m) => totals.byMetal[m].count > 0);
  // A metal with no live price would count at zero and read as a loss of
  // everything paid for it, so totals wait until every metal held has one.
  const valuesReady = spot.live && metalsHeld.every((m) => spot.priced(m));
  const waiting = <span className="text-[14px] text-fg-3">Waiting for prices</span>;

  const onFile = async (file: File) => {
    setImportError(null);
    // A file picked while sign-in is still loading at startup is for the
    // account the loading finds.
    const owner = signedInOnceLoaded();
    try {
      const [rows, who] = await Promise.all([parseSpreadsheet(file), owner]);
      if (stillSignedInAs(who)) setImportRows({ owner: who, rows, source: file.name });
    } catch (e) {
      const who = await owner;
      if (stillSignedInAs(who)) setImportError(e instanceof Error ? e.message : "That file couldn't be read.");
    }
  };

  // The printed report waits, like the totals, until every metal held has a
  // live price, so no line prints at zero.
  const reportReady = !loading && holdings.length > 0 && valuesReady;

  const exportCsv = () => downloadText(`troystack-stack-${new Date().toISOString().slice(0, 10)}.csv`, holdingsToCSV(holdings), 'text/csv');

  const gainTone = totals.gain > 0 ? 'text-up' : totals.gain < 0 ? 'text-down' : 'text-fg-3';
  const dayTone = totals.dayChange > 0 ? 'text-up' : totals.dayChange < 0 ? 'text-down' : 'text-fg-3';

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-6 sm:pt-8">
      <PageHeader
        eyebrow="My Stack"
        title="Your stack at live spot"
        subtitle={isGuest ? 'Add what you own. It stays in this browser until you sign in.' : 'The same stack you see in the TroyStack app.'}
        action={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => openEditor(null)}>
              <Plus size={16} aria-hidden="true" /> Add a holding
            </Button>
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              <FileSpreadsheet size={16} aria-hidden="true" /> Import
            </Button>
            {holdings.length > 0 && (
              <Button variant="ghost" onClick={exportCsv} aria-label="Export CSV" className="max-sm:px-2.5">
                <Download size={16} aria-hidden="true" /> <span className="max-sm:sr-only">CSV</span>
              </Button>
            )}
            {reportReady && (
              <Button variant="ghost" onClick={() => window.print()} aria-label="Print or save a PDF report" className="max-sm:px-2.5">
                <Printer size={16} aria-hidden="true" /> <span className="max-sm:sr-only">Report</span>
              </Button>
            )}
          </div>
        }
      />
      <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />

      {isGuest && isConfigured && (
        <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-line bg-gold-soft px-4 py-3">
          <p className="text-[14px] text-fg">Saved in this browser only. Make a free account and it moves there, where the TroyStack app sees it too.</p>
          {/* A guest here is usually new, so making an account comes first, with
              signing in beside it. Either way they come back to this page,
              where a stack the account doesn't take on its own is offered to
              move in. */}
          <div className="flex shrink-0 items-center gap-2">
            <Link to="/auth?mode=signup&next=/stack" className="flex-1 sm:flex-none inline-flex h-9 items-center justify-center rounded-lg bg-btn px-4 text-[13px] font-semibold text-btn-fg hover:bg-btn-hover focus-visible:outline-fg">Make a free account</Link>
            <Link to="/auth?mode=signin&next=/stack" aria-label="Sign in to keep this stack" className="inline-flex h-9 items-center justify-center rounded-lg px-3 text-[13px] font-semibold text-fg-2 hover:text-fg focus-visible:outline-fg">Sign in</Link>
          </div>
        </div>
      )}
      {!isGuest && leftInBrowser.length > 0 && (
        <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2 px-4 py-3">
          <p className="text-[14px] text-fg">
            This browser still has {leftInBrowser.length} {leftInBrowser.length === 1 ? 'holding' : 'holdings'} you added before signing in.
          </p>
          <div className="flex gap-2 shrink-0">
            <Button
              size="sm"
              disabled={moving}
              onClick={async () => {
                const owner = signedInAs();
                setMoving(true);
                setMoveError(null);
                try {
                  await moveBrowserStackIn();
                } catch (e) {
                  if (stillSignedInAs(owner)) setMoveError(e instanceof Error ? e.message : "The holdings in this browser didn't move into your account. Try again.");
                } finally {
                  if (stillSignedInAs(owner)) setMoving(false);
                }
              }}
            >
              Add them to my account
            </Button>
            <Button size="sm" variant="ghost" onClick={clearBrowserStack}>Clear them</Button>
          </div>
        </div>
      )}
      {moveError && <div className="mb-4"><ErrorNote>{moveError}</ErrorNote></div>}
      {!isGuest && offlineSince && (
        <div role="status" className="mb-4 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-[14px] text-fg">
          Your account can't be reached right now, so this is your stack as of{' '}
          {whenET(offlineSince)}, with any changes you've made since on top.
        </div>
      )}
      {!isGuest && pendingCount > 0 && (
        <div role="status" className="mb-4 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-[14px] text-fg">
          {pendingCount === 1 ? 'One change is' : `${pendingCount} changes are`} saved in this browser and will reach your account when you're back online.
        </div>
      )}
      {refused > 0 && (
        <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-[14px] text-fg">
          <span>{refused === 1 ? "A change you made offline couldn't" : `${refused} changes you made offline couldn't`} be saved to your account. Check your stack and make {refused === 1 ? 'it' : 'them'} again.</span>
          <Button size="sm" variant="ghost" onClick={dismissRefused}>OK</Button>
        </div>
      )}
      {importError && <div className="mb-4"><ErrorNote>{importError}</ErrorNote></div>}
      {error && <div className="mb-4"><ErrorNote onRetry={() => refresh()}>Your stack didn't load.</ErrorNote></div>}
      {!loading && <SpotNotice spot={spot} metals={metalsHeld} className="mb-4" />}

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-44 lg:col-span-2 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </div>
      ) : holdings.length === 0 ? (
        <Card>
          <EmptyState
            icon={<img src="/troy-96.png" alt="Troy" className="h-14 w-14 rounded-full" />}
            title="Nothing in your stack yet"
            body="Add a coin or bar and TroyStack values it at live spot, with what you paid and what you've gained. Or import a spreadsheet you already keep."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => openEditor(null)}>Add a holding</Button>
                <Button variant="secondary" onClick={() => fileRef.current?.click()}>Import a spreadsheet</Button>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          {!isGuest && user && <FirstHoldingOffer key={`${user.id}:${offerTick}`} userId={user.id} />}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-5 sm:p-6 lg:col-span-2">
              <div className="text-[13px] text-fg-3">Total value</div>
              <div className="mt-1 text-[36px] sm:text-[42px] font-semibold tracking-tight text-fg tnum leading-tight">
                {valuesReady ? money(totals.value) : spot.awaiting ? <Skeleton className="h-11 w-56" /> : <span className="text-[20px] text-fg-3">Waiting for prices</span>}
              </div>
              {valuesReady && (
                <div className={cx('mt-1 text-[14px] font-semibold tnum', dayTone)}>
                  {signedMoney(totals.dayChange)} ({signedPercent(totals.dayChangePct)}) today
                </div>
              )}
              <dl className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-4 border-t border-line pt-4">
                <div>
                  <dt className="text-[12px] text-fg-3">Paid</dt>
                  <dd className="text-[16px] font-semibold text-fg tnum">{money(totals.cost)}</dd>
                </div>
                <div>
                  <dt className="text-[12px] text-fg-3">Gain</dt>
                  {valuesReady ? (
                    <>
                      <dd className={cx('text-[16px] font-semibold tnum', gainTone)}>{signedMoney(totals.gain)}</dd>
                      <dd className={cx('text-[12px] tnum', gainTone)}>{signedPercent(totals.gainPct)}</dd>
                    </>
                  ) : (
                    <dd className="pt-0.5">{waiting}</dd>
                  )}
                </div>
                <div>
                  <dt className="text-[12px] text-fg-3">Premiums paid</dt>
                  {totals.premiums > 0 ? (
                    <>
                      <dd className="text-[16px] font-semibold text-fg tnum">{money(totals.premiums)}</dd>
                      <dd className="text-[12px] text-fg-3 tnum">{num(totals.premiumsPct, 1)}% of cost</dd>
                    </>
                  ) : (
                    <dd className="text-[14px] text-fg-3 pt-0.5">Not recorded</dd>
                  )}
                </div>
                <div>
                  <dt className="text-[12px] text-fg-3">Holdings</dt>
                  <dd className="text-[16px] font-semibold text-fg tnum">{holdings.length}</dd>
                </div>
              </dl>
              {valuesReady && <PriceSource spot={spot} className="mt-4" />}
            </Card>
            <Card className="p-5">
              <h2 className="text-[15px] font-semibold text-fg">By metal</h2>
              <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                {valuesReady && metalsHeld.map((m) => (
                  <div key={m} style={{ width: `${totals.value > 0 ? (totals.byMetal[m].value / totals.value) * 100 : 0}%`, background: METAL_VAR[m] }} />
                ))}
              </div>
              <ul className="mt-4 space-y-3">
                {metalsHeld.map((m) => {
                  const t = totals.byMetal[m];
                  return (
                    <li key={m} className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2 min-w-0">
                        <span className="mt-1.5 h-2.5 w-2.5 rounded-full shrink-0" style={{ background: METAL_VAR[m] }} aria-hidden="true" />
                        <div className="min-w-0">
                          <div className="text-[14px] font-medium text-fg">{METAL_LABEL[m]}</div>
                          <div className="text-[12px] text-fg-3 tnum">{fmtOz(t.oz)} · avg {money(t.avgCostPerOz)}/oz</div>
                        </div>
                      </div>
                      <div className="text-right">
                        {spot.priced(m) ? (
                          <>
                            <div className="text-[14px] font-semibold text-fg tnum">{money(t.value)}</div>
                            <div className={cx('text-[12px] tnum', t.gain > 0 ? 'text-up' : t.gain < 0 ? 'text-down' : 'text-fg-3')}>{signedPercent(t.gainPct, 1)}</div>
                          </>
                        ) : spot.awaiting ? (
                          <Skeleton className="h-4 w-16" />
                        ) : (
                          <div className="text-[13px] text-fg-3">No price</div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>

          <Card className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-line">
              <h2 className="text-[15px] font-semibold text-fg">Holdings</h2>
              <Segmented<'all' | Metal>
                label="Filter by metal"
                size="sm"
                value={filter}
                onChange={setFilter}
                options={[{ value: 'all', label: 'All' }, ...metalsHeld.map((m) => ({ value: m, label: METAL_LABEL[m] }))]}
              />
            </div>
            <ul>
              {visible.map((h) => {
                const value = lineValue(h, spot.prices);
                const cost = lineCostBasis(h);
                const gain = value - cost;
                return (
                  <li key={h.id} className="border-b border-line last:border-b-0">
                    <button type="button" onClick={() => openEditor(h)} className="w-full text-left flex items-center gap-3 px-5 py-3.5 hover:bg-surface-2 transition-colors">
                      <span className="h-8 w-1 rounded-full shrink-0" style={{ background: METAL_VAR[h.metal] }} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-medium text-fg truncate">{h.type}</span>
                        <span className="block text-[12px] text-fg-3 truncate tnum">{holdingDetail(h)}</span>
                      </span>
                      <span className="text-right shrink-0">
                        {spot.priced(h.metal) ? (
                          <>
                            <span className="block text-[14px] font-semibold text-fg tnum">{money(value)}</span>
                            {cost > 0 && <span className={cx('block text-[12px] tnum', gain > 0 ? 'text-up' : gain < 0 ? 'text-down' : 'text-fg-3')}>{signedMoney(gain)}</span>}
                          </>
                        ) : spot.awaiting ? (
                          <Skeleton className="h-4 w-16" />
                        ) : (
                          <span className="block text-[13px] text-fg-3">No price</span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          {user && (
            <div className="mt-4">
              <StackHistory userId={user.id} />
            </div>
          )}
        </>
      )}

      <Card className="mt-4 p-5 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
        <div>
          <h2 className="text-[15px] font-semibold text-fg">Your stack on your phone</h2>
          <p className="mt-1 text-[14px] text-fg-2">Sign in to the app with the same account and it's all there, plus price alerts and receipt scanning.</p>
        </div>
        <AppStoreButton campaign="webapp-stack" label="Get the app" />
      </Card>

      {reportReady && <StackReport holdings={holdings} totals={totals} spot={spot} metals={metalsHeld} savedCopyAt={isGuest ? null : offlineSince} />}

      {editorOpen && (
        <HoldingEditor
          key={editing?.id ?? 'new'}
          open={editorOpen}
          holding={editing}
          start={editing ? null : start}
          onClose={() => {
            pendingCoinRef.current = null;
            setEditorOpen(false);
            setStart(null);
          }}
          onSave={async (form) => {
            if (editing) await update(editing, form);
            else {
              const owner = isGuest ? null : (user?.id ?? null);
              const wasEmpty = stackReadEmpty();
              savingFirst.current = wasEmpty;
              try {
                await add(form);
              } catch (e) {
                savingFirst.current = false;
                throw e;
              }
              afterSave(owner, wasEmpty);
            }
          }}
          onDelete={editing ? () => remove(editing.id) : undefined}
        />
      )}
      {importRows && importRows.owner === (user?.id ?? null) && (
        <ImportSheet
          rows={importRows.rows}
          source={importRows.source}
          onClose={() => setImportRows(null)}
          onConfirm={async (rows, batchId) => {
            const forms = rows.map(rowToForm).filter((f): f is HoldingFormData => f !== null);
            const wasEmpty = stackReadEmpty() && forms.length > 0;
            savingFirst.current = wasEmpty;
            try {
              await addMany(forms, batchId);
            } catch (e) {
              savingFirst.current = false;
              throw e;
            }
            afterSave(importRows.owner, wasEmpty);
          }}
        />
      )}
    </div>
  );
}
