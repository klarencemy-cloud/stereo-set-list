import { useState } from "react";
import { coverUrl, hqCoverUrl } from "../cover";
import { firstLetter } from "../firstLetter";

interface Props {
  /** Addresses this site builds, best first, or "" for one there isn't. */
  photos: string[];
  /** The HQ's: its first letter stands in when none of the photos can be shown. */
  name: string;
  /** Pixels: of a square's sides, or of a banner's height. */
  size: number;
  /** As wide as its place, showing the whole photo over its own blurred copy. */
  banner?: boolean;
  className?: string;
}

export function PhotoOrLetter({ photos, name, size, banner = false, className = "" }: Props) {
  // Kept by address, so a different photo is tried.
  const [failed, setFailed] = useState<string[]>([]);
  const photo = photos.find((src) => src && !failed.includes(src));
  const letter = (px: number) => (
    <span className="hq-tile" style={{ width: px, height: px, fontSize: px * 0.44 }} aria-hidden="true">
      {firstLetter(name)}
    </span>
  );
  // In a banner it isn't drawn: a CSS background doesn't tell when it can't load, and an image does.
  const image = photo && <img key={photo} src={photo} alt="" onError={() => setFailed((before) => [...before, photo])} />;
  if (banner) {
    const background = photo ? { backgroundImage: `url("${photo}")` } : undefined;
    return (
      <span className={`hq-banner ${className}`} style={{ height: size, ...background }}>
        {image || letter(64)}
      </span>
    );
  }
  return (
    <span className={`hq-photo ${className}`} style={{ width: size, height: size }}>
      {image || letter(size)}
    </span>
  );
}

/** An HQ's photo, or its first letter: the open HQ's when `hq` has no id. `src` is shown in place of its cover. */
export default function HqPhoto({ hq, shape, src }: { hq: { id?: string; name: string; cover: string }; shape: "square" | "banner"; src?: string }) {
  const stored = hq.cover && (hq.id ? hqCoverUrl(hq.id, hq.cover) : coverUrl(hq.cover));
  const banner = shape === "banner";
  return <PhotoOrLetter photos={[src ?? stored]} name={hq.name} size={banner ? 140 : 36} banner={banner} />;
}
