import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { takeChosenHq } from "../hqChoice";
import { LOGGED_OUT, type Loss, applyLoss, useLoss } from "../me";
import { InfoIcon } from "./Icons";
import { stageIsOpen } from "./useStageMode";

/**
 * The router's key for where Continue was pressed, as it can lead to the page already open. Kept here and not in the
 * move's own state: the browser keeps that for the next page load, which would then take any new loss as moved on from.
 */
let continuedAt: string | null = null;

function wordsFor(loss: Loss): string {
  if (loss.why === "login") return LOGGED_OUT;
  return loss.why === "deleted" ? `${loss.hqName} was deleted.` : `You're no longer in ${loss.hqName}.`;
}

/**
 * True once the person moves on from the page where they lost access: draw nothing then, as the page they moved to
 * would show what they can't see any more. Where they moved to opens as a new page load. A move made on stage doesn't
 * count, so nobody is thrown off it in the middle of a set.
 */
export function useLeftAfterLoss(): boolean {
  const loss = useLoss();
  const { pathname, search, key, state } = useLocation();
  const lostAt = useRef<string | null>(null);
  const left = useRef(false);
  if (!loss) lostAt.current = continuedAt = null;
  else {
    // Continue leads to "/" and nothing after it, so a change of the address after staying isn't taken for it.
    const continued = continuedAt !== null && key !== continuedAt && pathname + search === "/";
    if (lostAt.current === null || stageIsOpen()) lostAt.current = pathname;
    if (continued || pathname !== lostAt.current) left.current = true;
  }
  const leaving = left.current;
  useEffect(() => {
    if (leaving) applyLoss(pathname + search, takeChosenHq(state));
  }, [leaving, pathname, search]);
  return leaving;
}

/** Says that access was lost while a page is open. The page stays as it is until Continue, or a move to another page. */
export default function AccessBar() {
  const loss = useLoss();
  const navigate = useNavigate();
  const { key } = useLocation();
  const bar = useRef<HTMLDivElement>(null);
  const shows = loss !== null;
  // How high it is depends on how the words wrap, and what stays in sight under it (tabs, a form's heading) starts where it ends.
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const root = document.documentElement.style;
    const measure = () => root.setProperty("--access-bar-h", `${el.getBoundingClientRect().height}px`);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el, { box: "border-box" });
    return () => {
      observer?.disconnect();
      root.removeProperty("--access-bar-h");
    };
  }, [shows]);
  if (!loss) return null;
  function moveOn() {
    continuedAt = key;
    // Through the router, so a page with unsaved text can still ask first.
    navigate("/");
  }
  return (
    <div className="access-bar deep" role="alert" ref={bar}>
      <InfoIcon />
      <p>{wordsFor(loss)}</p>
      <button type="button" className="btn primary" onClick={moveOn}>
        Continue
      </button>
    </div>
  );
}
