import { randomId } from "./device";

/** The HQ chosen in the switcher, and the mark on the move that leads to it. */
let chosen: { id: string; mark: string } | null = null;

/**
 * Remembers the HQ chosen, and gives the state for the move that leads to it. That goes through the router, so a page
 * with unsaved changes can ask first: if it stays, the move never arrives. Kept here and not in the switcher, which is
 * gone by then when access was lost.
 */
export function chooseHq(id: string): { switching: string } {
  chosen = { id, mark: randomId() };
  return { switching: chosen.mark };
}

/** The HQ chosen, once, if the move with this state is the one that leads to it. */
export function takeChosenHq(state: unknown): string | null {
  if (!chosen || (state as { switching?: string } | null)?.switching !== chosen.mark) return null;
  const { id } = chosen;
  chosen = null;
  return id;
}
