import type { Page } from "puppeteer-core";

/** The buttons in `within` that can be pressed now, by what a screen reader says. */
export const buttonsIn = (page: Page, within: string) =>
  page.$$eval(`${within} button:enabled`, (all) => all.filter((button) => button.checkVisibility()).map((button) => button.getAttribute("aria-label") || button.textContent!));

/** Presses the `nth` of those with the keyboard. `off`: it was, at some time. `after`: where that left the focus, once it is on again. */
export async function pressNth(page: Page, within: string, nth: number): Promise<{ off: boolean; after: "lost" | "still off" | "fine" }> {
  const pressed = await page.evaluateHandle(
    (within, nth) => {
      const button = [...document.querySelectorAll<HTMLButtonElement>(`${within} button:enabled`)].filter((button) => button.checkVisibility())[nth];
      const seen = { button, off: false };
      new MutationObserver(() => (seen.off ||= button.disabled)).observe(button, { attributeFilter: ["disabled"] });
      button.focus();
      return seen;
    },
    within,
    nth,
  );
  await page.keyboard.press("Enter");
  return pressed.evaluate(async (pressed) => {
    const { button } = pressed;
    const ends = (after: "lost" | "still off" | "fine") => ({ off: pressed.off, after });
    const frames = async (n: number) => {
      while (n--) await new Promise(requestAnimationFrame);
    };
    const isOff = () => button.isConnected && button.disabled;
    await frames(3);
    for (let waited = 0; waited < 180 && isOff(); waited++) await frames(1);
    await frames(3);
    if (isOff()) return ends("still off");
    return ends(pressed.off && document.activeElement === document.body ? "lost" : "fine");
  });
}
