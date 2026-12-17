import { useState } from "react";
import type { ChangeEvent } from "react";
import { COULD_NOT_READ_PHOTO } from "../../shared/types";
import { BAND_LOGO, coverUrl, shrinkPhoto } from "../cover";

/** Where a gig's cover photo is shown from: its stored photo, or "" for none. */
export const gigCoverSrc = (gig: { cover?: string }) => (gig.cover ? coverUrl(gig.cover) : "");

/**
 * A gig cover photo as a square of `size` px (or a banner, `wide`), cropped to fit. With no photo, or one that can't load (offline
 * and not saved on this phone), it shows the band logo.
 */
export function GigCover({ src, size, wide = false }: { src: string; size: number; wide?: boolean }) {
  // The photo that failed to load; a different one is tried again.
  const [failed, setFailed] = useState("");
  const photo = src && src !== failed ? src : "";
  // Wide: a banner across its card, `size` px tall.
  const box = wide ? { width: "100%", height: size } : { width: size, height: size };
  return (
    <span className={`gig-cover${photo ? "" : " logo"}${wide ? " wide" : ""}`} style={box}>
      <img src={photo || BAND_LOGO} alt="" onError={() => photo && setFailed(photo)} />
    </span>
  );
}

interface ButtonsProps {
  /** Whether there is a photo to change or remove (otherwise it offers only Add photo). */
  hasPhoto: boolean;
  busy?: boolean;
  /** Called with the photo, already shrunk for upload. */
  onPicked: (photo: Blob) => void;
  onRemove: () => void;
  onError: (message: string) => void;
}

/** Add photo (or Change photo) and Remove photo. Any picture the browser can open, at any size, is accepted. */
export function CoverButtons({ hasPhoto, busy = false, onPicked, onRemove, onError }: ButtonsProps) {
  const [reading, setReading] = useState(false);

  async function picked(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    // Lets the same photo be picked again later.
    input.value = "";
    if (!file) return;
    setReading(true);
    onError("");
    try {
      onPicked(await shrinkPhoto(file));
    } catch {
      onError(COULD_NOT_READ_PHOTO);
    } finally {
      setReading(false);
    }
  }

  const disabled = busy || reading;
  return (
    <div className="cover-buttons">
      <label className={disabled ? "btn file-btn disabled" : "btn file-btn"}>
        {hasPhoto ? "Change photo" : "Add photo"}
        <input className="sr-only" type="file" accept="image/*" disabled={disabled} onChange={picked} />
      </label>
      {hasPhoto && (
        <button type="button" className="btn" disabled={disabled} onClick={onRemove}>
          Remove photo
        </button>
      )}
    </div>
  );
}
