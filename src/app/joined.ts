// The HQ someone just joined, passed over the page load that opens it.
const WELCOME_KEY = "stereo-set:welcome";

/** The next page load welcomes them to this HQ (null: to none). */
export function sayWelcome(hqId: string | null): void {
  try {
    if (hqId === null) sessionStorage.removeItem(WELCOME_KEY);
    else sessionStorage.setItem(WELCOME_KEY, hqId);
  } catch {
    // Storage blocked: they are in all the same.
  }
}

function takeWelcome(): string | null {
  try {
    const hqId = sessionStorage.getItem(WELCOME_KEY);
    sessionStorage.removeItem(WELCOME_KEY);
    return hqId;
  } catch {
    return null;
  }
}

/** The HQ to welcome them to in this page load. Read once, as the page loads, so it never shows a second time. */
export const welcomeTo = takeWelcome();
