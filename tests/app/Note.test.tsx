import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Note from "../../src/app/components/Note";
import Outcome from "../../src/app/components/Outcome";

describe("a note", () => {
  it("about something that went wrong is read out as it comes, and has a sign besides its colour", () => {
    render(<Note kind="bad">Could not save the gig.</Note>);
    const note = screen.getByRole("alert");
    expect(note).toHaveTextContent("Could not save the gig.");
    expect(note.querySelector("svg.icon")).not.toBeNull();
  });

  it("isn't there without words", () => {
    const { container } = render(<><Note kind="bad">{""}</Note><Note>{undefined}</Note></>);
    expect(container).toBeEmptyDOMElement();
  });

  it("that only tells something isn't an alert", () => {
    render(<Note>Your new cover photo isn't saved.</Note>);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps its button beside the words", () => {
    render(<Note kind="bad" action={<button type="button">Reload</button>}>Someone else changed this gig.</Note>);
    expect(screen.getByRole("alert")).toContainElement(screen.getByRole("button", { name: "Reload" }));
  });
});

describe("how the last thing done went", () => {
  it("has its status there before the words come, so they are read out", () => {
    const { rerender } = render(<Outcome sending={{ error: "", said: "", times: 0 }} />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    rerender(<Outcome sending={{ error: "", said: "Saved.", times: 1 }} />);
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("Saved.");
    expect(status.querySelector("svg.icon")).not.toBeNull();
  });
});
