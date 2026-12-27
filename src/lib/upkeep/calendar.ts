import {
  createCalendarEvent,
  deleteCalendarEvent,
} from "../appleCalendar";
import { useAppStore } from "../../stores/app-store";
import { useOrgStore } from "../../stores/org-store";
import { notify, getLabels } from "../notify";
import { modeActive } from "../activeMode";
import { effectiveDue, shouldMoveEvent } from "./schedule";
import { equipmentOrgId } from "../../db";
import { getMachine, getMachines } from "../../db/queries/machines";
import { getUpkeepItem, getUpkeepItems, setItemCalendarEvent } from "../../db/queries/upkeepItems";
import { getSubscription, getSubscriptions, setSubscriptionCalendarEvent } from "../../db/queries/subscriptions";
import type { Machine, Subscription, UpkeepAlert, UpkeepItem } from "../../types/upkeep";

/**
 * Upkeep items and subscriptions in Apple Calendar: one all-day event per
 * item for its NEXT due date, with a display alarm, so the reminder fires even
 * when the app is closed. Every function here swallows calendar failures
 * (one notify.error) and returns the ids to persist, so a save never fails
 * because of the calendar. Test and presentation modes never touch Apple
 * Calendar: their databases are copies or demos, the calendar is the real one.
 */

type ConcreteAlert = Exclude<UpkeepAlert, "default">;

/** Alarm offset in minutes from midnight of the event day; null = no alarm. */
export function alertMinutes(alert: UpkeepAlert, settingsDefault: ConcreteAlert): number | null {
  const resolved = alert === "default" ? settingsDefault : alert;
  switch (resolved) {
    case "day_9am":
      return 540; // 9:00 on the day
    case "day_before":
      return -900; // 9:00 the day before
    case "week_before":
      return -9540; // 9:00 seven days before
    default:
      return null;
  }
}

export interface SyncOptions {
  /** Recreate an existing event even when its date has not moved (title or alert changed). */
  force?: boolean;
  /**
   * Moving an event creates the new one first. With this callback the old
   * uid is handed over instead of deleted, so the caller deletes it only once
   * the new ids are stored (and keeps it if they are not).
   */
  onReplaced?: (oldUid: string) => void;
}

type ItemEventIds = Pick<UpkeepItem, "calendar_event_id" | "calendar_event_date">;
type SubscriptionEventIds = Pick<Subscription, "calendar_event_id">;

const notifyFailure = (e: unknown) => notify.error(getLabels().calendar_sync_failed, e);

/** Test or presentation mode: leave the real Apple Calendar alone. */
const calendarOff = modeActive;

/**
 * Calendar sync is on. When it is off, no sync or delete step may reach Apple
 * Calendar (it would open, and macOS would ask for access): rows keep their
 * event ids, which the purge at the next turning on needs. removeUpkeepEvent
 * doesn't check this, so an event made by a sync already under way can still
 * be taken back after a switch to an organisation with sync off.
 */
const syncOn = () => useAppStore.getState().calendarSync;

function resolveAlert(alert: UpkeepAlert): number | null {
  return alertMinutes(alert, useAppStore.getState().upkeepAlertDefault ?? "day_9am");
}

/** Delete an event by uid; true when there is nothing left to track. */
export async function removeUpkeepEvent(uid: string | null): Promise<boolean> {
  if (!uid) return true;
  if (calendarOff()) return false;
  try {
    await deleteCalendarEvent(uid);
    return true;
  } catch (e) {
    notifyFailure(e);
    return false;
  }
}

/** Move = create the new event first; the old one goes only after that succeeded. */
async function moveEvent(
  oldUid: string | null,
  event: { title: string; date: string; alertMinutes: number | null },
  opts: SyncOptions
): Promise<string> {
  const uid = await createCalendarEvent(event);
  if (oldUid) {
    if (opts.onReplaced) opts.onReplaced(oldUid);
    else await removeUpkeepEvent(oldUid);
  }
  return uid;
}

