const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Today's date as "YYYY-MM-DD" in the device's local timezone. */
export function todayISO(): string {
  const n = new Date();
  const p = (v: number) => String(v).padStart(2, "0");
  return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}`;
}

/** "2027-01-23T09:30:00.000Z" -> "23 January", as the day is on this phone; "" when it isn't a date. */
export function formatDay(time: string): string {
  const at = new Date(time);
  return Number.isNaN(at.getTime()) ? "" : at.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
}

/** Midnight at the start of the day after `from`, on this phone. */
export const nextMidnight = (from: number) => new Date(from).setHours(24, 0, 0, 0);

/** A moment soon after `now` -> "today, 4:20 PM" or "tomorrow, 4:20 PM", in this phone's time; a later one by its day. */
export function formatSoon(time: string, now: number): string {
  const at = new Date(time);
  const hour = at.getHours();
  const clock = `${hour % 12 || 12}:${String(at.getMinutes()).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
  const midnight = nextMidnight(now);
  const day = at.getTime() < midnight ? "today" : at.getTime() < nextMidnight(midnight) ? "tomorrow" : formatDay(time);
  return `${day}, ${clock}`;
}

/** "2026-12-20" -> "Sun, 20 Dec 2026", independent of the machine's timezone. */
export function formatGigDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const weekday = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return `${WEEKDAYS[weekday]}, ${d} ${MONTHS[mo - 1]} ${y}`;
}
