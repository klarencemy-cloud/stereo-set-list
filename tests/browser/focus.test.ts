import { expect, it } from "vitest";
import { button, logIn, takeTime } from "./chrome";
import { app, hasFocus, open, type Path, page, PHOTO_BUTTON, press, usePhone } from "./coveredPhone";
import { personWithHq } from "./server";

// Chrome takes the focus from a button that is switched off, as most are while something is sent. A person who
// uses the keyboard or a screen reader then loses their place.

usePhone();

const SEND = 'main form [type="submit"]';
const SAYS_WHY = '[role="alert"]';

const pickPhoto = async () => {
  const input = (await page.waitForSelector(PHOTO_BUTTON))!;
  await input.focus();
  await input.uploadFile("public/logo-192.png");
};

async function asOwner() {
  const me = personWithHq({ role: "owner", cover: "wide" });
  app.answerMe(me);
  await logIn(page, me);
}

async function loggedOut() {
  app.answerMe(null);
  await page.evaluateOnNewDocument(() => localStorage.clear());
}

it.each<{ what: string; path: Path; before?: () => Promise<void>; sends: () => Promise<void>; focus: string }>([
  {
    what: "a form",
    path: "/",
    before: loggedOut,
    sends: async () => {
      await page.locator('input[type="email"]').fill("somebody@example.com");
      await page.locator('input[type="password"]').fill("made up password");
      await press(SEND);
    },
    focus: SEND,
  },
  {
    what: "a sheet, which stays open",
    path: "/calendar/categories",
    sends: async () => {
      await press(button("Add a category"));
      await page.locator(".action-sheet input").fill("Made Up Category");
      await press(button("Add category"));
    },
    focus: button("Add category"),
  },
  { what: "the HQ's photo", path: "/hq", before: asOwner, sends: pickPhoto, focus: PHOTO_BUTTON },
  {
    what: "removing the HQ's photo",
    path: "/hq",
    before: async () => {
      await asOwner();
      await page.evaluateOnNewDocument(() => {
        const { fetch } = window;
        window.fetch = (what, how) => (how?.method === "PUT" ? Promise.reject(new TypeError("no signal")) : fetch(what, how));
      });
    },
    sends: () => press(button("Remove photo")),
    focus: button("Remove photo"),
  },
  { what: "a gig's photo", path: () => `/gigs/${app.gigId}`, sends: pickPhoto, focus: PHOTO_BUTTON },
])("once $what couldn't be sent, the focus is back on what sent it", async ({ path, before, sends, focus }) => {
  await before?.();
  await takeTime(page);
  // Wide enough for a gig's photo buttons to stand on the page.
  await page.setViewport({ width: 1280, height: 800 });
  await open(path);
  await sends();
  await page.waitForSelector(SAYS_WHY);
  await page.waitForFunction(() => !document.querySelector(".file-btn.disabled"));
  expect(await hasFocus(focus)).toBe(true);
});

it.each<{ what: string; path: string; opens?: () => Promise<void> }>([
  { what: "Create an HQ", path: "/hq/new" },
  { what: "a new gig", path: "/", opens: () => press(button("New gig")) },
])("in $what, the focus stays with the photo's buttons while one is picked and removed", async ({ path, opens }) => {
  await takeTime(page);
  await open(path);
  await opens?.();
  await pickPhoto();
  await page.waitForSelector(button("Remove photo"));
  expect(await hasFocus(PHOTO_BUTTON), "after picking").toBe(true);
  await press(button("Remove photo"));
  await page.waitForSelector(button("Remove photo"), { hidden: true });
  expect(await hasFocus(PHOTO_BUTTON), "after removing").toBe(true);
});
