// Where the calendar's list is scrolled to. The list stands under a bar that stays at the top while it scrolls.

const topOf = (el: Element) => el.getBoundingClientRect().top + window.scrollY;

/** How much of the screen the bar covers: none where it scrolls away with the page. */
const covers = (bar: HTMLElement) => (getComputedStyle(bar).position === "sticky" ? bar.offsetHeight : 0);

/** Where to scroll to, to show `date`, or the first day after it. */
export function placeOf(date: string, list: HTMLElement, bar: HTMLElement): number {
  const days = [...list.querySelectorAll<HTMLElement>("[data-date]")];
  const day = days.find((el) => el.dataset.date! >= date) ?? days[days.length - 1];
  if (!day || day === days[0]) return 0;
  return topOf(day) - covers(bar) - day.parentElement!.querySelector("h2")!.offsetHeight;
}

/** The first day of the month that most of the screen shows; "" when the list is empty. */
export function monthInSight(list: HTMLElement, bar: HTMLElement): string {
  const from = covers(bar);
  let most = { month: "", seen: -Infinity };
  for (const el of list.querySelectorAll<HTMLElement>("[data-month]")) {
    const { top, bottom } = el.getBoundingClientRect();
    const seen = Math.min(bottom, window.innerHeight) - Math.max(top, from);
    if (seen > most.seen) most = { month: el.dataset.month!, seen };
  }
  return most.month;
}

/** Where the page is scrolled to when the bar just reaches the top; `before` is the element above it. */
export const stickPoint = (before: HTMLElement) => topOf(before);
