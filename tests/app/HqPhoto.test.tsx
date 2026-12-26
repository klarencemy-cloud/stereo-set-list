import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import HqPhoto from "../../src/app/components/HqPhoto";

const ID = "11111111-1111-4111-8111-111111111111";
const image = () => document.querySelector("img");
const fail = () => fireEvent.error(image()!);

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
  const banner = document.querySelector<HTMLElement>(".hq-banner")!;
  expect(banner.style.backgroundImage).toMatch(new RegExp(`^url\\("?/api/hq/h1/covers/${ID}"?\\)$`));
  fail();
  expect(document.querySelector<HTMLElement>(".hq-banner")?.style.backgroundImage ?? "").toBe("");
});

it("a banner shows the letter until its photo is there, and again until another one is", () => {
  const { rerender } = render(<HqPhoto hq={{ name: "Stereobloc HQ", cover: ID }} shape="banner" />);
  expect(document.body.textContent).toBe("S");
  fireEvent.load(image()!);
  expect(document.body.textContent).toBe("");
  rerender(<HqPhoto hq={{ name: "Stereobloc HQ", cover: "c2" }} shape="banner" />);
  expect(document.body.textContent).toBe("S");
});

it("a name is only ever text", () => {
  render(<HqPhoto hq={{ name: "<img src=x>", cover: "" }} shape="round" />);
  expect(document.body.textContent).toBe("I");
  expect(image()).toBeNull();
});