/** "Item · Machine": the title of an upkeep event, in Apple Calendar and in the app. */
export function upkeepEventTitle(
  item: Pick<UpkeepItem, "title">,
  machine: Pick<Machine, "name">
): string {
  return `${item.title} · ${machine.name}`;
}

/** The date the item's event should be on, or null when it should have none. */
function wantedItemDue(item: UpkeepItem, machine: Machine): string | null {
  const due = effectiveDue(item);
  const wanted =
    !item.archived &&
    item.in_calendar !== 0 &&
    machine.status !== "retired";
  return wanted ? due : null;
}

function subscriptionWanted(sub: Subscription): boolean {
  return sub.status !== "cancelled" && sub.in_calendar !== 0;
}

/**
 * True when syncing this item would change nothing: the same decisions as
 * `syncItemEvent`, without touching the calendar or the database.
 */
function itemInStep(item: UpkeepItem, machine: Machine, force: boolean): boolean {
  if (!syncOn() || equipmentOrgId()) return true;
  const due = wantedItemDue(item, machine);
  if (due === null) return !item.calendar_event_id && !item.calendar_event_date;
  return (
    !!item.calendar_event_id &&
    !force &&
    !shouldMoveEvent(item.calendar_event_date, due, item.schedule)
  );
}

/** Same for a subscription and `syncSubscriptionEvent`. */
function subscriptionInStep(sub: Subscription, force: boolean): boolean {
  if (!syncOn()) return true;
  if (!subscriptionWanted(sub)) return !sub.calendar_event_id;
  return !!sub.calendar_event_id && !force;
}

export async function syncItemEvent(
  item: UpkeepItem,
  machine: Machine,
  opts: SyncOptions = {}
): Promise<ItemEventIds> {
  const current: ItemEventIds = {
    calendar_event_id: item.calendar_event_id,
    calendar_event_date: item.calendar_event_date,
  };
  if (calendarOff() || !syncOn()) return current;
  // Borrowed equipment: the organisation that owns it keeps the calendar events.
  if (equipmentOrgId()) return current;
  const due = wantedItemDue(item, machine);

  if (due === null) {
    const removed = await removeUpkeepEvent(item.calendar_event_id);
    return removed ? { calendar_event_id: null, calendar_event_date: null } : current;
  }

  if (
    item.calendar_event_id &&
    !opts.force &&
    !shouldMoveEvent(item.calendar_event_date, due, item.schedule)
  ) {
    return current;
  }

  const event = {
    title: upkeepEventTitle(item, machine),
    date: due,
    alertMinutes: resolveAlert(item.alert),
  };
  try {
    const uid = await moveEvent(item.calendar_event_id, event, opts);
    return { calendar_event_id: uid, calendar_event_date: due };
  } catch (e) {
    notifyFailure(e);
    return current;
  }
}

/**
 * Renewal event on `renews_on`. Subscriptions don't store the event's date,
 * so callers pass `force` whenever renews_on, the name or the alert changed.
 */
export async function syncSubscriptionEvent(
  sub: Subscription,
  opts: SyncOptions = {}
): Promise<SubscriptionEventIds> {
  const current: SubscriptionEventIds = { calendar_event_id: sub.calendar_event_id };
  if (calendarOff() || !syncOn()) return current;
  if (!subscriptionWanted(sub)) {
    const removed = await removeUpkeepEvent(sub.calendar_event_id);
    return removed ? { calendar_event_id: null } : current;
  }
  if (sub.calendar_event_id && !opts.force) return current;

  const event = {
    title: getLabels().upkeep_renewal_event_title.replace("{name}", sub.name),
    date: sub.renews_on,
    alertMinutes: resolveAlert(sub.alert),
  };
  try {
    const uid = await moveEvent(sub.calendar_event_id, event, opts);
    return { calendar_event_id: uid };
  } catch (e) {
    notifyFailure(e);
    return current;
  }
}

// ── Orchestration used by the upkeep hooks ──────────────────────────────────

