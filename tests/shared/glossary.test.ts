import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { onScreenText } from "./onScreenText";
import { avoidedWords, usesWord } from "./glossaryTerms";

/**
 * On-screen words follow GLOSSARY.md: no text the app shows may use a word an entry says to avoid.
 * A word that is itself a glossary term (lyric sheet, setlist note) is never flagged.
 *
 * When this fails, change the wording to the glossary term. If the word means something else there
 * (a web page, not a stage slide), add that exact text to ALLOWED with the reason.
 */
const ALLOWED: { text: string; word: string; why: string }[] = [
  { text: "mp3 file (max 25 MB)", word: "mp3", why: "names the file format the upload takes" },
  { text: "Only mp3 files", word: "mp3", why: "names the file format the upload takes" },
  { text: "Paste track list", word: "Track", why: "a Spotify playlist's tracks, not a band recording" },
  { text: "YouTube link", word: "YouTube link", why: "the box you paste the link itself into" },
  { text: "To save, clear the YouTube link box, or fix the link so its video is added.", word: "YouTube link", why: "the box you paste the link itself into" },
  { text: "Could not save the cover photo.", word: "cover", why: "part of \"cover photo\" (Gig cover photo)" },
  { text: "Could not remove the cover photo.", word: "cover", why: "part of \"cover photo\" (Gig cover photo)" },
  { text: "Your new cover photo isn't saved.", word: "cover", why: "part of \"cover photo\" (Gig cover photo)" },
  { text: "The cover photo isn't removed.", word: "cover", why: "part of \"cover photo\" (Gig cover photo)" },
  { text: "Band cover photo (optional)", word: "cover", why: "part of \"cover photo\" (Band cover photo)" },
  {
    text: "Admins can rename and delete the HQ, change its cover photo, remove members and add other admins.",
    word: "cover",
    why: "part of \"cover photo\" (Band cover photo)",
  },
  { text: "The cover photo", word: "cover", why: "part of \"cover photo\" (Gig cover photo)" },
  { text: "This video can't play inside the page; it will open on YouTube instead.", word: "Page", why: "the web page, not a stage slide" },
  { text: "Offline mode is still setting up. Reload the page and try again.", word: "Page", why: "the web page, not a stage slide" },
  { text: "This page doesn't exist. The address may be wrong.", word: "Page", why: "the web page, not a stage slide" },
  { text: "This also deletes its song page, lyrics and chords.", word: "Page", why: "the song page, not a stage slide" },
  { text: "Fit text to the screen", word: "screen", why: "the phone's screen, not a stage slide" },
  { text: "Download", word: "Download", why: "saves the band recording's file (the song page), not the stage PDF" },
  { text: "Download …", word: "Download", why: "saves the band recording's file (Original Songs), not the stage PDF" },
  { text: "download a recording", word: "Download", why: "saves the band recording's file, not the stage PDF" },
  { text: "see the original songs", word: "the original", why: "part of \"original songs\" (Original song), not one song's original recording" },
  { text: "Download PDF", word: "Download", why: "the print editor's lyric or floor sheet, not the stage PDF" },
];

const glossary = readFileSync("GLOSSARY.md", "utf8");
const terms = [...glossary.matchAll(/^\*\*(.+?)\*\*:\s*$/gm)].map((m) => m[1].toLowerCase());
const words = avoidedWords("GLOSSARY.md").filter((w) => !terms.includes(w.word.toLowerCase()));
const allowed = (text: string, word: string) =>
  ALLOWED.some((a) => a.text === text && a.word.toLowerCase() === word.toLowerCase());

describe("on-screen words follow the glossary", () => {
  it("reads the avoided words from GLOSSARY.md", () => {
    expect(words.map((w) => w.word)).toEqual(expect.arrayContaining(["mp3", "Teleprompter", "Refresh"]));
  });

  it("no on-screen text uses a word the glossary says to avoid", () => {
    const misuses = onScreenText(process.cwd(), "src/app").flatMap((t) =>
      words
        .filter((w) => usesWord(t.text, w.word) && !allowed(t.text, w.word))
        .map((w) => `${t.file}:${t.line} "${t.text}" uses "${w.word}"; the glossary calls it "${w.term}"`),
    );
    expect(misuses).toEqual([]);
  });

  it("every allowed text is still on screen, so the list doesn't keep stale exceptions", () => {
    const shown = new Set(onScreenText(process.cwd(), "src/app").map((t) => t.text));
    expect(ALLOWED.filter((a) => !shown.has(a.text)).map((a) => a.text)).toEqual([]);
  });
});

describe("usesWord", () => {
  it("matches whole words and phrases only, ignoring case", () => {
    expect(usesWord("Upload mp3", "mp3")).toBe(true);
    expect(usesWord("Full  screen mode", "full screen")).toBe(true);
    expect(usesWord("Covers", "cover")).toBe(false);
    expect(usesWord("Tracker", "Track")).toBe(false);
  });
});
