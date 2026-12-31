import { useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import { COULD_NOT_READ_PHOTO } from "../../shared/types";
import { coverUrl, hqCoverUrl, shrinkPhoto } from "../cover";
import { useOpenHq } from "../me";
import { pressUnless } from "../off";
import { PhotoOrLetter } from "./HqPhoto";
import { useFocusOnceGone } from "./useFocusOnceGone";

export const gigCoverSrc = (gig: { cover?: string }) => (gig.cover ? coverUrl(gig.cover) : "");

/**
 * A gig cover photo as a square of `size` px, or as the stylesheet sizes it instead, cropped to fit. Without a size it
 * is whole, in a banner that the stylesheet sizes. With no photo, or one that can't load (offline and not saved on this phone), it shows the band's own, then its
 * HQ's first letter. A photo stays in sight until the one after it has loaded. A banner shows the letter while its first
 * photo loads too. `onSettled` is called once the gig's own photo has loaded, and once it can't be shown.
 */
export function GigCover({ src, size, onSettled }: { src: string; size?: number; onSettled?: () => void }) {
  const hq = useOpenHq();
  const band = hq?.cover ? hqCoverUrl(hq.id, hq.cover) : "";
  const shown = { photos: [src, band], name: hq?.name ?? "", onSettled: (photo: string) => { if (photo === src) onSettled?.(); } };
  return size === undefined ? <PhotoOrLetter {...shown} banner className="gig-cover wide" /> : <PhotoOrLetter {...shown} size={size} className="gig-cover" />;
}

/** The words on the buttons there are, for a photo that is there or not. */
export const photoButtons = (hasPhoto: boolean) => (hasPhoto ? ["Change photo", "Remove photo"] : ["Add photo"]);

interface ButtonsProps {
  /** Whether there is a photo to change or remove (otherwise it offers only Add photo). */
  hasPhoto: boolean;
  /** Stands before the words of the first one. */
  icon?: ReactNode;
  /** The same for Remove photo. */
  removeIcon?: ReactNode;
  busy?: boolean;
  /** Called with the photo, already shrunk for upload. */
  onPicked: (photo: Blob) => void;
  onRemove: () => void;
  /** Called when a picked photo starts being read, and when that is done. */
  onReading?: (reading: boolean) => void;
  /** Called with what is wrong with a picked file, and with "" once that no longer matters. */
  onError: (message: string) => void;
}

/** Add photo (or Change photo) and Remove photo. Any picture the browser can open, at any size, is accepted. */
export function CoverButtons({ hasPhoto, icon, removeIcon, busy = false, onPicked, onRemove, onReading, onError }: ButtonsProps) {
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

  function removed() {
    // What was said is about a file that was picked in place of this photo.
    onError("");
    onRemove();
  }

  const disabled = busy || reading;
  // Remove photo goes away with the photo.
  const photoButton = useRef<HTMLInputElement>(null);
  useFocusOnceGone(hasPhoto, photoButton);

  const [pickWords, removeWords] = photoButtons(hasPhoto);
  return (
    <div className="cover-buttons">
      <label className={disabled ? "btn file-btn disabled" : "btn file-btn"}>
        {icon}
        {pickWords}
        <input ref={photoButton} type="file" title="" accept="image/*" disabled={disabled} onChange={picked} />
      </label>
      {hasPhoto && (
        <button type="button" className="btn" {...pressUnless(disabled, removed)}>
          {removeIcon}
          {removeWords}
        </button>
      )}
    </div>
  );
}
