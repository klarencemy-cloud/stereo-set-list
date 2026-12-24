import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { TimePicker } from "../../src/app/components/TimePicker";

function Page({ start = "" }: { start?: string }) {
  const [value, setValue] = useState(start);
  const [open, setOpen] = useState(false);
  return (
    <TimePicker label="Starts" value={value} onChange={setValue} first="19:00" none="Remove time" unset="Not set" open={open} onOpen={setOpen} buttonClass="btn" row={(b) => <div>{b}</div>} />
  );
}

const button = () => screen.getByRole("button", { expanded: false });
const opened = () => screen.getByRole("button", { expanded: true });
const hour = () => screen.getByRole("spinbutton", { name: "Starts, hour" });
const minutes = () => screen.getByRole("spinbutton", { name: "Starts, minutes" });
const scroll = (el: HTMLElement, row: number) => {
  el.scrollTop = row * 40;
  fireEvent.scroll(el);
};

describe("TimePicker", () => {
  it("opens an empty time at the first one", () => {
    render(<Page />);
    fireEvent.click(button());
    expect(opened()).toHaveTextContent("19:00");
    expect(hour()).toHaveAttribute("aria-valuenow", "19");
  });

  it("opens and closes without changing the time, also one between two steps", () => {
    render(<Page start="18:47" />);
    fireEvent.click(button());
    fireEvent.scroll(minutes());
    fireEvent.click(opened());
    expect(button()).toHaveTextContent("18:47");
  });

  it("follows the column as it is rolled, also past midnight", () => {
    render(<Page start="23:00" />);
    fireEvent.click(button());
    scroll(hour(), 24 * 3 + 1);
    scroll(minutes(), 12 * 2 + 9);
    expect(opened()).toHaveTextContent("01:45");
  });

  it("keeps both columns when they are rolled at the same moment", () => {
    render(<Page start="19:00" />);
    fireEvent.click(button());
    act(() => {
      scroll(hour(), 24 * 2 + 21);
      scroll(minutes(), 12 * 2 + 6);
    });
    expect(opened()).toHaveTextContent("21:30");
  });

  it("rolls to a number that is pressed", () => {
    render(<Page start="19:00" />);
    fireEvent.click(button());
    const scrollTo = vi.fn();
    hour().scrollTo = scrollTo;
    fireEvent.click(hour().children[24 * 2 + 21]);
    expect(scrollTo).toHaveBeenCalledWith({ top: (24 * 2 + 21) * 40, behavior: "smooth" });
  });

  it("takes the arrow keys round and round", () => {
    render(<Page start="23:55" />);
    fireEvent.click(button());
    fireEvent.keyDown(hour(), { key: "ArrowDown" });
    fireEvent.keyDown(minutes(), { key: "ArrowDown" });
    expect(opened()).toHaveTextContent("00:00");
    fireEvent.keyDown(minutes(), { key: "PageUp" });
    expect(opened()).toHaveTextContent("00:45");
  });

  it("takes typed digits, minutes to the step before", () => {
    render(<Page start="19:00" />);
    fireEvent.click(button());
    for (const key of "21") fireEvent.keyDown(hour(), { key });
    for (const key of "38") fireEvent.keyDown(minutes(), { key });
    expect(opened()).toHaveTextContent("21:35");
  });

  it("empties the time and goes back to its button", () => {
    render(<Page start="19:00" />);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("button", { name: "Remove time" }));
    expect(button()).toHaveTextContent("Not set");
    expect(button()).toHaveFocus();
  });

  it("closes on Escape and goes back to its button", () => {
    render(<Page start="19:00" />);
    fireEvent.click(button());
    fireEvent.keyDown(hour(), { key: "Escape" });
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(button()).toHaveFocus();
    fireEvent.click(button());
    fireEvent.keyDown(opened(), { key: "Escape" });
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });
});
