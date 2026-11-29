import { describe, expect, it } from "vitest";
import { fullSongRoute, isSpotifyShortLink, spotifyEmbedUrl, spotifyLoginUrl, spotifyTrackIdFrom, spotifyTrackUrl } from "../../src/shared/spotify";

const ID = "4uLU6hMCjMI75M1A2tKUQC";

describe("spotifyTrackIdFrom", () => {
  it("accepts a Spotify track link in the forms Spotify shares", () => {
    for (const link of [
      `https://open.spotify.com/track/${ID}`,
      `https://open.spotify.com/track/${ID}?si=1a2b3c4d5e`,
      `https://open.spotify.com/intl-de/track/${ID}`,
      `https://open.spotify.com/intl-pt-br/track/${ID}/`,
      `https://open.spotify.com/embed/track/${ID}`,
      `  https://open.spotify.com/track/${ID}  `,
      `spotify:track:${ID}`,
    ]) {
      expect(spotifyTrackIdFrom(link), link).toBe(ID);
    }
  });

  it("rejects albums, playlists, artists, other sites and look-alike hosts", () => {
    for (const link of [
      `https://open.spotify.com/album/${ID}`,
      `https://open.spotify.com/playlist/${ID}`,
      `https://open.spotify.com/artist/${ID}`,
      `spotify:album:${ID}`,
      `http://open.spotify.com/track/${ID}`,
      `https://open.spotify.com.evil.com/track/${ID}`,
      `https://www.youtube.com/watch?v=${ID}`,
      "https://open.spotify.com/track/short",
      `https://open.spotify.com/track/${ID}/extra`,
      "not a link",
      "",
    ]) {
      expect(spotifyTrackIdFrom(link), link).toBeNull();
    }
  });
});

describe("isSpotifyShortLink", () => {
  it("spots the short links Spotify's phone apps share", () => {
    for (const link of ["https://spotify.link/AbC123xYz", "  https://spotify.link/AbC123xYz?x=1  ", "https://spotify.app.link/AbC123"]) {
      expect(isSpotifyShortLink(link), link).toBe(true);
      // Still not a track id: a short link only says which song once Spotify is asked.
      expect(spotifyTrackIdFrom(link), link).toBeNull();
    }
  });

  it("leaves full links, look-alike hosts and other text alone", () => {
    for (const link of [
      `https://open.spotify.com/track/${ID}`,
      "https://spotify.link.evil.com/AbC",
      "https://evilspotify.link/AbC",
      "http://spotify.link/AbC123xYz",
      "spotify.link/AbC123xYz",
      "",
    ]) {
      expect(isSpotifyShortLink(link), link).toBe(false);
    }
  });
});

describe("Spotify addresses", () => {
  it("builds the track page and the embedded player for a track", () => {
    expect(spotifyTrackUrl(ID)).toBe(`https://open.spotify.com/track/${ID}`);
    expect(spotifyEmbedUrl(ID)).toBe(`https://open.spotify.com/embed/track/${ID}`);
  });
});

describe("spotifyLoginUrl", () => {
  it("opens Spotify's own login page, which comes back to the track's page", () => {
    expect(spotifyLoginUrl(ID)).toBe(
      `https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F${ID}`,
    );
  });
});

describe("fullSongRoute", () => {
  const UA = {
    chrome:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    edge:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
    chromeMac:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    safariMac:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    firefox: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    firefoxMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0",
    iphone:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    iphoneChrome:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
    android:
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    // An iPad asks for desktop sites, so it says it is a Mac; only its touch screen gives it away.
    ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  };

  it("sends a phone or tablet to the Spotify app, whatever its browser", () => {
    for (const ua of [UA.iphone, UA.iphoneChrome, UA.android, UA.ipad]) {
      expect(fullSongRoute({ touch: true, userAgent: ua }), ua).toBe("app");
    }
  });

  it("offers a Chrome or Edge laptop the Spotify login, which its player can use", () => {
    for (const ua of [UA.chrome, UA.edge, UA.chromeMac]) {
      expect(fullSongRoute({ touch: false, userAgent: ua }), ua).toBe("login");
    }
  });

  it("sends a Safari or Firefox laptop to spotify.com, as its player can't see the login", () => {
    for (const ua of [UA.safariMac, UA.firefox, UA.firefoxMac]) {
      expect(fullSongRoute({ touch: false, userAgent: ua }), ua).toBe("web");
    }
  });
});
