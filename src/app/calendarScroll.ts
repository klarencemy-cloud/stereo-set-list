// Where the calendar's list is scrolled to. On a phone it stands under a bar that stays in sight while it scrolls,
// below the top bar where that stays too.

const topOf = (el: Element) => el.getBoundingClientRect().top + window.scrollY;

/** How much of the screen is covered above the bar: by the top bar where that stays, and by the bar about lost access.
 * The bar's `top` says where it stops, also where it scrolls away. */
const coveredAbove = (bar: HTMLElement) =>
  (parseFloat(getComputedStyle(bar).top) || 0) + (document.querySelector<HTMLElement>(".access-bar")?.offsetHeight ?? 0);

const stays = (bar: HTMLElement) => getComputedStyle(bar).position === "sticky";

/** How much is covered down to the bottom of the bar; without the bar itself where it scrolls away. */
const coveredWith = (bar: HTMLElement) => coveredAbove(bar) + (stays(bar) ? bar.offsetHeight : 0);

/** Where to scroll to, to show `date`, or the first day after it. */
export function placeOf(date: string, list: HTMLElement, bar: HTMLElement): number {
  const days = [...list.querySelectorAll<HTMLElement>("[data-date]")];
  const day = days.find((el) => el.dataset.date! >= date) ?? days[days.length - 1];
  if (!day || day === days[0]) return 0;
  return topOf(day) - coveredWith(bar) - day.closest("[data-month]")!.querySelector("h2")!.offsetHeight;
}

/** The first day of the month that most of the screen shows; "" when the list is empty. */
export function monthInSight(list: HTMLElement, bar: HTMLElement): string {
  const from = coveredWith(bar);
  let most = { month: "", seen: -Infinity };
  for (const el of list.querySelectorAll<HTMLElement>("[data-month]")) {
    const { top, bottom } = el.getBoundingClientRect();
    const seen = Math.min(bottom, window.innerHeight) - Math.max(top, from);
    if (seen > most.seen) most = { month: el.dataset.month!, seen };
  }
  return most.month;
}

/** Where the page is scrolled to when the bar just reaches the place where it stays; null where it scrolls away. `before` is the element above it. */
export const stickPoint = (before: HTMLElement, bar: HTMLElement) => (stays(bar) ? topOf(before) - coveredAbove(bar) : null);
