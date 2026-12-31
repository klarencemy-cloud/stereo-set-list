import { useLayoutEffect, useRef, useState } from "react";
import { conflictOf, messageOf, saysNotFound } from "../api";
import { isOlder, showThenRefresh } from "../cache";
import { useHere } from "./useHere";

interface Versioned {
  id: string;
  /** Missing on records saved before versions existed. */
  updatedAt?: string;
}

/** Why a save failed. */
export interface SaveFailure<T> {
  error: string;
  /** A bandmate saved first: the record as it is stored now, shown on Reload. */
  conflict: T | null;
  /** Whether the form that didn't save says so, for as long as it is open. */
  inForm: boolean;
  /** Tells the same words, said again, apart. */
  times: number;
}

type Failures<T> = { readonly [what: string]: SaveFailure<T> | undefined };

const only = <T>(all: Failures<T>, keep: (failure: SaveFailure<T>, what: string) => boolean): Failures<T> =>
  Object.fromEntries(Object.entries(all).filter(([what, failure]) => failure && keep(failure, what)));

export interface ShownRecordOptions<T, P> {
  /** This phone's copy, however old. Read on the very first render: a page that starts empty can't go back to its scroll. */
  peek: (id: string) => T | undefined;
  /** This phone's copy while it is fresh, else the server's (which peek then answers with). */
  load: (id: string) => Promise<T>;
  /** Saves `patch`, sending the version the change was made from; resolves to the record as stored. */
  save: (id: string, patch: P, baseVersion: string | undefined) => Promise<T>;
  /** Keeps a copy the server has stored on this phone, for peek: after a save, and a bandmate's after a conflict. */
  remember: (record: T) => void;
  /** Whether something made from the copy on show is still open (a form, an editor): that copy then stays put. */
  held?: boolean;
  /** Said when the record can't load and the server gives no reason. */
  loadFailed: string;
  /**
   * Asked when the site has no such record and nothing is on the screen: resolves to what opens it where it is (false
   * when it couldn't), or null. Until then the page is still loading, and leaving it calls the opening off.
   */
  elsewhere?: (id: string) => Promise<(() => boolean) | null>;
}

/**
 * The song or gig a page shows, and saves pieces of. This phone's copy shows at once, then newer ones as they arrive.
 *
 * The one rule for what shows: once nothing is held, no save is running and no conflict is waiting for an answer,
 * a newer copy shows as it arrives. Until then the copy on show stays, with its version: a newer one arriving
 * underneath would let a save pass for up to date and undo a bandmate's change instead of reporting a conflict.
 * The message of a save that failed for another reason holds nothing up, and stays when a newer copy shows.
 *
 * A save shows its change at once, and puts the copy back if it fails. After a conflict the bandmate's version waits
 * until the user chooses Reload, or cancels the change that conflicted with it.
 */
