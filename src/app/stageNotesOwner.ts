import type { StageNote } from "../shared/stage";

/*
 * Whose stage notes show on a phone that more than one person logs in on. The person logged in has theirs where stage
 * reads them; everyone else's are kept under their owner's name. Storage can fail at any point, so a note is written in
 * its new place before the old one goes, and one that can't be written stays where it is.
 */

/** Where stage reads the notes showing, by song. */
const STAGE_NOTES_PREFIX = "stereo-set:stage-notes:";
/** Where hidden notes are kept, by person and then by song. */
export const KEPT_PREFIX = "stereo-set:kept:";
/** Whose the notes showing are. A hide that failed half-way leaves some behind, and those are still theirs. */
export const NOTES_OWNER_KEY = "stereo-set:stage-notes-owner";

const keptPrefix = (personId: string) => `${KEPT_PREFIX}${personId}:`;

const isNote = (v: unknown) => {
  if (typeof v !== "object" || v === null) return false;
  const { id, part, sourceIndex, line, text } = v as Record<string, unknown>;
  return [id, part, line, text].every((words) => typeof words === "string") && Number.isInteger(sourceIndex) && (sourceIndex as number) >= -1;
};
export const isStageNotes = (v: unknown): v is StageNote[] => Array.isArray(v) && v.every(isNote);

/** One song's stage notes from the text they are stored as, or null when it is damaged. */
function readStageNotes(stored: string): StageNote[] | null {
  try {
    const notes: unknown = JSON.parse(stored);
    return isStageNotes(notes) ? notes : null;
  } catch {
    return null;
  }
}

/** Who this tab is open for, and whether another tab logged someone in or out since (me.ts knows both). */
let tabPerson: () => string | null = () => null;
let changedElsewhere: () => boolean = () => false;
export function stageNotesFor(person: typeof tabPerson, changed: typeof changedElsewhere): void {
  tabPerson = person;
  changedElsewhere = changed;
}

/**
 * Where this tab's person has their notes for a song now: where they show, or, once those are someone else's or nobody's
 * because of another tab, under their own name. Ask again at every read and write.
 */
export function stageNotesKey(songId: string): string {
  const showing = STAGE_NOTES_PREFIX + songId;
  const person = tabPerson();
  if (person === null) return showing;
  try {
    const owner = localStorage.getItem(NOTES_OWNER_KEY);
    // No owner without a change means storage was too full to note it.
    if (owner === person || (owner === null && !changedElsewhere())) return showing;
  } catch {
    return showing; // storage blocked: nothing is kept anywhere
  }
  return keptPrefix(person) + songId;
}

/** Every key starting with `prefix`, listed before anything moves: moving a key changes the order of the rest. */
function keysUnder(prefix: string, storage: Storage): string[] {
  return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key): key is string => key?.startsWith(prefix) === true);
}

/** One song's notes from both places, once per note, as the copy showing has it. A damaged copy gives way to a good one. */
function together(showing: string, hidden: string): string {
  const shown = readStageNotes(showing);
  const kept = readStageNotes(hidden);
  if (!kept) return showing;
  if (!shown) return hidden;
  const ids = new Set(shown.map((note) => note.id));
  return JSON.stringify([...shown, ...kept.filter((note) => !ids.has(note.id))]);
}

function moveNotes(from: string, to: string, storage: Storage): void {
  for (const key of keysUnder(from, storage)) {
    try {
      const target = to + key.slice(from.length);
      const moving = storage.getItem(key);
      const there = storage.getItem(target);
      if (moving === null) continue;
      const [showing, hidden] = from === STAGE_NOTES_PREFIX ? [moving, there] : [there, moving];
      storage.setItem(target, showing === null || hidden === null ? moving : together(showing, hidden));
      storage.removeItem(key);
    } catch {
      // Storage full: this song's notes stay where they are. The next song's may still fit.
    }
  }
}

export function hideStageNotes(personId: string, storage: Storage): void {
  moveNotes(STAGE_NOTES_PREFIX, keptPrefix(personId), storage);
}

export function showStageNotes(personId: string, storage: Storage): void {
  moveNotes(keptPrefix(personId), STAGE_NOTES_PREFIX, storage);
}

/**
 * Shows `personId`'s stage notes and nobody else's; null shows nobody's. `before` is who had the phone until now, for
 * when storage couldn't note it. Notes with no known owner are from before logins existed: the first person gets them.
 */
export function giveStageNotes(personId: string | null, storage: Storage, before: string | null = null): void {
  const owner = storage.getItem(NOTES_OWNER_KEY) ?? before;
  if (owner !== null && owner !== personId) {
    hideStageNotes(owner, storage);
    // Some couldn't be hidden: they stay their owner's, and nobody else's are mixed in with them.
    if (keysUnder(STAGE_NOTES_PREFIX, storage).length > 0) return noteOwner(owner, storage);
    storage.removeItem(NOTES_OWNER_KEY);
  }
  if (personId === null) return;
  noteOwner(personId, storage);
  // Shown only once it's written down whose they are, or the next person could be given them.
  if (storage.getItem(NOTES_OWNER_KEY) === personId) showStageNotes(personId, storage);
}

function noteOwner(personId: string, storage: Storage): void {
  try {
    storage.setItem(NOTES_OWNER_KEY, personId);
  } catch {
    // Storage full: `before` says it the next time.
  }
}
