import { expect, it } from "vitest";
import { button, setScreen } from "./chrome";
import { badButtons, bandmateSaved, failsInSight, hasFocus, look, open, page, press, sideways, staysUnderTheFinger, usePhone } from "./coveredPhone";
import { fromMenu, gig, noSignalFor } from "./focusPages";
import { UNBROKEN_NAME } from "./server";

usePhone();

const FORM = ".gig-details";
const NAME = `${FORM} .input`;

async function openDetails(width: number, height: number) {
  await setScreen(page, width, height);
  await open(gig);
  await (width < 900 ? fromMenu("Edit details") : press(button("Edit details")));
  await page.waitForSelector(NAME);
}

it.each([{ width: 360, height: 640 }, { width: 844, height: 390 }, { width: 1280, height: 440 }])(
  "at $width x $height, what keeps the details from being saved is in sight with the buttons, also the second time, and Save stays where it is when pressed again",
  async ({ width, height }) => {
    await noSignalFor("PUT", /\/gigs\//);
    await openDetails(width, height);
    const says = () => page.$$eval(`.gig-page [role="alert"]`, (notes) => notes.map((note) => note.textContent));
    const fails = () => failsInSight({ within: FORM, buttons: ".gig-fields > .row .btn", things: 3 });
    await page.click(NAME, { count: 3 });
    await page.keyboard.press("Backspace");
    await fails();
    expect(await says()).toEqual(["Enter a name and a date."]);

    await page.locator(NAME).fill("Another Made Up Gig");
    await fails();
    expect(await says()).toEqual(["Can't reach the server. Check your connection."]);
    expect(await page.$eval(NAME, (box) => (box as HTMLInputElement).value)).toBe("Another Made Up Gig");
    await staysUnderTheFinger(`${FORM} [type="submit"]`, "Can't reach the server. Check your connection.");
  },
);

it.each([
  { width: 360, height: 640 },
  { width: 500, height: 800 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
  { width: 899, height: 800 },
  { width: 900, height: 800 },
  { width: 1280, height: 800 },
])("at $width x $height, with an open wheel, a long name and place and a bandmate's change, everything has its room in the form", async ({ width, height }) => {
  await bandmateSaved("/gigs/", { name: "Their Made Up Name" });
  await openDetails(width, height);
  await page.locator(NAME).fill(UNBROKEN_NAME);
  await page.locator(`${FORM} [maxlength="200"]`).fill(UNBROKEN_NAME);
  await press(`${FORM} [type="submit"]`);
  await page.waitForSelector(`${FORM} ${button("Reload")}`);
  await press(".time-field");
  await page.waitForSelector(".time-wheel");
  expect((await look(FORM)).problems).toEqual([]);
  expect(await badButtons(FORM)).toEqual([]);
  expect(await sideways()).toBe(0);
  // The name and the date beside each other on a computer, as in the form for a new gig.
  const [name, date] = await page.$$eval(`${FORM} .field`, (boxes) => boxes.map((box) => box.getBoundingClientRect().top));
  expect(name === date).toBe(width >= 900);

  await press(`${FORM} ${button("Reload")}`);
  await page.waitForSelector(".gig-head");
  expect(await page.$eval(".gig-head h1", (name) => name.textContent)).toBe("Their Made Up Name");
  expect(await hasFocus(".gig-head h1")).toBe(true);
});