export function useShownRecord<T extends Versioned, P extends Partial<T>>(id: string, options: ShownRecordOptions<T, P>) {
  const { peek, load, save: send, remember, held = false, loadFailed, elsewhere } = options;
  const [record, setRecord] = useState<T | null>(() => peek(id) ?? null);
  // Null while the record loads, and whenever there is one to show.
  const [loadError, setLoadError] = useState<string | null>(null);
  // The ids of records with a save running. Checked before React re-renders, so two quick taps can't both start one.
  const busy = useRef(new Set<string>());
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());
  // By what didn't save, the last one at the end, until the user answers it: another try, its Cancel or Reload. Outside a
  // form, why it failed can be true no longer once something else is saved: that goes then, unless it is a conflict.
  const [failures, setFailures] = useState<Failures<T>>({});
  const timesFailed = useRef(0);
  const error = Object.values(failures).at(-1)?.error ?? "";
  const conflict = Object.values(failures).find((failure) => failure?.conflict)?.conflict ?? null;
  // What Cancel was pressed for. Settled after the render, when it is known whether anything else is still held.
  const [cancelled, setCancelled] = useState<string | null>(null);
  const latest = useRef<T | null>(record);
  const here = useHere();
  // What holds the copy on show now, for a load that answers long after the effect that started it ran.
  const holding = useRef(false);
  holding.current = held || conflict !== null;

  // Only the record on screen counts: a save left running on another one doesn't hold this one up.
  const saving = record !== null && savingIds.has(record.id);

  function show(r: T | null) {
    latest.current = r;
    setRecord(r);
  }

  /** For what comes back after an await: the page may be gone by then, or show another record (a swipe). */
  function stillOpen(recordId: string) {
    return here.current && latest.current?.id === recordId;
  }

  /** Shows a copy that has arrived, unless the one on show has to stay or is newer. */
  function arrive(r: T) {
    const now = latest.current;
    if (now?.id === r.id && (holding.current || busy.current.has(r.id) || isOlder(r, now))) return;
    show(r);
    // The message of a failed save is about the record, not the copy: it goes only when another record shows.
    if (now?.id !== r.id) setFailures({});
  }

  // Before the screen is drawn, so moving to another record never shows the one before under the new address.
  useLayoutEffect(() => {
    setLoadError(null);
    const seen = peek(id);
    if (!seen) {
      show(null);
      setFailures({});
    }
    let here = true;
    async function failed(e: unknown) {
      const open = saysNotFound(e) && elsewhere ? await elsewhere(id) : null;
      if (!here) return;
      if (!open?.()) setLoadError(messageOf(e, loadFailed));
    }
    const stop = showThenRefresh(seen, () => load(id), arrive, (e) => void failed(e));
    return () => {
      here = false;
      stop();
    };
  }, [id]);

  // Catches up when whatever kept the copy on show is over. Before the screen is drawn, so the old copy never flashes.
  useLayoutEffect(() => {
    if (cancelled !== null) {
      setCancelled(null);
      // With another change still open, the conflict is that one's too: it waits until that is closed as well.
      setFailures((all) => only(all, (failure, what) => (failure.conflict ? held : what !== cancelled)));
      return;
    }
    if (held || saving || conflict) return;
    const newest = peek(id);
    if (newest) arrive(newest);
  }, [id, held, saving, conflict, cancelled]);

  /**
   * Resolves true when the server stored the change. While another save of the record runs, nothing is sent and it
   * resolves false. `what` is for a page that says beside each thing it saves why that failed, and `inForm` for one that
   * says it in a form.
   */
  async function save(patch: P, failMessage: string, what = "", inForm = false): Promise<boolean> {
    const r = latest.current;
    if (!r || busy.current.has(r.id)) return false;
    busy.current.add(r.id);
    setSavingIds(new Set(busy.current));
    setFailures((all) => only(all, (failure, of) => of !== what && (failure.inForm || failure.conflict !== null)));
    // Shown at once; the server's answer replaces it.
    show({ ...r, ...patch });
    try {
      const saved = await send(r.id, patch, r.updatedAt);
      remember(saved);
      if (stillOpen(r.id)) show(saved);
      return true;
    } catch (e) {
      const theirs = conflictOf<T>(e);
      // Kept now, not on Reload: a second try without a signal, say, forgets the conflict but not their version.
      if (theirs) remember(theirs);
      if (stillOpen(r.id)) {
        show(r);
        // At once, not with the next render: a load may answer before it.
        if (theirs) holding.current = true;
        const failure = { error: messageOf(e, failMessage), conflict: theirs, inForm, times: ++timesFailed.current };
        // Only one conflict is said at a time: it is about the whole record, and one Reload answers them all.
        setFailures((all) => ({ ...only(all, (other) => !(theirs && other.conflict)), [what]: failure }));
      }
      return false;
    } finally {
      busy.current.delete(r.id);
      setSavingIds(new Set(busy.current));
    }
  }

  /** Shows the record as a bandmate saved it, also while a change is open. */
  function reload() {
    if (!conflict) return;
    show(conflict);
    setFailures({});
  }

  /**
   * For Cancel: the user has given up the change that failed to save. Call it as the change closes (as `held` ends),
   * and not while that same change is being saved: its failure would still be shown. `what` as it was saved.
   */
  function dismiss(what = "") {
    setCancelled(what);
  }

  /** For a new try of what no form holds that has more to do before it saves: why the last one failed goes, unless it is a conflict. */
  function retry(what: string) {
    setFailures((all) => only(all, (failure, of) => of !== what || failure.inForm || failure.conflict !== null));
  }

  return { record, loadError, saving, failures, error, conflict, save, reload, dismiss, retry, stillOpen };
}
