import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import AddSongsPicker from "../../src/app/components/AddSongsPicker";

const mk = (id: string, title: string, artist = "Band") => ({
  id, title, artist, sourceUrl: null, originalKey: "A", bandKey: "A", capo: 0, bpm: null, beatsPerBar: null, updatedAt: "x",
});
const songs = [mk("s1", "Alpha"), mk("s4", "Delta"), mk("s3", "Gamma", "Zed")];

function setup(props: { busy?: boolean } = {}) {
  const onAdd = vi.fn();
  const view = render(<AddSongsPicker songs={songs} busy={props.busy ?? false} onAdd={onAdd} />);
  return { onAdd, ...view };
}

describe("AddSongsPicker", () => {
  it("filters by title or artist", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "gam" } });
    expect(screen.getByRole("checkbox", { name: "Gamma — A" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Alpha — A" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "zed" } });
    expect(screen.getByRole("checkbox", { name: "Gamma — A" })).toBeInTheDocument();
  });

  it('finds "Señorita" when "senorita" is typed', () => {
    render(<AddSongsPicker songs={[mk("s1", "Alpha"), mk("s2", "Se\u00f1orita")]} busy={false} onAdd={() => {}} />);
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "senorita" } });
    expect(screen.getByRole("checkbox", { name: "Se\u00f1orita — A" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Alpha — A" })).not.toBeInTheDocument();
  });

  it("adds the ticked songs in the order they were ticked", () => {
    const { onAdd } = setup();
    fireEvent.click(screen.getByRole("checkbox", { name: "Gamma — A" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Delta — A" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 2 songs" }));
    expect(onAdd).toHaveBeenCalledWith(["s3", "s4"]);
  });

  it("keeps a ticked song ticked after the search text changes", () => {
    setup();
    fireEvent.click(screen.getByRole("checkbox", { name: "Gamma — A" }));
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "alp" } });
    expect(screen.getByRole("button", { name: "Add 1 song" })).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "" } });
    expect(screen.getByRole("checkbox", { name: "Gamma — A" })).toBeChecked();
  });

  it("is disabled when nothing is ticked", () => {
    setup();
    expect(screen.getByRole("button", { name: "Add songs" })).toBeDisabled();
  });

  it("is disabled while busy", () => {
    setup({ busy: true });
    fireEvent.click(screen.getByRole("checkbox", { name: "Gamma — A" }));
    expect(screen.getByRole("button", { name: "Add 1 song" })).toBeDisabled();
  });

  it("clears the selection and the search after adding", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Find songs to add"), { target: { value: "gam" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Gamma — A" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    expect(screen.getByLabelText("Find songs to add")).toHaveValue("");
    expect(screen.getByRole("checkbox", { name: "Gamma — A" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Add songs" })).toBeDisabled();
  });

  it("says so when every song is already in the setlist", () => {
    render(<AddSongsPicker songs={[]} busy={false} onAdd={() => {}} />);
    expect(screen.getByText("Every song is already in the setlist.")).toBeInTheDocument();
  });
  it("marks songs with no chords yet, but not older copies that don't say", () => {
    render(
      <AddSongsPicker
        songs={[{ ...mk("a", "Empty"), hasChords: false }, { ...mk("b", "Full"), hasChords: true }, mk("c", "Old")]}
        busy={false}
        onAdd={vi.fn(async () => true)}
      />,
    );
    expect(screen.getAllByText("No chords yet")).toHaveLength(1);
    expect(screen.getByText("No chords yet").closest("label")).toHaveTextContent("Empty — A");
  });
});
