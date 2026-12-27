import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { beforeAll, expect, it, vi } from "vitest";
import { usePanelFocus } from "../../src/app/components/usePanelFocus";
import { focusIfLost, keepFocus } from "../../src/app/keepFocus";
import { fakeMedia } from "./media";

beforeAll(keepFocus);

function Page({ off = false, sheet = false }) {
  return (
    <>
      <button disabled={off}>Save</button>
      <fieldset disabled={off}>
        <input aria-label="Name" />
      </fieldset>
      <button>Something else</button>
      {sheet && <Sheet />}
    </>
  );
}

function Sheet() {
  const panel = useRef<HTMLDivElement>(null);
  usePanelFocus(panel, true);
  return <div ref={panel} role="dialog" tabIndex={-1} />;
}

const save = () => screen.getByRole("button", { name: "Save" });

/** Draws the page, and then does what Chrome does: it takes the focus from what is off. */
async function draw(show: (page: JSX.Element) => void, page: JSX.Element) {
  // Lets what follows the page's changes hear of them.
  await act(async () => show(page));
  const at = document.activeElement!;
  if (!at.matches(":disabled")) return;
  // Here `blur` does nothing to what is off. What leaves the page for a moment does lose the focus.
  const place = document.createComment("");
  at.replaceWith(place);
  place.replaceWith(at);
}

/** The page with the focus on `what`, switched off. */
async function switchedOff(what: () => HTMLElement) {
  const { rerender } = render(<Page />);
  what().focus();
  await draw(rerender, <Page off />);
  expect(document.body).toHaveFocus();
  return rerender;
}

it("gives the focus back once what had it is on again, without moving the page", async () => {
  const rerender = await switchedOff(save);
  const focus = vi.spyOn(save(), "focus");
  await draw(rerender, <Page />);
  expect(save()).toHaveFocus();
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
});

it("leaves the focus where it went meanwhile", async () => {
  const rerender = await switchedOff(save);
  screen.getByRole("button", { name: "Something else" }).focus();
  await draw(rerender, <Page />);
  expect(screen.getByRole("button", { name: "Something else" })).toHaveFocus();
});

it("gives it back only once", async () => {
  const rerender = await switchedOff(save);
  await draw(rerender, <Page />);
  save().blur();
  await draw(rerender, <Page off />);
  await draw(rerender, <Page />);
  expect(document.body).toHaveFocus();
});

it("gives it back before the focus is moved on because it is nowhere", async () => {
  const rerender = await switchedOff(save);
  await act(async () => {
    save().removeAttribute("disabled");
    focusIfLost(screen.getByRole("button", { name: "Something else" }));
  });
  expect(save()).toHaveFocus();
  rerender(<Page />);
});

it.each([
  { screen: "touch", coarse: true },
  { screen: "mouse", coarse: false },
])("a box to type in gets it back unless that could open the keyboard: $screen", async ({ coarse }) => {
  fakeMedia((query) => ({ matches: coarse && query === "(pointer: coarse)" }));
  const box = () => screen.getByRole("textbox");
  const rerender = await switchedOff(box);
  await draw(rerender, <Page />);
  expect(coarse ? document.body : box()).toHaveFocus();
});

it("what opened a sheet and is off as it closes gets the focus once it is on again", async () => {
  const { rerender } = render(<Page />);
  save().focus();
  await draw(rerender, <Page sheet />);
  expect(screen.getByRole("dialog")).toHaveFocus();
  await draw(rerender, <Page off />);
  expect(document.body).toHaveFocus();
  await draw(rerender, <Page />);
  expect(save()).toHaveFocus();
});
