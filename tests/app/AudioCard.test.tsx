import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import AudioCard, { VOLUME_KEY } from "../../src/app/components/AudioCard";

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
