const LONG = /\p{L}{8,}/gu;
/** Two letters that make one sound. */
const PAIR = /^([cpst]h|wr)/i;
const VOWEL = /[aeiouy]/i;

/** Where a long word breaks best: between two consonants or before a pair, as near its middle as can be; 0 for nowhere. */
function breakOf(word: string): number {
  const middle = word.length / 2;
  const starts = (i: number) => PAIR.test(word.slice(i));
  let best = 0;
  for (let i = 3; i <= word.length - 3; i++) {
    const fits = !starts(i - 1) && (starts(i) || !VOWEL.test(word.slice(i - 1, i + 1)));
    if (fits && Math.abs(i - middle) < Math.abs(best - middle)) best = i;
  }
  return best;
}

/** The words with a soft hyphen in each long one, for where a line is narrower than a word. */
export const softHyphens = (words: string) =>
  words.replace(LONG, (word) => {
    const at = breakOf(word);
    return at ? `${word.slice(0, at)}\u00ad${word.slice(at)}` : word;
  });
