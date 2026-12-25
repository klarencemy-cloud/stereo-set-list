import { isTempo } from "../shared/metronome";
import { markupFromPlainText, mergeEditedText, plainTextFromMarkup } from "../shared/sheet";
import { fillMissingFields, SONG_FIELDS, withKeys } from "../shared/song";
import { spotifyTrackIdFrom, spotifyTrackUrl } from "../shared/spotify";
import { isSameKey } from "../shared/transpose";
import type { ImportedSong, ReferenceVideo, Song, SongInput } from "../shared/types";
import { webLinkFrom } from "../shared/webLink";

/** What the boxes hold, as typed: numbers and links are read only when they are needed. */
export interface SongFormBoxes {
  title: string;
  artist: string;
  /** Where the chords came from, or are to be imported from. */
  link: string;
  spotify: string;
  originalKey: string;
  bandKey: string;
  capo: number;
  bpm: string;
  beatsPerBar: string;
  chords: string;
  videos: ReferenceVideo[];
  /** The YouTube link box: a link here isn't in the list yet. */
  videoLink: string;
}

/** The song form: what the boxes hold, and what they started from. */
export interface SongForm extends SongFormBoxes {
  /** The song as it was loaded; null for a new one. */
  readonly loaded: Song | null;
  /** The sheet the Chords box started from, as stored and as the box showed it. */
  readonly sheet: { readonly markup: string; readonly text: string };
}

export function newForm(): SongForm {
  return {
    title: "", artist: "", link: "", spotify: "", originalKey: "", bandKey: "", capo: 0, bpm: "", beatsPerBar: "", chords: "",
    videos: [], videoLink: "", loaded: null, sheet: { markup: "", text: "" },
  };
}

const numberText = (n: number | null) => (n === null ? "" : String(n));

export function formOf(song: Song): SongForm {
  const { bpm, beatsPerBar, spotifyTrackId, referenceVideos } = fillMissingFields(song);
  const text = plainTextFromMarkup(song.content);
  return {
    title: song.title,
    artist: song.artist,
    link: song.sourceUrl ?? "",
    spotify: spotifyTrackId ? spotifyTrackUrl(spotifyTrackId) : "",
    originalKey: song.originalKey,
    bandKey: song.bandKey,
    capo: song.capo,
    bpm: numberText(bpm),
    beatsPerBar: numberText(beatsPerBar),
    chords: text,
    videos: referenceVideos,
    videoLink: "",
    loaded: song,
    sheet: { markup: song.content, text },
  };
}

/** A chosen original key. A song nobody transposed is played as written: correcting its key mustn't move its chords. */
export function withOriginalKey(form: SongForm, originalKey: string): SongForm {
  const { loaded } = form;
  if (loaded && !isSameKey(loaded.originalKey, loaded.bandKey)) return { ...form, originalKey };
  // Back to the key it loaded with: the band key goes back too, to its stored name, so nothing counts as changed.
  const bandKey = originalKey === loaded?.originalKey ? loaded.bandKey : originalKey;
  return { ...form, originalKey, bandKey };
}

/**
 * What an import found, put in the form. A new song takes all of it. A song being edited keeps its title and artist
 * (often from a playlist), a band key the band already chose, and both keys when the page has none.
 * `asked` is the form as it was when the import began: a key picked while it was loading isn't one the band chose.
 */
export function withImport(form: SongForm, imported: ImportedSong, asked: SongForm): SongForm {
  const { title, artist, originalKey, capo, content } = imported;
  if (!form.loaded) {
    return {
      ...form, title, artist, originalKey, bandKey: originalKey, capo, chords: "", sheet: { markup: content, text: "" },
    };
  }
  const text = plainTextFromMarkup(content);
  const keys = originalKey ? { originalKey, bandKey: asked.bandKey === "" ? originalKey : form.bandKey } : {};
  return { ...form, ...keys, capo, chords: text, sheet: { markup: content, text } };
}

