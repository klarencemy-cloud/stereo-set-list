/**
 * The web link in a typed or stored text, as it was written, with `https://` in front when that was left out.
 * Null when the text is empty, undefined when it isn't a link to a website. What this returns is safe to click:
 * it always starts with http:// or https://.
 */
export function webLinkFrom(text: string): string | null | undefined {
  const typed = text.trim();
  if (!typed) return null;
  const link = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
  // Read from the text itself: URL skips extra slashes, and turns a plain number into an address with dots.
  const host = link.match(/^https?:\/\/([^/\\?#]+)/i)?.[1];
  if (!host || host.includes("@") || !/[^.]\.[^.]/.test(host)) return undefined;
  try {
    new URL(link);
  } catch {
    return undefined;
  }
  return link;
}
