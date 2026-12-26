import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import BeatDisplay from "../../src/app/components/BeatDisplay";
import SongMetronome from "../../src/app/components/SongMetronome";
import { useQuestion } from "../../src/app/components/useQuestion";
import { METRONOME_KEY } from "../../src/app/components/Metronome";
import type { Song } from "../../src/shared/types";
import { answer, asked, waysToSayNo } from "./question";

const song: Song = {
  id: "s1", title: "Song", artist: "Band", sourceUrl: null, originalKey: "C", bandKey: "C", capo: 0, content: "",
  bpm: 96, beatsPerBar: 3, updatedAt: "x",
};

/** A looped bar the fake context was asked to play. */
interface FakeLoop {
  loop: boolean;
  loopEnd: number;
  when?: number;
  stoppedAt?: number;
}

/** A stand-in AudioContext that records the looped bars booked. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  currentTime = 0;
  sampleRate = 48000;
  destination = {};
  loops: FakeLoop[] = [];
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  resume = vi.fn(async () => {});
  suspend = vi.fn(async () => {});
  close = vi.fn(async () => {});
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { length, getChannelData: () => data };
  }
  createBufferSource() {
    const node: FakeLoop & Record<string, unknown> = {
      loop: false,
      loopEnd: 0,
      connect: (n: unknown) => n,
      start: (when: number) => {
        node.when = when;
        this.loops.push(node);
      },
      stop: (at: number) => {
        node.stoppedAt = at;
      },
    };
    return node;
  }
}

const onSaveTempo = vi.fn(async (_t: { bpm: number; beatsPerBar: number }) => true);
const bpm = () => document.querySelector(".metro-bpm")!.textContent;
const save = () => screen.queryByRole("button", { name: "Save as song tempo" });

/** The panel on a page that shows its question, as the song page does. */
function Panel({ song: s, saving = false, onRunning }: { song: Song; saving?: boolean; onRunning?: (r: boolean) => void }) {
  const question = useQuestion(s.id);
  return (
    <>
      <SongMetronome song={s} ask={question.ask} onSaveTempo={onSaveTempo} saving={saving} onRunning={onRunning} />
      {question.sheet}
    </>
  );
}

function renderPanel(s: Song = song, extra: { saving?: boolean; onRunning?: (r: boolean) => void } = {}) {
  return render(<Panel song={s} {...extra} />);
}

