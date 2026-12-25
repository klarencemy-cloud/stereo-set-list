import { useLayoutEffect, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { formatTime, twoDigits } from "../formatDate";
import { reducedMotion } from "../reducedMotion";

const ROW = 40; // px, as in styles.css
const COPIES = 5; // of the numbers under each other, so a column can be rolled round without reaching an end
const MIDDLE = Math.floor(COPIES / 2);

/** One column of the wheel: `count` numbers, `step` apart. */
function Column({ label, count, step, value, onPick }: { label: string; count: number; step: number; value: number; onPick: (value: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const index = Math.floor(value / step);
  const shown = useRef(-1);
  const rest = useRef<ReturnType<typeof setTimeout>>();
  const held = useRef(false);
  const typed = useRef({ digits: "", at: 0 });

  function curve() {
    const el = box.current;
    if (!el) return;
    const now = el.scrollTop / ROW;
    for (let i = Math.max(0, Math.floor(now) - 5); i < Math.min(el.children.length, now + 6); i++) {
      const face = el.children[i].firstElementChild as HTMLElement;
      const far = i - now;
      face.style.transform = `rotateX(${Math.max(-80, Math.min(80, -far * 24))}deg)`;
      face.style.opacity = String(Math.abs(far) < 0.5 ? 1 : Math.max(0.25, 0.8 - Math.abs(far) * 0.2));
    }
  }

  function jump(to: number) {
    shown.current = to;
    if (box.current) box.current.scrollTop = (MIDDLE * count + to) * ROW;
    curve();
  }

  useLayoutEffect(() => {
    if (index !== shown.current) jump(index);
  });
  useLayoutEffect(() => () => clearTimeout(rest.current), []);

  /** Once it rests, back to the middle copy. Never under a finger: that would stop the roll. */
  function settle() {
    clearTimeout(rest.current);
    if (!held.current) rest.current = setTimeout(() => jump(shown.current), 140);
  }

  function onScroll() {
    curve();
    const next = Math.round((box.current?.scrollTop ?? 0) / ROW) % count;
    if (next !== shown.current) {
      shown.current = next;
      onPick(next * step);
    }
    settle();
  }

  function pick(to: number) {
    const next = (to + count) % count;
    jump(next);
    onPick(next * step);
  }

  function onKeyDown(e: KeyboardEvent) {
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 3, PageUp: -3 }[e.key];
    if (by) {
      e.preventDefault();
      pick(shown.current + by);
    } else if (/^\d$/.test(e.key)) {
      const { digits, at } = typed.current;
      const now = Date.now();
      const next = now - at < 1200 ? (digits + e.key).slice(-2) : e.key;
      typed.current = { digits: next, at: now };
      if (Number(next) < count * step) pick(Math.floor(Number(next) / step));
    }
  }

  function release() {
    held.current = false;
    settle();
  }

  return (
    <div
      ref={box}
      className="time-column"
      tabIndex={0}
      role="spinbutton"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={(count - 1) * step}
      aria-valuenow={value}
      aria-valuetext={twoDigits(value)}
      onScroll={onScroll}
      onTouchStart={() => {
        held.current = true;
        clearTimeout(rest.current);
      }}
      onTouchEnd={release}
      onTouchCancel={release}
      onKeyDown={onKeyDown}
    >
      {Array.from({ length: count * COPIES }, (_, i) => (
        <div key={i} aria-hidden="true" onClick={() => box.current?.scrollTo({ top: i * ROW, behavior: reducedMotion() ? "auto" : "smooth" })}>
          <span>{twoDigits((i % count) * step)}</span>
        </div>
      ))}
    </div>
  );
}

interface TimePickerProps {
  /** What the time is, for a screen reader: "Starts". */
  label: string;
  /** "19:00", or "" while there is none. */
  value: string;
  onChange: (value: string) => void;
  /** The time an empty one opens at. */
  first: string;
  /** The words of the button that empties it; left out when it can't be empty. */
  none?: string;
  open: boolean;
  onOpen: (open: boolean) => void;
  buttonClass: string;
  /** What the button shows while there is no time. */
  unset?: string;
  /** The id of what is said about the time. */
  describedBy?: string;
  icon?: ReactNode;
  /** The button in its row; the wheel opens under it. */
  row: (button: ReactNode) => ReactNode;
}

/** A button that opens a wheel of hours and minutes, in steps of five minutes, like an iPhone's. */
export function TimePicker({ label, value, onChange, first, none, open, onOpen, buttonClass, unset = "", describedBy, icon, row }: TimePickerProps) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const partsOf = (time: string) => time.split(":").map(Number);
  const [hours, minutes] = partsOf(value || first);
  // The time as last rolled: both columns can move again before the page has drawn the change.
  const latest = useRef("");
  latest.current = value || first;

  useLayoutEffect(() => {
    if (open) panel.current?.scrollIntoView?.({ block: "nearest" });
  }, [open]);

  function toggle() {
    if (!open && !value) onChange(first);
    onOpen(!open);
  }
  function leave() {
    onOpen(false);
    button.current?.focus();
  }
  function pick(part: { hours?: number; minutes?: number }) {
    const [h, m] = partsOf(latest.current);
    latest.current = formatTime(part.hours ?? h, part.minutes ?? m);
    onChange(latest.current);
  }
  function onKeyDown(e: KeyboardEvent) {
    if (!open || e.key !== "Escape") return;
    e.stopPropagation();
    leave();
  }

  return (
    <>
      {row(
        <button ref={button} type="button" className={buttonClass} aria-label={`${label}: ${value || unset}`} aria-describedby={describedBy} aria-expanded={open} onClick={toggle} onKeyDown={onKeyDown}>
          <span>{value || unset}</span>
          {icon}
        </button>,
      )}
      {open && (
        <div ref={panel} className="time-wheel" onKeyDown={onKeyDown}>
          <div className="time-columns">
            <Column label={`${label}, hour`} count={24} step={1} value={hours} onPick={(h) => pick({ hours: h })} />
            <Column label={`${label}, minutes`} count={12} step={5} value={minutes} onPick={(m) => pick({ minutes: m })} />
          </div>
          {none && (
            <button
              type="button"
              className="btn small"
              onClick={() => {
                onChange("");
                leave();
              }}
            >
              {none}
            </button>
          )}
        </div>
      )}
    </>
  );
}
