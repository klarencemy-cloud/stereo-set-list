import { useCallback, useEffect, useSyncExternalStore } from "react";
import { restoreEnds, type HqSummary, type Me } from "../shared/hq";
import { type AccessLost, api, onAccessLost, saysLoggedOut } from "./api";
import { readSetting, removeSetting, writeSetting } from "./components/deviceSetting";
import { randomId } from "./device";
import { HQ_KEY, currentHqId, forgetHq, goToHq, rememberedHqId } from "./hq";
import { loadPage, reloadWhenRestored } from "./loadPage";
import { needConnection } from "./noSignal";
import { giveStageNotes, stageNotesFor } from "./stageNotesOwner";

/*
 * Who is logged in on this phone. The last answer is kept, so the app opens with no signal, and only the site saying
 * "log in" takes it away. Access lost while a page is open is announced (AccessBar) and nothing else, so what is on the
 * page stays, until the person moves on: then applyLoss makes it so.
 */

export const ME_KEY = "stereo-set:me";
/** The HQ this person lost while it was the one to open: the screen that says so needs its name, and `me` no longer has it. */
export const LOST_HQ_KEY = "stereo-set:hq-lost";
/** A new value at every login and logout, so a tab can tell that another one did either, also for the same person. */
export const LOGIN_KEY = "stereo-set:login";
export const LOG_OUT_FAILED = needConnection("log out");
export const LOGGED_OUT = "You've been logged out.";

export type MeState = { is: "loading" } | { is: "out" } | { is: "unreachable" } | { is: "in"; me: Me };
export type LostHq = Pick<HqSummary, "id" | "name">;
/** What was lost while a page was open, and who is logged in once that is applied. */
export type Loss = { next: Me | null } & ({ why: "login" } | { why: "not-member" | "deleted"; hqName: string });

const hasStrings = (v: unknown, ...keys: string[]) =>
  typeof v === "object" && v !== null && keys.every((key) => typeof (v as Record<string, unknown>)[key] === "string");
const isMe = (v: unknown): v is Me => {
  if (!hasStrings(v, "id", "displayName")) return false;
  const { hqs } = v as Me;
  return Array.isArray(hqs) && hqs.every((hq) => hasStrings(hq, "id", "name"));
};

const keptMe = () => readSetting<Me | null>(ME_KEY, null, isMe);
/** The HQ this person last lost, or null. */
export const lostHq = () => readSetting<LostHq | null>(LOST_HQ_KEY, null, (v) => hasStrings(v, "id", "name"));

let state: MeState = { is: "loading" };
let loss: Loss | null = null;
/** Counts the checks. An answer to one asked before the latest news (`heardUpTo`) is not listened to. */
let asked = 0;
let heardUpTo = 0;
/** The checks still waiting for their answer. */
const waiting = new Set<Promise<unknown>>();
let begun = false;
const listeners = new Set<() => void>();

/** Who this phone's storage says is logged in, and by which login. */
const storedLogin = () => `${keptMe()?.id ?? ""} ${readSetting(LOGIN_KEY, "", (v) => typeof v === "string")}`;
/** That, as this tab last read or wrote it. */
let seenLogin = storedLogin();
/**
 * Another tab logged someone in or out since: what this phone keeps is no longer this tab's to change. Never so when
 * storage is blocked, and a newer list of HQs under the same login doesn't count.
 */
const changedElsewhere = () => storedLogin() !== seenLogin;

stageNotesFor(() => memoryMe()?.id ?? null, changedElsewhere);
const kept = keptMe();
if (kept) {
  state = { is: "in", me: kept };
  // Finishes a move of the notes that was cut off, before any page reads them.
  giveNotes(kept.id, kept.id);
}

