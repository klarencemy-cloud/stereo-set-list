import type { Ref } from "react";
import type { Gig } from "../../shared/types";
import { formatGigDate } from "../formatDate";
import { PHONE_LAYOUT } from "../media";
import { GigCover, gigCoverSrc } from "./GigCover";
import { songCountText } from "./gigSongs";
import { GigTimePlaceLine } from "./GigTimePlace";
import { useMedia } from "./useMedia";

/** The day of the gig and how many songs it has, as its page and what is done to its setlist say them. */
export function DateAndSongs({ gig, count }: { gig: Gig; count: number }) {
  return (
    <>
      <span>{formatGigDate(gig.date)}</span>
      {" · "}
      <span>{songCountText(count)}</span>
    </>
  );
}

/** How big its photo is, in px. */
export const useLeadPhotoSize = () => (useMedia(PHONE_LAYOUT) ? 60 : 72);

interface Props {
  gig: Gig;
  /** What is being done to its setlist. */
  title: string;
  heading: Ref<HTMLHeadingElement>;
  /** How many of its songs this phone knows. */
  count: number;
  /** Called once its photo shows, or can't be shown. */
  onPhoto?: () => void;
}

/** Heads what is done to a gig's setlist, for a Save bar: the gig, small, under the name of what is done. */
export default function GigLead({ gig, title, heading, count, onPhoto }: Props) {
  const size = useLeadPhotoSize();
  return (
    <div className="gig-lead">
      <GigCover key={gig.id} src={gigCoverSrc(gig)} size={size} onSettled={onPhoto} />
      <div>
        <h1 ref={heading} tabIndex={-1}>{title}</h1>
        <p className="muted">
          <span className="gig-lead-name">{gig.name}</span>
          <DateAndSongs gig={gig} count={count} />
          <GigTimePlaceLine gig={gig} />
        </p>
      </div>
    </div>
  );
}
