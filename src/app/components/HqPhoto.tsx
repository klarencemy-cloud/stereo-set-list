import { useState } from "react";
import type { InviteView } from "../../shared/hq";
import { coverUrl, hqCoverUrl, invitePhotoUrl } from "../cover";
import { firstLetter } from "../firstLetter";

/** Under the buttons that change an HQ's photo. */
export const PHOTO_HINT = "Any shape works. The whole photo shows.";

interface Props {
  /** Addresses this site builds, best first, or "" for one there isn't. */
  photos: string[];
  /** The HQ's: its first letter stands in when none of the photos can be shown. */
  name: string;
  /** Pixels: of the sides, or of a banner's height, which can be any CSS size. A --photo set in the stylesheet wins
   *  over it for the sides. */
  size: number | string;
  /** As wide as its place, showing the whole photo over its own blurred copy. */
  banner?: boolean;
  className?: string;
}

export function PhotoOrLetter({ photos, name, size, banner = false, className = "" }: Props) {
  // Kept by address, so a different photo is tried.
  const [failed, setFailed] = useState<string[]>([]);
  const photo = photos.find((src) => src && !failed.includes(src));
  const letter = (side: string) => (
    <span className="hq-tile" style={{ width: side, height: side, fontSize: `calc(${side} * 0.44)` }} aria-hidden="true">
      {firstLetter(name)}
    </span>
  );
  // In a banner it isn't drawn: a CSS background doesn't tell when it can't load, and an image does.
  const image = photo && <img key={photo} src={photo} alt="" onError={() => setFailed((before) => [...before, photo])} />;
  if (banner) {
    const background = photo ? { backgroundImage: `url("${photo}")` } : undefined;
    return (
      <span className={`hq-banner ${className}`} style={{ height: size, ...background }}>
        {image || letter("64px")}
      </span>
    );
  }
  const side = `var(--photo, ${size}px)`;
  return (
    <span className={`hq-photo ${className}`} style={{ width: side, height: side }}>
      {image || letter(side)}
    </span>
  );
}

/** An HQ's photo, or its first letter: the open HQ's when `hq` has no id. `src` is shown in place of its cover. */
export default function HqPhoto({ hq, shape, src }: { hq: { id?: string; name: string; cover: string }; shape: "round" | "banner"; src?: string }) {
  const stored = hq.cover && (hq.id ? hqCoverUrl(hq.id, hq.cover) : coverUrl(hq.cover));
  const look = shape === "banner" ? { size: 140, banner: true } : { size: 36, className: "round" };
  return <PhotoOrLetter photos={[src ?? stored]} name={hq.name} {...look} />;
}

/** An invite that someone opened, by its code. */
export type OpenInvite = Pick<InviteView, "hqName" | "hasCover"> & { code: string };

/** The photo of the band that sent an invite, or its first letter: in a small circle, or as high as what it is in. */
export function InvitePhoto({ invite, shape }: { invite: OpenInvite; shape: "round" | "full" }) {
  const src = invite.hasCover ? invitePhotoUrl(invite.code) : "";
  if (shape === "full") return <PhotoOrLetter photos={[src]} name={invite.hqName} size="100%" banner />;
  return <HqPhoto hq={{ name: invite.hqName, cover: "" }} shape="round" src={src} />;
}
