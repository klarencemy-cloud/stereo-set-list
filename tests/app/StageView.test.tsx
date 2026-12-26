import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, screen, fireEvent, within } from "@testing-library/react";
import { fakeDarkMode } from "./darkMode";
import { control, fakeResizeObserver, key, longVerse, press, pressed, renderStage, slide, screenIs, slideAreaIs } from "./stageHelpers";

// Stage needs only its props and this device's settings: a request to the server fails the test. (The Save panel does
// load songs; its tests are in StageViewSave.test.tsx.)
const realFetch = globalThis.fetch;
const requests: unknown[] = [];

beforeEach(() => {
  localStorage.clear();
  requests.length = 0;
  globalThis.fetch = ((request: unknown) => {
    requests.push(request);
    return new Promise(() => {});
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  expect(requests).toEqual([]);
});

const stage = () => screen.getByTestId("stage");
const tapRight = () => fireEvent.click(stage(), { clientX: window.innerWidth - 10 });
const tapLeft = () => fireEvent.click(stage(), { clientX: 10 });
const lyricsColour = () => stage().style.getPropertyValue("--stage-lyrics");
const chordsColour = () => stage().style.getPropertyValue("--stage-chords");

describe("StageView", () => {
  it("shows the song one part at a time, with the title", () => {
    renderStage();
    expect(slide()).toHaveTextContent("[Verse 1]");
    expect(slide()).toHaveTextContent("Hello");
    expect(slide()).not.toHaveTextContent("Sing it");
    expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
    expect(Array.from(slide().querySelectorAll(".stage-chord")).map((c) => c.textContent)).toEqual(["A"]);
  });

  it("says when a song has no lyrics or chords yet", () => {
    renderStage({ content: "" });
    expect(slide()).toHaveTextContent("No lyrics or chords yet");
  });

  describe("turning the slides", () => {
    it("moves between slides with the arrow keys, Space and Page Down/Up, staying put at either end", () => {
      renderStage();
      key("ArrowRight");
      expect(slide()).toHaveTextContent("[Chorus]");
      expect(slide()).toHaveTextContent("D");
      key("ArrowRight");
      expect(slide()).toHaveTextContent("[Chorus]");
      key("ArrowLeft");
      expect(slide()).toHaveTextContent("[Verse 1]");
      key("ArrowLeft");
      expect(slide()).toHaveTextContent("[Verse 1]");
      key(" ");
      expect(slide()).toHaveTextContent("[Chorus]");
      key("PageUp");
      expect(slide()).toHaveTextContent("[Verse 1]");
      key("PageDown");
      expect(slide()).toHaveTextContent("[Chorus]");
    });

    it("goes forward with a tap on the right third and back on the left third", () => {
      renderStage();
      tapRight();
      expect(slide()).toHaveTextContent("[Chorus]");
      tapLeft();
      expect(slide()).toHaveTextContent("[Verse 1]");
    });

    it("goes forward with a swipe left and back with a swipe right", () => {
      renderStage();
      fireEvent.touchStart(stage(), { touches: [{ clientX: 300, clientY: 100 }] });
      fireEvent.touchEnd(stage(), { changedTouches: [{ clientX: 180, clientY: 105 }] });
      expect(slide()).toHaveTextContent("[Chorus]");
      fireEvent.touchStart(stage(), { touches: [{ clientX: 100, clientY: 100 }] });
      fireEvent.touchEnd(stage(), { changedTouches: [{ clientX: 220, clientY: 100 }] });
      expect(slide()).toHaveTextContent("[Verse 1]");
    });

    it("asks to leave stage with Escape", () => {
      const onExit = vi.fn();
      renderStage({ onExit });
      key("Escape");
      expect(onExit).toHaveBeenCalledTimes(1);
    });

    it("opened from the Songs list, stops at the end of the song", () => {
      renderStage();
      key("ArrowRight");
      key("ArrowRight");
      expect(slide()).toHaveTextContent("[Chorus]");
    });

    it("asks for the next song only from the last slide, and for the one before only from the first", () => {
      const onNextSong = vi.fn();
      const onPrevSong = vi.fn();
      renderStage({ gigId: "g1", onNextSong, onPrevSong });
      key("ArrowRight");
      expect(slide()).toHaveTextContent("[Chorus]");
      expect(onNextSong).not.toHaveBeenCalled();
      key("ArrowRight");
      expect(onNextSong).toHaveBeenCalledTimes(1);
      key("ArrowLeft");
      expect(slide()).toHaveTextContent("[Verse 1]");
      expect(onPrevSong).not.toHaveBeenCalled();
      key("ArrowLeft");
      expect(onPrevSong).toHaveBeenCalledTimes(1);
      expect(onNextSong).toHaveBeenCalledTimes(1);
    });

    it("stays on the last slide of the gig's last song", () => {
      const onPrevSong = vi.fn();
      renderStage({ gigId: "g1", onPrevSong });
      key("ArrowRight");
      key("ArrowRight");
      key("ArrowRight");
      expect(slide()).toHaveTextContent("[Chorus]");
      expect(onPrevSong).not.toHaveBeenCalled();
    });

    it("opens on the last slide when told to, and goes back from there", () => {
      renderStage({ gigId: "g1", startAtEnd: true });
      expect(slide()).toHaveTextContent("[Chorus]");
      expect(screen.getByText("2 / 2")).toBeInTheDocument();
      key("ArrowLeft");
      expect(slide()).toHaveTextContent("[Verse 1]");
    });

    it("shows a break as a slide of its own after the song, before asking for the next song", () => {
      const onNextSong = vi.fn();
      renderStage({ gigId: "g1", breaks: ["Set 2"], onNextSong });
      // Two parts and the break.
      expect(screen.getByText("1 / 3")).toBeInTheDocument();
      key("ArrowRight");
      key("ArrowRight");
      expect(slide()).toHaveTextContent("Set 2");
      expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
      expect(onNextSong).not.toHaveBeenCalled();
      key("ArrowRight");
      expect(onNextSong).toHaveBeenCalledTimes(1);
    });
  });

  describe("a song that didn't load", () => {
    afterEach(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    });

    /** Stage for the second of three songs in a gig, which failed to load unless `props` says otherwise. */
    const renderMissing = (props: Parameters<typeof renderStage>[0] = {}) =>
      renderStage({
        gigId: "g1",
        title: "Song sB",
        content: "",
        unavailable: { error: "Server error", place: { at: 2, of: 3 } },
        ...props,
      });

    it("uses the colours picked for stage", () => {
      localStorage.setItem(
        "stereo-set:stage-colours",
        JSON.stringify({ background: "white", white: { lyrics: "#00a2e8", chords: "#ff9500" }, black: { lyrics: null, chords: null } }),
      );
      renderMissing();
      expect(screen.getByRole("alert")).toHaveTextContent("Server error");
      expect(lyricsColour()).toBe("#00a2e8");
      expect(chordsColour()).toBe("#ff9500");
    });

    it("says the song isn't available offline", () => {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
      renderMissing({ unavailable: { error: "Failed to fetch", place: { at: 2, of: 3 } } });
      expect(screen.getByRole("alert")).toHaveTextContent("Not available offline");
    });

    it("moves on with the clicker while the song is still loading", () => {
      const onNextSong = vi.fn();
      renderMissing({ unavailable: { error: null, place: { at: 2, of: 3 } }, onNextSong });
      expect(screen.getByText("Loading...")).toBeInTheDocument();
      key(" ");
      expect(onNextSong).toHaveBeenCalledTimes(1);
    });

    it("a tap on the right third moves on, on the left third goes back, and Escape asks to leave stage", () => {
      const onNextSong = vi.fn();
      const onPrevSong = vi.fn();
      const onExit = vi.fn();
      renderMissing({ onNextSong, onPrevSong, onExit });
      tapRight();
      expect(onNextSong).toHaveBeenCalledTimes(1);
      expect(onPrevSong).not.toHaveBeenCalled();
      tapLeft();
      expect(onPrevSong).toHaveBeenCalledTimes(1);
      expect(onNextSong).toHaveBeenCalledTimes(1);
      key("Escape");
      expect(onExit).toHaveBeenCalledTimes(1);
    });

    it("hints only at the ways there are to go", () => {
      const move = () => {};
      const hint = () => document.querySelector(".stage-unavailable-hint")?.textContent ?? null;
      const hintFor = (props: Parameters<typeof renderStage>[0]) => {
        cleanup();
        renderMissing(props);
        return hint();
      };
      expect(hintFor({ onPrevSong: move, onNextSong: move })).toBe("← Previous song · Next →");
      expect(hintFor({ onPrevSong: move })).toBe("← Previous song");
      expect(hintFor({ onNextSong: move })).toBe("Next →");
      // The last song, with a break after it: there is still a slide to go on to.
      expect(hintFor({ breaks: ["Encore"] })).toBe("Next →");
      expect(hintFor({})).toBeNull();
    });

    it("greys out Save when opened outside a gig, where there is nothing to save", () => {
      const save = () => control("Save");
      renderMissing({ gigId: null, title: null, unavailable: { error: "Server error", place: null } });
      expect(save()).toBeDisabled();
      cleanup();
      // From a gig, the rest of the setlist can still be saved.
      renderMissing();
      expect(save()).toBeEnabled();
      cleanup();
      renderStage();
      expect(save()).toBeEnabled();
    });
  });

  describe("stage notes", () => {
    const notesButton = () => screen.getByRole("button", { name: "Notes" });
    const noteBox = () => screen.getByRole("textbox", { name: "Note" });
    const notesShown = () => Array.from(slide().querySelectorAll(".stage-note")).map((n) => n.textContent?.trim());
    const tapLine = (words: string) => fireEvent.click(within(slide()).getByText(words));

    function writeNote(words: string, text: string) {
      tapLine(words);
      fireEvent.change(noteBox(), { target: { value: text } });
      press("Done");
    }

    it("with Notes on, a tap on a line writes a note at its end, kept for the song on this device", () => {
      renderStage();
      press("Notes");
      expect(notesButton()).toHaveAttribute("aria-pressed", "true");
      writeNote("Hello", "softer");
      expect(notesShown()).toEqual(["softer"]);
      expect(screen.queryByRole("textbox", { name: "Note" })).not.toBeInTheDocument();
      cleanup();
      renderStage();
      expect(notesShown()).toEqual(["softer"]);
    });

    it("turns Notes off once a note is done, so the next tap turns the slide", () => {
      renderStage();
      press("Notes");
      writeNote("Hello", "softer");
      expect(notesButton()).toHaveAttribute("aria-pressed", "false");
      tapRight();
      expect(slide()).toHaveTextContent("[Chorus]");
    });

    it("finishes a note with Enter the same way", () => {
      renderStage();
      press("Notes");
      tapLine("Hello");
      fireEvent.change(noteBox(), { target: { value: "softer" } });
      fireEvent.keyDown(noteBox(), { key: "Enter" });
      expect(notesShown()).toEqual(["softer"]);
      expect(notesButton()).toHaveAttribute("aria-pressed", "false");
    });

    it.each(["Done", "Delete"])("%s hands the keyboard to the Notes button, as its own goes away", (name) => {
      renderStage();
      press("Notes");
      tapLine("Hello");
      fireEvent.change(noteBox(), { target: { value: "softer" } });
      act(() => screen.getByRole("button", { name }).focus());
      press(name);
      expect(notesButton()).toHaveFocus();
    });

    it("doesn't turn the slide on a tap while Notes is on; the clicker still does", () => {
      renderStage();
      press("Notes");
      tapRight();
      expect(slide()).toHaveTextContent("[Verse 1]");
      key("ArrowRight");
      expect(slide()).toHaveTextContent("[Chorus]");
      press("Notes");
      tapLeft();
      expect(slide()).toHaveTextContent("[Verse 1]");
    });

    it("opens a line's note on a tap on the line or the note, and Delete takes it off", () => {
      renderStage();
      press("Notes");
      writeNote("Hello", "softer");
      press("Notes");
      tapLine("Hello");
      expect(noteBox()).toHaveValue("softer");
      press("Done");
      press("Notes");
      tapLine("softer");
      expect(noteBox()).toHaveValue("softer");
      press("Delete");
      expect(notesShown()).toEqual([]);
      expect(notesButton()).toHaveAttribute("aria-pressed", "false");
    });

    it("in Lyrics, a tap on a lyric showing its chord line's note starts the lyric's own note", () => {
      renderStage();
      press("Notes");
      writeNote("A", "build"); // the chord line
      press("Lyrics");
      expect(notesShown()).toEqual(["build"]);
      press("Notes");
      tapLine("Hello");
      expect(noteBox()).toHaveValue("");
      fireEvent.change(noteBox(), { target: { value: "softer" } });
      press("Done");
      expect(notesShown()).toEqual(["build", "softer"]);
      // The chord line's note still opens with a tap on the note itself.
      press("Notes");
      tapLine("build");
      expect(noteBox()).toHaveValue("build");
    });

    it("moves the lines clear of the controls while Notes is on, so the bottom ones can be tapped too", () => {
      const rect = (top: number, bottom: number) => ({ top, bottom, height: bottom - top, width: 400 }) as DOMRect;
      let controlsTop = 650;
      const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains("stage-view")) return rect(0, 800);
        if (this.classList.contains("stage-controls")) return rect(controlsTop, 792);
        return rect(0, 0);
      });
      try {
        renderStage();
        const body = document.querySelector<HTMLElement>(".stage-body")!;
        expect(body.style.marginBottom).toBe("");
        press("Notes");
        expect(body.style.marginBottom).toBe("150px");
        press("Notes");
        expect(body.style.marginBottom).toBe("");
        // On a very low screen the lines keep some room, whatever the controls take.
        controlsTop = 100;
        press("Notes");
        expect(body.style.marginBottom).toBe("480px");
      } finally {
        spy.mockRestore();
      }
    });

    it("comes back to the same slide after Notes is turned on and off, though the song is cut again each time", () => {
      // The slide area is lower while Notes is on: the lines make room for the controls.
      slideAreaIs(400, () => (document.querySelector(".stage-writing-notes") ? 210 : 330));
      const resized = fakeResizeObserver();
      const toggle = () => {
        press("Notes");
        resized();
      };
      renderStage({ content: longVerse(40) });
      resized();
      for (let turn = 0; turn < 3; turn++) {
        const before = slide().textContent;
        toggle();
        expect(slide().textContent).not.toBe(before);
        toggle();
        expect(slide().textContent).toBe(before);
        key("ArrowRight");
        expect(slide().textContent).not.toBe(before);
      }
    });

    it("throws a note away when it's left empty", () => {
      renderStage();
      press("Notes");
      tapLine("Hello");
      tapLine("[Verse 1]");
      press("Done");
      expect(notesShown()).toEqual([]);
      expect(localStorage.getItem("stereo-set:stage-notes:s1")).toBe("[]");
    });
  });

  describe("the controls", () => {
    it("shows lyrics only or chords only, starting at both", () => {
      const chordsShown = () => slide().querySelectorAll(".stage-chord").length;
      renderStage();
      expect(pressed("Both")).toBe("true");
      press("Lyrics");
      expect(chordsShown()).toBe(0);
      expect(slide()).toHaveTextContent("Hello");
      press("Chords");
      expect(chordsShown()).toBe(1);
      expect(slide()).not.toHaveTextContent("Hello");
      expect(slide()).toHaveTextContent("[Verse 1]");
    });

    it("remembers the mode for the song in this gig only, apart from the song on its own", () => {
      renderStage({ gigId: "g1" });
      press("Lyrics");
      cleanup();
      renderStage({ gigId: "g1" });
      expect(pressed("Lyrics")).toBe("true");
      cleanup();
      renderStage({ gigId: null });
      expect(pressed("Both")).toBe("true");
    });

    it("puts the slide in two columns, taking in the next part, remembered for the song", () => {
      renderStage();
      expect(pressed("1 column")).toBe("true");
      press("2 columns");
      expect(slide().querySelectorAll(".stage-column")).toHaveLength(2);
      expect(slide()).toHaveTextContent("Sing it");
      expect(screen.getByText("1 / 1")).toBeInTheDocument();
      cleanup();
      renderStage();
      expect(pressed("2 columns")).toBe("true");
      press("1 column");
      expect(screen.getByText("1 / 2")).toBeInTheDocument();
    });

    it("closes an open panel with a press outside it, without turning the slide", () => {
      renderStage();
      press("Colours");
      fireEvent.pointerDown(within(screen.getByRole("group", { name: "Lyrics colour" })).getByRole("button", { name: "Yellow" }));
      expect(screen.getByRole("group", { name: "Lyrics colour" })).toBeInTheDocument();
      fireEvent.pointerDown(stage(), { clientX: window.innerWidth - 10 });
      tapRight();
      expect(screen.queryByRole("group", { name: "Lyrics colour" })).not.toBeInTheDocument();
      expect(slide()).toHaveTextContent("[Verse 1]");
    });
  });

  describe("colours", () => {
    const onBlack = () => stage().classList.contains("stage-on-black");
    const swatch = (group: "Lyrics colour" | "Chords colour", name: string) =>
      within(screen.getByRole("group", { name: group })).getByRole("button", { name });
    const pick = (group: "Lyrics colour" | "Chords colour", name: string) => fireEvent.click(swatch(group, name));
    const background = (name: "Auto" | "White" | "Black") =>
      fireEvent.click(within(screen.getByRole("group", { name: "Background" })).getByRole("button", { name }));

    it("changes the lyric and chord colours with one tap, for every song on this device, and Automatic undoes it", () => {
      fakeDarkMode(false);
      renderStage();
      press("Colours");
      pick("Lyrics colour", "Yellow");
      pick("Chords colour", "Blue");
      expect(lyricsColour()).toBe("#fff200");
      expect(chordsColour()).toBe("#00a2e8");
      cleanup();
      renderStage({ songId: "s2" });
      expect(lyricsColour()).toBe("#fff200");
      press("Colours");
      press("Automatic");
      expect(lyricsColour()).toBe("");
      expect(chordsColour()).toBe("");
    });

    it("closes with a press on the bar beside its buttons, and the tap after that on the slide still turns it", () => {
      renderStage();
      press("Colours");
      const counter = screen.getByText("1 / 2");
      fireEvent(counter, new MouseEvent("pointerdown", { bubbles: true }));
      fireEvent.click(counter);
      expect(screen.queryByRole("region", { name: "Colours" })).not.toBeInTheDocument();
      expect(slide()).toHaveTextContent("[Verse 1]");
      fireEvent.click(screen.getByTestId("stage"), { clientX: window.innerWidth - 10 });
      expect(slide()).toHaveTextContent("[Chorus]");
    });

    it("closed as the slide is turned, lets the tap after it turn the slide", () => {
      renderStage({ content: "[Verse 1]\nHello\n\n[Chorus]\nSing it\n\n[Bridge]\nLast words" });
      press("Colours");
      fireEvent.pointerDown(stage());
      key("ArrowRight");
      expect(slide()).toHaveTextContent("[Chorus]");
      tapRight();
      expect(slide()).toHaveTextContent("[Bridge]");
    });

    it.each<[string, () => void]>([
      ["a greyed-out button", () => fireEvent(screen.getByRole("button", { name: "Bigger text" }), new MouseEvent("pointerdown", { bubbles: true }))],
      ["the mouse's other button", () => fireEvent(stage(), new MouseEvent("pointerdown", { bubbles: true, button: 2 }))],
    ])("closed with a press that gives no click (%s), lets the tap after it turn the slide", (_what, pressIt) => {
      screenIs(1280);
      localStorage.setItem("stereo-set:stage-text-size", "112");
      renderStage();
      press("Colours");
      pressIt();
      expect(screen.queryByRole("region", { name: "Colours" })).not.toBeInTheDocument();
      tapRight();
      expect(slide()).toHaveTextContent("[Chorus]");
    });

    it.each([
      ["last on a phone", 390, 17],
      ["after the background, which it stands beside, on a wider screen", 844, 3],
    ])("has Automatic %s", (_where, width, at) => {
      screenIs(width);
      renderStage();
      press("Colours");
      const names = [...document.querySelectorAll(".stage-colours button")].map((b) => b.getAttribute("aria-label") ?? b.textContent);
      expect(names.indexOf("Automatic")).toBe(at);
      expect(names).toHaveLength(18);
    });

    it("on Auto follows the phone going dark while open, and a colour picked by day doesn't follow it", () => {
      const phone = fakeDarkMode(false);
      renderStage();
      expect(onBlack()).toBe(false);
      press("Colours");
      expect(pressed("Auto")).toBe("true");
      pick("Lyrics colour", "Black");
      expect(lyricsColour()).toBe("#000000");
      act(() => phone.set(true));
      expect(onBlack()).toBe(true);
      expect(lyricsColour()).toBe("");
      act(() => phone.set(false));
      expect(onBlack()).toBe(false);
      expect(lyricsColour()).toBe("#000000");
    });

    it("keeps the colours for white and for black apart, and Automatic clears only the background showing", () => {
      const phone = fakeDarkMode(false);
      renderStage();
      press("Colours");
      pick("Lyrics colour", "Blue");
      act(() => phone.set(true));
      pick("Lyrics colour", "Yellow");
      expect(lyricsColour()).toBe("#fff200");
      expect(swatch("Lyrics colour", "Yellow")).toHaveAttribute("aria-pressed", "true");
      press("Automatic");
      expect(lyricsColour()).toBe("");
      act(() => phone.set(false));
      expect(lyricsColour()).toBe("#00a2e8");
    });

    it("never flips a White or Black background with the phone, remembered on this device", () => {
      const phone = fakeDarkMode(false);
      renderStage();
      press("Colours");
      background("Black");
      expect(onBlack()).toBe(true);
      pick("Lyrics colour", "Yellow");
      act(() => phone.set(true));
      act(() => phone.set(false));
      expect(onBlack()).toBe(true);
      expect(lyricsColour()).toBe("#fff200");
      cleanup();
      renderStage();
      expect(onBlack()).toBe(true);
      press("Colours");
      background("White");
      act(() => phone.set(true));
      expect(onBlack()).toBe(false);
      expect(lyricsColour()).toBe("");
    });

    it("opens with automatic colours when this device kept colours from before they were per background", () => {
      fakeDarkMode(true);
      localStorage.setItem("stereo-set:stage-colours", JSON.stringify({ lyrics: "#000000", chords: "#00a2e8" }));
      renderStage();
      expect(onBlack()).toBe(true);
      expect(lyricsColour()).toBe("");
      expect(chordsColour()).toBe("");
    });
  });

  describe("text size", () => {
    const size = () => parseFloat(slide().style.fontSize);

    it("fits the text to the screen until A+ or A− picks a size, and Fit goes back to fitting", () => {
      renderStage();
      expect(pressed("Fit text to the screen")).toBe("true");
      const fitted = size();
      press("Bigger text");
      expect(pressed("Fit text to the screen")).toBe("false");
      expect(size()).toBeGreaterThan(fitted);
      press("Fit text to the screen");
      expect(pressed("Fit text to the screen")).toBe("true");
      expect(size()).toBe(fitted);
    });

    it("makes the text bigger and smaller, remembered on this device", () => {
      renderStage();
      const start = size();
      press("Bigger text");
      expect(size()).toBeGreaterThan(start);
      cleanup();
      renderStage();
      expect(size()).toBeGreaterThan(start);
      press("Smaller text");
      press("Smaller text");
      expect(size()).toBeLessThan(start);
    });

    it("stays on the lines showing when a bigger size cuts the song into more slides", () => {
      slideAreaIs(400, 300);
      renderStage({ content: "[Verse 1]\nA\nB\nC\nD\n[Chorus]\nE\nF" });
      expect(screen.getByText("1 / 2")).toBeInTheDocument();
      key("ArrowRight");
      expect(slide()).toHaveTextContent("E");
      const bigger = control("Bigger text");
      while (!bigger.hasAttribute("disabled")) fireEvent.click(bigger);
      // Now each slide holds the label and one line: the chorus's first line is the fifth slide of six.
      expect(screen.getByText("5 / 6")).toBeInTheDocument();
      expect(slide()).toHaveTextContent("[Chorus]");
      expect(slide()).toHaveTextContent("E");
    });
  });

  describe("switching mode mid-song", () => {
    // Five parts of six chord+lyric pairs: "Verse 2" has the lyrics "Verse 2 l1".."Verse 2 l6" under chords "Ec1".."Ec6".
    const PARTS = ["Verse 1", "Chorus", "Verse 2", "Bridge", "Outro"];
    const content = PARTS.map((p, i) => {
      const pairs = [1, 2, 3, 4, 5, 6].map((n) => `[ch]${"GDECA"[i]}c${n}[/ch]\n${p} l${n}`);
      return `[${p}]\n${pairs.join("\n")}`;
    }).join("\n");
    const counter = () => screen.getByText(/^\d+ \/ \d+$/).textContent;
    /** Opens the song on a screen where a slide holds a part of it, not all of it. */
    const openSong = () => {
      slideAreaIs(400, 300);
      renderStage({ content });
    };
    const toSlide = (n: number) => {
      for (let i = 1; i < n; i++) key("ArrowRight");
    };

    it("stays on the part showing when Lyrics hides the chord line the slide starts with", () => {
      openSong();
      toSlide(5);
      expect(counter()).toBe("5 / 10");
      expect(slide()).toHaveTextContent("[Verse 2]");
      press("Lyrics");
      expect(counter()).toBe("3 / 5");
      expect(slide()).toHaveTextContent("Verse 2 l1");
    });

    it("stays on the part showing from the second slide of a part, Both to Lyrics", () => {
      openSong();
      toSlide(6);
      expect(slide()).toHaveTextContent("Verse 2 l6");
      press("Lyrics");
      expect(counter()).toBe("3 / 5");
      expect(slide()).toHaveTextContent("Verse 2 l6");
    });

    it("stays on the part showing, Both to Chords", () => {
      openSong();
      toSlide(6);
      press("Chords");
      expect(counter()).toBe("3 / 5");
      expect(slide()).toHaveTextContent("[Verse 2]");
      expect(slide()).toHaveTextContent(/Ec6$/);
    });

    it("stays on the part showing, Lyrics to Both", () => {
      openSong();
      press("Lyrics");
      toSlide(3);
      expect(slide()).toHaveTextContent("Verse 2 l1");
      press("Both");
      expect(counter()).toBe("5 / 10");
      expect(slide()).toHaveTextContent("Verse 2 l1");
    });
  });

  describe("Stage tools", () => {
    const button = (name: string) => screen.queryByRole("button", { name });
    const lyricsColours = () => screen.queryByRole("group", { name: "Lyrics colour" });

    it("on a phone the bar has the counter, Notes, Stage tools and Exit, and Stage tools opens the rest", () => {
      renderStage();
      const names = () => screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);
      expect(names()).toEqual(["Notes", "Stage tools", "Exit stage"]);
      expect(screen.getByText("1 / 2")).toBeInTheDocument();
      expect(button("Stage tools")).toHaveAttribute("aria-expanded", "false");
      press("Stage tools");
      expect(button("Stage tools")).toHaveAttribute("aria-expanded", "true");
      expect(names()).toEqual([
        "Notes", "Stage tools", "Exit stage",
        "Lyrics", "Both", "Chords", "1 column", "2 columns", "Smaller text", "Fit text to the screen", "Bigger text", "Colours", "Save",
      ]);
      press("Stage tools");
      expect(names()).toEqual(["Notes", "Stage tools", "Exit stage"]);
    });

    it("stay open while they change the slide, and while the slide turns", () => {
      renderStage();
      press("Chords");
      press("Bigger text");
      key("ArrowRight");
      expect(button("Chords")).toBeInTheDocument();
    });

    it("make way for Colours or Save, and their button then has that name and closes it", () => {
      renderStage();
      press("Colours");
      expect(lyricsColours()).toBeInTheDocument();
      expect(button("Lyrics")).not.toBeInTheDocument();
      expect(button("Stage tools")).not.toBeInTheDocument();
      expect(button("Colours")).toHaveAttribute("aria-expanded", "true");
      // The button pressed is gone, so the keyboard goes on from the one that took its name.
      expect(button("Colours")).toHaveFocus();
      press("Colours");
      expect(lyricsColours()).not.toBeInTheDocument();
      expect(button("Lyrics")).not.toBeInTheDocument();
      expect(button("Stage tools")).toHaveFocus();
    });

    it("are open one at a time with Notes", () => {
      renderStage();
      press("Stage tools");
      press("Notes");
      expect(button("Lyrics")).not.toBeInTheDocument();
      expect(pressed("Notes")).toBe("true");
      press("Stage tools");
      expect(pressed("Notes")).toBe("false");
      expect(button("Lyrics")).toBeInTheDocument();
    });

    it("stay open into the next song, but a panel doesn't", () => {
      let toolsStartOpen = false;
      const song = (songId: string) => {
        cleanup();
        renderStage({ songId, toolsStartOpen, onToolsOpen: (open) => (toolsStartOpen = open) });
      };
      song("s1");
      press("Stage tools");
      song("s2");
      expect(button("Lyrics")).toBeInTheDocument();
      press("Colours");
      song("s3");
      expect(lyricsColours()).not.toBeInTheDocument();
      expect(button("Lyrics")).not.toBeInTheDocument();
    });

    it("on a wide screen are all in the bar, with no button to open them", () => {
      screenIs(1280);
      renderStage();
      expect(button("Stage tools")).not.toBeInTheDocument();
      expect(button("Bigger text")).toBeInTheDocument();
      fireEvent.click(button("Colours")!);
      expect(lyricsColours()).toBeInTheDocument();
      expect(button("Lyrics")).toBeInTheDocument();
      expect(button("Colours")).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(button("Save")!);
      expect(lyricsColours()).not.toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Save" })).toBeVisible();
    });
  });

  describe("hiding the controls", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
    const tapMiddle = () => fireEvent.click(stage(), { clientX: window.innerWidth / 2 });
    /** A pointer moving over the stage: a mouse, or the move a touch screen reports with a tap. */
    const pointerMove = (pointerType: "mouse" | "touch") => {
      const ev = new MouseEvent("pointermove", { bubbles: true });
      Object.defineProperty(ev, "pointerType", { value: pointerType });
      fireEvent(stage(), ev);
    };

    const exit = () => screen.getByRole("button", { name: "Exit stage" });
    const tabToExit = () => {
      act(() => exit().blur());
      fireEvent.keyDown(document.body, { key: "Tab" });
      act(() => exit().focus());
      expect(stage()).not.toHaveClass("stage-idle");
    };

    it("hides the controls after 3 seconds still, and shows them on a mouse move or a tap in the middle", () => {
      renderStage();
      pointerMove("mouse");
      expect(stage()).not.toHaveClass("stage-idle");
      wait(3000);
      expect(stage()).toHaveClass("stage-idle");
      pointerMove("mouse");
      expect(stage()).not.toHaveClass("stage-idle");
      wait(3000);
      tapMiddle();
      expect(stage()).not.toHaveClass("stage-idle");
      expect(slide()).toHaveTextContent("[Verse 1]");
    });

    it("gives the controls their 3 seconds again after each tap on them, so the next tap isn't taken for a slide turn", () => {
      renderStage();
      tapMiddle();
      for (let i = 0; i < 3; i++) {
        wait(2000);
        fireEvent.click(screen.getByText("1 / 2"));
        expect(stage()).not.toHaveClass("stage-idle");
      }
      wait(3000);
      expect(stage()).toHaveClass("stage-idle");
    });

    it("gives the controls their 3 seconds again after a panel closes", () => {
      renderStage();
      press("Colours");
      wait(10_000);
      expect(stage()).not.toHaveClass("stage-idle");
      // Closed by a press on the slide, which is no tap on the controls.
      fireEvent(stage(), new MouseEvent("pointerdown", { bubbles: true }));
      expect(stage()).not.toHaveClass("stage-idle");
      wait(3000);
      expect(stage()).toHaveClass("stage-idle");
    });

    it("shows the controls when the keyboard reaches one, so focus is never on something invisible", () => {
      renderStage();
      pointerMove("mouse");
      wait(3000);
      expect(stage()).toHaveClass("stage-idle");
      act(() => screen.getByRole("button", { name: "Notes" }).focus());
      expect(stage()).not.toHaveClass("stage-idle");
    });

    // A mouse on a button keeps them up as well: tests/browser/stage.test.ts, as jsdom knows no mouse.
    it.each<[string, () => void]>([
      ["Stage tools", () => press("Stage tools")],
      ["Colours", () => press("Colours")],
      ["Save", () => press("Save")],
      ["Notes", () => press("Notes")],
      ["a note", () => {
        press("Notes");
        fireEvent.click(screen.getByText("Hello"));
        expect(screen.getByRole("textbox", { name: "Note" })).toBeInTheDocument();
      }],
    ])("keeps the controls up while %s is open", (_what, open) => {
      renderStage();
      open();
      wait(10_000);
      expect(stage()).not.toHaveClass("stage-idle");
    });

    it("hides them on a wide screen too, when Stage tools were left open on a narrow one", () => {
      screenIs(1280);
      renderStage({ toolsStartOpen: true });
      wait(3000);
      expect(stage()).toHaveClass("stage-idle");
    });

    it("hides them after 3 seconds again once Stage tools are closed", () => {
      renderStage();
      press("Stage tools");
      wait(10_000);
      press("Stage tools");
      wait(2999);
      expect(stage()).not.toHaveClass("stage-idle");
      wait(1);
      expect(stage()).toHaveClass("stage-idle");
    });

    it("keeps the controls up while the Tab key has reached one, until the slide is turned or something is tapped", () => {
      renderStage();
      tabToExit();
      wait(10_000);
      expect(stage()).not.toHaveClass("stage-idle");
      key("ArrowRight");
      wait(3000);
      expect(stage()).toHaveClass("stage-idle");
      tabToExit();
      // The Tab key goes on past the last control.
      act(() => exit().blur());
      wait(3000);
      expect(stage()).toHaveClass("stage-idle");
      tabToExit();
      fireEvent.pointerDown(stage());
      wait(3000);
      expect(stage()).toHaveClass("stage-idle");
    });

    it("gives the controls 3 seconds from the moment the Tab key's button is let go of", () => {
      const letGo: [string, () => void][] = [
        ["Tab goes on", () => act(() => exit().blur())],
        ["the slide turns", () => key("ArrowRight")],
      ];
      renderStage();
      for (const [how, go] of letGo) {
        tabToExit();
        wait(5900);
        go();
        wait(2999);
        expect(stage(), how).not.toHaveClass("stage-idle");
        wait(1);
        expect(stage(), how).toHaveClass("stage-idle");
      }
    });

    it("a clicker turning slides doesn't keep the controls up", () => {
      renderStage();
      pointerMove("mouse");
      wait(2000);
      key("ArrowRight");
      wait(1000);
      expect(stage()).toHaveClass("stage-idle");
    });

    it("hides them with a button in focus that was pressed, not reached with Tab", () => {
      renderStage();
      act(() => screen.getByRole("button", { name: "Notes" }).focus());
      wait(3000);
      expect(stage()).toHaveClass("stage-idle");
    });

    it("keeps the controls hidden when a tap on a side changes the slide", () => {
      renderStage();
      pointerMove("mouse");
      wait(3000);
      pointerMove("touch");
      tapRight();
      expect(slide()).toHaveTextContent("[Chorus]");
      expect(stage()).toHaveClass("stage-idle");
    });
  });
});
