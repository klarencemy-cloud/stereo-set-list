import { api } from "./api";
import { Told } from "./components/useSure";
import { hqAddress } from "./hq";
import { CHUNK_SIZE, MAX_AUDIO_BYTES } from "../shared/types";
import type { Track } from "../shared/types";

export async function uploadTrack(
  file: File,
  title: string,
  onProgress: (fraction: number) => void,
): Promise<Track> {
  const isMp3 = file.type === "audio/mpeg" || file.name.toLowerCase().endsWith(".mp3");
  if (!isMp3) throw new Told("Only mp3 files");
  if (file.size > MAX_AUDIO_BYTES) throw new Told("That file is over 25 MB");

  onProgress(0);
  const track = await api.createTrack(title, file.size);
  try {
    for (let n = 0; n < track.parts; n++) {
      await api.putTrackPart(track.id, n, file.slice(n * CHUNK_SIZE, (n + 1) * CHUNK_SIZE));
      onProgress((n + 1) / track.parts);
    }
  } catch (e) {
    // Best effort: remove the half-uploaded track (it is hidden from the list anyway).
    await api.deleteTrack(track.id).catch(() => {});
    throw e;
  }
  return { ...track, uploadedParts: track.parts };
}

/** File name for a saved track: the title, minus characters that are unsafe in file names. */
export function downloadFileName(title: string): string {
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  return `${clean || "track"}.mp3`;
}

/**
 * Where a player streams a finished track from: it starts playing after the first few hundred KB
 * and fetches the rest as it plays. Saving a copy needs the whole file: use `downloadTrack`.
 */
export function trackAudioUrl(trackId: string): string {
  return hqAddress(`/tracks/${encodeURIComponent(trackId)}/audio`);
}

/** The whole track, every part fetched first, as an object URL (revoke it when done). */
async function loadTrackUrl(track: Track): Promise<string> {
  const parts: ArrayBuffer[] = [];
  for (let n = 0; n < track.parts; n++) parts.push(await api.getTrackPart(track.id, n));
  return URL.createObjectURL(new Blob(parts, { type: "audio/mpeg" }));
}

/** Saves the whole track on this device as an mp3 named after its title. Fails when a part can't be fetched. */
export async function downloadTrack(track: Track): Promise<void> {
  const url = await loadTrackUrl(track);
  const a = document.createElement("a");
  a.href = url;
  a.download = downloadFileName(track.title);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A starting title for a picked file: its name without the extension, underscores as spaces. */
export function titleFromFileName(name: string): string {
  return name.replace(/\.[^./\\]*$/, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
}
