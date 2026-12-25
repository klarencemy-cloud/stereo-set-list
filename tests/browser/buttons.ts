/**
 * Runs inside the page. One line for each button in `within` that squashes its icon, has words wider than itself, or
 * reaches past the side of the screen. A long name cut off with "…" on purpose is fine.
 * It must not use anything from outside itself: the browser gets only this function's own text.
 */
export function findBadButtons(within = "body"): string[] {
  /** Rows made to be swiped sideways: what doesn't fit there is reached that way. */
  const SWIPED = ".tool-row, .chip-row";
  const screen = document.documentElement.clientWidth;
  return [...document.querySelectorAll(within)]
    .flatMap((part) => [...part.querySelectorAll("button, .btn")])
    .filter((button) => button.checkVisibility())
    .flatMap((button) => {
      const name = button.getAttribute("aria-label") ?? button.textContent;
      const { left, right } = button.getBoundingClientRect();
      const icons = [...button.querySelectorAll("svg.icon")].filter((icon) => icon.checkVisibility());
      // Every icon is square, whatever size the stylesheet gives it.
      const squashed = icons.some((icon) => {
        const { width, height } = icon.getBoundingClientRect();
        return Math.abs(width - height) > 0.5;
      });
      return [
        ...(squashed ? [`"${name}" squashes its icon`] : []),
        ...(button.scrollWidth > button.clientWidth ? [`"${name}" is too narrow for its words`] : []),
        ...(!button.closest(SWIPED) && (left < 0 || right > screen + 0.5) ? [`"${name}" reaches past the side of the screen`] : []),
      ];
    });
}
