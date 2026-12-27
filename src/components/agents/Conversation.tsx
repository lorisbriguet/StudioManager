import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useChanged } from "../../hooks/useChanged";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ChevronRight } from "lucide-react";
import { conversation, type Item } from "../../lib/agents";
import { scrollBehavior } from "../../lib/motion";
import { settle, unread, useSent } from "../../lib/outbox";
import { visibleInterval } from "../../lib/visibleInterval";
import { useT } from "../../i18n/useT";
import { EmptyState, IconButton, ICONS, ICON_SIZE } from "../ui";
import { ExternalLink } from "./ExternalLink";
import { CodeBlock } from "./CodeBlock";

const REFRESH_MS = 3000;
/** Within this many px of the bottom counts as "at the bottom". */
const STICK_PX = 80;
/** An agent's own reply as the last message, older than this, means its turn is over. */
const REPLY_SETTLED_MS = 8000;

type Anchor = { key: string; top: number };

/**
 * The first message in view in the scroller around `root`, and where it sits; null when none
 * is, undefined when the conversation isn't mounted in a scroller (the anchor then stays).
 */
function findAnchor(root: HTMLElement | null): Anchor | null | undefined {
  const scroller = root?.parentElement;
  if (!root || !scroller) return undefined;
  const base = scroller.getBoundingClientRect().top;
  for (const el of root.querySelectorAll<HTMLElement>("[data-anchor-key]")) {
    const r = el.getBoundingClientRect();
    if (r.bottom > base + 1) return { key: el.dataset.anchorKey ?? "", top: r.top - base };
  }
  return null;
}

/** Scroll by however far the anchored message moved, so it stays where the reader saw it. */
function keepAnchor(root: HTMLElement, scroller: HTMLElement, a: Anchor) {
  const el = Array.from(root.querySelectorAll<HTMLElement>("[data-anchor-key]")).find(
    (e) => e.dataset.anchorKey === a.key,
  );
  if (!el) return;
  const moved = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - a.top;
  if (moved !== 0) scroller.scrollTop += moved;
}

/**
 * Whether the agent is working on something right now. The status alone is not enough: it
 * stays "busy" while the agent only waits on a background task, long after its last reply.
 * The turn is over once the newest thing in the conversation is the agent's own reply and
 * it has been there a few seconds; a tool call, or a message sent to the agent, means more
 * is coming.
 */
export function isWorkingNow(working: boolean, items: Item[], now = Date.now()): boolean {
  if (!working) return false;
  const last = items[items.length - 1];
  if (!last || last.kind !== "assistant" || !last.at) return true;
  return now - Date.parse(last.at) < REPLY_SETTLED_MS;
}

interface ConversationProps {
  sessionId: string;
  /** Refetch every 3 s while true and the window is visible. */
  working: boolean;
}

