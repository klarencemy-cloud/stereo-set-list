export const KEY_UNKNOWN = "Key unknown. Fix it in Edit.";

/** What the head of a song says about its capo; a loading song's shape is as wide as this. */
export const capoText = (capo: number) => (capo > 0 ? `Capo ${capo}` : "No capo");
