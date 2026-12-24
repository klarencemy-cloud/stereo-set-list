import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import AudioCard, { COULD_NOT_PLAY, VOLUME_KEY } from "../../src/app/components/AudioCard";

const audio = () => document.querySelector("audio") as HTMLAudioElement;

beforeEach(() => localStorage.clear());

describe("AudioCard volume", () => {
  it("has a volume slider that sets the song's volume, at full to begin with", () => {
    render(<AudioCard label="Recording" url="blob:a" onClose={vi.fn()} />);
    const volume = screen.getByRole("slider", { name: "Volume" });
    expect(volume).toHaveValue("1");
    fireEvent.change(volume, { target: { value: "0.4" } });
    expect(audio().volume).toBeCloseTo(0.4);
  });

  it("remembers the volume on this device for the next song", () => {
    const { unmount } = render(<AudioCard label="Recording" url="blob:a" onClose={vi.fn()} />);
    fireEvent.change(screen.getByRole("slider", { name: "Volume" }), { target: { value: "0.3" } });
    unmount();
    render(<AudioCard label="Now playing" title={<strong>Other</strong>} url="blob:b" onClose={vi.fn()} />);
    expect(screen.getByRole("slider", { name: "Volume" })).toHaveValue("0.3");
    expect(audio().volume).toBeCloseTo(0.3);
  });

  it("mutes and unmutes, keeping the volume", () => {
    render(<AudioCard label="Recording" url="blob:a" onClose={vi.fn()} />);
    fireEvent.change(screen.getByRole("slider", { name: "Volume" }), { target: { value: "0.6" } });
    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    expect(audio().muted).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Unmute" }));
    expect(audio().muted).toBe(false);
    expect(audio().volume).toBeCloseTo(0.6);
  });

  it("a new song starts with sound, even after the last one was muted", () => {
    const { rerender } = render(<AudioCard label="Now playing" url="blob:a" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    rerender(<AudioCard label="Now playing" url="blob:b" onClose={vi.fn()} />);
    expect(audio().muted).toBe(false);
    expect(screen.getByRole("button", { name: "Mute" })).toBeInTheDocument();
  });

  it("keeps the volume under the app's own name on this device", () => {
    render(<AudioCard label="Recording" url="blob:a" onClose={vi.fn()} />);
    fireEvent.change(screen.getByRole("slider", { name: "Volume" }), { target: { value: "0.7" } });
    expect(JSON.parse(localStorage.getItem(VOLUME_KEY) ?? "null")).toBe(0.7);
  });

  it("moving the slider up unmutes", () => {
    render(<AudioCard label="Recording" url="blob:a" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    fireEvent.change(screen.getByRole("slider", { name: "Volume" }), { target: { value: "0.5" } });
    expect(audio().muted).toBe(false);
  });
});

describe("AudioCard when the recording couldn't be fetched", () => {
  it("Resume fetches it again and clears the message (play alone does nothing on a failed player)", async () => {
    const load = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    try {
      render(<AudioCard label="Recording" url="/api/hq/h1/tracks/t1/audio" onClose={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "Resume" }));
      expect(load).not.toHaveBeenCalled();
      fireEvent.error(audio());
      expect(screen.getByRole("alert")).toHaveTextContent(COULD_NOT_PLAY);
      play.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Resume" }));
      expect(load).toHaveBeenCalledTimes(1);
      expect(play).toHaveBeenCalledTimes(1);
      expect(load.mock.invocationCallOrder[0]).toBeLessThan(play.mock.invocationCallOrder[0]);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      // Still no signal: it says so again.
      fireEvent.error(audio());
      expect(screen.getByRole("alert")).toHaveTextContent(COULD_NOT_PLAY);
    } finally {
      load.mockRestore();
      play.mockRestore();
    }
  });

  it("goes on from where it stopped", () => {
    const load = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    try {
      render(<AudioCard label="Recording" url="/api/hq/h1/tracks/t1/audio" onClose={vi.fn()} />);
      Object.defineProperty(audio(), "currentTime", { configurable: true, writable: true, value: 42 });
      fireEvent.timeUpdate(audio());
      fireEvent.error(audio());
      fireEvent.click(screen.getByRole("button", { name: "Resume" }));
      // Loading starts the player over; once it knows the song, it moves on to where it was.
      audio().currentTime = 0;
      fireEvent.timeUpdate(audio());
      // Still no signal the first time: the place is kept for the next try.
      fireEvent.error(audio());
      fireEvent.click(screen.getByRole("button", { name: "Resume" }));
      fireEvent.loadedMetadata(audio());
      expect(audio().currentTime).toBe(42);
    } finally {
      load.mockRestore();
      play.mockRestore();
    }
  });
});