function show(nextState: MeState, nextLoss: Loss | null = null): void {
  state = nextState;
  loss = nextLoss;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function giveNotes(personId: string | null, before: string | null): void {
  try {
    giveStageNotes(personId, localStorage, before);
  } catch {
    // Storage blocked: even naming localStorage throws then, and no notes are kept.
  }
}

/** Whoever this tab last knew to be logged in. */
export function memoryMe(): Me | null {
  return state.is === "in" ? state.me : null;
}

/** The same, once an announced loss is applied. */
const latestMe = (): Me | null => (loss ? loss.next : memoryMe());

const markDeleted = (hqs: HqSummary[], hqId: string, deleted: HqSummary["deleted"]) =>
  hqs.map((hq) => (hq.id === hqId ? { ...hq, deleted } : hq));

/** The HQ this tab has open, or null: none, or it is deleted or no longer theirs. */
const openHqOf = (me: Me | null): HqSummary | null => me?.hqs.find((hq) => hq.id === currentHqId() && !hq.deleted) ?? null;

/** Sets who is logged in. News of its own: no answer still on its way undoes it. */
export function setPerson(me: Me | null): void {
  heardUpTo = asked;
  store(me);
}

/**
 * Puts an HQ the site just let this person into in their list, so the page load that opens it knows it even with no
 * signal. "not kept" when storage has no room; "not-theirs" when the login ended or changed meanwhile, and nothing is
 * stored. An announced loss stays announced, with the HQ added to what comes after it, unless this page is being left
 * for that HQ (`leaving`).
 */
export function addHq({ id, name, cover, role }: HqSummary, { leaving = false } = {}): "kept" | "not kept" | "not-theirs" {
  const me = latestMe();
  if (!me || changedElsewhere()) return "not-theirs";
  const hq: HqSummary = { id, name, cover, role };
  const had = me.hqs.some((h) => h.id === id);
  const next = { ...me, hqs: had ? me.hqs.map((h) => (h.id === id ? hq : h)) : [...me.hqs, hq] };
  if (loss && !leaving) {
    heardUpTo = asked;
    show(state, { ...loss, next });
    return "kept";
  }
  setPerson(next);
  return keptMe()?.hqs.some((h) => h.id === id) ? "kept" : "not kept";
}

/**
 * Changes what is known about this person, after an answer from the site. Nothing once the login ended or changed; an
 * announced loss stays announced, and the change goes to what comes after it.
 */
function update(change: (me: Me) => Me): void {
  const me = latestMe();
  if (!me || changedElsewhere()) return;
  if (!loss) return setPerson(change(me));
  heardUpTo = asked;
  show(state, { ...loss, next: change(me) });
}

/**
 * Whether what this tab sends still goes out as this person: a login is the whole phone's, so someone who logs in in
 * another tab takes it over. Ask just before sending any change. A login that isn't theirs any more is announced.
 */
export function loginIsOurs(): boolean {
  const me = memoryMe();
  if (!me) return false;
  if (!changedElsewhere()) return !(loss?.why === "login" && loss.next);
  const now = keptMe();
  void heard(now);
  return now?.id === me.id;
}

/** Whether the site's answer about who is logged in is about this person. Anyone else is announced. */
export function isThisPerson(answer: Me): boolean {
  if (answer.id === memoryMe()?.id) return true;
  heardUpTo = asked;
  void heard(answer);
  return false;
}

/** The name the site now has for this person. The rest of its answer is left to the checks, which announce a loss. */
export const nameChanged = (displayName: string): void => update((me) => ({ ...me, displayName }));

/** How the site says one of this person's HQs is now. Never puts one back that is deleted or no longer theirs. */
export function hqChanged({ id, name, cover, role }: HqSummary): void {
  const known = memoryMe()?.hqs.find((hq) => hq.id === id);
  if (known && known.name === name && known.cover === cover && known.role === role) return;
  update((me) => ({ ...me, hqs: me.hqs.map((hq) => (hq.id === id && !hq.deleted ? { id, name, cover, role } : hq)) }));
}

/**
 * This person left the open HQ themselves, or deleted it. Loads the page after it: another HQ of theirs or the way to one,
 * or the deleted HQ, where it can be brought back. Nothing is said to be lost.
 */
export function hqEnded(hqId: string, how: "left" | "deleted"): void {
  const me = latestMe();
  const theirs = me !== null && !changedElsewhere();
  if (theirs) {
    // First, as an HQ that is remembered and then missing from the list was lost.
    if (how === "left") forgetHq();
    const deleted = { until: restoreEnds(Date.now()).toISOString(), canRestore: true };
    const hqs = how === "left" ? me.hqs.filter((hq) => hq.id !== hqId) : markDeleted(me.hqs, hqId, deleted);
    setPerson({ ...me, hqs });
    if (keptMe()?.hqs.some((hq) => hq.id === hqId && !hq.deleted)) {
      // Storage is full, so it still has the list from before: without one, the next page asks the site.
      removeSetting(ME_KEY);
      seenLogin = storedLogin();
    }
    // Until that page load, no page is drawn: this one would say the HQ was lost.
    show({ is: "loading" });
  }
  if (theirs && how === "deleted" && goToHq(hqId)) return;
  loadPage("/", "assign");
}

/** Someone has logged in: opens `to`, or the address they are at now, as a new page load. Every way to log in ends here. */
export function logIn(me: Me, to?: string): void {
  setPerson(me);
  // Until that page load, none of their pages opens in this one, which may still have the HQ of whoever was here before.
  show({ is: "loading" });
  if (to === undefined) location.reload();
  else loadPage(to, "replace");
}

/** The only place that changes who this phone belongs to. */
function store(me: Me | null): void {
  const before = keptMe() ?? memoryMe();
  if (before?.id !== me?.id) {
    // Gone first, so storage that fails from here on never keeps the person before.
    removeSetting(ME_KEY);
    removeSetting(LOST_HQ_KEY);
    // Which HQ to open goes with a login.
    if (before) removeSetting(HQ_KEY);
    giveNotes(me?.id ?? null, before?.id ?? null);
  } else {
    const opens = rememberedHqId();
    const had = before?.hqs.find((hq) => hq.id === opens);
    if (had && !me?.hqs.some((hq) => hq.id === opens)) writeSetting(LOST_HQ_KEY, { id: had.id, name: had.name } satisfies LostHq);
  }
  if (me) writeSetting(ME_KEY, me);
  // The same person after the site said "log in" has logged in again.
  if (before?.id !== me?.id || loss?.why === "login") writeSetting(LOGIN_KEY, randomId());
  seenLogin = storedLogin();
  show(me ? { is: "in", me } : { is: "out" });
}

/** Takes the site's word for who is logged in: at once when no open page is touched by it, else announced. */
function heard(next: Me | null): void | Promise<void> {
  const me = memoryMe();
  if (changedElsewhere()) {
    if (!me) return location.reload();
    if (keptMe()?.id === me.id) {
      // Logged in again in another tab: nothing is lost, and only an answer from after that login says how things are.
      seenLogin = storedLogin();
      heardUpTo = asked;
      show(state);
      return check();
    }
    return show(state, { why: "login", next });
  }
  if (!me) return store(next);
  if (next?.id !== me.id) return show(state, { why: "login", next });
  const open = openHqOf(me);
  const now = next.hqs.find((hq) => hq.id === open?.id);
  if (!open || (now && !now.deleted)) return store(next);
  // A deleted HQ leaves the list in the end: it was still deleted.
  const why = now?.deleted || loss?.why === "deleted" ? "deleted" : "not-member";
  show(state, { why, hqName: open.name, next });
}

/** Who the site says is logged in (null: nobody), or "unknown" when it can't be reached or its answer is no use. */
async function askSite(): Promise<Me | null | "unknown"> {
  try {
    const answer: unknown = await api.me();
    return isMe(answer) ? answer : "unknown";
  } catch (e) {
    return saysLoggedOut(e) ? null : "unknown";
  }
}

/** Asks the site, always anew: one made after a change must not be told how things were before it. */
async function check(): Promise<void> {
  const mine = ++asked;
  const answer = askSite();
  waiting.add(answer);
  const next = await answer;
  waiting.delete(answer);
  if (next !== "unknown") {
    if (mine <= heardUpTo) return;
    heardUpTo = mine;
    return heard(next);
  }
  if (state.is !== "loading") return;
  // Another check may still find out.
  if (waiting.size > 0) await Promise.all(waiting);
  else show({ is: "unreachable" });
}

/**
 * Whoever this tab knows to be logged in once the checks on their way are done, or one made now when there are none. A
 * check that fails, or that finds access lost, leaves that as it was.
 */
export async function checkedMe(): Promise<Me | null> {
  if (waiting.size === 0) void check();
  // One check can lead to another.
  while (waiting.size > 0) await Promise.all(waiting);
  return memoryMe();
}

/** A request was refused: announced at once, then the site is asked how things are now. */
function refused(lost: AccessLost): void {
  const me = memoryMe();
  if (!me) return;
  if (lost.why === "login") {
    heardUpTo = asked;
    return void heard(null);
  }
  if (loss?.why === "login") return;
  if (lost.hqId === currentHqId()) {
    const from = loss?.next ?? me;
    const hqs =
      lost.why === "not-member"
        ? from.hqs.filter((hq) => hq.id !== lost.hqId)
        : markDeleted(from.hqs, lost.hqId, { until: lost.until, canRestore: lost.canRestore });
    heardUpTo = asked;
    void heard({ ...from, hqs });
  }
  void check();
}

/** Starts listening and asks once, however many components use it and however often they are drawn. */
function begin(): void {
  if (begun) return;
  begun = true;
  onAccessLost(refused);
  // This phone may have another person or HQ by the time Back shows this page again.
  reloadWhenRestored(() => keptMe()?.id !== memoryMe()?.id || rememberedHqId() !== currentHqId());
  void check();
}

export function useMe(): { state: MeState; reload(): Promise<void> } {
  useEffect(begin, []);
  return { state: useSyncExternalStore(subscribe, () => state), reload: useCallback(check, []) };
}

/** The open HQ as last known, drawn again when that changes. */
export function useOpenHq(): HqSummary | null {
  return openHqOf(useSyncExternalStore(subscribe, memoryMe));
}

/** What was lost and not yet applied. */
export function useLoss(): Loss | null {
  return useSyncExternalStore(subscribe, () => loss);
}

/**
 * Makes an announced loss so, and opens `to` as a new page load, so nothing from before it stays in memory. `hqId` is the
 * HQ they chose to go on to: it opens if it is still theirs.
 */
export function applyLoss(to: string, hqId: string | null = null): void {
  if (!loss) return;
  const { next } = loss;
  if (changedElsewhere()) show(state);
  else {
    setPerson(next);
    if (hqId && next?.hqs.some((hq) => hq.id === hqId) && goToHq(hqId)) return;
  }
  location.replace(to);
}

/** Logs out. False when the site couldn't be reached or failed: nothing changed (say LOG_OUT_FAILED). */
export async function logOut(): Promise<boolean> {
  try {
    await api.auth.logout();
  } catch (e) {
    // Already logged out is what was asked for.
    if (!saysLoggedOut(e)) return false;
  }
  // Whoever logged in in another tab meanwhile stays.
  if (!changedElsewhere()) setPerson(null);
  return true;
}
