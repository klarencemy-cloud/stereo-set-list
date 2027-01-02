import { beforeEach, describe, expect, it } from "vitest";
import type { HqDetails, HqSummary, Me } from "../../src/shared/hq";
import { answers, button, pressSongTool, openRehearsal, openStageTools, openToday, pickRecording, row, settled } from "./chrome";
import { answerSong, app, badButtons, bandmateSaved, barStays, changeFloorSheet, editSetlist, editWhilePlaying, hiddenFromKeyboard, importPage, leaveSongForm, loadPlaylist, LONG_NAME, look, open, openGigSong, page, pasteSongs, type Path, placeOf, playRecording, press, sayOnCalendar, sideways, smallestGap, STATUS, SWITCHER } from "./coveredPhone";
import { HQ_ID, INVITE_CODE, PERSON, UNBROKEN_NAME, personWithHq } from "./server";

/** Every page and sheet on one screen size. Each size has a file of its own (nothingCovered.*.test.ts), so they run at the same time. */
export const nothingLiesOver = ({ screen, width, height }: { screen: string; width: number; height: number }) =>
  describe(`on a ${screen} (${width} x ${height}), nothing lies over`, () => {
    const phone = width < 900;
    const SHEET_PLACE = phone ? "from the bottom" : "in the middle, 460 px wide";
    const PADS = ["Transpose up", "Changes the key for the whole band.", "Bigger text", "Speed 1", "Spelling: sharps", "Chords", "Stage", "Print lyrics"];
    /** A song's tools that are in sight without opening anything. */
    const SONG_TOOLS = ["Autoscroll", ...(phone ? ["Song tools"] : PADS)];
    beforeEach(() => page.setViewport({ width, height, isMobile: true, hasTouch: true }));
    /** Rename or Delete of a recording: on a phone in the sheet its More opens, else in its row. */
    const pressInRecording = async (inSheet: string, inRow: string) => {
      if (phone) await press("[aria-label^='More for']");
      await press(phone ? `.track-more ${inSheet}` : `.track-changes ${inRow}`);
    };

    it("a song", async () => {
      await open(`/songs/${app.songIds[0]}`);
      await page.waitForSelector(".sheet-line");
      const { checked, problems } = await look();
      expect(problems).toEqual([]);
      expect(checked).toEqual(expect.arrayContaining([...SONG_TOOLS, "Made up words for line number 24"]));
    });

    it("a gig's song, with the songs around it among its tools", async () => {
      await open("/");
      await openGigSong();
      const { checked, problems } = await look();
      expect(problems).toEqual([]);
      expect(checked).toEqual(expect.arrayContaining([...SONG_TOOLS, "Next song: Made Up Song With A Long Title 2, in F#m", "Made up words for line number 24"]));
    });

    it("Original Songs, while a recording plays", async () => {
      await playRecording();
      const { checked, problems } = await look();
      expect(problems).toEqual([]);
      expect(checked).toEqual(expect.arrayContaining(["Play Made Up Recording 8", "Mute"]));
    });

    it("a gig's song, while a recording plays", async () => {
      await playRecording();
      await press('nav a[href="/"]');
      await openGigSong();
      const { checked, problems } = await look();
      expect(problems).toEqual([]);
      expect(checked).toEqual(expect.arrayContaining(["Mute", ...SONG_TOOLS, "Made up words for line number 24"]));
    });

    if (phone) {
      // They lie over the song on purpose, so only the tools themselves are looked at, and the player that moves up for them.
      it.each([false, true])("a song's tools, open (while a recording plays: %s)", async (playing) => {
        await (playing ? playRecording() : open("/"));
        if (playing) await press('nav a[href="/"]');
        await openGigSong();
        /** Looking at a part scrolls the page, which folds them. */
        const openTools = async () => {
          await page.waitForSelector(`${button("Song tools")}[aria-expanded="false"]`);
          await press(button("Song tools"));
          await settled(page);
        };
        await openTools();
        const { checked, problems } = await look(".song-tools");
        expect(problems).toEqual([]);
        expect(checked).toEqual(expect.arrayContaining(["Autoscroll", "Song tools", ...PADS]));
        expect(await badButtons(".song-tools")).toEqual([]);
        expect(await sideways()).toBe(0);
        if (!playing) return;

        await openTools();
        // On a phone on its side there is no room for both.
        if (height <= 560) return expect(await page.$eval(".now-playing", (player) => getComputedStyle(player).visibility)).toBe("hidden");
        const player = await look(".now-playing");
        expect(player.problems).toEqual([]);
        expect(player.checked).toContain("Mute");
      });
    } else {
      it.each([false, true])("a song's tools beside it, which stay in view (while a recording plays: %s)", async (playing) => {
        await (playing ? playRecording() : open("/"));
        if (playing) await press('nav a[href="/"]');
        await openGigSong();
        expect(await badButtons(".song-tools")).toEqual([]);
        expect(await sideways()).toBe(0);
        const panel = () => page.$eval(".song-tools", (tools) => ({ top: Math.round(tools.getBoundingClientRect().top), hidden: tools.scrollHeight - tools.clientHeight }));
        const before = await panel();
        expect(before.hidden).toBe(0);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
        expect(await panel()).toEqual(before);
      });
    }

    it("a song, with the bar that says access was lost, which stays in sight", async () => {
      app.answerMe({ ...PERSON, hqs: [] });
      await open(`/songs/${app.songIds[0]}`);
      await page.waitForSelector(".sheet-line");
      await page.waitForSelector(".access-bar");
      const { checked, problems } = await look();
      expect(problems).toEqual([]);
      // What was looked at is named by its first 60 letters.
      expect(checked).toEqual(expect.arrayContaining(["Continue", `You're no longer in ${PERSON.hqs[0].name}.`.slice(0, 60), ...SONG_TOOLS, "Made up words for line number 24"]));

      const top = await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        return document.querySelector(".access-bar")!.getBoundingClientRect().top;
      });
      expect(top).toBe(await barStays());
      // What the keyboard moves to keeps clear of the whole bar.
      const [height, room] = await page.$eval(".access-bar", (bar) => [bar.getBoundingClientRect().height, parseFloat(getComputedStyle(bar).getPropertyValue("--under-topbar-h"))]);
      expect(room).toBeGreaterThanOrEqual(height);

      // Not on stage: there it waits until stage closes.
      const shown = () => page.$eval(".access-bar", (bar) => getComputedStyle(bar).display !== "none");
      await pressSongTool(page, "Stage");
      await page.waitForSelector("body.stage");
      expect(await shown()).toBe(false);
      await page.keyboard.press("Escape");
      await page.waitForSelector("body:not(.stage)");
      expect(await shown()).toBe(true);
    });

    it("Gigs, with the welcome after joining", async () => {
      await page.evaluateOnNewDocument((id) => sessionStorage.setItem("stereo-set:welcome", id), HQ_ID);
      await open("/");
      await page.waitForSelector(".next-gig");
      const { checked, problems } = await look();
      expect(problems).toEqual([]);
      expect(checked).toContain(`You're in. Welcome to ${PERSON.hqs[0].name}.`.slice(0, 60));
      expect(await sideways()).toBe(0);
    });

    it("stage's lines, with Notes on", async () => {
      await open(`/songs/${app.songIds[0]}`);
      await pressSongTool(page, "Stage");
      await press(button("Notes"));
      await page.waitForSelector(".stage-note-panel");
      const { checked, problems } = await look();
      expect(problems).toEqual([]);
      expect(checked).toEqual(expect.arrayContaining(["Notes", "Made up words for line number 1"]));
    });

    // They lie over the slide's lines on purpose, so only the controls themselves are looked at.
    it("stage's tools and panels", async () => {
      await open(`/songs/${app.songIds[0]}?gig=${app.gigId}`);
      await pressSongTool(page, "Stage");
      const shown = async (...names: string[]) => {
        const { checked, problems } = await look(".stage-controls");
        expect(problems).toEqual([]);
        expect(checked).toEqual(expect.arrayContaining(names));
        expect(await badButtons(".stage-controls")).toEqual([]);
      };
      await openStageTools(page);
      await shown("2 columns", "Bigger text", "Colours", "Save", "Notes", "Exit stage");
      await press(button("Colours"));
      await page.waitForSelector(".stage-colours");
      await shown("Automatic", "Yellow");
      await press(button("Colours"));
      await openStageTools(page);
      await press(button("Save"));
      await page.waitForSelector(".stage-save");
      await shown("Save stage PDF");
    });

    it("the top bar, with an HQ name too long for it", async () => {
      await open("/");
      await page.waitForSelector(".next-gig");
      const { checked, problems } = await look();
      expect(problems).toEqual([]);
      expect(checked).toEqual(expect.arrayContaining([`${LONG_NAME}. Switch HQ`, "Account", "Gigs", "Tools"]));
      expect(await sideways()).toBe(0);
    });

    it("the open switcher", async () => {
      const me: Me = {
        ...PERSON,
        hqs: [
          ...PERSON.hqs,
          { id: "h2", name: "Night Shift", cover: "square", role: "owner" },
          { id: "h3", name: "Another Made Up Band With A Very Long Name", cover: "wide", role: "admin" },
          { id: "h4", name: "Old Band", cover: "", role: "owner", deleted: { until: "2099-01-01T00:00:00.000Z", canRestore: true } },
        ],
      };
      app.answerMe(me);
      await page.evaluateOnNewDocument((kept) => localStorage.setItem("stereo-set:me", kept), JSON.stringify(me));
      await open("/");
      await press(SWITCHER);
      await page.waitForSelector(".hq-list");
      const { checked, problems } = await look(".hq-list");
      expect(problems).toEqual([]);
      expect(checked).toEqual(expect.arrayContaining(["Close", "Night Shift Owner", "O Old Band Deleted", "Create an HQ", "Join with a code"]));
      // On a computer it opens under the button it belongs to.
      expect(await placeOf(".hq-list")).toBe(phone ? SHEET_PLACE : "at 28, 68");
      expect(checked.some((name) => name.startsWith("Members and invite"))).toBe(true);
      expect(await sideways()).toBe(0);
    });

    const TYPED = "somebody.with.a.very.long.address@a-made-up-place.example.com";
    it.each<{ what: string; path: string; me?: Me; ready?: () => Promise<void>; shows: string[] }>([
      { what: "Log in", path: "/", shows: ["Tools", "Continue with Google", "Email", "Password", "Forgot password?"] },
      { what: "Sign up", path: "/?login=signup", shows: ["Your bandmates see this name, never your email.", "Email", "At least 8 characters."] },
      {
        what: "Check your email",
        path: "/?login=signup",
        ready: async () => {
          await page.locator('input[autocomplete="nickname"]').fill("Somebody");
          await page.locator('input[type="email"]').fill(TYPED);
          await page.locator('input[type="password"]').fill("made up password");
          await press('button[type="submit"]');
          await page.waitForSelector("::-p-text(Check your email)");
        },
        shows: ["Send it again", "Use a different email", "Log in"],
      },
      { what: "Forgot your password?", path: "/forgot", shows: ["Email", "Send the link", "Back to log in"] },
      { what: "an email link's page to finish signing up", path: "/confirm?token_hash=x", shows: ["Type the password you want to use.", "Finish signing up"] },
      { what: "an email link's page for a new password", path: "/new-password?token_hash=x", shows: ["At least 8 characters.", "Save and log in"] },
      { what: "an email link that has ended", path: "/confirm", shows: ["This link has ended", "Send the link", "Log in"] },
      { what: "that link for someone logged in", path: "/confirm", me: PERSON, shows: ["You're already logged in.", "Open the site"] },
      { what: "the page that asks for a name", path: "/", me: { ...PERSON, displayName: "", suggestedName: "Nobody" }, shows: ["What should your band call you?", "Continue", "Log out"] },
      { what: "a person in no HQ", path: "/", me: { ...PERSON, hqs: [] }, shows: ["Hi Nobody. Where's your band?", "Just use the tuner and metronome", "Account"] },
      { what: "creating an HQ", path: "/hq/new", me: PERSON, shows: ["Name your HQ", "HQ name", "Create HQ", "Cancel"] },
      { what: "typing an invite code", path: "/join", me: PERSON, shows: ["Enter your invite code", "Invite code", "Continue"] },
      { what: "an invite, logged in", path: `/join/${INVITE_CODE}`, me: PERSON, shows: ["Somebody invited you", "4 members", "Not now"] },
      { what: "an invite, logged out", path: `/join/${INVITE_CODE}`, shows: ["Somebody invited you", "Sign up to join", "Log in to join"] },
      {
        what: "logging in from an invite",
        path: `/join/${INVITE_CODE}`,
        ready: () => press(button("Log in to join")),
        shows: ["You're joining Another Made Up Band With A Very Long Name HQ", "Email", "Password"],
      },
      { what: "Tools, logged out", path: "/tools", shows: ["Log in", "Sign up"] },
      { what: "Privacy, logged out", path: "/privacy", shows: ["Log in", "stereobloc05@gmail.com"] },
    ])("$what", async ({ path, me = null, ready, shows }) => {
      app.answerMe(me);
      // Nothing kept on this phone about who was logged in.
      await page.evaluateOnNewDocument(() => localStorage.clear());
      await open(path);
      await ready?.();
      await page.waitForSelector(`::-p-text(${shows[0]})`);
      const { checked, problems } = await look();
      expect(problems).toEqual([]);
      expect(checked).toEqual(expect.arrayContaining(shows));
      expect(await sideways()).toBe(0);
      expect(await badButtons("main")).toEqual([]);
      const small = await page.evaluate(
        () => [...document.querySelectorAll('main form input:not([type="file"])')].filter((input) => parseFloat(getComputedStyle(input).fontSize) < 16).length,
      );
      // iPhones zoom in on a box with smaller letters.
      expect(small).toBe(0);
    });

    const deleteCategory = async (row: string) => {
      await press(row);
      await page.waitForSelector(".action-sheet");
      await press(button("Delete category"));
    };
    /** On a phone, what a gig can do is in its More menu. */
    const pressInMore = async (what: string) => {
      if (phone) await press(button("More actions"));
      await press(button(what));
    };
    it.each(["Print setlist", "Print lyrics"])("the print editor and its tools for %s", async (action) => {
      await open(`/gigs/${app.gigId}`);
      await pressInMore(action);
      const floor = action === "Print setlist";
      if (!floor) await press(button("Lyrics + chords"));
      await page.waitForSelector(".pe-page");
      if (floor && phone) {
        const folded = await look(".print-editor");
        expect(folded.problems).toEqual([]);
        expect(folded.checked).toContain("More");
        expect(folded.checked).not.toContain("Bold");
        await press(button("Select all"));
        await press(button("More"));
        await press(button("Bigger text"));
        await expect.poll(() => page.$eval('select[aria-label="Size"]', (el) => (el as HTMLSelectElement).value)).toBe("40");
      }
      const { checked, problems } = await look(".print-editor");
      expect(problems).toEqual([]);
      expect(checked).toEqual(expect.arrayContaining(["Close", "Print", "Download PDF", "Reset", ...(floor ? ["Bold", "Font"] : ["Lyrics font", "Lyrics size"])]));
      const { below, beside } = await page.evaluate(() => {
        const desk = document.querySelector(".pe-desk")!.getBoundingClientRect();
        const tools = document.querySelector(".pe-tools")!.getBoundingClientRect();
        return { below: desk.bottom <= tools.top, beside: desk.right <= tools.left };
      });
      expect(phone ? below : beside).toBe(true);
    });

    const changeGigName = async () => {
      await pressInMore("Edit details");
      await page.locator("main .field input").fill("Another Made Up Show");
    };
    // `inside`: only that part is looked at.
    it.each<{ what: string; path?: Path; ready: string; opens?: () => Promise<void>; inside?: string; sheet?: string; shows: string[] }>([
      { what: "the calendar's month", ready: ".cal-month", shows: ["Calendar", "New event", "Month", "List", "Today", "Next month", "Edit categories"] },
      { what: "the calendar's list", ready: ".cal-month", opens: () => press(button("List")), shows: ["New event", "Month", "Show past", "Made Up Photos", "Edit categories"] },
      { what: "a full day of the calendar", ready: ".cal-month", opens: () => openToday(page), sheet: ".calendar-sheet", shows: ["Made Up Photos", "New event on this day", "Close"] },
      {
        what: "an event's details",
        ready: ".cal-month",
        opens: () => openRehearsal(page),
        sheet: ".calendar-sheet",
        shows: ["Rehearsal", "A Made Up Studio In A Very Long Street 123", "Edit", "Delete", "Close"],
      },
      {
        what: "deleting an event",
        ready: ".cal-month",
        opens: async () => {
          await openRehearsal(page);
          await press(button("Delete"));
          await page.waitForSelector("::-p-text(This cannot be undone)");
        },
        sheet: ".action-sheet",
        shows: ["Delete", "Cancel"],
      },
      { what: "an event with its time wheel open", path: "/calendar/new", ready: ".event-main", opens: () => press('[aria-label^="Ends: "]'), sheet: ".time-sheet", shows: ["Ends", "No end", "Close"] },
      { what: "an event's open category menu", path: "/calendar/new", ready: ".event-main", opens: () => press(".event-category"), sheet: ".event-menu", shows: ["Rehearsal", "Recording", "Add a category"] },
      {
        what: "an event with a category being added",
        path: "/calendar/new",
        ready: ".event-main",
        opens: async () => {
          await press(".event-category");
          await press(button("Add a category"));
        },
        shows: ["Name of the new category", "Cancel", "Save event"],
      },
      { what: "Categories", path: "/calendar/categories", ready: ".category-row", shows: ["Calendar", "Add a category"] },
      { what: "changing a category", path: "/calendar/categories", ready: ".category-row", opens: () => press(".category-row"), sheet: ".action-sheet", shows: ["Name", "Save", "Delete category", "Cancel"] },
      { what: "adding a category", path: "/calendar/categories", ready: ".category-row", opens: () => press(button("Add a category")), sheet: ".action-sheet", shows: ["Name", "Add category", "Cancel"] },
      {
        what: "deleting a category in use",
        path: "/calendar/categories",
        ready: ".category-row",
        opens: () => deleteCategory(".category-row"),
        sheet: ".action-sheet",
        shows: ["Move events and delete", "Cancel"],
      },
      {
        what: "deleting a category no event uses",
        path: "/calendar/categories",
        ready: ".category-row",
        opens: () => deleteCategory(row(UNBROKEN_NAME.slice(0, 30))),
        sheet: ".action-sheet",
        shows: ["Delete category", "Cancel"],
      },
      {
        what: "a gig's Stage PDF sheet",
        path: () => `/gigs/${app.gigId}`,
        ready: ".gig-primary",
        opens: () => pressInMore("Save stage PDF"),
        sheet: ".stage-pdf-sheet",
        shows: ["Close", "Every song in the setlist", "Save stage PDF"],
      },
      {
        what: "a gig's lyrics to print",
        path: () => `/gigs/${app.gigId}`,
        ready: ".gig-primary",
        opens: () => pressInMore("Print lyrics"),
        sheet: ".print-lyrics-sheet",
        shows: ["Close", "Lyrics + chords", "Lyrics only"],
      },
      { what: "leaving with unsaved changes", path: () => `/songs/${app.songIds[0]}/edit`, ready: ".form-tabs", opens: leaveSongForm, sheet: ".question-sheet", shows: ["You have unsaved changes.", "Keep editing", "Leave without saving"] },
      { what: "deleting a gig", path: () => `/gigs/${app.gigId}`, ready: ".gig-primary", opens: () => pressInMore("Delete gig"), sheet: ".question-sheet", shows: ["This cannot be undone.", "Delete gig", "Cancel"] },
      {
        what: "throwing away changes to a print",
        path: () => `/gigs/${app.gigId}`,
        ready: ".gig-primary",
        opens: async () => {
          await pressInMore("Print setlist");
          await changeFloorSheet();
        },
        sheet: ".question-sheet",
        shows: ["Nothing here is saved.", "Keep editing", "Throw away"],
      },
      ...[
        { over: "the print editor", opener: "Print setlist", panel: ".pe-page" },
        { over: "its Stage PDF sheet", opener: "Save stage PDF", panel: ".stage-pdf-sheet" },
      ].map(({ over, opener, panel }) => ({
        what: `leaving a gig, over ${over}`,
        path: "/",
        ready: ".next-gig",
        opens: async () => {
          await press(".next-gig-actions .btn");
          await page.waitForSelector(".gig-primary");
          await changeGigName();
          await pressInMore(opener);
          await page.waitForSelector(panel);
          await page.evaluate(() => history.back());
        },
        sheet: ".question-sheet",
        shows: ["You have unsaved changes.", "Keep editing", "Leave without saving"],
      })),
      { what: "deleting a song", path: () => `/songs/${app.songIds[0]}/edit`, ready: ".form-tabs", opens: () => press(button("Delete song")), sheet: ".question-sheet", shows: ["This cannot be undone.", "Delete song", "Cancel"] },
      {
        what: "deleting an original song",
        path: "/tracks",
        ready: ".track-card",
        opens: async () => {
          await pressInRecording(".danger", ".danger");
        },
        sheet: ".question-sheet",
        shows: ["This also deletes its song page, lyrics and chords.", "Delete", "Cancel"],
      },
      {
        what: "the song's metronome",
        path: () => `/songs/${app.songIds[0]}`,
        ready: ".song-tools",
        opens: async () => {
          await pressSongTool(page, "Metronome, 120 BPM");
          await press(button("Faster"));
        },
        sheet: ".song-metronome",
        shows: ["Close", "Slower", "Faster", "Tap tempo", "Start", "Save as song tempo"],
      },
      {
        what: "replacing a bandmate's tempo",
        path: () => `/songs/${app.songIds[0]}`,
        ready: ".song-tools",
        opens: async () => {
          await bandmateSaved("/songs/", { bpm: 88 });
          await pressSongTool(page, "Metronome, 120 BPM");
          await press(button("Faster"));
          await press(button("Save as song tempo"));
          await press(button("Reload"));
          await press(button("Save as song tempo"));
        },
        sheet: ".question-sheet",
        shows: ["The song's tempo has changed since you chose yours.", "Replace tempo", "Cancel"],
      },
      // On a computer More isn't a sheet: its buttons are beside the setlist.
      ...(phone
        ? [{ what: "a gig's More sheet", path: () => `/gigs/${app.gigId}`, ready: ".gig-primary", opens: () => press(button("More actions")), sheet: ".gig-actions", shows: ["Edit details", "Save stage PDF", "Delete gig", "Cancel"] }]
        : []),
      ...(phone
        ? [{ what: "a recording's More", path: "/tracks", ready: ".track-card", opens: () => press("[aria-label^='More for']"), sheet: ".track-more", shows: ["Close", "Rename", "Delete"] }]
        : []),
      {
        what: "renaming a recording",
        path: "/tracks",
        ready: ".track-card",
        opens: async () => {
          await pressInRecording(".choice", "button");
        },
        sheet: ".action-sheet",
        shows: ["Rename", "Save", "Cancel"],
      },
      {
        what: "a recording that couldn't be uploaded",
        path: "/tracks",
        ready: ".track-card",
        opens: async () => {
          await pickRecording(page);
          await press(button("Upload"));
          await page.waitForSelector(button("Retry upload"));
        },
        shows: ["Made Up Recording.mp3", "Title", "Retry upload", "Play Made Up Recording 1"],
      },
      { what: "a song's lyrics to print", path: () => `/songs/${app.songIds[1]}`, ready: ".song-tools", opens: () => pressSongTool(page, "Print lyrics"), sheet: ".print-lyrics-sheet", shows: ["Close", "Lyrics + chords", "Lyrics only"] },
      {
        what: "a song's Listen sheet with a video open",
        path: () => `/songs/${app.songIds[1]}`,
        ready: ".song-tools",
        opens: async () => {
          await pressSongTool(page, "Listen");
          await press(button("Reference video"));
        },
        sheet: ".listen-sheet",
        shows: ["Close", "Original recording", "Reference video", "Watch on YouTube"],
      },
      { what: "a new gig with its time wheel open", path: "/", ready: ".next-gig", opens: () => press(button("New gig")).then(() => press(".time-field")), shows: ["Start time: 19:00", "Remove time"] },
    ])("$what", async ({ path = "/calendar", ready, opens, sheet, inside = sheet ?? "main", shows }) => {
      await open(path);
      await page.waitForSelector(ready);
      await opens?.();
      await page.waitForSelector(inside);
      const { checked, problems } = await look(inside === "main" ? undefined : inside);
      expect(problems).toEqual([]);
      for (const name of shows) expect(checked.join("\n")).toContain(name);
      expect(await sideways()).toBe(0);
      expect(await badButtons(inside)).toEqual([]);
      expect(await page.$eval(inside, (part) => part.scrollWidth - part.clientWidth)).toBe(0);
      if (sheet) {
        expect(await placeOf(sheet)).toBe(SHEET_PLACE);
        expect(await smallestGap(sheet)).toBeGreaterThan(0);
      }
    });

    const editGig = () => open(`/gigs/${app.gigId}`).then(editSetlist);
    /** On a phone the song form shows one tab at a time. */
    const pressTab = async (tab: string) => {
      if (phone) await press(`#song-tab-${tab}`);
    };
    const typeInLinks = async () => {
      await pressTab("links");
      await page.locator('::-p-aria([name="YouTube link"])').fill("made up words");
    };
    /** As many as a song can have, with the longest titles there are, and what YouTube says of the two just added. */
    const fiveVideos = async () => {
      const video = (n: number, title: string) => ({ videoId: `madeupvid0${n}`, start: 0, title });
      await answerSong({ title: UNBROKEN_NAME, referenceVideos: [video(1, UNBROKEN_NAME), video(2, "Made up words ".repeat(12).trim()), video(3, "")] });
      await answers(page, "/video/madeupvid04", JSON.stringify({ status: "blocked" }));
      await answers(page, "/video/madeupvid05", JSON.stringify({ status: "missing" }));
      await open("/songs/s1/edit");
      await pressTab("links");
      for (const n of [4, 5]) {
        await page.locator('::-p-aria([name="YouTube link"])').fill(`https://youtu.be/madeupvid0${n}`);
        await page.waitForSelector(`::-p-aria([name="Video title ${n}"])`);
      }
      await page.waitForFunction(() => document.querySelectorAll(".reference-video-warning").length === 2);
    };
    const lookAtChords = async () => {
      await open(`/songs/${app.songIds[0]}/edit`);
      await pressTab("chords");
      if (phone) await press(button("Preview"));
    };
    const playlistLoaded = () => loadPlaylist(12);
    /** What Now playing shows with a Save bar: one line on a phone. */
    const PLAYER = ["Pause", "Made Up Recording 1", "Stop and close player", ...(phone ? [] : ["Mute"])];
    it.each<{ what: string; opens: () => Promise<unknown>; lost?: true; shows: string[]; least?: number }>([
      { what: "a new song", opens: () => open("/songs/new"), shows: ["Add song", "To save, give the song a title.", "Cancel", "Save"] },
      { what: "a new song, with all that stops its saving", opens: () => open("/songs/new").then(typeInLinks), shows: ["Not saved yet", "YouTube link", "Save"], least: phone ? 4 : 6 },
      { what: "a song being edited, at its chords", opens: () => open(`/songs/${app.songIds[0]}/edit`).then(() => pressTab("chords")), shows: ["Edit song", "Cancel", "Save", "Chords"] },
      { what: "a song's chords, as they will look", opens: lookAtChords, shows: ["Made up words for line number 24", "Import", "Save"] },
      { what: "a song's five videos", opens: fiveVideos, shows: ["Remove video 1", "Remove video 5", "Video title 5", "up to 5 videos", "Save"] },
      { what: "a song form, access lost", opens: () => open("/songs/new"), lost: true, shows: ["Continue", "To save, give the song a title.", "Save"] },
      { what: "a new event", opens: () => open("/calendar/new"), shows: ["New event", "Cancel without saving", "Save event", "Title", "Date", "Location", "Notes"] },
      { what: "a setlist being edited", opens: editGig, shows: ["Edit setlist", "Cancel setlist changes", "Save setlist", "Add songs"] },
      { what: "a setlist being edited, while a recording plays", opens: () => editWhilePlaying(`/gigs/${app.gigId}`, editSetlist), shows: ["Save setlist", "Add songs", ...PLAYER] },
      { what: "a song being edited, while a recording plays", opens: () => editWhilePlaying(`/songs/${app.songIds[0]}/edit`), shows: ["Save", "Delete song", ...PLAYER] },
      { what: "an event being edited, while a recording plays", opens: () => editWhilePlaying(`/calendar/events/${app.eventId}`), shows: ["Save event", ...PLAYER] },
      {
        what: "a new event, while a recording can't be played",
        opens: async () => {
          await editWhilePlaying("/calendar/new");
          await page.$eval(".now-playing audio", (audio) => audio.dispatchEvent(new Event("error")));
        },
        shows: ["Save event", "Couldn't play the recording.", ...PLAYER],
      },
      { what: "songs from a playlist", opens: playlistLoaded, shows: ["Import Playlist", "Cancel", "Add 12 songs", "Made Up Song 12", "Paste track list"], least: 12 },
      { what: "pasted songs", opens: () => open(importPage).then(() => pasteSongs(UNBROKEN_NAME)), shows: ["Cancel", "Add 1 song", "Load"], least: 5 },
      { what: "songs from a playlist, while a recording plays", opens: () => loadPlaylist(12, { goes: () => editWhilePlaying(importPage()) }), shows: ["Add 12 songs", "Paste track list", ...PLAYER] },
      {
        what: "songs from a playlist that couldn't be added",
        opens: async () => {
          await answers(page, "/songs/batch");
          await playlistLoaded();
          await press(button("Add 12 songs"));
          await page.waitForSelector(".save-bar .note");
        },
        shows: ["Can't reach the server", "Add 12 songs"],
      },
      // While the setlist is being changed, a computer has it in More too.
      { what: "a gig's details and setlist both being edited", opens: () => editGig().then(() => press(button("More actions"))).then(() => press(button("Edit details"))), shows: ["Save setlist", "Cancel setlist changes"] },
      {
        what: "a setlist that couldn't be saved",
        opens: async () => {
          await editGig();
          await bandmateSaved("/gigs/", { name: "Another Made Up Show" });
          await press('main [aria-label^="Remove "]');
          await press(button("Save setlist"));
          await page.waitForSelector(".save-bar .note");
        },
        shows: ["Someone else changed this.", "Reload", "Save setlist"],
      },
    ])("$what, with its Save bar in sight and over nothing the keyboard moves to", async ({ opens, lost, shows, least }) => {
      if (lost) app.answerMe({ ...PERSON, hqs: [] });
      await opens();
      await page.waitForSelector(lost ? ".access-bar" : ".save-bar");
      const { checked, problems } = await look();
      expect(problems).toEqual([]);
      for (const name of shows) expect(checked.join("\n")).toContain(name);
      expect(await sideways()).toBe(0);
      expect(await badButtons("main")).toEqual([]);
      expect(await hiddenFromKeyboard(least)).toEqual([]);

      const bars = await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().toJSON() as DOMRect | undefined;
        const menu = document.querySelector(".bottom-nav")?.checkVisibility() ? box(".bottom-nav") : undefined;
        return { buttons: box(".save-buttons")!, bar: box(".save-bar")!, menuTop: menu?.top, end: innerHeight };
      });
      expect(bars.buttons.top).toBeGreaterThanOrEqual(0);
      expect(bars.buttons.bottom).toBeLessThanOrEqual(bars.end);
      if (phone) {
        // Right over the menu, which a phone on its side has no room for.
        expect(bars.menuTop === undefined).toBe(height < 500);
        expect(Math.abs(bars.bar.bottom - (bars.menuTop ?? bars.end))).toBeLessThanOrEqual(1);
      }
    });

    it("the end of long chords being typed", async () => {
      await open(`/songs/${app.songIds[0]}/edit`);
      await pressTab("chords");
      await page.focus("textarea.sheet-input");
      await page.keyboard.down("Control");
      await page.keyboard.press("End");
      await page.keyboard.up("Control");
      // The first letter makes the bar taller: it then says that something isn't saved yet.
      for (const letter of "xy") {
        await page.keyboard.type(letter);
        await settled(page);
      }
      const { end, clearUpTo, scrolled } = await page.evaluate(() => {
        const box = document.querySelector("textarea.sheet-input")!;
        const bar = document.querySelector(".save-bar")!;
        return {
          end: box.getBoundingClientRect().bottom,
          clearUpTo: getComputedStyle(bar).position === "fixed" ? bar.getBoundingClientRect().top : innerHeight,
          scrolled: box.scrollTop,
        };
      });
      expect(scrolled).toBeGreaterThan(0);
      expect(end).toBeLessThanOrEqual(clearUpTo);
    });

    it("the calendar's month, with each bar and its time whole within its day", async () => {
      await open("/calendar");
      await page.waitForSelector(".cal-bar-time");
      const cut = await page.$$eval(".cal-bar, .cal-bar-time, .cal-more", (parts) =>
        parts
          .filter((part) => {
            const { width, right, bottom } = part.getBoundingClientRect();
            const day = part.closest(".cal-day")!.getBoundingClientRect();
            return !width || right > day.right + 1 || bottom > day.bottom + 1;
          })
          .map((part) => part.textContent),
      );
      expect(cut).toEqual([]);
    });

    // A phone on its side has no room for the days, those words and Now playing.
    const saysOver = [{ over: "the calendar", plays: false }, ...(height > 500 ? [{ over: "the calendar and Now playing", plays: true }] : [])];
    it.each(saysOver)("$over, while it says what was just done", async ({ plays }) => {
      if (plays) await playRecording();
      else await open("/tracks");
      await sayOnCalendar();
      const { checked, problems } = await look();
      expect(problems).toEqual([]);
      expect(checked).toEqual(expect.arrayContaining([STATUS, "New event", ...(plays ? ["Mute"] : [])]));
    });

    const OWNER = { name: UNBROKEN_NAME, role: "owner" } as const;
    const ADMIN = { role: "admin", cover: "square" } as const;
    const pressRow = (title: string) => press(row(title));
    const JO = "Manage Jo";
    it.each<{ what: string; path?: string; hq?: Partial<HqSummary>; now?: Partial<HqDetails>; opens?: () => Promise<void>; shows: string[] }>([
      { what: "the HQ page, for its owner", hq: OWNER, shows: [JO, "Copy link", "Copy code", "New invite", "Cancel invite", "Add photo", INVITE_CODE] },
      { what: "the HQ page, for an admin, with a photo", hq: ADMIN, shows: [JO, "Change photo", "Remove photo", LONG_NAME] },
      { what: "the HQ page, for a member, without an invite", now: { invite: null }, shows: ["Create an invite", LONG_NAME] },
      { what: "making a new invite", hq: OWNER, opens: () => press(button("New invite")), shows: ["Make a new invite", "Cancel"] },
      { what: "managing a member", hq: OWNER, opens: () => press(button(JO)), shows: ["Make admin", "Remove from HQ", "Cancel"] },
      {
        what: "removing someone with a long name",
        hq: OWNER,
        opens: async () => {
          await press(button(`Manage ${UNBROKEN_NAME.slice(0, 40)}`));
          await page.waitForSelector(".action-sheet");
          await press(button("Remove from HQ"));
        },
        shows: [`Remove ${UNBROKEN_NAME.slice(0, 40)}`, "Cancel"],
      },
      { what: "renaming the HQ", hq: OWNER, opens: () => pressRow("Rename HQ"), shows: ["HQ name", "Save", "Cancel"] },
      { what: "managing an admin", hq: OWNER, opens: () => press(button(`Manage ${UNBROKEN_NAME.slice(0, 40)}`)), shows: ["Take admin away", "Remove from HQ", "Cancel"] },
      {
        what: "handing over an HQ with nobody else in it",
        hq: OWNER,
        now: { members: [{ id: PERSON.id, name: PERSON.displayName, role: "owner", isYou: true }] },
        opens: () => pressRow("Hand over"),
        shows: ["Nobody else is in this HQ yet.", "Cancel"],
      },
      { what: "handing over the HQ", hq: OWNER, opens: () => pressRow("Hand over"), shows: ["Hand over", "Cancel"] },
      { what: "deleting the HQ", hq: OWNER, opens: () => pressRow("Delete HQ"), shows: ["Delete HQ", "Cancel"] },
      { what: "leaving the HQ", hq: { name: UNBROKEN_NAME }, opens: () => pressRow("Leave this HQ"), shows: ["Leave", "Cancel"] },
      { what: "Account", path: "/account", shows: ["Display name", "Save", "Only you can see this.", "Delete account"] },
      { what: "logging out", path: "/account", opens: () => pressRow("Log out"), shows: ["Log out", "Cancel"] },
      { what: "deleting an account", path: "/account", opens: () => press(button("Delete account")), shows: ["Delete account", "Cancel"] },
      { what: "deleting the account of an owner", path: "/account", hq: OWNER, opens: () => press(button("Delete account")), shows: [`Go to ${UNBROKEN_NAME}`.slice(0, 60), "Cancel"] },
    ])("$what", async ({ path = "/hq", hq = {}, now = {}, opens, shows }) => {
      const me = { ...personWithHq(hq), email: `${UNBROKEN_NAME}@example.com` };
      app.answerMe(me);
      app.answerHq(now);
      await page.evaluateOnNewDocument((kept) => localStorage.setItem("stereo-set:me", kept), JSON.stringify(me));
      await open(path);
      await page.waitForSelector("main :is(.card, .member)");
      const inside = opens ? ".action-sheet" : "main";
      await opens?.();
      await page.waitForSelector(inside);
      const { checked, problems } = await look(opens && inside);
      expect(problems).toEqual([]);
      for (const name of shows) expect(checked.join("\n")).toContain(name);
      expect(await sideways()).toBe(0);
      expect(await badButtons(inside)).toEqual([]);
      // A sheet can be moved up and down, but nothing in it reaches past its side.
      expect(await page.$eval(inside, (part) => part.scrollWidth - part.clientWidth)).toBe(0);
      if (opens) {
        expect(await placeOf(inside)).toBe(SHEET_PLACE);
        expect(await smallestGap(inside)).toBeGreaterThan(0);
      }
    });
  });
