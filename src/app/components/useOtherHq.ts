import { useRef } from "react";
import { createPath, useLocation } from "react-router-dom";
import { otherHqs } from "../../shared/hq";
import { findInHqs } from "../findInHqs";
import { currentHqId, goToHq } from "../hq";
import { checkedMe, memoryMe } from "../me";

/**
 * For useShownRecord's `elsewhere`: a gig or song the open HQ doesn't have may be a link from another of this person's
 * HQs. Resolves to what switches there, at this same address (false when this phone can't), or null.
 */
export function useOtherHq(kind: "gigs" | "songs"): (id: string) => Promise<(() => boolean) | null> {
  const address = useRef("");
  address.current = createPath(useLocation());
  return async (id) => {
    const me = memoryMe();
    const current = currentHqId();
    if (!me || current === null) return null;
    let found = await findInHqs(kind, id, me, current);
    if (found === null) {
      // This phone's list may be from before an HQ was joined on another device: only the ones new to it are asked.
      const asked = new Set(otherHqs(me, current).map((hq) => hq.id));
      const now = await checkedMe();
      if (now) found = await findInHqs(kind, id, { ...now, hqs: now.hqs.filter((hq) => !asked.has(hq.id)) }, current);
    }
    return found === null ? null : () => goToHq(found, address.current);
  };
}
