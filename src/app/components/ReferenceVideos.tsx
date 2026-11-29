import { useState } from "react";
import type { ReferenceVideo } from "../../shared/types";
import { youtubeEmbedUrl, youtubeWatchUrl } from "../../shared/youtube";
import ExternalLink from "./ExternalLink";
import { useOnline } from "./useOnline";

/** A video's name on its chip: its title, or its place in the list when nobody gave it one. */
const nameOf = (v: ReferenceVideo, i: number) => v.title || `Reference video ${i + 1}`;

/**
 * A song's reference videos, in YouTube's own player. It starts as a closed bar, so the chords stay near
 * the top and YouTube isn't loaded until someone wants it; opened, it plays the first video, and chips
 * switch to the others.
 */
export default function ReferenceVideos({ videos }: { videos: ReferenceVideo[] }) {
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(0);
  const current = videos[Math.min(picked, videos.length - 1)];
  if (!online) {
    return <p className="muted reference-videos">Reference video: needs internet.</p>;
  }
  return (
    <div className="reference-videos">
      <button type="button" className="reference-videos-bar" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? "▾" : "▶"} Reference video{videos.length > 1 ? `s (${videos.length})` : ""}
      </button>
      {open && (
        <>
          {videos.length > 1 && (
            <div className="reference-video-chips">
              {videos.map((v, i) => (
                <button
                  key={v.videoId}
                  type="button"
                  className="pill"
                  aria-pressed={v === current}
                  onClick={() => setPicked(i)}
                >
                  {nameOf(v, i)}
                </button>
              ))}
            </div>
          )}
          <iframe
            title="Reference video on YouTube"
            src={youtubeEmbedUrl(current)}
            width="100%"
            loading="lazy"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
          />
          {/* Always under the player: a video whose owner turned off embedding still plays on YouTube itself.
              Hidden with the player while the bar is closed, since there is no video showing to open. */}
          <ExternalLink href={youtubeWatchUrl(current)}>Watch on YouTube</ExternalLink>
        </>
      )}
    </div>
  );
}