// One chain per item/subscription: two quick edits of the same row run their
// calendar work one after the other, so the second sees the first's event id
// instead of creating a duplicate event.
const chains = new Map<string, Promise<unknown>>();

function serialize<T>(key: string, work: () => Promise<T>): Promise<T | undefined> {
  const prev = chains.get(key) ?? Promise.resolve();
  const next: Promise<T | undefined> = prev
    .then(work)
    .catch((e) => {
      notifyFailure(e);
      return undefined;
    })
    .finally(() => {
      if (chains.get(key) === next) chains.delete(key);
    });
  chains.set(key, next);
  return next;
}

// Event uid each row's last sync left in the calendar. A delete reads its row
// before the delete, possibly while a sync is still creating or moving the
// event; its removal step runs after that sync on the same chain and takes
// the uid from here, so the event the sync just made is the one removed.
const latestUid = new Map<string, string | null>();

/**
 * The organisation open when a sync step starts. A step reads its row, runs
 * osascript (up to 10 s) and writes the new uid back: `same()` (false while
 * a switch is in progress) is checked before each DB call, and the write is
 * bound to `org` so Rust refuses it once another organisation is open.
 */
function orgGuard(): { org: string; same: () => boolean } {
  const org = useOrgStore.getState().activeId;
  return {
    org,
    same: () => {
      const s = useOrgStore.getState();
      return !s.switching && s.activeId === org;
    },
  };
}

/**
 * Store the row's new event ids. If the row was deleted meanwhile, the
 * organisation changed, or Rust refused the write, delete the event just made
 * instead of leaving it orphaned or writing it into another organisation's
 * row. True when the ids were stored.
 */
async function storeOrDiscard(
  key: string,
  newUid: string | null,
  same: () => boolean,
  exists: () => Promise<boolean>,
  write: () => Promise<void>
): Promise<boolean> {
  const discard = async () => {
    if (newUid) await removeUpkeepEvent(newUid);
    latestUid.delete(key);
    return false;
  };
  if (!same()) return discard();
  if (newUid && !(await exists())) return discard();
  if (!same()) return discard();
  try {
    await write();
    return true;
  } catch (e) {
    await discard();
    throw e;
  }
}

/** Sync one item; true when it ends up on a new event (created or moved). */
function syncItemById(id: number, opts: SyncOptions): Promise<boolean | undefined> {
  const key = `item:${id}`;
  return serialize(key, async () => {
    const { org, same } = orgGuard();
    if (!same()) return false;
    const item = await getUpkeepItem(id);
    if (!item || !same()) return false;
    const machine = await getMachine(item.machine_id);
    if (!machine || !same()) return false;
    let replaced: string | null = null;
    const ids = await syncItemEvent(item, machine, { ...opts, onReplaced: (u) => { replaced = u; } });
    latestUid.set(key, ids.calendar_event_id);
    if (
      ids.calendar_event_id === item.calendar_event_id &&
      ids.calendar_event_date === item.calendar_event_date
    ) {
      return false;
    }
    const isNew = ids.calendar_event_id !== null && ids.calendar_event_id !== item.calendar_event_id;
    const stored = await storeOrDiscard(
      key, isNew ? ids.calendar_event_id : null, same,
      async () => (await getUpkeepItem(id)) !== null,
      () => setItemCalendarEvent(id, ids.calendar_event_id, ids.calendar_event_date, org)
    );
    // The old event goes only once the new one is stored; otherwise the row
    // still points at it and it stays.
    if (stored && replaced) await removeUpkeepEvent(replaced);
    return stored && isNew;
  });
}

