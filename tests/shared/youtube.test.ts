import { describe, expect, it } from "vitest";
import { youtubeEmbedUrl, youtubeVideoFrom, youtubeWatchUrl } from "../../src/shared/youtube";

const ID = "dQw4w9WgXcQ";

describe("youtubeVideoFrom", () => {
  it("accepts a YouTube video link in the forms YouTube shares", () => {
    for (const link of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?v=${ID}&list=PL123&index=2`,
      `https://m.youtube.com/watch?v=${ID}`,
      `https://music.youtube.com/watch?v=${ID}&si=abc`,
      `https://youtu.be/${ID}`,
      `https://youtu.be/${ID}?si=xyz`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
      `https://youtube-nocookie.com/embed/${ID}`,
      `  https://www.youtube.com/watch?v=${ID}  `,
    ]) {
      expect(youtubeVideoFrom(link), link).toEqual({ videoId: ID, start: 0 });
    }
  });

  it("rejects playlists, channels, other sites and look-alike hosts", () => {
    for (const link of [
      "https://www.youtube.com/playlist?list=PL1234567890",
      "https://www.youtube.com/@TheCure",
      "https://www.youtube.com/channel/UC1234567890",
      "https://www.youtube.com/watch?list=PL123",
      `http://www.youtube.com/watch?v=${ID}`,
      `https://www.youtube.com.evil.com/watch?v=${ID}`,
      `https://evil.com/watch?v=${ID}`,
      "https://www.youtube.com/watch?v=short",
      `https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC`,
      ID,
      "",
    ]) {
      expect(youtubeVideoFrom(link), link).toBeNull();
    }
  });

  it("keeps the start time a shared link carries", () => {
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=95`)).toEqual({ videoId: ID, start: 95 });
    expect(youtubeVideoFrom(`https://www.youtube.com/watch?v=${ID}&t=95s`)).toEqual({ videoId: ID, start: 95 });
    expect(youtubeVideoFrom(`https://www.youtube.com/watch?v=${ID}&t=1m35s`)).toEqual({ videoId: ID, start: 95 });
    expect(youtubeVideoFrom(`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`)).toEqual({ videoId: ID, start: 3723 });
    expect(youtubeVideoFrom(`https://www.youtube.com/embed/${ID}?start=40`)).toEqual({ videoId: ID, start: 40 });
  });

  it("reads a start time written with a fraction or as a clock, to the whole second", () => {
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=95.5`)).toEqual({ videoId: ID, start: 95 });
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=95.9s`)).toEqual({ videoId: ID, start: 95 });
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=1m35.5s`)).toEqual({ videoId: ID, start: 95 });
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=1:35`)).toEqual({ videoId: ID, start: 95 });
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=0:05`)).toEqual({ videoId: ID, start: 5 });
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=1:02:03`)).toEqual({ videoId: ID, start: 3723 });
  });

  it("starts from the beginning when the start time can't be read", () => {
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=soon`)).toEqual({ videoId: ID, start: 0 });
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=-5`)).toEqual({ videoId: ID, start: 0 });
    // Not a clock: seconds past 59, or too many parts.
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=1:75`)).toEqual({ videoId: ID, start: 0 });
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=1:2:3:4`)).toEqual({ videoId: ID, start: 0 });
    expect(youtubeVideoFrom(`https://youtu.be/${ID}?t=.5`)).toEqual({ videoId: ID, start: 0 });
  });
});

describe("YouTube links the site builds", () => {
  it("embeds without YouTube's tracking cookies, playing inline on phones, from the start time", () => {
    expect(youtubeEmbedUrl({ videoId: ID, start: 0 })).toBe(`https://www.youtube-nocookie.com/embed/${ID}?playsinline=1&rel=0`);
    expect(youtubeEmbedUrl({ videoId: ID, start: 95 })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?playsinline=1&rel=0&start=95`,
    );
  });

  it("opens the video on YouTube at the same start time", () => {
    expect(youtubeWatchUrl({ videoId: ID, start: 0 })).toBe(`https://www.youtube.com/watch?v=${ID}`);
    expect(youtubeWatchUrl({ videoId: ID, start: 95 })).toBe(`https://www.youtube.com/watch?v=${ID}&t=95s`);
  });
});
