import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import AddSongsPicker, { useTicks } from "../../src/app/components/AddSongsPicker";
import type { SetlistItem } from "../../src/shared/types";

const mk = (id: string, title: string, artist = "Band") => ({
  id, title, artist, sourceUrl: null, originalKey: "A", bandKey: "A", capo: 0, bpm: null, beatsPerBar: null, updatedAt: "x",
});
const songs = [mk("s1", "Alpha"), mk("s4", "Delta"), mk("s3", "Gamma", "Zed")];

type Props = Omit<Parameters<typeof AddSongsPicker>[0], "ticks">;
/** The ticks and the search are held outside the picker, which goes away with its sheet. */
function Picker(props: Props) {
  return <AddSongsPicker {...props} ticks={useTicks()} />;
}
const tick = (name: string) => fireEvent.click(screen.getByRole("checkbox", { name }));

const setlistOfSongs = (n: number): SetlistItem[] =>
  Array.from({ length: n }, (_, i) => ({ type: "song", songId: `in${i}` }));

function setup(props: { busy?: boolean; setlist?: SetlistItem[] } = {}) {
  const onAdd = vi.fn();
  const view = render(<Picker songs={songs} setlist={props.setlist ?? []} busy={props.busy ?? false} onAdd={onAdd} />);
  return { onAdd, ...view };
}

describe("AddSongsPicker", () => {
  it("filters by title or artist", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "gam" } });
    expect(screen.getByRole("checkbox", { name: "Gamma — Key: A" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Alpha — Key: A" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "zed" } });
    expect(screen.getByRole("checkbox", { name: "Gamma — Key: A" })).toBeInTheDocument();
  });

  it('finds "Señorita" when "senorita" is typed', () => {
    render(<Picker songs={[mk("s1", "Alpha"), mk("s2", "Se\u00f1orita")]} setlist={[]} busy={false} onAdd={() => {}} />);
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "senorita" } });
    expect(screen.getByRole("checkbox", { name: "Se\u00f1orita — Key: A" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Alpha — Key: A" })).not.toBeInTheDocument();
  });

  it("adds the ticked songs in the order they were ticked", () => {
    const { onAdd } = setup();
    fireEvent.click(screen.getByRole("checkbox", { name: "Gamma — Key: A" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Delta — Key: A" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 2 songs" }));
    expect(onAdd).toHaveBeenCalledWith(["s3", "s4"]);
  });

  it("keeps a ticked song ticked after the search text changes", () => {
    setup();
    fireEvent.click(screen.getByRole("checkbox", { name: "Gamma — Key: A" }));
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "alp" } });
    expect(screen.getByRole("button", { name: "Add 1 song" })).not.toHaveAttribute("aria-disabled");
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "" } });
    expect(screen.getByRole("checkbox", { name: "Gamma — Key: A" })).toBeChecked();
  });

  it("is disabled when nothing is ticked", () => {
    setup();
    expect(screen.getByRole("button", { name: "Add songs" })).toHaveAttribute("aria-disabled", "true");
  });

  it("is disabled while busy", () => {
    setup({ busy: true });
    fireEvent.click(screen.getByRole("checkbox", { name: "Gamma — Key: A" }));
    expect(screen.getByRole("button", { name: "Add 1 song" })).toHaveAttribute("aria-disabled", "true");
  });

  it("adds nothing while the ticked songs don't fit in the setlist, and says how many to untick", () => {
    const { onAdd } = setup({ setlist: setlistOfSongs(98) });
    for (const name of ["Alpha — Key: A", "Delta — Key: A", "Gamma — Key: A"]) fireEvent.click(screen.getByRole("checkbox", { name }));
    expect(screen.getByRole("status")).toHaveTextContent("Only 2 more songs fit in this setlist. Untick 1 to go on.");
    expect(screen.getByRole("button", { name: "Add 3 songs" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("checkbox", { name: "Alpha — Key: A" })).toBeChecked();

    fireEvent.click(screen.getByRole("checkbox", { name: "Alpha — Key: A" }));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("button", { name: "Add 2 songs" }));
    expect(onAdd).toHaveBeenCalledWith(["s4", "s3"]);
  });

  it("clears the selection and the search after adding", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "gam" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Gamma — Key: A" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    expect(screen.getByLabelText("Find songs to add")).toHaveValue("");
    expect(screen.getByRole("checkbox", { name: "Gamma — Key: A" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Add songs" })).toHaveAttribute("aria-disabled", "true");
  });

  it("says so when every song is already in the setlist", () => {
    render(<Picker songs={[]} setlist={[]} busy={false} onAdd={() => {}} />);
    expect(screen.getByText("Every song is already in the setlist.")).toBeInTheDocument();
  });
  it("marks songs with no chords yet, but not older copies that don't say", () => {
    render(
      <Picker
        songs={[{ ...mk("a", "Empty"), hasChords: false }, { ...mk("b", "Full"), hasChords: true }, mk("c", "Old")]}
        setlist={[]}
        busy={false}
        onAdd={vi.fn(async () => true)}
      />,
    );
    expect(screen.getAllByText("No chords yet")).toHaveLength(1);
    expect(screen.getByText("No chords yet").closest("label")).toHaveTextContent("EmptyNo chords yet — Key: A");
  });

  it("drops a tick from a song that is no longer there to add", () => {
    const onAdd = vi.fn();
    const picker = (of: typeof songs) => <Picker songs={of} setlist={[]} busy={false} onAdd={onAdd} />;
    const view = render(picker(songs));
    tick("Alpha — Key: A");
    tick("Gamma — Key: A");
    view.rerender(picker(songs.filter((s) => s.id !== "s1")));
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    expect(onAdd).toHaveBeenCalledWith(["s3"]);
  });
});
