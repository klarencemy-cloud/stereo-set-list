import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PHONE_LAYOUT } from "../../src/app/media";
import { AUTOMATIC_BESIDE } from "../../src/app/components/StageColoursPanel";
import { TOOLS_IN_BAR } from "../../src/app/components/StageControls";
import { STAGE_COLOURS } from "../../src/app/components/stageSettings";
import { allRules, styleOf, valueOf } from "./stylesheet";

const px = (v: string | undefined) => {
  expect(v).toMatch(/^[\d.]+px$/);
  return parseFloat(v!);
};

describe("the floating song bar", () => {
  it("keeps the next song's title inside its own side, clear of the Speed button", () => {
    expect(styleOf(".bar-next-title")["max-width"]).toBe("min(120px, 100%)");
  });
});

describe("stage's controls", () => {
  it("change their shape at the widths where what is in them changes", () => {
    expect(styleOf(".stage-tools", TOOLS_IN_BAR)["flex-wrap"]).toBe("nowrap");
    expect(styleOf(".stage-colours", `${AUTOMATIC_BESIDE} and (max-width: 679px)`)["grid-template-columns"]).toBe("1fr auto");
  });
});

describe("Original Songs", () => {
  // TracksPage.tsx takes a phone to have Upload recording, and More for what a row has no room for.
  it("changes its shape where the page takes itself to be on a phone or not", () => {
    const wider = PHONE_LAYOUT.replace(/max-width: (\d+)px/, (_, most) => `min-width: ${Number(most) + 1}px`);
    expect(wider).not.toBe(PHONE_LAYOUT);
    expect(styleOf(".track-changes", wider).display).toBe("flex");
    for (const gone of [".upload-head .icon-btn", ".track-more-btn"]) expect(styleOf(gone, wider).display).toBe("none");
  });
});

