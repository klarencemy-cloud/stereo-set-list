import { shownBandKey } from "./useSpelling";

/** A song's band key in a list, as a chip: "?" while it isn't known. `before` is read out in front of it. */
export default function KeyChip({ song, before = " Key: " }: { song: Parameters<typeof shownBandKey>[0]; before?: string }) {
  const key = shownBandKey(song);
  return (
    <span className={key ? "key-chip" : "key-chip unknown"}>
      <span className="sr-only">{before}</span>
      {key || "?"}
    </span>
  );
}