function syncSubscriptionById(id: number, opts: SyncOptions): Promise<boolean | undefined> {
  const key = `sub:${id}`;
  return serialize(key, async () => {
    const { org, same } = orgGuard();
    if (!same()) return false;
    const sub = await getSubscription(id);
    if (!sub || !same()) return false;
    let replaced: string | null = null;
    const ids = await syncSubscriptionEvent(sub, { ...opts, onReplaced: (u) => { replaced = u; } });
    latestUid.set(key, ids.calendar_event_id);
    if (ids.calendar_event_id === sub.calendar_event_id) return false;
    const isNew = ids.calendar_event_id !== null;
    const stored = await storeOrDiscard(
      key, ids.calendar_event_id, same,
      async () => (await getSubscription(id)) !== null,
      () => setSubscriptionCalendarEvent(id, ids.calendar_event_id, org)
    );
    if (stored && replaced) await removeUpkeepEvent(replaced);
    return stored && isNew;
  });
}

/** Removal step for a deleted row: queued behind any in-flight sync of it. */
function removeTracked(key: string, readUid: string | null): Promise<unknown> {
  if (!syncOn()) return Promise.resolve();
  return serialize(key, async () => {
    const uid = latestUid.has(key) ? latestUid.get(key) ?? null : readUid;
    latestUid.delete(key);
    await removeUpkeepEvent(uid);
  });
}

/** Reload an item and its machine, sync its event and store the new ids. */
export async function syncItemCalendar(id: number, opts: SyncOptions = {}): Promise<void> {
  await syncItemById(id, opts);
}

/** Reload a subscription, sync its renewal event and store the new id. */
export async function syncSubscriptionCalendar(id: number, opts: SyncOptions = {}): Promise<void> {
  await syncSubscriptionById(id, opts);
}

/**
 * Re-sync every item of a machine (created, renamed, retired or back in
 * service). One at a time: each sync is an osascript run against Calendar.
 */
export async function syncMachineItemsCalendar(machineId: number, opts: SyncOptions = {}): Promise<void> {
  try {
    const items = await getUpkeepItems(machineId);
    for (const i of items) await syncItemById(i.id, opts);
  } catch (e) {
    notifyFailure(e);
  }
}

/** Delete the events of item rows being deleted (rows read before the delete). */
// Always queued, even when the row read had no event: a sync in flight may
// be creating one.
export async function removeItemEvents(items: UpkeepItem[]): Promise<void> {
  await Promise.all(items.map((i) => removeTracked(`item:${i.id}`, i.calendar_event_id)));
}

/** Delete the renewal event of a subscription row being deleted. */
export async function removeSubscriptionEvent(sub: Subscription): Promise<void> {
  await removeTracked(`sub:${sub.id}`, sub.calendar_event_id);
}

export interface SyncAllOptions {
  /** The default alert changed: recreate the events of rows that follow it. */
  forceDefaultAlert?: boolean;
}

/**
 * Turning calendar sync on: give every item and subscription that should be
 * in the calendar its event. With `forceDefaultAlert`, also rebuild existing
 * events whose alert is "default" so they carry the new alarm. Returns how
 * many events were created.
 *
 * Rows the list read already shows in step are skipped without another
 * query; the rest are re-read and synced one at a time on their own chain.
 * A row with a sync in flight always takes that path, since the list read
 * may predate it.
 */
export async function syncAllUpkeepEvents(opts: SyncAllOptions = {}): Promise<number> {
  if (calendarOff() || !syncOn()) return 0;
  const force = (alert: UpkeepAlert) => !!opts.forceDefaultAlert && alert === "default";
  let count = 0;
  try {
    const items = await getUpkeepItems();
    const machines = items.length
      ? new Map((await getMachines()).map((m) => [m.id, m]))
      : new Map<number, Machine>();
    for (const i of items) {
      const f = force(i.alert);
      const m = machines.get(i.machine_id);
      if (m && !chains.has(`item:${i.id}`) && itemInStep(i, m, f)) continue;
      if (await syncItemById(i.id, { force: f })) count++;
    }
    for (const s of await getSubscriptions()) {
      const f = force(s.alert);
      if (!chains.has(`sub:${s.id}`) && subscriptionInStep(s, f)) continue;
      if (await syncSubscriptionById(s.id, { force: f })) count++;
    }
  } catch (e) {
    notifyFailure(e);
  }
  return count;
}
