import { readFileSync } from "node:fs";

/** One word or phrase GLOSSARY.md says to avoid, and the term it should be called instead. */
export type AvoidedWord = { word: string; term: string };

/**
 * Reads each entry's `_Avoid_:` line: the comma-separated words before the first full stop, with any
 * "(explanation)" dropped. "Plain "video" is fine…"-style notes after the full stop are for people.
 */
export function avoidedWords(glossaryPath: string): AvoidedWord[] {
  const lines = readFileSync(glossaryPath, "utf8").split(/\r?\n/);
  const words: AvoidedWord[] = [];
  let term = "";
  for (const line of lines) {
    const entry = line.match(/^\*\*(.+?)\*\*:\s*$/);
    if (entry) term = entry[1];
    const avoid = line.match(/^_Avoid_:\s*(.*)$/);
    if (!avoid || !term) continue;
    const list = avoid[1].replace(/\([^)]*\)/g, "").split(/\.\s/)[0].replace(/\.$/, "");
    for (const w of list.split(",")) {
      const word = w.trim();
      if (word) words.push({ word, term });
    }
  }
  return words;
}

/** Whether `text` uses `word` as a whole word or phrase, ignoring case. */
export function usesWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}($|[^A-Za-z0-9])`, "i").test(text);
}
