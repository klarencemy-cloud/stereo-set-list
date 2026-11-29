import { useState } from "react";
import { fullSongRoute, spotifyEmbedUrl, spotifyLoginUrl, spotifyTrackUrl, type FullSongRoute } from "../../shared/spotify";
import ExternalLink from "./ExternalLink";
import { useOnline } from "./useOnline";

/** A phone or tablet: its main pointer is a finger. A laptop with a touch screen still counts as a laptop. */
function thisDevicesRoute(): FullSongRoute {
  const touch = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  return fullSongRoute({ touch, userAgent: navigator.userAgent });
}

/**
 * Plays a song's original recording in Spotify's own player. The player plays only a preview unless
 * this browser is logged into spotify.com, and on a phone it always does, so the links underneath show
 * this device its own way to hear the full song.
 */
export default function OriginalRecording({ spotifyTrackId }: { spotifyTrackId: string }) {
  const online = useOnline();
  // Logging in happens in Spotify's own tab, which this page can't see, so it offers a reload afterwards.
  const [wentToLogIn, setWentToLogIn] = useState(false);
  // A new key gives a fresh player, which asks Spotify again whether this browser is logged in.
  const [playerLoads, setPlayerLoads] = useState(0);
  if (!online) {
    return <p className="muted original-recording">Original recording: needs internet.</p>;
  }
  const route = thisDevicesRoute();
  const trackUrl = spotifyTrackUrl(spotifyTrackId);
  return (
    <div className="original-recording">
      <iframe
        key={playerLoads}
        title="Original recording on Spotify"
        src={spotifyEmbedUrl(spotifyTrackId)}
        width="100%"
        height="152"
        loading="lazy"
        // encrypted-media is what lets a logged-in listener hear the full song rather than a preview.
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
      />
      {route === "app" ? (
        <ExternalLink href={trackUrl}>Play the full song in the Spotify app</ExternalLink>
      ) : route === "web" ? (
        <p className="full-song-hint">
          Your browser only plays a preview here.{" "}
          <ExternalLink href={trackUrl}>Play the full song on spotify.com</ExternalLink>
        </p>
      ) : (
        <div className="full-song-links">
          <ExternalLink href={trackUrl}>Open in Spotify</ExternalLink>
          <span className="full-song-login">
            <ExternalLink href={spotifyLoginUrl(spotifyTrackId)} onClick={() => setWentToLogIn(true)}>
              Log in to Spotify to hear the full song
            </ExternalLink>
            {wentToLogIn && (
              <button
                type="button"
                onClick={() => {
                  setPlayerLoads((n) => n + 1);
                  setWentToLogIn(false);
                }}
              >
                Logged in? Reload the player
              </button>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
