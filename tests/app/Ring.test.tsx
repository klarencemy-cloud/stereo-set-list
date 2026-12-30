import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Ring from "../../src/app/components/Ring";

describe("the ring around a number", () => {
  it("is one thing to a screen reader, with the words it is given", () => {
    render(<Ring label="3 days to go"><b>3</b><small>days to go</small></Ring>);
    expect(screen.getByRole("img", { name: "3 days to go" })).toHaveTextContent("3days to go");
    expect(document.querySelector(".ring")).not.toHaveAttribute("aria-hidden");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("is only to look at without words: a screen reader skips it, with what is inside", () => {
    const { container } = render(<Ring>A</Ring>);
    expect(container.querySelector(".ring")).toHaveTextContent("A");
    expect(container.querySelector(".ring")).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector("[role], [aria-label]")).toBeNull();
  });
});

describe("the ring that fills up", () => {
  const filled = (progress: number) => {
    const { unmount } = render(<Ring label="Songs learned" progress={progress} />);
    const now = screen.getByRole("progressbar", { name: "Songs learned" }).getAttribute("aria-valuenow");
    unmount();
    return now;
  };

  it("says how far it is", () => {
    expect(filled(0.4)).toBe("40");
  });

  it("leaves the logo's two gaps open, also when it is full", () => {
    const { container } = render(<Ring label="Songs learned" progress={1} />);
    const dashes = container.querySelector(".ring-fill")!.getAttribute("stroke-dasharray");
    expect(dashes).toBe("44 6 44 200");
  });

  it("is full, and says 100, only once it is all done", () => {
    expect([filled(0.996), filled(1)]).toEqual(["99", "100"]);
  });

  it("can show how far it is in words of the page's own", () => {
    render(<Ring label="Upload progress" progress={0.64}>{(percent) => `${percent}%`}</Ring>);
    expect(screen.getByRole("progressbar", { name: "Upload progress" })).toHaveTextContent(/^64%$/);
  });

  it("stays between empty and full, and is empty when nothing can be worked out", () => {
    expect([filled(-1), filled(1.2), filled(0 / 0)]).toEqual(["0", "100", "0"]);
  });
});
