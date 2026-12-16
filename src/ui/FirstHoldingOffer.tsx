import { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { Button } from './primitives';
import { useSubscription } from '../hooks/useSubscription';
import { useTrial } from '../contexts/TrialContext';
import { TROY_GOLD_DAILY_QUESTIONS } from '../lib/troyLimit';
import { FIRST_HOLDING_REASON, closeFirstHoldingOffer, firstHoldingOfferPending } from '../lib/firstHoldingOffer';

/**
 * Shown once, right after a signed-in account saves its first holding: the
 * free week, with what Gold adds to the stack they just started. Taking it
 * up or putting it away closes it for good in this browser. Gold accounts,
 * and accounts whose plan hasn't loaded, never see it.
 */
export function FirstHoldingOffer({ userId }: { userId: string }) {
  const { isGold, loading } = useSubscription();
  const { openTrial } = useTrial();
  const [pending, setPending] = useState(() => firstHoldingOfferPending(userId));
  // An account that already has Gold doesn't need the offer later either.
  useEffect(() => {
    if (pending && isGold) closeFirstHoldingOffer(userId);
  }, [pending, isGold, userId]);
  if (!pending || isGold || loading) return null;
  const close = () => {
    closeFirstHoldingOffer(userId);
    setPending(false);
  };
  return (
    <section aria-label="Gold free week" className="mb-4 flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-line bg-gold-soft px-4 py-3">
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface text-gold">
          <Sparkles size={16} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-fg">Your stack is live. See what Gold adds to it.</p>
          <p className="mt-0.5 text-[13px] text-fg-2">Its value history day by day, a morning brief from Troy written around it and {TROY_GOLD_DAILY_QUESTIONS} questions a day. New to Gold? Your first week is free.</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          size="sm"
          className="flex-1 sm:flex-none"
          onClick={() => {
            close();
            openTrial({ reason: FIRST_HOLDING_REASON, campaign: 'webapp-first-holding' });
          }}
        >
          Try Gold
        </Button>
        <button type="button" onClick={close} aria-label="Not now" className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-fg-3 hover:text-fg hover:bg-surface-2">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
