import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, MessageSquarePlus, PanelLeft, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTrial } from '../contexts/TrialContext';
import { useSubscription } from '../hooks/useSubscription';
import { useHoldings } from '../hooks/useHoldings';
import { usePageMeta } from '../hooks/usePageMeta';
import SEO from '../lib/seo.json';
import {
  askAsVisitor,
  countScan,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  QuotaError,
  scanReceipt,
  scanStatus,
  sendMessage,
  visitorQuota,
  VisitorChatUnavailable,
  type Quota,
  type TroyConversationSummary,
  type TroyMessage,
  answeredTurns,
} from '../services/troy';
import { ApiError, getJson } from '../lib/apiClient';
import { signedInAs, stillSignedInAs } from '../lib/account';
import { parseSpreadsheet } from '../lib/parseSpreadsheet';
import { formatDate } from '../lib/text';
import { Markdown } from '../lib/markdown';
import { troyLimitCopy, type LimitAudience } from '../lib/troyLimit';
import { cx } from '../lib/cx';
import { Composer, ConsentDialog, MessageBubble, TypingIndicator } from '../ui/TroyChat';
import { hasTroyConsent } from '../lib/consent';
import { ImportSheet, type ImportRow } from '../ui/ImportSheet';
import { Button, ErrorNote, Sheet } from '../ui/primitives';
import type { HoldingFormData, Metal } from '../types/holding';
import { troyStarters } from '../lib/troyStarters';

const VISITOR_KEY = 'troy_visitor_chat_v1';
const FREE_HISTORY = 3;

/** A saved chat as one account's, so the same chat open under another account is read again for it. */
function chatKey(userId: string, conversationId: string): string {
  return `${userId}:${conversationId}`;
}

