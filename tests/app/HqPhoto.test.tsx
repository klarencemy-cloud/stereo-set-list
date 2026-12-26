import { fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HqPhoto from "../../src/app/components/HqPhoto";

const ID = "11111111-1111-4111-8111-111111111111";
const image = () => document.querySelector("img");
const fail = () => fireEvent.error(image()!);
afterEach(() => void vi.restoreAllMocks());

describe("the letter shown for an HQ without a photo", () => {
  it.each([
    ["Stereobloc HQ", "S"],
    ["stereobloc hq", "S"],
    ["🎸 the Amps", "T"],
    ["  (3 Doors)", "3"],
    ["élan", "É"],
    ["🎸🥁", "🎸"],
    ["👩‍🎤", "👩‍🎤"],
    ["", ""],
  ])("of %j is %j", (name, letter) => {
    render(<HqPhoto hq={{ name, cover: "" }} shape="round" />);
    expect(document.body.textContent).toBe(letter);
    expect(image()).toBeNull();
  });
});

describe.each(["round", "banner"] as const)("a %s photo", (shape) => {
  it("is the open HQ's own, or that of the HQ it is given", () => {
    const { rerender } = render(<HqPhoto hq={{ name: "Stereobloc HQ", cover: ID }} shape={shape} />);
    expect(image()).toHaveAttribute("src", `/api/hq/h1/covers/${ID}`);
    rerender(<HqPhoto hq={{ id: "h2", name: "Other HQ", cover: ID }} shape={shape} />);
    expect(image()).toHaveAttribute("src", `/api/hq/h2/covers/${ID}`);
    rerender(<HqPhoto hq={{ name: "Other HQ", cover: "" }} shape={shape} src="blob:picked" />);
    expect(image()).toHaveAttribute("src", "blob:picked");
  });

  it("that can't load makes way for the letter, and another is tried", () => {
    const { rerender } = render(<HqPhoto hq={{ name: "Stereobloc HQ", cover: ID }} shape={shape} />);
    fail();
    expect(image()).toBeNull();
    expect(document.body.textContent).toBe("S");
    rerender(<HqPhoto hq={{ name: "Stereobloc HQ", cover: "c2" }} shape={shape} />);
    expect(image()).toHaveAttribute("src", "/api/hq/h1/covers/c2");
  });
});

it("a banner draws its photo from the same address, quoted", () => {
  render(<HqPhoto hq={{ name: "Stereobloc HQ", cover: ID }} shape="banner" />);
  fireEvent.load(image()!);
  const banner = document.querySelector<HTMLElement>(".hq-banner")!;
  expect(banner.style.backgroundImage).toMatch(new RegExp(`^url\\("?/api/hq/h1/covers/${ID}"?\\)$`));
  fail();
  expect(document.querySelector<HTMLElement>(".hq-banner")?.style.backgroundImage ?? "").toBe("");
});

describe("a banner", () => {
  /** The address of the photo in sight, or the letter. */
  const shown = () => {
    const banner = document.querySelector<HTMLElement>(".hq-banner")!;
    return banner.textContent || /^url\("?(.*?)"?\)$/.exec(banner.style.backgroundImage)![1];
  };
  const load = () => fireEvent.load(image()!);
  const HQ = { id: "h1", name: "Stereobloc HQ", cover: "c1" };
  const C1 = "/api/hq/h1/covers/c1";
  const C2 = "/api/hq/h1/covers/c2";

  it("shows the letter until its photo is there, and that photo until another one is", () => {
    const { rerender } = render(<HqPhoto hq={HQ} shape="banner" />);
    expect(shown()).toBe("S");
    load();
    expect(shown()).toBe(C1);
    rerender(<HqPhoto hq={HQ} shape="banner" src="blob:picked" />);
    expect(shown()).toBe(C1);
    load();
    expect(shown()).toBe("blob:picked");
    rerender(<HqPhoto hq={{ ...HQ, cover: "c2" }} shape="banner" />);
    expect(shown()).toBe("blob:picked");
    load();
    expect(shown()).toBe(C2);
  });

  it("shows a photo the browser still has without the letter before it", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(800);
    render(<HqPhoto hq={HQ} shape="banner" />);
    expect(shown()).toBe(C1);
  });

  it("shows the letter once the other photo can't be had", () => {
    const { rerender } = render(<HqPhoto hq={HQ} shape="banner" />);
    load();
    rerender(<HqPhoto hq={{ ...HQ, cover: "c2" }} shape="banner" />);
    fail();
    expect(shown()).toBe("S");
  });

  it("shows the letter as soon as its photo is removed, and until another one is there", () => {
    const { rerender } = render(<HqPhoto hq={HQ} shape="banner" />);
    load();
    rerender(<HqPhoto hq={{ ...HQ, cover: "" }} shape="banner" />);
    expect(shown()).toBe("S");
    rerender(<HqPhoto hq={{ ...HQ, cover: "c2" }} shape="banner" />);
    expect(shown()).toBe("S");
  });

  it("never shows another HQ's photo", () => {
    const { rerender } = render(<HqPhoto hq={HQ} shape="banner" />);
    load();
    rerender(<HqPhoto hq={{ id: "h2", name: "Night Shift", cover: "c2" }} shape="banner" />);
    expect(shown()).toBe("N");
  });
});

it("a name is only ever text", () => {
  render(<HqPhoto hq={{ name: "<img src=x>", cover: "" }} shape="round" />);
  expect(document.body.textContent).toBe("I");
  expect(image()).toBeNull();
});
