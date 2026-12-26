import type { Browser, BrowserContext, Page } from "puppeteer-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import type { Me } from "../../src/shared/hq";
import { newPhone, openChrome, waitUntilSheetListens } from "./chrome";
import { HQ_ID, INVITED_HQ, INVITE_CODE, PERSON, startApp } from "./server";

// Browsers keep a page that was left in memory, and Back shows it again just as it was. The app's own page loads leave
// theirs in the middle of something (a button off, the HQ before still open), so there Back has to load it anew. The
// pretend browser of the other tests keeps no pages.

const JOIN = `/join/${INVITE_CODE}`;
const IN_BOTH: Me = { ...PERSON, hqs: [...PERSON.hqs, INVITED_HQ] };
const SOMEONE_ELSE: Me = { ...PERSON, id: "p2", displayName: "Zed", hqs: [INVITED_HQ] };

let app: Awaited<ReturnType<typeof startApp>>;
let browser: Browser;
let context: BrowserContext;
let page: Page;
let loads: string[];

beforeAll(async () => {
  app = await startApp();
  browser = await openChrome({ remembersPages: true });
});
afterAll(async () => {
  await browser?.close();
  app?.stop();
});
beforeEach(async () => {
  ({ context, page } = await newPhone(browser));
  loads = [];
  page.on("request", (request) => void (request.isNavigationRequest() && loads.push(new URL(request.url()).pathname)));
  await page.evaluateOnNewDocument(() => {
    Reflect.deleteProperty(Navigator.prototype, "serviceWorker");
    addEventListener("pageshow", (e) => void (e.persisted && sessionStorage.setItem("restored", location.pathname)));
  });
});
afterEach(() => context.close());

/** This phone belongs to `me`, with the first HQ open, and /tools is the page before all others. */
async function phoneOf(me: Me | null) {
  app.answerMe(me);
  await page.goto(`${app.url}/logo-64.png`);
  await keep(me);
  await page.goto(`${app.url}/tools`);
}
const keep = (me: Me | null) =>
  page.evaluate((id, me) => {
    localStorage.clear();
    if (!me) return;
    localStorage.setItem("stereo-set:hq", id);
    localStorage.setItem("stereo-set:me", me);
  }, me?.hqs[0]?.id ?? HQ_ID, me && JSON.stringify(me));

const open = (path: string) => page.goto(app.url + path);
const press = (selector: string) => page.locator(selector).click();
/** Presses what makes the app load a page, and waits for that page: the one that is left can show the same words first. */
async function pressToLoad(selector: string) {
  await page.evaluate(() => document.documentElement.setAttribute("data-left", ""));
  await press(selector);
  await page.waitForFunction(() => document.readyState === "complete" && !document.documentElement.hasAttribute("data-left"));
}
const button = (name: string) => `::-p-aria([name="${name}"][role="button"])`;
const path = () => new URL(page.url()).pathname;
const shows = (words: string) => page.waitForSelector(`::-p-text(${words})`);
const showsHq = (name: string) => page.waitForSelector(button(`${name}. Switch HQ`));

/** Goes back, and says which page came out of the browser's memory, if one did. Waits until no more pages load. */
async function goBack(): Promise<string | null> {
  await page.evaluate(() => {
    sessionStorage.removeItem("restored");
    history.back();
  });
  for (let last = -1; last !== loads.length; ) {
    last = loads.length;
    await new Promise((done) => setTimeout(done, 700));
  }
  return page.evaluate(() => sessionStorage.getItem("restored"));
}

it("an invite of an HQ they are in: Back leads home, and Back again to the page before", async () => {
  await phoneOf(IN_BOTH);
  await open(JOIN);
  await showsHq(INVITED_HQ.name);
  loads = [];
  expect(await goBack()).toBe(JOIN);
  await showsHq(INVITED_HQ.name);
  expect(path()).toBe("/");
  expect(loads.length).toBe(1);
  await goBack();
  expect(path()).toBe("/tools");
});

it("after joining: the same", async () => {
  await phoneOf(PERSON);
  await open(JOIN);
  await press(button(`Join ${INVITED_HQ.name}`));
  await showsHq(INVITED_HQ.name);
  loads = [];
  expect(await goBack()).toBe(JOIN);
  await showsHq(INVITED_HQ.name);
  expect(path()).toBe("/");
  expect(loads.length).toBe(1);
  await goBack();
  expect(path()).toBe("/tools");
});

it("after creating an HQ: an empty form that works, and nothing more is created by going back", async () => {
  await phoneOf(PERSON);
  await open("/hq/new");
  await page.locator("form input:not([type=file])").fill("Made Up New HQ");
  const before = app.created();
  await press(button("Create HQ"));
  await showsHq("Made Up New HQ");
  expect(await goBack()).toBe("/hq/new");
  await showsHq("Made Up New HQ");
  expect(path()).toBe("/hq/new");
  expect(await page.$eval("form input:not([type=file])", (box) => (box as HTMLInputElement).value)).toBe("");
  // Spaces, as the browser itself stops an empty box.
  await page.locator("form input:not([type=file])").fill("  ");
  await press(button("Create HQ"));
  await shows("Enter a name for your HQ.");
  expect(app.created()).toBe(before + 1);
  await goBack();
  expect(path()).toBe("/tools");
});

