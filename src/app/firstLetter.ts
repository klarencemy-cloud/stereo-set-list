/** A name's first letter or digit, in capitals; without any, its first character as people see it (an emoji can be several). */
export function firstLetter(name: string): string {
  const letter = /[\p{L}\p{N}]/u.exec(name)?.[0];
  if (letter) return letter.toUpperCase();
  const text = name.trim();
  if (typeof Intl.Segmenter !== "function") return [...text][0] ?? "";
  return [...new Intl.Segmenter().segment(text)][0]?.segment ?? "";
}
