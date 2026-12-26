import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { welcomeTo } from "../joined";
import { useOpenHq } from "../me";
import HqPhoto from "./HqPhoto";
import { CheckIcon } from "./Icons";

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
  if (moved || !hq || name === null) return null;
  return (
    <div className="joined-note">
      <HqPhoto hq={hq} shape="round" />
      <p role="status">{words}</p>
      <CheckIcon />
    </div>
  );
}
