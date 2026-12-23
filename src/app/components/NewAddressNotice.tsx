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

/** On the old address only (Netlify sets VITE_NEW_ADDRESS): where the site is now, and a link that brings this phone's settings. */
export default function NewAddressNotice({ address }: { address: string | undefined }) {
  if (!address || address === location.origin) return null;
  return (
    <aside className="new-address">
      <p>
        <strong>Stereo Set has a new address.</strong>{" "}
        <span>Your stage notes and settings on this phone come with you. Save your gigs for offline again there.</span>
      </p>
      {/* The settings may have changed since this was drawn, so the link is brought up to date before the browser follows it. */}
      <a className="source-link" href={linkNow(address)} onClick={(e) => (e.currentTarget.href = linkNow(address))}>
        Go to the new address
      </a>
    </aside>
  );
}
