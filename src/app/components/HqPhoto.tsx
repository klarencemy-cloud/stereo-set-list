import { useState } from "react";
import type { InviteView } from "../../shared/hq";
import { coverUrl, hqCoverUrl, invitePhotoUrl } from "../cover";
import { firstLetter } from "../firstLetter";

/** Under the buttons that change an HQ's photo. */
export const PHOTO_HINT = "Any shape works. The whole photo shows.";

type Props = {
  /** Addresses this site builds, best first, or "" for one there isn't. */
  photos: string[];
  /** The HQ's: its first letter stands in when none of the photos can be shown, and in a banner while the first one loads. */
  name: string;
  className?: string;
  /** Called with a photo once it has loaded, and once it can't be shown. */
  onSettled?: (photo: string) => void;
} & (
  /** `size`: pixels of the sides. A --photo set in the stylesheet wins over it, and a --letter-size over the letter's. */
  | { banner?: false; size: number }
  /** As wide as its place, showing the whole photo over its own blurred copy. A photo stays in sight until the one after
   *  it has loaded. The stylesheet says how high it is. */
  | { banner: true }
);

export function PhotoOrLetter(props: Props) {
  const { photos, name, className = "", onSettled } = props;
  // Kept by address, so a different photo is tried.
  const [failed, setFailed] = useState<string[]>([]);
  /** The last one that loaded. */
  const [loaded, setLoaded] = useState("");
  const photo = photos.find((src) => src && !failed.includes(src));
  // One that was removed doesn't come back while another loads.
  if (!photo && loaded) setLoaded("");
  function nowLoaded(photo: string) {
    setLoaded(photo);
    onSettled?.(photo);
  }
  const letter = (side: string) => (
    <span className="hq-tile" style={{ width: side, height: side, fontSize: `var(--letter-size, calc(${side} * 0.44))` }} aria-hidden="true">
      {firstLetter(name)}
    </span>
  );
  // In a banner it isn't drawn: a CSS background doesn't tell when it can't load, and an image does.
  const image = photo && (
    <img
      key={photo}
      // One the browser still has is there at once: without this the letter would flash before it.
      ref={(img) => { if (img?.complete && img.naturalWidth) nowLoaded(photo); }}
      src={photo}
      alt=""
      onLoad={() => nowLoaded(photo)}
      onError={() => {
        setFailed((before) => [...before, photo]);
        onSettled?.(photo);
      }}
    />
  );
  if (props.banner) {
    return (
      <span className={`hq-banner ${className}`} style={loaded ? { backgroundImage: `url("${loaded}")` } : undefined} data-loaded={!!loaded || undefined}>
        {image}
        {!loaded && letter("var(--letter, 64px)")}
      </span>
    );
  }
  const side = `var(--photo, ${props.size}px)`;
  // The one before it stays, underneath, while the next one loads.
  const before = loaded && loaded !== photo ? `url("${loaded}")` : undefined;
  return (
    <span className={`hq-photo ${className}`} style={{ width: side, height: side, backgroundImage: before }}>
      {image || letter(side)}
    </span>
  );
}

/** An HQ's photo, or its first letter: the open HQ's when `hq` has no id. `src` is shown in place of its cover. */
export default function HqPhoto({ hq, shape, src }: { hq: { id?: string; name: string; cover: string }; shape: "round" | "banner"; src?: string }) {
  const stored = hq.cover && (hq.id ? hqCoverUrl(hq.id, hq.cover) : coverUrl(hq.cover));
  const look = shape === "banner" ? ({ banner: true } as const) : { size: 36, className: "round" };
  // Never a photo of the HQ before it.
  return <PhotoOrLetter key={hq.id} photos={[src ?? stored]} name={hq.name} {...look} />;
}

/** An invite that someone opened, by its code. */
export type OpenInvite = Pick<InviteView, "hqName" | "hasCover"> & { code: string };

/** The photo of the band that sent an invite. In a small circle, its first letter stands in for it. Over all of what it
 *  is in ("full"), there is nothing for a band without one. */
export function InvitePhoto({ invite, shape }: { invite: OpenInvite; shape: "round" | "full" }) {
  const src = invite.hasCover ? invitePhotoUrl(invite.code) : "";
  if (shape === "full") return src ? <PhotoOrLetter photos={[src]} name={invite.hqName} banner /> : null;
  return <HqPhoto hq={{ name: invite.hqName, cover: "" }} shape="round" src={src} />;
}
