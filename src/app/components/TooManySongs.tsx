import Note from "./Note";
import { songsOver, songsThatFit } from "../../shared/setlist";
import type { SetlistItem } from "../../shared/types";
import { songCountText } from "./gigSongs";

/** What is said while more songs are ticked than the setlist has room for. */
function tooManyText(tickedCount: number, setlist: SetlistItem[]): string {
  const over = songsOver(tickedCount, setlist);
  if (over === 0) return "";
  const room = songsThatFit(setlist);
  if (room === 0) return "This setlist is full, so no more songs fit.";
  const fits =
    setlist.length === 0
      ? `A setlist can hold ${songCountText(room)}.`
      : `Only ${room} more ${room === 1 ? "song fits" : "songs fit"} in this setlist.`;
  return `${fits} Untick ${songCountText(over)} to go on.`;
}

interface Props {
  tickedCount: number;
  /** The setlist the ticked songs have to fit in. */
  setlist: SetlistItem[];
}

/** The line under a list of songs to tick, shown only while too many are ticked. */
export default function TooManySongs({ tickedCount, setlist }: Props) {
  const text = tooManyText(tickedCount, setlist);
  // The box is always there, so a screen reader reads the words when they come.
  return <div role="status"><Note>{text}</Note></div>;
}
