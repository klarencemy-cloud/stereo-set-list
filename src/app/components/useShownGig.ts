import { useEffect, useState } from "react";
import { setlistOf, songIdsOf } from "../../shared/setlist";
import { toSongSummary } from "../../shared/song";
import type { Gig, GigInput, Song, SongSummary } from "../../shared/types";
import { api } from "../api";
import { changeList, peekList, refreshList, withRow } from "../listCache";
import { loadGigAndSongs, peekGigAndSongs, rememberGig } from "../songCache";
import { useOtherHq } from "./useOtherHq";
import { useShownRecord } from "./useShownRecord";

/** The gig a page shows and saves pieces of (useShownRecord), with every song this phone knows. `held` is for that. */
export function useShownGig(id: string, held: boolean) {
  const [songs, setSongs] = useState<SongSummary[]>(() => peekList("songs") ?? []);
  const shown = useShownRecord<Gig, Partial<GigInput>>(id, {
    peek: (gigId) => peekGigAndSongs(gigId)?.[0],
    load: async (gigId) => {
      const [g, s] = await loadGigAndSongs(gigId);
      setSongs(s);
      return g;
    },
    save: api.updateGig,
    remember: rememberGig,
    held,
    loadFailed: "Could not load this gig.",
    elsewhere: useOtherHq("gigs"),
  });
  const gig = shown.record;
  // The whole setlist, which is what edits start from and what is saved. A page shows only the songs this phone knows;
  // any other is one its songs list hasn't caught up with (the server takes deleted songs out), so it is never dropped.
  const setlist = gig ? setlistOf(gig) : [];
  const byId = new Map(songs.map((s) => [s.id, s]));
  const items = setlist.filter((item) => item.type === "break" || byId.has(item.songId));
  // Songs a bandmate's setlist names that this phone doesn't know yet.
  const unknownSongs = songIdsOf(setlist).some((songId) => !byId.has(songId));

  /** A bandmate's setlist may have songs this page hasn't loaded yet. */
  function refreshSongs() {
    refreshList("songs").then(setSongs, () => {});
  }

  // Their version can also show by itself, after a save that failed, without the songs list that a load brings.
  useEffect(() => {
    if (unknownSongs) refreshSongs();
  }, [gig?.updatedAt]);

  /** Songs the server just made or found: known here at once, and on the gig's page, which may open next. */
  function addSongs(added: Song[]) {
    const withAdded = (rows: SongSummary[]) => added.map(toSongSummary).reduce(withRow, rows);
    setSongs(withAdded);
    changeList("songs", withAdded);
  }

  return { shown, gig, songs, byId, setlist, items, unknownSongs, refreshSongs, addSongs };
}
