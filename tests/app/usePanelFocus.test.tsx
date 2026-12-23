import { useRef, useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { usePanelFocus } from "../../src/app/components/usePanelFocus";

function Page() {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  usePanelFocus(panel, open, () => setOpen(false));
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <button>Behind</button>
      {open && (
        <div ref={panel} tabIndex={-1} data-testid="panel">
          <button>First</button>
          <button disabled>Off</button>
          <button onClick={() => setOpen(false)}>Last</button>
        </div>
      )}
    </>
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab", shiftKey });

describe("usePanelFocus", () => {
  function open() {
    render(<Page />);
    button("Open").focus();
    fireEvent.click(button("Open"));
  }

  it("moves the focus onto the panel when it opens", () => {
    open();
    expect(screen.getByTestId("panel")).toHaveFocus();
  });

  it("keeps Tab inside: from the last control to the first, and back", () => {
    open();
    button("Last").focus();
    tab();
    expect(button("First")).toHaveFocus();
    tab(true);
    expect(button("Last")).toHaveFocus();
    screen.getByTestId("panel").focus();
    tab(true);
    expect(button("Last")).toHaveFocus();
  });

  it("gives the focus back to what opened it, on Escape or its own button", () => {
    open();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByTestId("panel")).toBeNull();
    expect(button("Open")).toHaveFocus();
    fireEvent.click(button("Open"));
    button("Last").focus();
    fireEvent.click(button("Last"));
    expect(button("Open")).toHaveFocus();
  });
});
