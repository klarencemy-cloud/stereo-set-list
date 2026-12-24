import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { welcomeTo } from "../joined";
import { useOpenHq } from "../me";

/** Welcomes someone to the HQ they just joined, until they move to another page. */
export default function JoinedNote() {
  const hq = useOpenHq();
  const { pathname } = useLocation();
  const openedAt = useRef(pathname);
  const [moved, setMoved] = useState(false);
  // Put in after the first draw: a screen reader says what comes into a status, not what was there with it.
  const [words, setWords] = useState("");
  const name = hq && hq.id === welcomeTo ? hq.name : null;
  useEffect(() => {
    if (pathname !== openedAt.current) setMoved(true);
  }, [pathname]);
  useEffect(() => setWords(name === null ? "" : `You're in. Welcome to ${name}.`), [name]);
  if (moved || welcomeTo === null) return null;
  return <p className="joined-note" role="status">{words}</p>;
}