/**
 * The sheet the preview shows and Save sends. An untouched (or emptied) Chords box means the sheet it started
 * from, exactly as stored: converting to text and back can lose formatting.
 */
export function contentOf({ chords, sheet, loaded }: SongForm): string {
  if (chords === sheet.text || !chords.trim()) return sheet.markup;
  return loaded ? mergeEditedText(sheet.markup, chords) : markupFromPlainText(chords);
}

/** The typed tempo: null when empty, undefined when it isn't a tempo the server accepts. */
function parseBpm(text: string): number | null | undefined {
  if (!text.trim()) return null;
  const n = Number(text);
  return isTempo(n) ? n : undefined;
}

/** The typed Spotify link as a track id: "" when empty, undefined when it isn't a link to one song. */
function parseSpotifyLink(text: string): string | undefined {
  return text.trim() ? spotifyTrackIdFrom(text) ?? undefined : "";
}

/**
 * The chords link to store: null when there is none, undefined when the text isn't a web link. A box nobody changed
 * keeps what is stored, whatever that is: an old link mustn't stop someone fixing the title, or count as a change.
 */
function chordsLinkOf({ link, loaded }: SongForm): string | null | undefined {
  // Without the spaces around it: a link box drops them itself once it is typed in.
  if (loaded && link.trim() === (loaded.sourceUrl ?? "").trim()) return loaded.sourceUrl ?? null;
  return webLinkFrom(link);
}

export function isUnsaved(form: SongForm): boolean {
  return boxesOf(form) !== boxesOf(form.loaded ? formOf(form.loaded) : newForm());
}

/** A comparable picture of what the boxes hold. */
function boxesOf({ loaded, sheet, ...boxes }: SongForm): string {
  return JSON.stringify(boxes);
}

export type SongFormProblem = "title" | "tempo" | "link" | "spotify" | "videoLink";

/** What has to be put right before the song can be saved. Only a title is required; the rest may stay empty. */
export function problemsOf(form: SongForm): SongFormProblem[] {
  const problems: SongFormProblem[] = [];
  if (form.title.trim() === "") problems.push("title");
  if (parseBpm(form.bpm) === undefined) problems.push("tempo");
  if (chordsLinkOf(form) === undefined) problems.push("link");
  if (parseSpotifyLink(form.spotify) === undefined) problems.push("spotify");
  // Being checked, or not a video: it isn't in the list yet, so saving would drop it.
  if (form.videoLink.trim() !== "") problems.push("videoLink");
  return problems;
}

/** The whole song as the form has it. Refuses a form that still has problems: a wrong tempo or link would go as empty. */
export function inputOf(form: SongForm): SongInput {
  const problems = problemsOf(form);
  if (problems.length > 0) throw new Error(`The song form can't be saved yet: ${problems.join(", ")}`);
  return withKeys({
    title: form.title.trim(),
    artist: form.artist.trim(),
    sourceUrl: chordsLinkOf(form) ?? null,
    originalKey: form.originalKey,
    bandKey: form.bandKey,
    capo: form.capo,
    content: contentOf(form),
    bpm: parseBpm(form.bpm) ?? null,
    beatsPerBar: form.beatsPerBar ? Number(form.beatsPerBar) : null,
    spotifyTrackId: parseSpotifyLink(form.spotify) ?? "",
    referenceVideos: form.videos.map((v) => ({ ...v, title: v.title.trim() })),
  });
}

/**
 * What Save sends: every field of a new song, or only the fields changed since the song loaded. Sending the
 * rest would put back what this form loaded, e.g. undo a bandmate's transpose made while the form was open.
 */
export function changesOf(form: SongForm): Partial<SongInput> {
  const input = inputOf(form);
  if (!form.loaded) return input;
  const was = fillMissingFields(form.loaded);
  // Compared as JSON: the video list is always a new array, even unchanged.
  const changed = SONG_FIELDS.filter((f) => JSON.stringify(input[f]) !== JSON.stringify(was[f]));
  return Object.fromEntries(changed.map((f) => [f, input[f]]));
}
