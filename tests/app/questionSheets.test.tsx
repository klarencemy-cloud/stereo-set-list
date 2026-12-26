import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ActionSheet from "../../src/app/components/ActionSheet";
import BottomSheet from "../../src/app/components/BottomSheet";
import QuestionSheet from "../../src/app/components/QuestionSheet";

const yes = vi.fn();
const no = vi.fn();
const sending = { busy: false, error: "", said: "", refuse: () => {}, send: async () => {} };

const SHEETS = {
  "a question": (
    <QuestionSheet question={{ kind: "delete", title: "Delete it?", text: "This cannot be undone.", yes: "Delete" }} onYes={yes} onNo={no} />
  ),
  "a sheet that waits for the server": (
    <ActionSheet title="Delete it?" text="This cannot be undone." sending={sending} action={{ label: "Delete", danger: true, onSend: yes }} onClose={no} />
  ),
};

const tap = (target: Element) => fireEvent.click(target, { detail: 1 });
const beside = () => screen.getByRole("dialog").previousElementSibling!;

let now: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  yes.mockReset();
  no.mockReset();
  now = vi.spyOn(performance, "now").mockReturnValue(1000);
});
afterEach(() => vi.restoreAllMocks());

describe.each(Object.entries(SHEETS))("%s", (_what, sheet) => {
  it("reads its text out with its title", () => {
    render(sheet);
    expect(screen.getByRole("dialog", { name: "Delete it?" })).toHaveAccessibleDescription("This cannot be undone.");
  });

  it("isn't answered by the second tap of the double tap that opened it", () => {
    render(sheet);
    const taps = [screen.getByRole("button", { name: "Delete" }), screen.getByRole("button", { name: "Cancel" }), beside()];
    now.mockReturnValue(1300);
    taps.forEach(tap);
    expect(yes).not.toHaveBeenCalled();
    expect(no).not.toHaveBeenCalled();
    now.mockReturnValue(1500);
    taps.forEach(tap);
    expect(yes).toHaveBeenCalledTimes(1);
    expect(no).toHaveBeenCalledTimes(2);
  });

  it("is answered at once from the keyboard", () => {
    render(sheet);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }), { detail: 0 });
    expect(yes).toHaveBeenCalledTimes(1);
  });
});

it("a question starts on the button that keeps everything", () => {
  render(SHEETS["a question"]);
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
});

it("Escape held down doesn't answer the question its first press opened", () => {
  render(SHEETS["a question"]);
  fireEvent.keyDown(document.activeElement!, { key: "Escape", repeat: true });
  expect(no).not.toHaveBeenCalled();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(no).toHaveBeenCalledTimes(1);
});

it("a sheet that asks nothing closes at once on a press beside it", () => {
  render(<BottomSheet title="Listen" className="listen-sheet" onClose={no}>words</BottomSheet>);
  tap(beside());
  expect(no).toHaveBeenCalledTimes(1);
});
