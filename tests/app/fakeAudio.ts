import { onTestFinished, vi } from "vitest";

/** Clicks that were booked: one bar, looped. When they start, how far into the bar, its length, and when they stop. */
export interface BookedBar {
  loop: boolean;
  loopEnd: number;
  when?: number;
  offset?: number;
  stoppedAt?: number;
}

/** A stand-in AudioContext, whose clock the tests move themselves. */
export class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  currentTime = 0;
  sampleRate = 48000;
  destination = {};
  state = "running";
  loops: BookedBar[] = [];
  /** What the microphone hears. */
  input: Float32Array | null = null;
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
    const bar: BookedBar = { loop: false, loopEnd: 0 };
    return Object.assign(bar, {
      connect: (n: unknown) => n,
      start: (when: number, offset: number) => {
        Object.assign(bar, { when, offset });
        this.loops.push(bar);
      },
      stop: (at: number) => void (bar.stoppedAt = at),
    });
  }
  createAnalyser() {
    return {
      fftSize: 2048,
      getFloatTimeDomainData: (buf: Float32Array) => {
        if (this.input) buf.set(this.input.subarray(0, buf.length));
        else buf.fill(0);
      },
    };
  }
  createMediaStreamSource() {
    return { connect: () => {} };
  }
}

/** Gives the browser the stand-in until the test ends, with none made yet. */
export function fakeAudio(): void {
  const browser = window as unknown as { AudioContext?: unknown };
  FakeAudioContext.instances = [];
  browser.AudioContext = FakeAudioContext;
  onTestFinished(() => void delete browser.AudioContext);
}
