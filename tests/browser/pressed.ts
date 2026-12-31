import type { HTTPRequest, Page } from "puppeteer-core";

/** The buttons in sight in `within` without `disabled`: one that is off by `aria-disabled` is among them, as the keyboard can go to it. */
const buttonsNow = (page: Page, within: string) =>
  page.evaluateHandle((within) => [...document.querySelectorAll<HTMLButtonElement>(`${within} button:enabled`)].filter((button) => button.checkVisibility()), within);

/** The same, by what a screen reader says. */
export const buttonsIn = async (page: Page, within: string) =>
  (await buttonsNow(page, within)).evaluate((all) => all.map((button) => button.getAttribute("aria-label") || button.textContent!));

type After = "lost" | "still off" | "left" | "fine";

/**
 * Presses the `nth` of those with the keyboard. `off`: it was, at some time, by `disabled` or `aria-disabled`. `after`: "still off" when it isn't on again
 * within three seconds, "lost" when it was off, or `makesWay` for something else, and nothing has the focus now, "left" when it loaded another page, and
 * "fine" otherwise.
 */
export async function pressNth(page: Page, within: string, nth: number, makesWay = false): Promise<{ off: boolean; after: After }> {
  const pressed = await (await buttonsNow(page, within)).evaluateHandle((all, nth) => {
    const button = all[nth];
    const isOff = () => button.disabled || button.getAttribute("aria-disabled") === "true";
    const seen = { button, isOff, off: false };
    new MutationObserver(() => (seen.off ||= isOff())).observe(button, { attributeFilter: ["disabled", "aria-disabled"] });
    button.focus();
    return seen;
  }, nth);
  let leaves = false;
  const sees = (request: HTTPRequest) => void (leaves ||= request.isNavigationRequest() && request.frame() === page.mainFrame());
  const loaded = new Promise<void>((done) => page.once("domcontentloaded", () => done()));
  page.on("request", sees);
  await page.keyboard.press("Enter");
  const seen = await pressed.evaluate(async (pressed, makesWay) => {
    const { button } = pressed;
    const ends = (after: After) => ({ off: pressed.off, after });
    const frames = async (n: number) => {
      while (n--) await new Promise(requestAnimationFrame);
    };
    const isOff = () => button.isConnected && pressed.isOff();
    await frames(3);
    for (let waited = 0; waited < 180 && isOff(); waited++) await frames(1);
    await frames(3);
    if (isOff()) return ends("still off");
    return ends((pressed.off || makesWay) && document.activeElement === document.body ? "lost" : "fine");
  }, makesWay).catch((e: unknown) => {
    if (!leaves) throw e;
    return { off: false, after: "left" as const };
  });
  page.off("request", sees);
  if (!leaves) return seen;
  await loaded;
  return { off: seen.off, after: "left" };
}
