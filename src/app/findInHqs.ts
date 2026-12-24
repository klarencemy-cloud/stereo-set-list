import { otherHqs, type Me } from "../shared/hq";
import { api } from "./api";

/**
 * Which other HQ of this person has the gig or song that `current` doesn't, or null. All are asked at once, and the first
 * that has it answers: one that refuses, fails or never answers can't keep it from being found.
 */
export async function findInHqs(kind: "gigs" | "songs", id: string, me: Me, current: string): Promise<string | null> {
  try {
    return await Promise.any(otherHqs(me, current).map((hq) => api.hq.has(hq.id, kind, id).then(() => hq.id)));
  } catch {
    return null;
  }
}
