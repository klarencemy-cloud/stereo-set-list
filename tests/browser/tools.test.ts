import { describe, expect, it } from "vitest";
import { button, failToStartTuner, hearTone, refuseMicrophone, setMotion, startTuner } from "./chrome";
import { badButtons, look, open, page, press, usePhone } from "./coveredPhone";

usePhone();

/** F#3, 17 cents too high: a name with a sharp, and the longest advice. */
const SHARP_NOTE = 185 * 2 ** (17 / 1200);
const setSize = (width: number, height: number) => page.setViewport({ width, height, isMobile: width < 900, hasTouch: width < 900 });
/** Lines of words that go past the side of the screen. The page can't be moved sideways, so their end is never seen. */
const pastTheSide = () =>
  page.$$eval("main *", (all) =>
    all.flatMap((one) => [...one.childNodes]).flatMap((words) => {
      if (words.nodeType !== Node.TEXT_NODE || !words.parentElement!.checkVisibility()) return [];
      const range = document.createRange();
      range.selectNodeContents(words);
      return [...range.getClientRects()].some(({ left, right, width }) => width > 1 && (left < 0 || right > innerWidth)) ? [words.textContent!] : [];
    }));
const openMetronome = () => press(button("Metronome", "tab"));

describe.each([
  { width: 360, height: 640, side: false },
  { width: 667, height: 375, side: false },
  { width: 844, height: 390, side: false },
  { width: 899, height: 900, side: false },
  { width: 900, height: 900, side: true },
  { width: 1280, height: 440, side: true },
])("Tools at $width x $height", ({ width, height, side }) => {
  it("shows a note, how far off it is and which way to turn, with nothing over anything", async () => {
    await setSize(width, height);
    await hearTone(page, SHARP_NOTE);
    await open("/tools");
    await startTuner(page);
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    // The first readings can be a cent or two off, until the smoothing has settled.
    expect(checked).toEqual(expect.arrayContaining(["Listening", "F# 3", expect.stringMatching(/^\+1\d cents$/), "Tune down", "♭ −50", "+50 ♯", "Stop tuner"]));
    expect(await pastTheSide()).toEqual([]);
  });

  it(`shows ${side ? "both tools beside each other" : "one tool at a time, and the other keeps going"}`, async () => {
    await setSize(width, height);
    await hearTone(page, SHARP_NOTE);
    await open("/tools");
    await startTuner(page);
    if (!side) await openMetronome();
    await press(button("Start"));
    await page.waitForSelector(".beat.lit");
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    // The names are on the tabs, and in the headings where there are no tabs.
    expect(checked).toEqual(expect.arrayContaining(["Tuner", "Metronome", "120", "BPM", "Slower", "Tempo", "Faster", "Stop"]));
    expect(checked.includes("Stop tuner")).toBe(side);
    expect(await page.$$eval(".tool-panel", (all) => new Set(all.filter((one) => one.checkVisibility()).map((one) => one.getBoundingClientRect().top)).size)).toBe(1);
    if (!side) await press(button("Tuner", "tab"));
    await page.waitForSelector(button("Stop tuner"));
    expect(await pastTheSide()).toEqual([]);
  });
});

/** Ways the microphone can fail that no error of the browser's own tells of. */
const withoutHttps = () => page.evaluateOnNewDocument(() => Object.defineProperty(navigator, "mediaDevices", { value: undefined }));
const withoutAudio = () =>
  page.evaluateOnNewDocument(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.resolve(new MediaStream());
    Reflect.deleteProperty(window, "AudioContext");
  });

it.each([
  { what: "it is blocked", before: () => refuseMicrophone(page, "NotAllowedError"), says: "Microphone access was blocked." },
  { what: "there is none", before: () => refuseMicrophone(page, "NotFoundError"), says: "No microphone was found" },
  { what: "another app has it", before: () => refuseMicrophone(page, "NotReadableError"), says: "The microphone is busy in another app." },
  { what: "it fails", before: () => refuseMicrophone(page, "AbortError"), says: "Could not start the microphone." },
  { what: "the site isn't open over https", before: withoutHttps, says: "This browser can't use the microphone here." },
  { what: "the browser has no way to analyse sound", before: withoutAudio, says: "This browser can't analyse sound." },
])("says on a small phone why the tuner can't use the microphone: $what", async ({ before, says }) => {
  await setSize(360, 640);
  await before();
  await open("/tools");
  await failToStartTuner(page);
  const { checked, problems } = await look();
  expect(problems).toEqual([]);
  expect(checked).toContainEqual(expect.stringContaining(says));
  expect(await badButtons("main")).toEqual([]);
  expect(await pastTheSide()).toEqual([]);
});

it("turns the needle without laying the page out again", async () => {
  await setSize(360, 640);
  await hearTone(page, SHARP_NOTE);
  await open("/tools");
  await startTuner(page);
  await look();
  const layouts = async (property: string) => {
    const { LayoutCount: before } = await page.metrics();
    await page.$eval(".tuner-dial", async (dial, property) => {
      // Apart from the page's own, which would lay it out for each new reading.
      const copy = dial.cloneNode(true) as HTMLElement;
      dial.after(copy);
      await new Promise(requestAnimationFrame);
      for (let i = 0; i < 60; i++) {
        copy.style.setProperty(property, property === "--turned" ? `${i}deg` : `${300 + i}px`);
        await new Promise(requestAnimationFrame);
      }
      copy.remove();
    }, property);
    return (await page.metrics()).LayoutCount! - before!;
  };
  expect(await layouts("--turned")).toBeLessThan(20);
  // So it can't pass because nothing is counted.
  expect(await layouts("width")).toBeGreaterThanOrEqual(60);
});

it.each([
  { motion: "reduce", moves: false },
  { motion: "no-preference", moves: true },
] as const)("the beat and Listening show, and move only on a phone that allows it: $motion", async ({ motion, moves }) => {
  await setMotion(page, motion);
  await setSize(1280, 800);
  await hearTone(page, SHARP_NOTE);
  await open("/tools");
  await startTuner(page);
  await press(button("Start"));
  await page.waitForSelector(".beat.lit");
  const names = await page.evaluate(async () => {
    const seen = new Set<string>();
    for (const until = performance.now() + 2_500; performance.now() < until; await new Promise(requestAnimationFrame))
      for (const animation of document.getAnimations()) if (animation instanceof CSSAnimation) seen.add(animation.animationName);
    return [...seen].sort();
  });
  expect(names).toEqual(moves ? ["beat-flash", "beat-flash-accent", "tuner-pulse"] : []);
  expect(await page.$$eval(".beat.lit, .tuner-live", (all) => all.filter((one) => one.checkVisibility()).length)).toBe(2);
});