describe("Now playing", () => {
  it("can be one line where the Save bar it lies on is at the bottom", () => {
    expect(styleOf(".save-bar", PHONE_LAYOUT)).toMatchObject({ position: "fixed", bottom: "var(--menu-stays)" });
  });

  it("has an X and a Mute that change colour under a mouse", () => {
    const under = valueOf(styleOf('.deep .icon-btn:not(:disabled, [aria-disabled="true"]):hover', "(hover: hover)").background);
    expect(under).toMatch(/^(#|rgba?\()/);
    expect(under).not.toBe(valueOf(styleOf(".deep").background));
  });
});

describe("boxes to type in", () => {
  // An iPhone zooms the page in on a box whose text is under 16px, and stays zoomed.
  it.each([".input", ".tuner-ref-input"])("%s has text of 16px or more", (selector) => {
    expect(px(valueOf(styleOf(selector)["font-size"]))).toBeGreaterThanOrEqual(16);
  });
});

describe("the broken ring", () => {
  it("fills up without gliding on a device set to reduce motion", () => {
    expect(styleOf(".ring-fill").transition).toBeUndefined();
    expect(styleOf(".ring-fill", "(prefers-reduced-motion: no-preference)").transition).toContain("stroke-dasharray");
  });

  it("is as big as what it is in says, and its number with it", () => {
    expect(styleOf(".ring").width).toBe("var(--ring, 98px)");
    expect(styleOf(".ring b")["font-size"]).toBe("calc(var(--ring, 98px) * 0.36)");
  });
});

describe("Tools", () => {
  it("moves nothing on a device set to reduce motion", () => {
    const moving = allRules.filter((r) => r.selectors.some((s) => /\.(tool|tuner|beat|metro)\b/.test(s)) && Object.keys(r.declarations).some((name) => /^(animation|transition)/.test(name)));
    expect(moving.length).toBeGreaterThan(0);
    expect(new Set(moving.map((r) => r.media))).toEqual(new Set(["(prefers-reduced-motion: no-preference)"]));
  });
});

describe("room under a page while a band recording plays", () => {
  it("is a variable, which what the keyboard moves to keeps clear of too", () => {
    for (const page of [".has-player main.page", ".song-page.has-song-bar"]) expect(styleOf(page)["padding-bottom"]).toBe("var(--floats-h)");
  });
});

describe("colours", () => {
  const DARK = "(prefers-color-scheme: dark)";
  const MODES = [["light", {}], ["dark", styleOf(":root", DARK)]] as const;

  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  function luminance(hex: string): number {
    const [r, g, b] = rgb(hex).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  it.each(STAGE_COLOURS)("the tick on Stage's $name can be seen (3:1)", ({ value, whiteTick }) => {
    expect(contrast(styleOf(".stage-view")[whiteTick ? "--stage-white" : "--stage-tick"], value)).toBeGreaterThanOrEqual(3);
  });

  describe.each(MODES)("in %s mode", (mode, changed) => {
    const vars = { ...styleOf(":root"), ...changed };
    /** The colour this mode gives a value of the stylesheet, such as "var(--text)". */
    function shown(value: string): string {
      const colour = valueOf(value, vars);
      expect(colour, value).toMatch(/^#[0-9a-f]{6}$/);
      return colour;
    }
    const of = (name: string) => shown(`var(${name})`);
    const GROUNDS = ["--bg", "--surface", "--raised"];

    it.each(["--text", "--muted", "--accent-ink", "--error", "--good"])("%s can be read as text (4.5:1) on every background", (name) => {
      for (const ground of GROUNDS) expect(contrast(of(name), of(ground)), ground).toBeGreaterThanOrEqual(4.5);
    });

    it("words on every category's colour can be read (4.5:1)", () => {
      const colours = Object.keys(vars).filter((name) => name.startsWith("--cat-"));
      expect(colours.length).toBeGreaterThan(0);
      for (const name of colours) expect(contrast(of("--on-cat"), of(name)), name).toBeGreaterThanOrEqual(4.5);
    });

    it("a key can be read on its chip", () => {
      expect(contrast(of("--accent-ink"), of("--key-bg"))).toBeGreaterThanOrEqual(4.5);
    });

    it("the band's yellow and blue are its own, with near-black text", () => {
      expect([of("--brand-yellow"), of("--brand-blue"), of("--accent"), of("--accent-text")]).toEqual(["#fff200", "#99d9ea", "#fff200", "#1c1c1e"]);
    });

    it.each([
      ["a note about what went wrong", ".note.bad"],
      ["a note about what went well", ".note.good"],
      ["a plain note", ".note"],
      ["a button for the last yes to deleting", ".btn.danger.full"],
      ["a pressed chip", '.chip[aria-pressed="true"]'],
      ["an unknown key", ".key-chip.unknown"],
      ["a badge", ".badge"],
      ["the chosen side of a switch", '.seg > [aria-pressed="true"]'],
      ["the main button", ".btn.primary"],
      ["a part on the band's blue", ".deep"],
    ])("%s can be read (4.5:1)", (_what, selector) => {
      const { background, color = "var(--text)" } = styleOf(selector);
      expect(contrast(shown(color), shown(background))).toBeGreaterThanOrEqual(4.5);
    });

    it.each([".note.bad", ".note.good"])("%s on the band's blue is the one of a light page, which can be read (4.5:1)", (selector) => {
      const { background, color } = styleOf(selector);
      const onBlue = [background, color].map((value) => valueOf(value, { ...vars, ...styleOf(".deep") }));
      expect(onBlue).toEqual([background, color].map((value) => valueOf(value, styleOf(":root"))));
      expect(contrast(onBlue[0], onBlue[1])).toBeGreaterThanOrEqual(4.5);
    });

    it("the tuner can be read (4.5:1) when it is green too", () => {
      const { background } = styleOf(".in-tune .tool-show");
      expect(contrast(of("--accent-text"), shown(background))).toBeGreaterThanOrEqual(4.5);
    });

    it.each([".beat", ".beat.first"])("a %s that sounds can be told from one that doesn't (3:1)", (selector) => {
      const [, name, part] = styleOf(selector).stroke.match(/^color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, transparent\)$/)!;
      const [over, under] = [of(name), of("--brand-blue")].map(rgb);
      const silent = `#${over.map((v, i) => Math.round(under[i] + ((v - under[i]) * Number(part)) / 100).toString(16).padStart(2, "0")).join("")}`;
      expect(contrast(shown(styleOf(`${selector}.lit`).stroke), silent)).toBeGreaterThanOrEqual(3);
    });

    it("a button in a note about what went wrong isn't in the note's red", () => {
      expect(contrast(shown(styleOf(".note.bad .btn").color), of("--surface"))).toBeGreaterThanOrEqual(4.5);
      expect(shown(styleOf(".note.bad .btn").color)).not.toBe(of("--error"));
    });

    it("on the band's blue the yellow button has a dark line around it (3:1)", () => {
      const line = styleOf(".deep .btn.primary")["border-color"];
      for (const beside of ["--brand-blue", "--brand-yellow"]) expect(contrast(shown(line), of(beside)), beside).toBeGreaterThanOrEqual(3);
    });

    it("the line around a button, box or chip can be seen (3:1)", () => {
      for (const ground of ["--bg", "--surface"]) expect(contrast(of("--outline"), of(ground)), ground).toBeGreaterThanOrEqual(3);
    });

    it("Stage's chosen option can be told from the others (3:1), and read", () => {
      const chosen = styleOf('.stage-controls .seg > button[aria-pressed="true"]');
      expect(contrast(shown(chosen.background), of("--brand-blue"))).toBeGreaterThanOrEqual(3);
      expect(contrast(shown(chosen.background), valueOf(chosen.color, styleOf(".stage-view")))).toBeGreaterThanOrEqual(4.5);
    });

    it("the browser's own bar has the page's colour", () => {
      const tag = readFileSync("index.html", "utf8").match(new RegExp(`<meta name="theme-color" content="(#[0-9a-f]{6})" media="\\(prefers-color-scheme: ${mode}\\)"`));
      expect(tag?.[1]).toBe(of("--bg"));
    });
  });

  it("are written once, as variables: only paper and Stage, the same in light and dark, have their own", () => {
    const paperOrSlide = /^(:root|\.pe-(page|active-page)|\.print-|\.stage-view|html[.:].*print-|body.*print-)/;
    const own = allRules
      .filter((r) => !r.selectors.every((s) => paperOrSlide.test(s)))
      .filter((r) => Object.values(r.declarations).some((v) => /#[0-9a-f]{3,8}\b|rgba?\(/i.test(v)))
      .map((r) => r.selectors.join(", "));
    expect(own).toEqual([]);
  });

  it.each(["confirm-sign-up", "reset-password"])("are the main button's in the email %s too, which can't use variables", (name) => {
    const button = readFileSync(`supabase/templates/${name}.html`, "utf8").match(/<td [^>]*bgcolor="([^"]*)" style="([^"]*)">\s*<a [^>]*style="([^"]*)"/);
    const yellow = valueOf("var(--accent)");
    expect(button?.[1]).toBe(yellow);
    expect(button?.[2]).toContain(`background-color:${yellow};border:1px solid ${valueOf("var(--accent-line)")};`);
    expect(button?.[3]).toContain(`color:${valueOf("var(--accent-text)")};`);
  });

  it("are the same for text of the same size: 12 to 20px is a variable too", () => {
    const written = allRules.filter((r) => /^(1[2-9]|20)px$|rem$/.test(r.declarations["font-size"] ?? ""));
    expect(written.map((r) => r.selectors.join(", "))).toEqual([]);
  });

  it("aren't faded further: Start of set and End of set", () => {
    expect(styleOf(".bar-end").opacity).toBeUndefined();
  });
});

describe("corners", () => {
  it("are written once, as variables", () => {
    // The chosen side of a switch in Stage's controls is 3px inside the switch: its corners are that much less round.
    const itsOwn = [".stage-controls .seg > button"];
    const written = allRules
      .filter((r) => !r.selectors.every((s) => s === ":root" || itsOwn.includes(s)))
      .filter((r) => Object.entries(r.declarations).some(([name, value]) => /(radius|corners)$/.test(name) && /\d(px|r?em)\b/.test(value)));
    expect(written.map((r) => r.selectors.join(", "))).toEqual([]);
  });
});
