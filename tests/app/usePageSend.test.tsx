import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "../../src/app/api";
import ActionSheet from "../../src/app/components/ActionSheet";
import Outcome from "../../src/app/components/Outcome";
import { usePageSend } from "../../src/app/components/usePageSend";

type Part = "top" | "end";
type Sheet = { asks: "rename" | "manage" | "remove" };

let page: ReturnType<typeof usePageSend<Part, Sheet>>;

function Page({ waiting = false, gone, noOpener, openerOff }: { waiting?: boolean; gone?: Sheet["asks"]; noOpener?: boolean; openerOff?: boolean }) {
  page = usePageSend<Part, Sheet>({ waiting, stillAsks: (sheet) => sheet.asks !== gone });
  const { sheet, sending, ask, closeSheet, heading } = page;
  return (
    <main>
      <h1 ref={heading} tabIndex={-1}>Page</h1>
      <div data-testid="top"><Outcome sending={page.at("top")} /></div>
      <div data-testid="end"><Outcome sending={page.at("end")} /></div>
      <button onClick={() => ask("top", { asks: "rename" })}>Open rename</button>
      {!noOpener && <button disabled={openerOff} onClick={() => ask("end", { asks: "manage" })}>Open manage</button>}
      <button>Elsewhere</button>
      {sheet && (
        <ActionSheet key={sheet.asks} title={sheet.asks} sending={sending} action={{ label: "Send", onSend: () => {} }} onClose={closeSheet}>
          {sheet.asks === "manage" && <button type="button" onClick={() => ask("end", { asks: "remove" })}>Open remove</button>}
        </ActionSheet>
      )}
    </main>
  );
}

function later() {
  let resolve!: (how: void | "leaving") => void;
  let reject!: (e: unknown) => void;
  const answer = new Promise<void | "leaving">((yes, no) => ([resolve, reject] = [yes, no]));
  return { work: vi.fn(() => answer), done: (how?: "leaving") => act(async () => resolve(how)), fail: () => act(async () => reject(new ApiError(500, "It broke."))) };
}
/** Presses a button as a keyboard does: the focus is on it. */
function press(name: string) {
  const button = screen.getByRole("button", { name, hidden: true });
  button.focus();
  fireEvent.click(button);
}
const send = (...args: Parameters<typeof page.send>) => act(async () => void page.send(...args));
const dialog = () => screen.queryByRole("dialog");
const on = (part: Part) => screen.getByTestId(part).textContent;
const RENAME = { toDo: "rename it", says: "Renamed", failed: "Could not rename it." };

describe("sending", () => {
  it("sends one change at a time, for the whole page", async () => {
    render(<Page />);
    const [first, second] = [later(), later()];
    await send("top", { toDo: "do it", work: first.work });
    await send("end", { toDo: "do more", work: second.work });
    expect(second.work).not.toHaveBeenCalled();
    expect(page.sending.busy).toBe(true);
    await first.done();
    expect(page.sending.busy).toBe(false);
    await send("end", { toDo: "do more", work: second.work });
    expect(second.work).toHaveBeenCalledTimes(1);
  });

  it("counts the same failure again as another one, for its own part only", async () => {
    render(<Page />);
    act(() => page.refuse("end", "Too short."));
    const { times } = page.at("end");
    act(() => page.refuse("top", "Too short."));
    const first = page.at("top").times;
    act(() => page.refuse("top", "Too short."));
    expect(page.at("top").times).toBeGreaterThan(first);
    act(() => page.refuse("end", "Too short."));
    expect(page.at("end").times).toBeGreaterThan(times);
    expect(page.at("top").times).toBe(0);
  });

  it("counts the same failure again in an open sheet, and not for the page", async () => {
    render(<Page />);
    press("Open rename");
    act(() => page.sending.refuse("Too short."));
    const first = page.sending.times;
    act(() => page.sending.refuse("Too short."));
    expect(page.sending.times).toBeGreaterThan(first);
    expect(page.at("top").times).toBe(0);
  });

  it("stays busy once the page is being left", async () => {
    render(<Page />);
    const { work, done } = later();
    await send("top", { toDo: "leave", work });
    await done("leaving");
    expect(page.sending.busy).toBe(true);
  });

  it("is held back while something isn't ready", () => {
    render(<Page waiting />);
    expect(page.sending.busy).toBe(true);
    expect(page.at("top").busy).toBe(true);
  });

  it("says how it went in the part it belongs to, until the next change", async () => {
    render(<Page />);
    const [first, second] = [later(), later()];
    await send("end", { toDo: "do it", work: first.work });
    await first.fail();
    expect([on("top"), on("end")]).toEqual(["", "It broke."]);
    await send("top", { toDo: "do it", work: second.work, says: "Done" });
    expect([on("top"), on("end")]).toEqual(["", ""]);
    await second.done();
    expect([on("top"), on("end")]).toEqual(["Done", ""]);
  });
});