beforeEach(() => {
  localStorage.clear();
  onSaveTempo.mockClear();
  FakeAudioContext.instances = [];
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SongMetronome", () => {
  it("starts from the song's tempo", () => {
    renderPanel();
    expect(bpm()).toBe("96");
    expect(screen.getByRole("button", { name: "3" })).toHaveAttribute("aria-pressed", "true");
    expect(save()).toBeNull();
  });

  it("starts at 120 / 4 when the song has none, never at the Tools tempo, and doesn't offer it as the song's until it is chosen", () => {
    localStorage.setItem(METRONOME_KEY, JSON.stringify({ bpm: 88, beatsPerBar: 5 }));
    renderPanel({ ...song, bpm: null, beatsPerBar: null });
    expect(bpm()).toBe("120");
    expect(screen.getByRole("button", { name: "4" })).toHaveAttribute("aria-pressed", "true");
    expect(save()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(save()).not.toBeNull();
  });

  it("treats a song copy with the tempo fields missing as no tempo", () => {
    const { bpm: _b, beatsPerBar: _p, ...old } = song;
    localStorage.setItem(METRONOME_KEY, JSON.stringify({ bpm: 88, beatsPerBar: 4 }));
    renderPanel(old as Song);
    expect(bpm()).toBe("120");
  });

  it("plays on this phone only: a looped bar at the song's tempo, with no network calls, until Stop", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const onRunning = vi.fn();
    renderPanel(song, { onRunning });
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    const loop = FakeAudioContext.instances[0].loops[0];
    expect(loop.loopEnd).toBeCloseTo((3 * 60) / 96);
    expect(onRunning).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(loop.stoppedAt).toBeDefined();
    expect(onRunning).toHaveBeenLastCalledWith(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("saves the tempo on screen as the song's, once it differs", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Faster" }));
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    fireEvent.click(save()!);
    expect(onSaveTempo).toHaveBeenCalledWith({ bpm: 97, beatsPerBar: 4 });
  });

  it("leaves the Tools metronome's tempo alone: each song has its own", () => {
    localStorage.setItem(METRONOME_KEY, JSON.stringify({ bpm: 88, beatsPerBar: 5 }));
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Faster" }));
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(JSON.parse(localStorage.getItem(METRONOME_KEY)!)).toEqual({ bpm: 88, beatsPerBar: 5 });
  });

  it("hides Save as song tempo when the tempo is back to the song's", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Faster" }));
    expect(save()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Slower" }));
    expect(save()).toBeNull();
  });

  it("disables Save as song tempo while the song is saving", () => {
    renderPanel(song, { saving: true });
    fireEvent.click(screen.getByRole("button", { name: "Faster" }));
    expect(save()).toBeDisabled();
  });

  describe("when the song's tempo changes while the panel is open", () => {
    const panel = (s: Song) => <Panel song={s} />;

    it.each([
      ["chosen before it", { bpm: 140 }, true],
      ["only played after it", { bpm: 140 }, false],
      ["chosen before new beats per bar", { beatsPerBar: 4 }, true],
      ["chosen before it was taken away", { bpm: null }, true],
    ])("asks before a tempo %s replaces it", async (_when, theirs, first) => {
      const { rerender } = render(panel(song));
      if (first) fireEvent.click(screen.getByRole("button", { name: "Faster" }));
      rerender(panel({ ...song, ...theirs, updatedAt: "y" }));
      if (!first) fireEvent.click(screen.getByRole("button", { name: "Start" }));
      for (const no of waysToSayNo("Cancel")) {
        fireEvent.click(save()!);
        expect(asked()).toBe("The song's tempo has changed since you chose yours. Replace it?Replace tempoCancel");
        await no();
        expect(asked()).toBeNull();
      }
      expect(onSaveTempo).not.toHaveBeenCalled();

      // Said yes, and it failed: that answer still counts for this tempo.
      onSaveTempo.mockResolvedValueOnce(false);
      fireEvent.click(save()!);
      await answer("Replace tempo");
      await act(async () => void fireEvent.click(save()!));
      expect(onSaveTempo).toHaveBeenCalledTimes(2);
      expect(asked()).toBeNull();
    });

    it("puts the focus on the metronome once the tempo is replaced and its button is gone", async () => {
      const { rerender } = render(panel(song));
      fireEvent.click(screen.getByRole("button", { name: "Faster" }));
      rerender(panel({ ...song, bpm: 140, updatedAt: "y" }));
      save()!.focus();
      fireEvent.click(save()!);
      await answer("Replace tempo");
      rerender(panel({ ...song, bpm: 97, updatedAt: "z" }));
      expect(save()).toBeNull();
      expect(screen.getByRole("region", { name: "Metronome" })).toHaveFocus();
    });

    it("doesn't ask about the tempo this phone saved itself, or a change to something else", async () => {
      const { rerender } = render(panel(song));
      fireEvent.click(screen.getByRole("button", { name: "Faster" }));
      await act(async () => void fireEvent.click(save()!));
      rerender(panel({ ...song, bpm: 97, bandKey: "D", updatedAt: "y" }));
      fireEvent.click(screen.getByRole("button", { name: "Faster" }));
      await act(async () => void fireEvent.click(save()!));
      expect(onSaveTempo).toHaveBeenLastCalledWith({ bpm: 98, beatsPerBar: 3 });
      expect(asked()).toBeNull();
    });
  });

  it("starts fresh for another song: its tempo, and the previous song's sound stopped", () => {
    const { rerender } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    const loop = FakeAudioContext.instances[0].loops[0];
    rerender(<Panel song={{ ...song, id: "s2", bpm: 140, beatsPerBar: 4 }} />);
    expect(loop.stoppedAt).toBeDefined();
    expect(bpm()).toBe("140");
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
  });
});

describe("BeatDisplay above 180 BPM", () => {
  it("flashes on the bar's first beat only; the dots still show every beat", () => {
    const { container, rerender } = render(<BeatDisplay bpm={200} beatsPerBar={4} beat={{ index: 0, n: 1 }} />);
    expect(container.querySelector(".metro-flash")).toHaveClass("on", "accent");
    rerender(<BeatDisplay bpm={200} beatsPerBar={4} beat={{ index: 1, n: 2 }} />);
    expect(container.querySelector(".metro-flash")).not.toHaveClass("on");
    expect(container.querySelectorAll(".metro-dot")[1]).toHaveClass("lit");
    rerender(<BeatDisplay bpm={120} beatsPerBar={4} beat={{ index: 1, n: 3 }} />);
    expect(container.querySelector(".metro-flash")).toHaveClass("on");
  });
});