function localId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function readVisitorChat(): TroyMessage[] {
  try {
    const raw = sessionStorage.getItem(VISITOR_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveVisitorChat(messages: TroyMessage[]) {
  try {
    sessionStorage.setItem(VISITOR_KEY, JSON.stringify(messages.slice(-30)));
  } catch {
    // private browsing, fine
  }
}

function groupConversations(list: TroyConversationSummary[]) {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86400000;
  const groups: Array<{ label: string; items: TroyConversationSummary[] }> = [
    { label: 'Today', items: [] },
    { label: 'Yesterday', items: [] },
    { label: 'This week', items: [] },
    { label: 'Earlier', items: [] },
  ];
  for (const c of list) {
    const t = new Date(c.updated_at || c.created_at).getTime();
    if (t >= startToday) groups[0].items.push(c);
    else if (t >= startToday - day) groups[1].items.push(c);
    else if (t >= startToday - 6 * day) groups[2].items.push(c);
    else groups[3].items.push(c);
  }
  return groups.filter((g) => g.items.length);
}

interface ConversationListProps {
  conversations: TroyConversationSummary[];
  activeId: string | null;
  isGold: boolean;
  /** False while the account's plan is loading or couldn't be read. */
  planKnown: boolean;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
}

function ConversationList({ conversations, activeId, isGold, planKnown, onSelect, onNew, onDelete }: ConversationListProps) {
  const { openTrial } = useTrial();
  const sorted = useMemo(
    () => [...conversations].sort((a, b) => new Date(b.updated_at || b.created_at).getTime() - new Date(a.updated_at || a.created_at).getTime()),
    [conversations],
  );
  // Free accounts see their three newest chats, the same as the app. An
  // account whose plan isn't known yet may have Gold, so nothing is held back
  // or sold until it is.
  const shown = planKnown && !isGold ? sorted.slice(0, FREE_HISTORY) : sorted;
  const hidden = sorted.length - shown.length;
  return (
    <div className="flex h-full flex-col">
      <div className="p-3">
        <Button variant="secondary" className="w-full" onClick={onNew}>
          <MessageSquarePlus size={16} aria-hidden="true" /> New chat
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {shown.length === 0 && <p className="px-3 py-2 text-[13px] text-fg-3">Your chats with Troy show up here, on the web and in the app.</p>}
        {groupConversations(shown).map((g) => (
          <div key={g.label} className="mb-2">
            <div className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-fg-3">{g.label}</div>
            <ul className="space-y-0.5">
              {g.items.map((c) => (
                <li key={c.id} className={cx('group flex items-center rounded-lg', c.id === activeId ? 'bg-gold-soft' : 'hover:bg-surface-2')}>
                  <button type="button" onClick={() => onSelect(c.id)} className={cx('flex-1 min-w-0 truncate px-3 py-2 text-left text-[13px]', c.id === activeId ? 'text-gold font-semibold' : 'text-fg-2')}>
                    {c.title || 'New chat'}
                  </button>
                  {isGold && (
                    <button type="button" onClick={() => onDelete(c.id)} className="mr-1 p-1.5 rounded-md text-fg-3 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-down" aria-label={`Delete ${c.title || 'chat'}`}>
                      <Trash2 size={13} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {hidden > 0 && (
          <div className="mx-2 mt-2 rounded-xl border border-line bg-surface-2 p-3">
            <p className="text-[12px] text-fg-2">
              You have {sorted.length} chats with Troy. Gold keeps every one of them, on the web and in the app.
            </p>
            <button type="button" onClick={() => openTrial({ reason: 'Gold keeps every conversation with Troy.', campaign: 'webapp-troy-history' })} className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-gold">
              <Lock size={12} aria-hidden="true" /> See Gold
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function LimitCard({ quota, audience, signUpHref = '/auth?mode=signup&next=/troy', signInHref = '/auth?mode=signin&next=/troy' }: { quota: Quota; audience: LimitAudience; signUpHref?: string; signInHref?: string }) {
  const { openTrial } = useTrial();
  const copy = troyLimitCopy(quota, audience);
  return (
    <div className="rounded-2xl border border-line bg-surface p-5 animate-fade-up">
      <p className="text-[15px] font-semibold text-fg">{copy.headline}</p>
      <p className="mt-1 text-[14px] text-fg-2">{copy.body}</p>
      {(audience === 'visitor' || copy.offerGold) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {audience === 'visitor' && (
            <>
              <Link to={signUpHref} className="inline-flex h-10 items-center rounded-xl bg-btn px-4 text-sm font-semibold text-btn-fg hover:bg-btn-hover">
                Create a free account
              </Link>
              {/* An account that already exists only gets a check your email
                  notice from the sign-up form, so signing in sits beside it. */}
              <Link to={signInHref} aria-label="Sign in to ask Troy more" className="inline-flex h-10 items-center rounded-xl px-3 text-sm font-semibold text-fg-2 hover:text-fg">
                Sign in
              </Link>
            </>
          )}
          {copy.offerGold && (
            <Button variant={audience === 'free' ? 'primary' : 'secondary'} onClick={() => openTrial({ reason: `You've used today's ${quota.questionsLimit} free questions.`, campaign: 'webapp-troy-limit' })}>
              Try Gold free for a week
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Today's brief as the page shows it, outside any chat. */
type BriefState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'none' }
  | { status: 'shown'; text: string; date: string; current: boolean };

/**
 * Troy's daily brief in a card of its own above the chat, dated, the way the
 * app's Today screen shows it. It isn't part of any chat, so it stays put as
 * chats change and isn't sent with a question.
 */
function BriefCard({ brief, onRetry, onHide }: { brief: BriefState; onRetry: () => void; onHide: () => void }) {
  const dated = brief.status === 'shown' ? ` · ${formatDate(`${brief.date}T12:00:00Z`)}` : '';
  return (
    <section aria-label="Your daily brief" className="rounded-2xl border border-line border-l-[3px] border-l-gold bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-semibold text-fg-2">Your daily brief{dated}</h2>
        <button type="button" onClick={onHide} className="text-[12px] font-semibold text-fg-3 hover:text-fg">
          Hide
        </button>
      </div>
      <div className="mt-2 text-[14px] text-fg">
        {brief.status === 'loading' ? (
          <p className="text-fg-3" role="status">Loading today's brief</p>
        ) : brief.status === 'failed' ? (
          <ErrorNote onRetry={onRetry}>Today's brief didn't load.</ErrorNote>
        ) : brief.status === 'none' ? (
          <p className="text-fg-2">Your first brief lands tomorrow morning. Troy writes one each day from your stack and the overnight news.</p>
        ) : (
          <>
            {!brief.current && <p className="mb-2 text-[13px] text-fg-3">Today's brief isn't out yet, so this is the most recent one.</p>}
            <Markdown text={brief.text} />
          </>
        )}
      </div>
    </section>
  );
}

function SignInCard({ href }: { href: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-5">
      <p className="text-[15px] font-semibold text-fg">Sign in to ask Troy</p>
      <p className="mt-1 text-[14px] text-fg-2">It's free. Use the same account as the iPhone app and your chats with Troy follow you between the two.</p>
      <Link to={href} className="mt-4 inline-flex h-10 items-center rounded-xl bg-btn px-4 text-sm font-semibold text-btn-fg hover:bg-btn-hover">
        Sign in or sign up
      </Link>
    </div>
  );
}

export default function Troy() {
  usePageMeta({ ...SEO['/troy'], canonical: '/troy' });
  const { user, loading: authLoading, isConfigured } = useAuth();
  const { isGold, loading: planLoading } = useSubscription();
  const { holdings, addMany } = useHoldings();
  const { openTrial } = useTrial();
  const navigate = useNavigate();
  const params = useParams<{ conversationId?: string }>();
  const [search, setSearch] = useSearchParams();
  const qc = useQueryClient();
  const conversationId = params.conversationId ?? null;

  const [messages, setMessages] = useState<TroyMessage[]>(() => (user ? [] : readVisitorChat()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A visitor's question that didn't get through, offered to send again.
  const [unsent, setUnsent] = useState<string | null>(null);
  const [quotaHit, setQuotaHit] = useState<Quota | null>(null);
  // A visitor's question the day's limit turned away, carried through sign-up.
  const [turnedAway, setTurnedAway] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  // A saved chat still loading. Nothing is sent until it's on screen, so the
  // load can't land over a question asked in the meantime.
  const [loadingChat, setLoadingChat] = useState(false);
  // A saved chat that didn't load, and a count bumped to load it again.
  const [failedChat, setFailedChat] = useState<string | null>(null);
  const [chatTry, setChatTry] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  // Rows from a receipt or a spreadsheet waiting to be added, for the account that picked them.
  const [importRows, setImportRows] = useState<{ owner: string | null; rows: ImportRow[]; source: string } | null>(null);
  // Today's brief and the account it was read for. It's written from that
  // account's stack, so it never shows to anyone else.
  const [brief, setBrief] = useState<(BriefState & { userId: string }) | null>(null);
  // Each read of the brief gets a number. A newer read, hiding the card or a
  // change of account makes an answer still on its way out of date.
  const briefRead = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // The account and conversation whose messages are on screen, so a chat
  // started here isn't reloaded over its own question, and any other chat,
  // or the same one under another account, always is.
  const shownFor = useRef<string | null>(null);
  // Bumped when the account changes, so a question still on its way for the
  // last account never lands on the screen of the next.
  const accountTurn = useRef(0);
  // One receipt at a time. Another picked while the first is being checked
  // would be counted as a scan of its own.
  const scanning = useRef(false);
  // The file picker behind the Scan a receipt chip in the empty chat.
  const scanInput = useRef<HTMLInputElement>(null);
  const autoAsked = useRef(false);

  const signedIn = Boolean(user);
  const userId = user?.id ?? null;

  // Visitors: is the no-account endpoint live, and how many questions are left?
  // A status read that failed isn't a no. The question can still go, and the
  // visitor route says so if it's off.
  const visitorStatus = useQuery({
    queryKey: ['troy-visitor-status'],
    queryFn: ({ signal }) => visitorQuota(signal),
    enabled: !authLoading && !signedIn,
    staleTime: 60_000,
    retry: 2,
  });
  const visitorAvailable = visitorStatus.data != null || visitorStatus.isError;
  const left = visitorStatus.data ? Math.max(0, visitorStatus.data.questionsLimit - visitorStatus.data.questionsUsed) : null;
  // A visitor already at the day's limit sees it up front. Sending would only
  // spend the question on a refusal.
  const visitorLimit = !signedIn && left === 0 ? visitorStatus.data ?? null : null;
  const limit = quotaHit ?? visitorLimit;
  // Signing in from here comes back to the question waiting to be asked.
  const waitingQuestion = search.get('q') ?? turnedAway;
  const nextParam = `next=${encodeURIComponent(waitingQuestion ? `/troy?q=${encodeURIComponent(waitingQuestion)}` : '/troy')}`;
  const signInHref = `/auth?${nextParam}`;

  const conversations = useQuery({
    queryKey: ['troy-conversations', user?.id],
    queryFn: () => listConversations(user!.id),
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  // A saved chat belongs to the account that read it. When another account
  // signs in, here or in another tab, or this one signs out, the chat comes
  // off the screen before the page is drawn again, and a question still on
  // its way for the last account is dropped. The load below then reads the
  // chat open here for the new account. With any change, a visitor signing in
  // included, the page is free for the account now here: a scan or a question
  // still going for the last one stops holding it, and rows waiting to be
  // added, a question waiting on consent, a limit that was reached and any
  // note about the last one go.
  const lastAccount = useRef(userId);
  useLayoutEffect(() => {
    const last = lastAccount.current;
    lastAccount.current = userId;
    if (last === userId) return;
    accountTurn.current += 1;
    abortRef.current?.abort();
    scanning.current = false;
    setBusy(false);
    setImportRows(null);
    setPending(null);
    setConsentOpen(false);
    setQuotaHit(null);
    setTurnedAway(null);
    setUnsent(null);
    setError(null);
    if (last === null) return;
    shownFor.current = null;
    setMessages([]);
    setFailedChat(null);
  }, [userId]);

  // Load a saved conversation. Another chat's messages come off the screen
  // first, so nothing is asked under the wrong one while it loads.
  useEffect(() => {
    if (!userId || !conversationId) return;
    const key = chatKey(userId, conversationId);
    if (shownFor.current === key) return;
    let cancelled = false;
    setError(null);
    setFailedChat(null);
    // Nothing is on screen while this one loads, so going back to the chat
    // that was showing loads it again.
    shownFor.current = null;
    setMessages([]);
    setLoadingChat(true);
    getConversation(conversationId, userId)
      .then((conv) => {
        if (cancelled) return;
        shownFor.current = key;
        setMessages(conv.messages ?? []);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // Not a chat this account has, as when another account signed in
        // with it open, or it was deleted in the app. The page leaves it.
        if (err instanceof ApiError && err.status === 404) {
          navigate('/troy', { replace: true });
          return;
        }
        // Until it loads, the chat takes no new message. One sent now would be
        // added to it, and the screen would show only the new exchange.
        setFailedChat(conversationId);
      })
      .finally(() => {
        if (!cancelled) setLoadingChat(false);
      });
    return () => {
      cancelled = true;
      setLoadingChat(false);
    };
  }, [userId, conversationId, chatTry, navigate]);
  const chatFailed = conversationId !== null && failedChat === conversationId;

  // Switching accounts or starting a new chat clears the screen.
  useEffect(() => {
    if (!conversationId && user) {
      shownFor.current = null;
      setMessages([]);
    }
  }, [conversationId, user]);

  // Signing out here takes the account's chat off the screen. It's never kept
  // or sent as the visitor's chat.
  const wasSignedIn = useRef(signedIn);
  const skipVisitorSave = useRef(false);
  useEffect(() => {
    if (wasSignedIn.current && !signedIn) {
      skipVisitorSave.current = true;
      shownFor.current = null;
      setMessages(readVisitorChat());
    }
    wasSignedIn.current = signedIn;
  }, [signedIn]);

  useEffect(() => {
    if (signedIn) return;
    if (skipVisitorSave.current) {
      skipVisitorSave.current = false;
      return;
    }
    saveVisitorChat(messages);
  }, [messages, signedIn]);

  // The chat on screen. An answer that arrives after someone moved to another
  // chat isn't added there. It's saved in the account either way.
  const openChat = useRef<string | null>(conversationId);
  useEffect(() => {
    openChat.current = conversationId;
  }, [conversationId]);

  // An empty chat sits at the top, so a phone shows Troy's coin and the
  // heading first, even after New chat from far down a long one. Anything
  // under the chips, like a first question that failed or the day's limit,
  // scrolls into view, and so does the limit card once a visitor's count
  // comes back after their saved chat is already on screen.
  // Only a chat that just emptied goes back to the top, whether it held
  // messages or only a note under the chips. A token refresh that sets the
  // same empty chat again leaves someone reading the brief where they are.
  // A scan or a question that ends without a message counts as content too,
  // since the coin comes back once it's done.
  // Only the limit card showing up scrolls. A count that changes while it's
  // already up, or clears at the day's rollover, adds nothing under the chat,
  // so a visitor reading back up stays where they are.
  const hasLimit = Boolean(limit);
  const hadContent = useRef(false);
  const settleTop = useRef(0);
  // What the chat showed last time, so a change that only took the limit card
  // away can be told apart. Null until the first run, so no snapshot is built
  // on every render just to be thrown away.
  type Seen = { messages: typeof messages; busy: typeof busy; unsent: typeof unsent; error: typeof error; hasLimit: boolean };
  const lastSeen = useRef<Seen | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    const had = hadContent.current;
    const now = { messages, busy, unsent, error, hasLimit };
    const prev = lastSeen.current ?? now;
    lastSeen.current = now;
    const empty = messages.length === 0 && !busy && !hasLimit && !unsent && !error;
    hadContent.current = !empty;
    if (!el) return;
    const chatUnchanged =
      prev.messages === messages && prev.busy === busy && prev.unsent === unsent && prev.error === error;
    const limitCleared = chatUnchanged && prev.hasLimit && !hasLimit;
    if (empty) {
      if (!had) return;
      el.scrollTo({ top: 0 });
      // A smooth scroll toward the last note can still be running, and on a
      // phone it can carry the chat a few pixels past the top. Once more on
      // the next frame settles it. Only new content cancels it, since New
      // chat sets the empty chat a second time right after.
      settleTop.current = requestAnimationFrame(() => {
        el.scrollTop = 0;
      });
      return;
    }
    if (limitCleared) return;
    cancelAnimationFrame(settleTop.current);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, busy, hasLimit, unsent, error]);

  const sendSignedIn = useCallback(
    async (text: string) => {
      if (!user) return;
      const turn = accountTurn.current;
      let id = conversationId;
      let madeForThis = false;
      if (!id) {
        const conv = await createConversation(user.id);
        qc.setQueryData<TroyConversationSummary[]>(['troy-conversations', user.id], (prev) => [conv, ...(prev ?? [])]);
        // Another account signed in while the chat was being made. It stays
        // with the account that asked, and nothing more happens on this screen.
        if (turn !== accountTurn.current) throw new DOMException('Another account signed in', 'AbortError');
        id = conv.id;
        madeForThis = true;
        // Someone who opened another chat while this one was being made stays
        // there. The question still goes to the new chat, which shows up on the list.
        if (openChat.current === null) {
          shownFor.current = chatKey(user.id, id);
          openChat.current = id;
          navigate(`/troy/c/${id}`, { replace: true });
        }
      }
      const controller = new AbortController();
      abortRef.current = controller;
      let res: Awaited<ReturnType<typeof sendMessage>>;
      try {
        res = await sendMessage(id, user.id, text, controller.signal);
      } catch (e) {
        // At the daily limit the question is refused before it's saved, so a
        // chat made for it is empty. It goes, so empty chats don't push real
        // ones out of the three a free account sees.
        if (madeForThis && e instanceof QuotaError) {
          const emptyId = id;
          const owner = user.id;
          // It leaves the list once the delete goes through, tried twice. If it
          // doesn't, the list is read again so it shows what's saved.
          deleteConversation(emptyId, owner)
            .catch(() => deleteConversation(emptyId, owner))
            .then(
              () => qc.setQueryData<TroyConversationSummary[]>(['troy-conversations', owner], (prev) => (prev ?? []).filter((c) => c.id !== emptyId)),
              () => qc.invalidateQueries({ queryKey: ['troy-conversations', owner] }),
            );
          if (openChat.current === emptyId) {
            openChat.current = null;
            navigate('/troy', { replace: true });
          }
        }
        throw e;
      }
      if (openChat.current === id && turn === accountTurn.current) setMessages((prev) => [...prev, { ...res.message, preview: res.preview ?? null }]);
      qc.invalidateQueries({ queryKey: ['troy-conversations', user.id] });
    },
    [user, conversationId, navigate, qc],
  );

  const sendVisitor = useCallback(
    async (text: string, history: TroyMessage[]) => {
      const turn = accountTurn.current;
      const controller = new AbortController();
      abortRef.current = controller;
      const res = await askAsVisitor(text, answeredTurns(history), controller.signal);
      // An account signed in while it was answered, and the visitor's chat went with it.
      if (turn !== accountTurn.current) return;
      setMessages((prev) => [...prev, { id: localId('troy'), role: 'assistant', content: res.reply, created_at: new Date().toISOString() }]);
      qc.setQueryData(['troy-visitor-status'], { questionsUsed: res.questionsUsed, questionsLimit: res.questionsLimit, resetsAt: res.resetsAt });
    },
    [qc],
  );

  const send = useCallback(
    async (text: string) => {
      const t = text.trim();
      if (!t || busy || loadingChat || chatFailed) return;
      if (!hasTroyConsent()) {
        setPending(t);
        setConsentOpen(true);
        return;
      }
      setError(null);
      setUnsent(null);
      setQuotaHit(null);
      setTurnedAway(null);
      const turn = accountTurn.current;
      const userMsg: TroyMessage = { id: localId('me'), role: 'user', content: t, created_at: new Date().toISOString() };
      const history = messages;
      setMessages((prev) => [...prev, userMsg]);
      setBusy(true);
      try {
        if (signedIn) await sendSignedIn(t);
        else await sendVisitor(t, history);
      } catch (e) {
        // Stopped, or the account it was asked from is no longer the one here.
        if ((e as Error)?.name === 'AbortError' || turn !== accountTurn.current) return;
        if (e instanceof QuotaError) {
          setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
          setQuotaHit(e.quota);
          if (!signedIn) {
            // The count read earlier can be behind, as when someone else on the
            // same connection asked. It takes the API's answer, so the count and
            // the limit card agree, and the question waits for sign-up.
            qc.setQueryData(['troy-visitor-status'], e.quota);
            setTurnedAway(t);
          }
        } else if (e instanceof VisitorChatUnavailable) {
          setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
          qc.setQueryData(['troy-visitor-status'], null);
        } else if (e instanceof ApiError && e.status === 404 && /profile/i.test(e.message)) {
          setError('Your account is still being set up. Give it a minute and try again.');
        } else if (!signedIn) {
          // A visitor's chat lives in this tab. The question comes off it, so
          // it isn't kept or sent as history, and it waits to be sent again.
          setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
          setUnsent(t);
        } else {
          setError("Troy couldn't answer that just now. Try again in a moment.");
        }
      } finally {
        setBusy(false);
        abortRef.current = null;
      }
    },
    [busy, loadingChat, chatFailed, messages, signedIn, sendSignedIn, sendVisitor, qc],
  );

  // A question handed over from another page, /troy?q=...
  useEffect(() => {
    const q = search.get('q');
    if (!q || autoAsked.current || authLoading || loadingChat || chatFailed) return;
    if (!signedIn && visitorStatus.isLoading) return;
    if (!signedIn && !visitorAvailable && isConfigured) return;
    // A visitor already at the day's limit keeps the question in the address,
    // so signing up from the limit card comes back and asks it.
    if (visitorLimit) return;
    autoAsked.current = true;
    search.delete('q');
    setSearch(search, { replace: true });
    void send(q);
  }, [search, setSearch, authLoading, loadingChat, chatFailed, signedIn, visitorStatus.isLoading, visitorAvailable, visitorLimit, isConfigured, send]);

  // The brief has a card of its own above the chat rather than a place in it.
  // A message added here would vanish when the chat is opened again, and
  // wouldn't go with the next question as the rest of the chat does.
  const todaysBrief = useCallback(async () => {
    if (!user) return;
    const userId = user.id;
    const read = ++briefRead.current;
    setBrief({ userId, status: 'loading' });
    try {
      const res = await getJson<{ brief?: { brief_text: string; date: string; is_current?: boolean } | null }>(`/v1/daily-brief?userId=${encodeURIComponent(userId)}`);
      if (read !== briefRead.current) return;
      const b = res.brief;
      setBrief(b?.brief_text ? { userId, status: 'shown', text: b.brief_text, date: b.date, current: b.is_current !== false } : { userId, status: 'none' });
    } catch {
      if (read === briefRead.current) setBrief({ userId, status: 'failed' });
    }
  }, [user]);

  const hideBrief = useCallback(() => {
    briefRead.current += 1;
    setBrief(null);
  }, []);

  // Another account signing in, here or in another tab, takes the brief off
  // the screen, along with any answer still on its way for the last one.
  useEffect(() => {
    hideBrief();
  }, [user?.id, hideBrief]);

  // The plan as it stands now, for a scan that waits for it to load.
  const planRef = useRef({ loading: planLoading, gold: isGold });
  useEffect(() => {
    planRef.current = { loading: planLoading, gold: isGold };
  }, [planLoading, isGold]);


  const onPhoto = useCallback(
    async (file: File) => {
      if (!user || scanning.current) return;
      // A scan belongs to the account that started it. If another account
      // signs in, or this one signs out, before it's done, what it found is
      // dropped before it's counted or offered to add, so one account's
      // receipt never lands in another account or the browser's own stack.
      const owner = user.id;
      const ours = () => stillSignedInAs(owner);
      // A change of account frees the page, so only a scan that's still the
      // page's own lets it go when it ends.
      const turn = accountTurn.current;
      scanning.current = true;
      setError(null);
      // Busy from the start, so the page shows something is happening while
      // the plan and the scan limit are checked.
      setBusy(true);
      try {
        // Gold scans without a limit, so a plan that hasn't loaded isn't
        // counted as Free. It gets a few seconds to arrive.
        for (let waited = 0; planRef.current.loading && waited < 5000; waited += 250) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        if (!ours()) return;
        if (planRef.current.loading) {
          setError('Your plan is still loading. Try the receipt again in a moment.');
          return;
        }
        const gold = planRef.current.gold;
        if (!gold) {
          const s = await scanStatus(owner);
          if (!ours()) return;
          if (s.scansUsed >= s.scansLimit) {
            openTrial({ reason: `Free accounts get ${s.scansLimit} receipt scans every 30 days, and you've used them.`, campaign: 'webapp-trial' });
            return;
          }
        }
        const base64 = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
          r.onerror = reject;
          r.readAsDataURL(file);
        });
        const result = await scanReceipt(base64, file.type || 'image/jpeg');
        if (!ours()) return;
        if (!result.items?.length) {
          setError("Troy couldn't find any metal on that receipt.");
          return;
        }
        // A scan counts once it has found metal, the way the iPhone app counts
        // it. A photo that can't be read, a scan that fails or a receipt with
        // nothing on it doesn't use one up. If the count doesn't go through,
        // what was found still shows.
        if (!gold) {
          try {
            await countScan(owner);
          } catch (e) {
            console.error('counting the receipt scan failed', e);
          }
        }
        if (!ours()) return;
        setImportRows({
          owner,
          source: result.dealer ? `${result.dealer} receipt` : 'your receipt',
          rows: result.items.map((it) => ({
            description: it.description,
            metal: it.metal,
            weight: it.ozt,
            quantity: it.quantity,
            purchasePrice: it.unitPrice ?? (it.extPrice && it.quantity ? it.extPrice / it.quantity : undefined),
            purchaseDate: result.purchaseDate,
            dealer: result.dealer,
          })),
        });
      } catch {
        if (ours()) setError("That receipt didn't scan. Try a clearer photo.");
      } finally {
        if (turn === accountTurn.current) {
          setBusy(false);
          scanning.current = false;
        }
      }
    },
    [user, openTrial],
  );

  const onSpreadsheet = useCallback(async (file: File) => {
    const owner = signedInAs();
    try {
      const rows = await parseSpreadsheet(file);
      if (stillSignedInAs(owner)) setImportRows({ owner, rows, source: file.name });
    } catch {
      if (stillSignedInAs(owner)) setError("That file couldn't be read.");
    }
  }, []);

  const isEmpty = messages.length === 0 && !busy && !loadingChat;
  const hasStack = holdings.length > 0 && signedIn;
  const heldMetals = useMemo(() => [...new Set(holdings.map((h) => h.metal))] as Metal[], [holdings]);
  // The day is read once, so the chips don't change under someone at midnight.
  const [chipDay] = useState(() => new Date());
  const chips = useMemo(() => troyStarters({ hasStack, heldMetals, now: chipDay }), [hasStack, heldMetals, chipDay]);
  const visitorBlocked = !authLoading && !signedIn && !visitorStatus.isLoading && !visitorAvailable;

  const list = signedIn ? (
    <ConversationList
      conversations={conversations.data ?? []}
      activeId={conversationId}
      isGold={isGold}
      planKnown={!planLoading}
      onSelect={(id) => {
        setListOpen(false);
        setQuotaHit(null);
        navigate(`/troy/c/${id}`);
      }}
      onNew={() => {
        setListOpen(false);
        setQuotaHit(null);
        // A note about the last chat, like a delete that failed, doesn't
        // follow into the new one, so the empty chat opens at the top.
        setError(null);
        setMessages([]);
        navigate('/troy');
      }}
      onDelete={async (id) => {
        if (!user) return;
        const owner = user.id;
        try {
          await deleteConversation(id, owner);
        } catch (e) {
          // Gone already, deleted in the app say, is as good as deleted here.
          // Anything else means the chat is still saved, so it stays.
          if (!(e instanceof ApiError && e.status === 404)) {
            if (stillSignedInAs(owner)) setError("That chat couldn't be deleted. Check your connection and try again.");
            return;
          }
        }
        qc.setQueryData<TroyConversationSummary[]>(['troy-conversations', owner], (prev) => (prev ?? []).filter((c) => c.id !== id));
        if (stillSignedInAs(owner) && id === conversationId) navigate('/troy');
      }}
    />
  ) : null;

  return (
    <div className="flex h-[calc(100dvh-6.75rem)] lg:h-[calc(100dvh-3.5rem)] min-h-0">
      {signedIn && <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-line bg-bg-elev">{list}</aside>}

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {signedIn && (
              <button type="button" onClick={() => setListOpen(true)} className="md:hidden h-9 w-9 flex items-center justify-center rounded-lg text-fg-2 hover:bg-surface-2" aria-label="Your chats">
                <PanelLeft size={18} />
              </button>
            )}
            <img src="/troy-96.png" alt="Troy" className="h-8 w-8 rounded-full" width={32} height={32} />
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-fg">Troy</div>
              <div className="text-[12px] text-fg-3 truncate">Stack analyst</div>
            </div>
          </div>
          <div className="text-[12px] text-fg-3 text-right">
            {!signedIn && left != null && (
              <span>
                {left} of {visitorStatus.data?.questionsLimit} free questions left today
                <span className="hidden sm:inline">
                  {' · '}
                  <Link to={signInHref} className="font-semibold text-gold hover:text-gold-2">
                    Sign in
                  </Link>
                </span>
              </span>
            )}
            {/* Until the plan is known it isn't Free, it's unknown. */}
            {signedIn && !planLoading && !isGold && (
              <button type="button" onClick={() => openTrial({ reason: 'Gold gives you 30 questions a day with Troy.', campaign: 'webapp-troy-limit' })} className="font-semibold text-gold hover:text-gold-2">
                Free plan, 3 a day
              </button>
            )}
          </div>
        </div>

        <div ref={scrollRef} className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-4 py-6 space-y-6">
            {brief && brief.userId === user?.id && <BriefCard brief={brief} onRetry={() => void todaysBrief()} onHide={hideBrief} />}
            {isEmpty && !limit && !chatFailed && (
              <div className="flex flex-col items-center text-center pt-6 sm:pt-12">
                <img src="/troy-96.png" srcSet="/troy-96.png 1x, /troy-192.png 2x" alt="Troy" className="h-20 w-20 rounded-full shadow-card" width={80} height={80} />
                <h1 className="mt-4 text-[24px] sm:text-[28px] font-semibold tracking-tight text-fg">Ask Troy anything</h1>
                <p className="mt-1.5 max-w-md text-[15px] text-fg-2">
                  {signedIn
                    ? holdings.length
                      ? 'He knows your stack, and what moved the market today.'
                      : 'Ask about the market, a coin, or the news. Add your stack and he\'ll factor it in.'
                    : 'He reads the gold and silver news all day. Ask what moved, what a coin is worth, or where the ratio sits.'}
                </p>
                {visitorBlocked ? (
                  <div className="mt-6 w-full max-w-md text-left">
                    <SignInCard href={signInHref} />
                  </div>
                ) : (
                  <div role="group" aria-label="Questions to start with" className="mt-6 grid w-full max-w-lg gap-2 sm:grid-cols-2">
                    {isGold && (
                      <button type="button" onClick={() => void todaysBrief()} className="rounded-xl border border-line bg-surface px-4 py-3 text-left text-[14px] text-fg hover:border-gold">
                        Today's brief
                      </button>
                    )}
                    {chips.map((c) => (
                      <button key={c.label} type="button" onClick={() => void send(c.q)} className="rounded-xl border border-line bg-surface px-4 py-3 text-left text-[14px] text-fg hover:border-gold">
                        {c.label}
                      </button>
                    ))}
                    {signedIn && (
                      <>
                        <button type="button" onClick={() => scanInput.current?.click()} className="rounded-xl border border-line bg-surface px-4 py-3 text-left text-[14px] text-fg hover:border-gold">
                          Scan a receipt
                        </button>
                        <input ref={scanInput} type="file" accept="image/*" className="hidden" aria-hidden="true" tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; if (f) void onPhoto(f); e.target.value = ''; }} />
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
            {loadingChat && (
              <p className="pt-10 text-center text-[14px] text-fg-3" role="status">
                Loading this chat
              </p>
            )}
            {chatFailed && (
              <div className="pt-6">
                <ErrorNote onRetry={() => setChatTry((n) => n + 1)}>This chat didn't load.</ErrorNote>
              </div>
            )}
            {messages.map((m) => (
              <MessageBubble key={m.id} message={m} userId={user?.id} canListen={isGold && m.role === 'assistant'} />
            ))}
            {busy && <TypingIndicator />}
            {limit && <LimitCard quota={limit} audience={!signedIn ? 'visitor' : !planLoading && !isGold ? 'free' : 'other'} signUpHref={`/auth?mode=signup&${nextParam}`} signInHref={`/auth?mode=signin&${nextParam}`} />}
            {error && (
              <div className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-[14px] text-fg-2" role="alert">
                {error}
              </div>
            )}
            {unsent && !signedIn && (
              <div className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-[14px] text-fg-2" role="alert">
                <p>Troy couldn't answer that just now.</p>
                <p className="mt-1 truncate text-fg-3">{unsent}</p>
                <button type="button" onClick={() => void send(unsent)} disabled={busy} className="mt-2 font-semibold text-gold hover:underline disabled:opacity-40">
                  Ask again
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-line bg-bg px-4 pt-3 pb-4">
          <div className="mx-auto max-w-3xl">
            <Composer
              onSend={(t) => void send(t)}
              onStop={() => abortRef.current?.abort()}
              busy={busy}
              disabled={visitorBlocked || Boolean(limit) || loadingChat || chatFailed}
              placeholder={visitorBlocked ? 'Sign in to ask Troy' : loadingChat ? 'Loading this chat' : chatFailed ? "This chat didn't load" : 'Ask Troy anything'}
              maxLength={signedIn ? 2000 : 500}
              onPhoto={signedIn ? (f) => void onPhoto(f) : undefined}
              onSpreadsheet={signedIn ? (f) => void onSpreadsheet(f) : undefined}
            />
            <p className="mt-2 text-center text-[11px] text-fg-3">Troy is an AI. His answers are analysis, not financial advice.</p>
          </div>
        </div>
      </section>

      <Sheet open={listOpen} onClose={() => setListOpen(false)} title="Your chats">
        <div className="h-[60vh] -mx-5">{list}</div>
      </Sheet>
      <ConsentDialog
        open={consentOpen}
        onClose={() => {
          setConsentOpen(false);
          setPending(null);
        }}
        onAccept={() => {
          setConsentOpen(false);
          const p = pending;
          setPending(null);
          if (p) setTimeout(() => void send(p), 0);
        }}
      />
      {importRows && importRows.owner === userId && (
        <ImportSheet
          rows={importRows.rows}
          source={importRows.source}
          onClose={() => setImportRows(null)}
          onConfirm={async (rows, batchId) => {
            const owner = importRows.owner;
            const forms: HoldingFormData[] = rows
              .filter((r) => r.metal && r.weight)
              .map((r) => ({
                metal: r.metal!,
                type: r.description || 'Imported item',
                weight: r.weight!,
                weightUnit: 'oz',
                quantity: r.quantity && r.quantity > 0 ? r.quantity : 1,
                purchasePrice: r.purchasePrice ?? 0,
                purchaseDate: r.purchaseDate || '',
                dealer: r.dealer,
                taxes: r.taxes,
                shipping: r.shipping,
                note: r.note,
              }));
            const n = await addMany(forms, batchId);
            // Saved in the account that picked them. The note about it only
            // shows if that account is still the one here.
            if (!stillSignedInAs(owner)) return;
            setMessages((prev) => [
              ...prev,
              { id: localId('ack'), role: 'assistant', content: `Added ${n} ${n === 1 ? 'item' : 'items'} to your stack from ${importRows.source}.`, created_at: new Date().toISOString() },
            ]);
          }}
        />
      )}
    </div>
  );
}
