import { act, fireEvent, screen, within } from "@testing-library/react";

/** Any dialog whose name ends in a question mark: also an `ActionSheet` that asks. */
const sheet = () => screen.queryByRole("dialog", { name: /\?$/ });

/** The question on the screen, all its words, or null when nothing is asked. */
export const asked = () => sheet()?.textContent ?? null;

/** Presses one of the question's buttons. */
export const answer = (name: string) => act(async () => void fireEvent.click(within(sheet()!).getByRole("button", { name })));

export const pressEscape = () => act(async () => void fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" }));

/** Presses the darkened page beside the question. */
export const pressBeside = () => act(async () => void fireEvent.click(sheet()!.previousElementSibling!));

/** Every way to say no, `name` being the button that does. */
export const waysToSayNo = (name: string) => [() => answer(name), pressEscape, pressBeside];
