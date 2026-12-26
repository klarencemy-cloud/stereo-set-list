import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { COULD_NOT_PLAY } from "../../src/app/components/AudioCard";
import { NowPlayingProvider, useNowPlaying } from "../../src/app/components/NowPlaying";
import SaveBar from "../../src/app/components/SaveBar";
import { fakeMedia } from "./media";

const track = { id: "t1", title: "Demo Song", size: 1, parts: 1, uploadedParts: 1, createdAt: "2026-01-01", songId: "s1" };

function Page() {
  const { play } = useNowPlaying();
  const [editing, setEditing] = useState(false);
  return (
    <main>
      <button onClick={() => play(track)}>Play it</button>
      {!editing && <button onClick={() => setEditing(true)}>Edit</button>}
      {editing && <SaveBar heading={<h1>Editing</h1>} cancel={{ onPress: () => setEditing(false), label: "Cancel" }} save={{ onPress: () => {}, disabled: false }} />}
    </main>
  );
}

const player = () => screen.getByRole("region", { name: "Now playing" });
const audio = () => player().querySelector("audio")!;
/** What the Tab key comes to, in its order. */
const stops = () => [...player().querySelectorAll("a, button, input")].map((part) => part.getAttribute("aria-label") ?? part.textContent);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

const WHOLE = ["Demo Song", "Stop and close player", "Resume", "Position", "Mute", "Volume"];
const ONE_LINE = ["Resume", "Demo Song", "Stop and close player"];

describe("Now playing while something is being edited", () => {
  let width = 390;
  beforeEach(() => {
    localStorage.clear();
    width = 390;
    fakeMedia((query) => ({ matches: width <= Number(query.match(/max-width: (\d+)px/)?.[1] ?? 0) }));
    render(
      <MemoryRouter>
        <NowPlayingProvider hqOpen>
          <Page />
        </NowPlayingProvider>
      </MemoryRouter>,
    );
    press("Play it");
  });

  it("is one line on a phone: Pause, the name, the time and the X, also for the keyboard", () => {
    expect(stops()).toEqual(WHOLE);
    press("Edit");
    expect(stops()).toEqual(ONE_LINE);
    expect(player()).toHaveTextContent(/^Demo Song0:00$/);
    press("Cancel");
    expect(stops()).toEqual(WHOLE);
  });

  it("stays whole on a computer", () => {
    width = 1280;
    press("Edit");
    press("Play it");
    expect(stops()).toEqual(WHOLE);
  });

  it("goes on in the same player, muted or not, whatever its shape", () => {
    const playing = audio();
    press("Mute");
    press("Edit");
    expect(audio()).toBe(playing);
    expect(playing.muted).toBe(true);
    press("Cancel");
    expect(audio()).toBe(playing);
    expect(within(player()).getByRole("button", { name: "Unmute" })).toBeInTheDocument();
  });

  it.each(["Resume", "Stop and close player"])("keeps the keyboard on %s when its shape changes", (name) => {
    const button = () => within(player()).getByRole("button", { name });
    button().focus();
    press("Edit");
    expect(button()).toHaveFocus();
    press("Cancel");
    expect(button()).toHaveFocus();
  });

  it("leaves the keyboard where it is on the page when its shape changes", () => {
    const elsewhere = screen.getByRole("button", { name: "Play it" });
    elsewhere.focus();
    press("Edit");
    expect(elsewhere).toHaveFocus();
  });

  it("starts as one line when it is there already", () => {
    press("Edit");
    press("Play it");
    expect(stops()).toEqual(ONE_LINE);
  });

  it("still says when it couldn't play", () => {
    fireEvent.error(audio());
    press("Edit");
    expect(within(player()).getByRole("alert")).toHaveTextContent(COULD_NOT_PLAY);
    expect(stops()).toEqual(ONE_LINE);
  });
});
