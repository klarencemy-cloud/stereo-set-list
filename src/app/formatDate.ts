const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const short = (name: string) => name.slice(0, 3);

/** "Mon" to "Sun". */
export const WEEK_FROM_MONDAY = [...WEEKDAYS.slice(1), WEEKDAYS[0]].map(short);

export const twoDigits = (n: number) => String(n).padStart(2, "0");

/** 19, 5 -> "19:05". */
export const formatTime = (hours: number, minutes: number) => `${twoDigits(hours)}:${twoDigits(minutes)}`;

/** Today's date as "YYYY-MM-DD" in the device's local timezone. */
export function todayISO(): string {
  const n = new Date();
  return `${n.getFullYear()}-${twoDigits(n.getMonth() + 1)}-${twoDigits(n.getDate())}`;
}

/** What a form says about a date before today's. */
export const PAST_DATE = "The date can't be in the past.";

/** "2027-01-23T09:30:00.000Z" -> its 23 and "January", as the day is on this phone; both "" when it isn't a date. */
export function dayParts(time: string): { day: string; month: string } {
  const at = new Date(time);
  return Number.isNaN(at.getTime()) ? { day: "", month: "" } : { day: String(at.getDate()), month: MONTHS[at.getMonth()] };
}

/** "2027-01-23T09:30:00.000Z" -> "23 January", as the day is on this phone; "" when it isn't a date. */
export function formatDay(time: string): string {
  const { day, month } = dayParts(time);
  return day && `${day} ${month}`;
}

/** Midnight at the start of the day after `from`, on this phone. */
export const nextMidnight = (from: number) => new Date(from).setHours(24, 0, 0, 0);

/** A moment soon after `now` -> "today, 4:20 PM" or "tomorrow, 4:20 PM", in this phone's time; a later one by its day. */
export function formatSoon(time: string, now: number): string {
  const at = new Date(time);
  const hour = at.getHours();
  const clock = `${hour % 12 || 12}:${twoDigits(at.getMinutes())} ${hour < 12 ? "AM" : "PM"}`;
  const midnight = nextMidnight(now);
  const day = at.getTime() < midnight ? "today" : at.getTime() < nextMidnight(midnight) ? "tomorrow" : formatDay(time);
  return `${day}, ${clock}`;
}

type Words<T> = (weekday: string, day: number, month: string, year: number) => T;

/** What `words` makes of a "YYYY-MM-DD" date, independent of the machine's timezone; `other` when it isn't such a date. */
function parts<T>(date: string, other: T, words: Words<T>): T {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return other;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return words(WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()], d, MONTHS[mo - 1], y);
}

/** What isn't a date is shown as it is. */
const worded = (date: string, words: Words<string>) => parts(date, date, words);

/** "2026-12-20" -> its "Sun", 20 and "Dec", for where they are shown apart. */
export const shortParts = (date: string) =>
  parts(date, { weekday: "", day: "", month: "" }, (weekday, d, month) => ({ weekday: short(weekday), day: String(d), month: short(month) }));

/** "2026-12-20" -> "Sun, 20 Dec 2026". */
export const formatGigDate = (date: string) => worded(date, (weekday, d, month, y) => `${short(weekday)}, ${d} ${short(month)} ${y}`);

/** "2026-12-20" -> "Sunday 20 December". */
export const formatLongDate = (date: string) => worded(date, (weekday, d, month) => `${weekday} ${d} ${month}`);

/** "2026-12-20" -> "Sunday 20 December 2026". */
export const formatFullDate = (date: string) => worded(date, (weekday, d, month, y) => `${weekday} ${d} ${month} ${y}`);

/** "2026-12-20" -> "Sun 20 Dec". */
export const formatShortDate = (date: string) => worded(date, (weekday, d, month) => `${short(weekday)} ${d} ${short(month)}`);

/** "Sun 20 Dec", with the year when it isn't the one `today` is in. */
export const formatDateNear = (date: string, today: string) =>
  worded(date, (_weekday, _day, _month, y) => (today.startsWith(String(y)) ? formatShortDate(date) : `${formatShortDate(date)} ${y}`));

/** "2026-12-20" -> "20 December". */
export const formatDayMonth = (date: string) => worded(date, (_, d, month) => `${d} ${month}`);

/** "2026-12-20" -> "December 2026". */
export const formatMonth = (date: string) => worded(date, (_weekday, _day, month, y) => `${month} ${y}`);
