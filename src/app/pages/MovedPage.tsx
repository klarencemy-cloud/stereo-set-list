import { BoltIcon } from "../components/Icons";
import ScenePage from "../components/ScenePage";
import { moveLink } from "../moveDevice";

/** The link to the new address with this phone's settings as they are now, or without them when storage is blocked. */
function linkNow(address: string): string {
  try {
    return moveLink(address, localStorage);
  } catch {
    // Where storage is blocked, even naming localStorage throws.
    return address;
  }
}

/** All the old address shows, whatever page was asked for: where the site is now, and a way there that brings this phone's settings. */
export default function MovedPage({ address }: { address: string }) {
  return (
    <ScenePage title="Stereo Set has a new address" className="moved" inRing={<BoltIcon />}>
      <p>Your stage notes and settings on this phone come with you. Save your gigs for offline again there.</p>
      <div className="actions">
        {/* The settings may have changed since this was drawn, so the link is brought up to date before the browser follows it. */}
        <a className="btn primary" href={linkNow(address)} onClick={(e) => (e.currentTarget.href = linkNow(address))}>
          Go to the new address
        </a>
      </div>
    </ScenePage>
  );
}
