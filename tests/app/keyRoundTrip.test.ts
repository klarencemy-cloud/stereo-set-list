import { describe, expect, it } from "vitest";
import { changesOf, formOf, withOriginalKey } from "../../src/app/songForm";
import { shownSheet } from "../../src/shared/song";
import { isValidKey, spellKey, transposeKey } from "../../src/shared/transpose";
import type { Song } from "../../src/shared/types";

/**
 * A key has two names (Gb and F#), and transposing stores the app's own one. So a rule that compares keys by name is
 * wrong for some keys only. These run through every key and every number of steps, rather than a few examples.
 */

/** Every key the app can read, in every spelling: also every key the form offers. */
const EVERY_KEY = [..."CDEFGAB"].flatMap((n) => [n, `${n}#`, `${n}b`]).flatMap((n) => [n, `${n}m`]).filter(isValidKey);

/** Chords in both spellings, some with a name no key has: any move or respelling shows. */
const SHEET = "[ch]C[/ch]  [ch]C#m7[/ch] [ch]Db/Gb[/ch]\nla la\n[ch]Cb[/ch] [ch]G#/B#[/ch] [ch]Bb[/ch]";

const songIn = (originalKey: string, bandKey: string): Song => ({
  id: "s1", title: "Song", artist: "", sourceUrl: null, originalKey, bandKey, capo: 0, content: SHEET,
  bpm: null, beatsPerBar: null, spotifyTrackId: "", referenceVideos: [], updatedAt: "x",
});

/** The key after pressing Transpose that many times, up or (below zero) down. */
function press(key: string, steps: number): string {
  for (let i = 0; i < Math.abs(steps); i++) key = transposeKey(key, Math.sign(steps));
  return key;
}

const upAndDown = (most: number) => Array.from({ length: most }, (_, i) => [i + 1, -(i + 1)]).flat();

/** Every way back to the key a song started in. */
const ROUND_TRIPS = [...upAndDown(12).map((n) => [n, -n]), [12], [-12]];

/** Every song back in its original key, with what was pressed to get there. */
const BACK_AGAIN = EVERY_KEY.flatMap((key) =>
  ROUND_TRIPS.map((steps) => {
    const song = songIn(key, steps.reduce(press, key));
    return { song, what: `${key} transposed ${steps.join(" then ")} (stored as ${song.bandKey})` };
  }),
);

/** Every song that really is in another key: up to 11 steps away, or the same note but major for minor. */
const TRANSPOSED = EVERY_KEY.flatMap((key) => [
  ...upAndDown(11).map((n) => ({ song: songIn(key, press(key, n)), what: `${key} transposed ${n}` })),
  ...EVERY_KEY.filter((k) => k.endsWith("m") !== key.endsWith("m")).map((k) => ({
    song: songIn(key, k), what: `${key} played in ${k}`,
  })),
]);

/** What is wrong with how a song reads, when it should be its sheet as written, in `key`; null when nothing is. */
function misread(song: Song, key: string): string | null {
  const shownKey = spellKey(song.bandKey, song.originalKey, null);
  if (shownKey !== key) return `shows the key ${shownKey}, not ${key}`;
  const { content } = shownSheet(song, null);
  return content === SHEET ? null : `shows other chords: ${content.split("\n")[0]}`;
}

/** The song after its original key is corrected in the form and saved. */
const corrected = (song: Song, key: string): Song => ({ ...song, ...changesOf(withOriginalKey(formOf(song), key)) });

/** Fails with only the first few: one broken rule gets hundreds of keys wrong. */
function expectNone(wrong: string[]) {
  expect(wrong.slice(0, 10), `${wrong.length} cases are wrong, such as`).toEqual([]);
}

describe("every key, transposed and back again", () => {
  it("covers all 17 note names, major and minor", () => {
    expect(new Set(EVERY_KEY).size).toBe(34);
  });

  it("reads exactly as it did before", () => {
    expectNone(BACK_AGAIN.flatMap(({ song, what }) => {
      const wrong = misread(song, song.originalKey);
      return wrong ? [`${what} ${wrong}`] : [];
    }));
  });

  it("keeps its chords as written when its original key is corrected", () => {
    expectNone(BACK_AGAIN.flatMap(({ song, what }) =>
      EVERY_KEY.flatMap((key) => {
        const wrong = misread(corrected(song, key), key);
        return wrong ? [`${what}, original key corrected to ${key}: ${wrong}`] : [];
      }),
    ));
  });

  it("has nothing to save when another original key is picked and then put back", () => {
    expectNone(BACK_AGAIN.flatMap(({ song, what }) =>
      EVERY_KEY.flatMap((key) => {
        const changes = changesOf(withOriginalKey(withOriginalKey(formOf(song), key), song.originalKey));
        return Object.keys(changes).length ? [`${what}, ${key} picked and put back: saves ${JSON.stringify(changes)}`] : [];
      }),
    ));
  });
});

describe("every key, really in another one", () => {
  it("keeps the band key when its original key is corrected", () => {
    expectNone(TRANSPOSED.flatMap(({ song, what }) =>
      EVERY_KEY.flatMap((key) => {
        const { bandKey } = corrected(song, key);
        return bandKey === song.bandKey ? [] : [`${what}, original key corrected to ${key}: band key ${song.bandKey} became ${bandKey}`];
      }),
    ));
  });
});