describe("a change asked for in a sheet", () => {
  it("closes its sheet once it worked, and the page says so", async () => {
    render(<Page />);
    press("Open rename");
    const { work, done } = later();
    await send("top", { ...RENAME, work });
    await done();
    expect(dialog()).toBeNull();
    expect(on("top")).toBe("Renamed");
  });

  it("that failed keeps its sheet, which says why, and closing that forgets it", async () => {
    render(<Page />);
    press("Open rename");
    const { work, fail } = later();
    await send("top", { ...RENAME, work });
    await fail();
    expect(within(dialog()!).getByRole("alert")).toHaveTextContent(/^It broke\.$/);
    expect(on("top")).toBe("");
    press("Cancel");
    expect(on("top")).toBe("");
  });

  it("whose failure was dealt with keeps its sheet and says nothing", async () => {
    render(<Page />);
    press("Open rename");
    const { work, fail } = later();
    await send("top", { ...RENAME, work, explain: () => null });
    await fail();
    expect(dialog()).toHaveAccessibleName("rename");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("can word its failure by whether its sheet is still open", async () => {
    render(<Page />);
    const explain = (_: unknown, stillOpen: boolean) => (stillOpen ? "In the sheet." : "On the page.");
    press("Open rename");
    const [first, second] = [later(), later()];
    await send("top", { toDo: "rename it", work: first.work, explain });
    await first.fail();
    expect(within(dialog()!).getByRole("alert")).toHaveTextContent("In the sheet.");
    await send("top", { toDo: "rename it", work: second.work, explain });
    press("Cancel");
    press("Open manage");
    await second.fail();
    expect(on("top")).toBe("On the page.");
  });

  it("that failed after its sheet was closed is said on the page, with what failed", async () => {
    render(<Page />);
    press("Open rename");
    const { work, fail } = later();
    await send("top", { ...RENAME, work });
    press("Cancel");
    await fail();
    expect(on("top")).toBe("Could not rename it. It broke.");
  });

  it("without words for what failed is said in its part as it is", async () => {
    render(<Page />);
    press("Open rename");
    const { work, fail } = later();
    await send("top", { toDo: "rename it", work });
    press("Cancel");
    await fail();
    expect(on("top")).toBe("It broke.");
  });
});

describe("a sheet opened while another one's change is on its way", () => {
  async function openMeanwhile() {
    render(<Page />);
    press("Open rename");
    const sent = later();
    await send("top", { ...RENAME, work: sent.work });
    press("Cancel");
    press("Open manage");
    return sent;
  }

  it("stays open when that worked, and doesn't say so itself", async () => {
    const { done } = await openMeanwhile();
    await done();
    expect(dialog()).toHaveAccessibleName("manage");
    expect(within(dialog()!).queryByText("Renamed")).toBeNull();
    expect(on("top")).toBe("Renamed");
  });

  it("isn't the one that says it failed", async () => {
    const { fail } = await openMeanwhile();
    await fail();
    expect(within(dialog()!).queryByRole("alert")).toBeNull();
    expect(on("top")).toBe("Could not rename it. It broke.");
  });

  it("never takes that failure off the page: not by a refusal, a change of its own or closing", async () => {
    const { fail } = await openMeanwhile();
    await fail();
    act(() => page.sending.refuse("Choose one."));
    expect(within(dialog()!).getByRole("alert")).toHaveTextContent("Choose one.");
    expect(on("top")).toBe("Could not rename it. It broke.");
    const own = later();
    await send("end", { toDo: "manage", work: own.work, says: "Managed" });
    await own.done();
    expect(dialog()).toBeNull();
    expect([on("top"), on("end")]).toEqual(["Could not rename it. It broke.", "Managed"]);
    press("Open manage");
    expect([on("top"), on("end")]).toEqual(["", ""]);
  });

  it("takes that failure off the page once the same change worked after all", async () => {
    render(<Page />);
    press("Open rename");
    const [first, again] = [later(), later()];
    await send("top", { ...RENAME, work: first.work });
    press("Cancel");
    press("Open rename");
    await first.fail();
    expect(on("top")).toBe("Could not rename it. It broke.");
    await send("top", { ...RENAME, work: again.work });
    await again.done();
    expect(on("top")).toBe("Renamed");
  });

  it("leaves that failure when another sheet's change worked, also one described in the same words", async () => {
    const { fail } = await openMeanwhile();
    await fail();
    const own = later();
    await send("end", { ...RENAME, work: own.work });
    await own.done();
    expect([on("top"), on("end")]).toEqual(["Could not rename it. It broke.", "Renamed"]);
  });

  it("stays open when it is the same sheet, opened again", async () => {
    render(<Page />);
    const same: Sheet = { asks: "rename" };
    act(() => page.ask("top", same));
    const { work, done } = later();
    await send("top", { ...RENAME, work });
    press("Cancel");
    act(() => page.ask("top", same));
    await done();
    expect(dialog()).toHaveAccessibleName("rename");
  });
});

describe("a sheet with nothing left to ask", () => {
  it("keeps what it says when the page tells how something else went, which stays there after it", async () => {
    render(<Page />);
    act(() => page.ask("top", { asks: "rename" }));
    act(() => page.sending.refuse("Enter a title."));
    act(() => page.tell("end", "It broke."));
    expect(dialog()).toHaveTextContent("Enter a title.");
    expect(on("end")).toBe("It broke.");
    act(() => page.closeSheet());
    expect(on("top")).toBe("");
    expect(on("end")).toBe("It broke.");
    act(() => page.tell("end", ""));
    expect(on("end")).toBe("");
  });

  it("closes, and what it said stays on the page", async () => {
    const { rerender } = render(<Page />);
    press("Open rename");
    const { work, fail } = later();
    await send("top", { ...RENAME, work });
    await fail();
    rerender(<Page gone="rename" />);
    expect(dialog()).toBeNull();
    expect(on("top")).toBe("Could not rename it. It broke.");
  });

  it("doesn't come back by itself", () => {
    const { rerender } = render(<Page />);
    press("Open rename");
    rerender(<Page gone="rename" />);
    rerender(<Page />);
    expect(dialog()).toBeNull();
  });
});

describe("the focus, once a sheet is closed", () => {
  it("goes back to what opened it", () => {
    render(<Page />);
    press("Open rename");
    press("Cancel");
    expect(screen.getByText("Open rename")).toHaveFocus();
  });

  it("goes back to what opened the first, when one led to another", () => {
    render(<Page />);
    press("Open manage");
    press("Open remove");
    press("Cancel");
    expect(screen.getByText("Open manage")).toHaveFocus();
  });

  it("goes to the heading when that is gone", () => {
    const { rerender } = render(<Page />);
    press("Open manage");
    press("Open remove");
    rerender(<Page noOpener />);
    press("Cancel");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("goes to the heading when what opened it is switched off", () => {
    const { rerender } = render(<Page />);
    press("Open manage");
    rerender(<Page openerOff />);
    press("Cancel");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("goes where the change that closed it says", async () => {
    render(<Page />);
    press("Open rename");
    const { work, done } = later();
    await send("top", { ...RENAME, work, goTo: () => screen.getByText("Elsewhere") });
    await done();
    expect(screen.getByText("Elsewhere")).toHaveFocus();
  });

  it("isn't moved by a change whose sheet was closed before", async () => {
    render(<Page />);
    press("Open rename");
    const { work, done } = later();
    await send("top", { ...RENAME, work, goTo: () => screen.getByText("Elsewhere") });
    press("Cancel");
    await done();
    expect(screen.getByText("Open rename")).toHaveFocus();
  });
});
