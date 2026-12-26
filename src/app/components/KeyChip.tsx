import type { ReactNode } from "react";
import { keyText } from "../../shared/transpose";
import { shownBandKey } from "./useSpelling";

/** The chip a key is written in: grey while the key isn't known. */
export function KeyBox({ bandKey, children }: { bandKey: string; children: ReactNode }) {
  return <span className={bandKey ? "key-chip" : "key-chip unknown"}>{children}</span>;
}

/** A song's band key in a list, as a chip: "?" while it isn't known. */
export default function KeyChip({ song }: { song: Parameters<typeof shownBandKey>[0] }) {
  const key = shownBandKey(song);
  return (
    <KeyBox bandKey={key}>
      <span className="sr-only">{" — Key: "}</span>
      {keyText(key)}
    </KeyBox>
  );
}
