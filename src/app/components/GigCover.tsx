import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { COULD_NOT_READ_PHOTO } from "../../shared/types";
import { coverUrl, hqCoverUrl, shrinkPhoto } from "../cover";
import { useOpenHq } from "../me";
import { PhotoOrLetter } from "./HqPhoto";
import { focusIfLost, useFocusKept } from "./useFocusOnceGone";

export const gigCoverSrc = (gig: { cover?: string }) => (gig.cover ? coverUrl(gig.cover) : "");

/**
 * A gig cover photo as a square of `size` px, cropped to fit, or a banner that tall (`wide`). With no photo, or one that
 * can't load (offline and not saved on this phone), it shows the band's own, then its HQ's first letter. A banner shows
 * the letter while its first photo loads too.
 */
export function GigCover({ src, size, wide = false }: { src: string; size: number; wide?: boolean }) {
  const hq = useOpenHq();
  const band = hq?.cover ? hqCoverUrl(hq.id, hq.cover) : "";
  return <PhotoOrLetter photos={[src, band]} name={hq?.name ?? ""} size={size} banner={wide} className={wide ? "gig-cover wide" : "gig-cover"} />;
}

/** The words on the buttons there are, for a photo that is there or not. */
export const photoButtons = (hasPhoto: boolean) => (hasPhoto ? ["Change photo", "Remove photo"] : ["Add photo"]);

interface ButtonsProps {
  /** Whether there is a photo to change or remove (otherwise it offers only Add photo). */
  hasPhoto: boolean;
  busy?: boolean;
  /** Called with the photo, already shrunk for upload. */
  onPicked: (photo: Blob) => void;
  onRemove: () => void;
  /** Called when a picked photo starts being read, and when that is done. */
  onReading?: (reading: boolean) => void;
  onError: (message: string) => void;
}

/** Add photo (or Change photo) and Remove photo. Any picture the browser can open, at any size, is accepted. */
export function CoverButtons({ hasPhoto, busy = false, onPicked, onRemove, onReading, onError }: ButtonsProps) {
  const [reading, setReading] = useState(false);

  async function picked(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    // Lets the same photo be picked again later.
    input.value = "";
    if (!file) return;
    setReading(true);
    onReading?.(true);
    onError("");
    try {
      onPicked(await shrinkPhoto(file));
    } catch {
      onError(COULD_NOT_READ_PHOTO);
    } finally {
      setReading(false);
      onReading?.(false);
    }
  }

  const disabled = busy || reading;
  useFocusKept(disabled);
  // Remove photo goes away with the photo, sometimes before the other button can be used.
  const photoButton = useRef<HTMLInputElement>(null);
  const removed = useRef(false);
  useEffect(() => {
    if (!removed.current || disabled) return;
    removed.current = false;
    focusIfLost(photoButton.current);
  }, [hasPhoto, disabled]);

  function remove() {
    removed.current = true;
    onRemove();
  }

  const [pickWords, removeWords] = photoButtons(hasPhoto);
  return (
    <div className="cover-buttons">
      <label className={disabled ? "btn file-btn disabled" : "btn file-btn"}>
        {pickWords}
        <input ref={photoButton} className="sr-only" type="file" accept="image/*" disabled={disabled} onChange={picked} />
      </label>
      {hasPhoto && (
        <button type="button" className="btn" disabled={disabled} onClick={remove}>
          {removeWords}
        </button>
      )}
    </div>
  );
}
