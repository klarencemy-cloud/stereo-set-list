import { describe, it, expect } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { useState } from "react";
import { Link, RouterProvider, createMemoryRouter } from "react-router-dom";
import { useQuestion } from "../../src/app/components/useQuestion";
import { useUnsavedChanges } from "../../src/app/components/useUnsavedChanges";
import type { Question } from "../../src/app/components/QuestionSheet";
import { answer, asked, pressBeside, pressEscape } from "./question";

function Probe({ when, words }: { when: boolean; words?: Question }) {
  const [unsaved, setUnsaved] = useState(when);
  const question = useQuestion();
  const { leaveAnyway, leaveSaved } = useUnsavedChanges(unsaved, question.ask, words);
  return (
    <>
      <button onClick={() => leaveAnyway("/before")}>leave anyway</button>
      <button onClick={() => leaveAnyway("/form?x=1")}>stay anyway</button>
      <button onClick={() => setUnsaved(false)}>saved</button>
      <button onClick={() => leaveSaved("/before", { state: "Saved." })}>leave saved</button>
      <Link to="/other">away</Link>
      {question.sheet}
    </>
  );
}

function setup(when: boolean) {
  const router = createMemoryRouter(
    [
      { path: "/before", element: <div>page before</div> },
      { path: "/form", element: <Probe when={when} /> },
      { path: "/other", element: <div>other page</div> },
    ],
    { initialEntries: ["/before", "/form"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe("useUnsavedChanges", () => {
  it("does not ask when there is nothing to lose", async () => {
    const router = setup(false);
    await act(() => router.navigate("/other"));
    expect(asked()).toBeNull();
    expect(screen.getByText("other page")).toBeInTheDocument();
  });

  it("asks in a sheet that takes the focus, with staying as the first and main button", async () => {
    setup(true);
    screen.getByText("away").focus();
    await act(async () => void fireEvent.click(screen.getByText("away")));
    const sheet = screen.getByRole("dialog", { name: "Leave without saving?" });
    expect(sheet).toHaveAccessibleDescription("You have unsaved changes.");
    const [first, second] = sheet.querySelectorAll("button");
    expect(first).toHaveTextContent("Keep editing");
    expect(first).toHaveClass("primary");
    expect(first).toHaveFocus();
    expect(second).toHaveTextContent("Leave without saving");
    expect(second).toHaveClass("danger");
  });

  it.each([
    ["Keep editing", () => answer("Keep editing")],
    ["Escape", pressEscape],
    ["a press beside it", pressBeside],
  ])("stays, with the focus back where it was, on %s", async (_how, no) => {
    const router = setup(true);
    screen.getByText("away").focus();
    await act(() => router.navigate("/other"));
    await no();
    expect(asked()).toBeNull();
    expect(router.state.location.pathname).toBe("/form");
    expect(screen.getByText("away")).toHaveFocus();
    // And the next try asks again.
    await act(() => router.navigate("/other"));
    expect(asked()).not.toBeNull();
  });

  it("leaves when told to", async () => {
    const router = setup(true);
    await act(() => router.navigate("/other"));
    await answer("Leave without saving");
    expect(screen.getByText("other page")).toBeInTheDocument();
    expect(asked()).toBeNull();
  });

  it("asks for the browser's Back too, and goes back there", async () => {
    const router = setup(true);
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/form");
    await answer("Leave without saving");
    expect(await screen.findByText("page before")).toBeInTheDocument();
  });

  it("goes on by itself once the changes are saved while it asks", async () => {
    const router = setup(true);
    await act(() => router.navigate("/other"));
    await act(async () => void fireEvent.click(screen.getByText("saved")));
    expect(screen.getByText("other page")).toBeInTheDocument();
    expect(asked()).toBeNull();
  });

  it("takes its question back then, also where the page stays", async () => {
    const router = setup(true);
    await act(() => router.navigate("/form?x=1"));
    expect(asked()).not.toBeNull();
    await act(async () => void fireEvent.click(screen.getByText("saved")));
    expect(router.state.location.search).toBe("?x=1");
    expect(asked()).toBeNull();
  });

  it("leaveSaved goes where the page wants to go", async () => {
    const router = setup(true);
    await act(async () => void fireEvent.click(screen.getByText("leave saved")));
    expect(asked()).toBeNull();
    expect(router.state.location).toMatchObject({ pathname: "/before", state: "Saved." });
  });

  it("leaveSaved goes where the user was being asked about going", async () => {
    const router = setup(true);
    await act(() => router.navigate("/other"));
    await act(async () => void fireEvent.click(screen.getByText("leave saved")));
    expect(asked()).toBeNull();
    expect(router.state.location.pathname).toBe("/other");
  });

  it("leaveSaved keeps what it has to say when both go to the same page", async () => {
    const router = setup(true);
    await act(() => router.navigate("/before"));
    await act(async () => void fireEvent.click(screen.getByText("leave saved")));
    expect(asked()).toBeNull();
    expect(router.state.location).toMatchObject({ pathname: "/before", state: "Saved." });
  });

  it("leaveSaved tells pages apart by the whole address", async () => {
    const router = setup(true);
    await act(() => router.navigate("/before?x=1"));
    await act(async () => void fireEvent.click(screen.getByText("leave saved")));
    expect(asked()).toBeNull();
    expect(router.state.location).toMatchObject({ pathname: "/before", search: "?x=1" });
  });

  it("asks in the words the page gives it", async () => {
    const words: Question = { kind: "leave", title: "Really?", text: "Gone.", yes: "Go" };
    const router = createMemoryRouter([{ path: "/", element: <Probe when words={words} /> }]);
    render(<RouterProvider router={router} />);
    await act(() => router.navigate("/?x=1"));
    expect(asked()).toBe("Really?Gone.Keep editingGo");
  });

  it("leaveAnyway goes without asking, also when it was asking about another page", async () => {
    const router = setup(true);
    await act(() => router.navigate("/other"));
    await act(async () => void fireEvent.click(screen.getByText("leave anyway")));
    expect(asked()).toBeNull();
    expect(screen.getByText("page before")).toBeInTheDocument();
  });

  it("leaveAnyway covers only its own navigation, then warnings come back", async () => {
    const router = setup(true);
    // Stays on the same page, so the hook (and its allowance) survives.
    await act(async () => void fireEvent.click(screen.getByText("stay anyway")));
    expect(asked()).toBeNull();
    expect(router.state.location.search).toBe("?x=1");

    await act(() => router.navigate("/other"));
    expect(asked()).not.toBeNull();
    expect(router.state.location.pathname).toBe("/form");
  });

  it("prevents the default on beforeunload only while there are changes", () => {
    const { unmount } = render(
      <RouterProvider router={createMemoryRouter([{ path: "/", element: <Probe when={false} /> }])} />,
    );
    const quiet = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(quiet);
    expect(quiet.defaultPrevented).toBe(false);
    unmount();

    render(<RouterProvider router={createMemoryRouter([{ path: "/", element: <Probe when /> }])} />);
    const loud = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(loud);
    expect(loud.defaultPrevented).toBe(true);
  });
});
