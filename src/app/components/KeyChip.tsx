import { shownBandKey } from "./useSpelling";

/** A song's band key in a list, as a chip: "?" while it isn't known. */
export default function KeyChip({ song }: { song: Parameters<typeof shownBandKey>[0] }) {
  const key = shownBandKey(song);
  return (
    <span className={key ? "key-chip" : "key-chip unknown"}>
      <span className="sr-only">{" — Key: "}</span>
      {key || "?"}
    </span>
  );
}