export function Conversation({ sessionId, working }: ConversationProps) {
  const t = useT();
  const [items, setItems] = useState<Item[]>([]);
  /** The session whose first load is in: from then on, new replies are announced. */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  /** Shown state of `stickRef`: off while the reader is scrolled up (the jump button shows). */
  const [atBottom, setAtBottom] = useState(true);

  // Opening another agent starts from an empty list, at its latest message.
  if (useChanged(sessionId)) {
    setItems([]);
    setAtBottom(true);
  }

  useEffect(() => {
    // Per-effect token: a response for a previous session is ignored.
    let alive = true;
    // One call at a time: a slow call never piles up or resolves out of order.
    let inflight = false;
    const load = () => {
      if (inflight) return;
      inflight = true;
      conversation(sessionId)
        .then((list) => {
          if (!alive) return;
          setItems(list);
          setLoadedFor(sessionId);
        })
        // Keep what is shown; the next refresh may succeed.
        .catch(() => {})
        .finally(() => {
          inflight = false;
        });
    };
    void load();
    const stop = working ? visibleInterval(load, REFRESH_MS) : null;
    return () => {
      alive = false;
      stop?.();
    };
  }, [sessionId, working]);

  /** Where the scroller was at the last scroll event or jump of ours, to tell which way it moved. */
  const lastTopRef = useRef(Number.POSITIVE_INFINITY);

  // The transcript is the last 300 items: a new message pushes the oldest off the top and
  // everything below moves up. WebKit has no scroll anchoring, so a reader scrolled up would
  // be carried along by the height of what was dropped. Remember the first message in view
  // and where it sat; after each update, scroll by however far it moved.
  const anchorRef = useRef<Anchor | null>(null);
  const captureAnchor = () => {
    const a = findAnchor(rootRef.current);
    if (a !== undefined) anchorRef.current = a;
  };

  // The panel's scroller is the parent. New replies pull the view down only while the reader
  // is already at the bottom; once they scroll up they stay where they are.
  // Only a move up lets go of the bottom. The scroll event of our own jump arrives a frame
  // later, and if the content grew meanwhile (code blocks, images, the question card above)
  // it reads as far from the bottom although nobody scrolled: that unpinned the chat and
  // left it near the top.
  useEffect(() => {
    const scroller = rootRef.current?.parentElement;
    if (!scroller) return;
    const onScroll = () => {
      const top = scroller.scrollTop;
      if (scroller.scrollHeight - top - scroller.clientHeight <= STICK_PX) stickRef.current = true;
      else if (top < lastTopRef.current) stickRef.current = false;
      lastTopRef.current = top;
      setAtBottom(stickRef.current);
      captureAnchor();
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, []);

  // Pinned to the bottom until the reader scrolls up: also when the size changes after a
  // load (the panel still sliding in, the window shown after it rendered, code blocks laid
  // out late). A single jump on load was lost in those cases and the chat opened at the top.
  useEffect(() => {
    const root = rootRef.current;
    const scroller = root?.parentElement;
    if (!root || !scroller || typeof ResizeObserver === "undefined") return;
    const pin = () => {
      if (!stickRef.current) return;
      scroller.scrollTop = scroller.scrollHeight;
      lastTopRef.current = scroller.scrollTop;
    };
    const observer = new ResizeObserver(pin);
    observer.observe(root);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  const jumpToLatest = () => {
    const scroller = rootRef.current?.parentElement;
    stickRef.current = true;
    setAtBottom(true);
    scroller?.scrollTo?.({ top: scroller.scrollHeight, behavior: scrollBehavior() });
  };

  const groups = useMemo(() => keyed(groupTools(items)), [items]);
  useLayoutEffect(() => {
    const root = rootRef.current;
    const scroller = root?.parentElement;
    const a = anchorRef.current;
    if (root && scroller && a && !stickRef.current) keepAnchor(root, scroller, a);
    captureAnchor();
  }, [groups]);

  useEffect(() => {
    stickRef.current = true;
  }, [sessionId]);

  // Messages sent from here that the transcript does not show yet.
  const sent = useSent(sessionId);
  const waiting = useMemo(() => unread(sent, items), [sent, items]);
  useEffect(() => {
    if (loadedFor === sessionId) settle(sessionId, items);
  }, [items, loadedFor, sessionId]);

  // Recomputed on every refresh (every 3 s while working), so the dots go once the reply settles.
  const busyNow = isWorkingNow(working, items);

  useEffect(() => {
    if (!stickRef.current) return;
    endRef.current?.scrollIntoView?.({ block: "end" });
    const scroller = rootRef.current?.parentElement;
    if (scroller) lastTopRef.current = scroller.scrollTop;
  }, [items, busyNow, waiting.length]);

  // A live region: replies that arrive (or grow, while the agent works) are read out
  // without moving focus. It turns on after a session's first load, so opening an
  // agent doesn't read out its whole history.
  const live = loadedFor === sessionId;
  return (
    <div ref={rootRef} role={live ? "log" : undefined} aria-live={live ? "polite" : undefined}>
      {items.length === 0 && waiting.length === 0 ? (
        <EmptyState icon={ICONS.agents} message={t.agents_no_conversation} />
      ) : (
        <div className="max-w-3xl mx-auto px-5 py-5 space-y-6">
          {groups.map((g) =>
            g.kind === "tools" ? (
              <ToolRun key={g.key} anchorKey={g.key} tools={g.tools} />
            ) : g.item.kind === "user" ? (
              <div key={g.key} data-anchor-key={g.key} className="flex justify-end">
                <div className="max-w-[80%] rounded-xl bg-[var(--color-input-bg)] px-4 py-2.5 text-sm whitespace-pre-wrap break-words">
                  {g.item.text}
                </div>
              </div>
            ) : g.item.kind === "assistant" ? (
              <div key={g.key} data-anchor-key={g.key} className="agent-markdown text-sm leading-relaxed break-words">
                <Markdown remarkPlugins={[remarkGfm]} components={{ a: ExternalLink, pre: CodeBlock }}>{g.item.text}</Markdown>
              </div>
            ) : null,
          )}
          {waiting.map((m, i) => (
            <div key={`sent-${m.sentAt}-${i}`} className="flex flex-col items-end gap-1" data-testid="agent-unread">
              <div className="max-w-[80%] rounded-xl bg-[var(--color-input-bg)] px-4 py-2.5 text-sm whitespace-pre-wrap break-words opacity-50">
                {m.text}
              </div>
              <span className="text-xs text-muted">{t.agents_message_unread}</span>
            </div>
          ))}
          {busyNow && <WorkingDots label={t.agents_working} />}
          <div ref={endRef} />
          {!atBottom && (
            // Sticks to the bottom of the scroller while the reader is scrolled up.
            <div className="sticky bottom-3 flex justify-end pointer-events-none">
              <IconButton
                icon={ICONS.scrollToLatest}
                label={t.agents_scroll_latest}
                onClick={jumpToLatest}
                className="pointer-events-auto rounded-full bg-[var(--color-surface)] border border-[var(--color-input-border)] shadow-menu"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Three pulsing dots at the end of the conversation while the agent works. */
function WorkingDots({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex items-center gap-1 text-muted" data-testid="agent-working">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          aria-hidden
          className="agent-working-dot size-1.5 rounded-full bg-current"
          style={{ animationDelay: `${i * 160}ms` }}
        />
      ))}
    </div>
  );
}

type ToolItem = Extract<Item, { kind: "tool" }>;
type Group = { kind: "tools"; tools: ToolItem[] } | { kind: "message"; item: Item };

/** Folds each run of consecutive tool calls into one group, like the desktop app. */
function groupTools(items: Item[]): Group[] {
  const out: Group[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (it.kind === "tool") {
      if (last?.kind === "tools") last.tools.push(it);
      else out.push({ kind: "tools", tools: [it] });
    } else {
      out.push({ kind: "message", item: it });
    }
  }
  return out;
}

type KeyedGroup = Group & { key: string };

/**
 * Gives each group a key from what it holds, not where it sits: the window slides, so an index
 * would hand a row's state (an open tool run) to its neighbour and give the scroll no row to
 * hold on to. A group of tools is named by its first call, so it keeps its key as calls join it.
 */
function keyed(groups: Group[]): KeyedGroup[] {
  const seen = new Map<string, number>();
  return groups.map((g) => {
    const it = g.kind === "tools" ? g.tools[0] : g.item;
    const body = it.kind === "tool" ? `${it.name}|${it.summary}` : it.text;
    const base = `${g.kind === "tools" ? "tools" : it.kind}|${it.at ?? ""}|${body.slice(0, 40)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...g, key: n === 1 ? base : `${base}#${n}` };
  });
}

function ToolRun({ tools, anchorKey }: { tools: ToolItem[]; anchorKey: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const label = tools.length === 1 ? `${t.agents_used_tool} ${tools[0].name}` : t.agents_used_tools.replace("{n}", String(tools.length));
  return (
    <div data-anchor-key={anchorKey} className="text-xs text-muted">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 rounded-md px-1.5 py-0.5 -mx-1.5 hover:bg-[var(--color-hover-row)] hover:text-[var(--color-text)]"
      >
        <ChevronRight size={ICON_SIZE.control} className={`transition-transform ${open ? "rotate-90" : ""}`} />
        {label}
      </button>
      {open && (
        <ul className="mt-1.5 ml-1.5 pl-3 border-l border-[var(--color-border-divider)] space-y-1">
          {tools.map((tool, i) => (
            <li key={i} className="font-mono truncate">
              <span className="text-[var(--color-text)]">{tool.name}</span>
              {tool.summary && <span> · {tool.summary}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