it("after switching HQ: the page before is the new HQ's too", async () => {
  await phoneOf(IN_BOTH);
  await open("/");
  await press(button(`${PERSON.hqs[0].name}. Switch HQ`));
  await press(`::-p-xpath(//button[contains(., "${INVITED_HQ.name}")])`);
  await showsHq(INVITED_HQ.name);
  expect(await goBack()).toBe("/tools");
  expect(path()).toBe("/tools");
  await showsHq(INVITED_HQ.name);
});

it.each([
  { what: "leaving an HQ", role: "member", row: "Leave this HQ", action: "Leave", lands: INVITED_HQ.name },
  { what: "deleting an HQ", role: "owner", row: "Delete HQ", action: "Delete HQ", lands: "Bring it back" },
] as const)("after $what: Back shows no frozen page, and nothing of that HQ", async ({ role, row, action, lands }) => {
  const [mine] = PERSON.hqs;
  await phoneOf({ ...IN_BOTH, hqs: [{ ...mine, role }, INVITED_HQ] });
  await open("/hq");
  await press(`::-p-xpath(//main//button[contains(., "${row}")])`);
  await waitUntilSheetListens(page);
  if (role === "owner") await page.locator(".action-sheet input").fill(mine.name);
  await pressToLoad(`::-p-xpath(//*[contains(@class, "action-sheet")]//button[text()="${action}"])`);
  await shows(lands);
  await goBack();
  await shows(lands);
  expect(await page.$(".action-sheet")).toBeNull();
  // The HQ page is the other HQ's now.
  if (role === "member") await page.waitForSelector(`::-p-xpath(//h1[text()="${INVITED_HQ.name}"])`);
  // Not "You're no longer in": they left on purpose.
  expect(await page.$("::-p-text(You're no longer in)")).toBeNull();
});

it.each([
  { what: "logging out", opens: "Log out" },
  { what: "deleting the account", opens: "Delete account" },
])("after $what: Back never shows the account again", async ({ opens }) => {
  await phoneOf(PERSON);
  await open("/account");
  await press(`::-p-xpath(//main//button[contains(., "${opens}")])`);
  await waitUntilSheetListens(page);
  await pressToLoad(`::-p-xpath(//*[contains(@class, "action-sheet")]//button[text()="${opens}"])`);
  await shows("Continue with Google");
  await goBack();
  expect(await page.$(".account-page")).toBeNull();
  expect(await page.$(`::-p-text(${PERSON.email})`)).toBeNull();
});

it("after moving on from an HQ they lost: a page that can be used", async () => {
  await phoneOf(PERSON);
  app.answerMe({ ...PERSON, hqs: [] });
  await open("/songs");
  await page.waitForSelector(".access-bar");
  await press('nav a[href="/tracks"]');
  await shows("You're no longer in");
  await goBack();
  expect(path()).toBe("/songs");
  await page.waitForSelector("::-p-xpath(//h1[contains(., \"You're no longer in\")])");
  expect(await page.$(".access-bar")).toBeNull();
  await press('a[href="/join"]');
  await shows("Enter your invite code");
});

it("the login screen left for Google works again after Back, and is gone once logged in", async () => {
  await phoneOf(null);
  await open("/");
  await press('a[href="/api/auth/google"]');
  await shows("Go on");
  expect(await goBack()).toBe("/");
  await page.locator('input[type="email"]').fill("nobody@example.com");
  await press('a[href="/api/auth/google"]');
  await shows("Go on");
  app.answerMe(PERSON);
  await press('a[href="/"]');
  await showsHq(PERSON.hqs[0].name);
  await goBack();
  expect(await goBack()).toBe("/");
  await showsHq(PERSON.hqs[0].name);
  expect(await page.$('input[type="email"]')).toBeNull();
});

it.each([["someone else", SOMEONE_ELSE], ["nobody", null]])("never shows one person's page to %s", async (_who, now) => {
  await phoneOf(PERSON);
  await open("/songs");
  await shows("Made Up Song With A Long Title 1");
  await open("/api/auth/google");
  app.answerMe(now);
  await keep(now);
  expect(await goBack()).toBe("/songs");
  if (now) await showsHq(INVITED_HQ.name);
  else await page.waitForSelector('input[type="email"]');
});
it("a page left for another site comes back as it was, for the same person", async () => {
  await phoneOf(PERSON);
  await open("/songs");
  await page.locator('input[type="search"]').fill("typed");
  // As pressing a link does. Chrome sometimes doesn't keep a page in memory when a text box on it still had the focus.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await open("/api/auth/google");
  loads = [];
  expect(await goBack()).toBe("/songs");
  expect(loads).toEqual([]);
  expect(await page.$eval('input[type="search"]', (box) => (box as HTMLInputElement).value)).toBe("typed");
});
