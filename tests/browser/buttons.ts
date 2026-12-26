/**
 * Runs inside the page. One line for each button in `within`, or link of the menu, that squashes its icon, has words
 * wider than itself, or reaches past the side of the screen. A long name cut off with "…" on purpose is fine.
 * It must not use anything from outside itself: the browser gets only this function's own text.
 */
export function findBadButtons(within = "body"): string[] {
  /** Rows made to be swiped sideways: what doesn't fit there is reached that way. */
  const SWIPED = ".tool-row, .chip-row";
  const screen = document.documentElement.clientWidth;
  return [...document.querySelectorAll(within)]
    .flatMap((part) => [...part.querySelectorAll("button, .btn, .bottom-nav a")])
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

/**
 * Runs inside the page, like findBadButtons. One line for each thing to press that is under 44px tall (a tick box counts
 * as tall as its label, a link inside a sentence isn't one), each box to type in with text under 16px, which makes an
 * iPhone zoom in, and each text under 12px. `not` is what a later piece of the redesign still has to do.
 */
export function findSmall(not: string): string[] {
  const seen = (part: Element) => part.checkVisibility({ visibilityProperty: true }) && !part.closest(`.sr-only, [aria-hidden="true"], ${not}`);
  const height = (part: Element) => part.getBoundingClientRect().height;
  const name = (part: Element) => part.getAttribute("aria-label") ?? (part.textContent?.trim() || part.className);
  const size = (part: Element) => parseFloat(getComputedStyle(part).fontSize);
  const all = (selector: string) => [...document.querySelectorAll(selector)].filter(seen);

  const pressed = all("button, .btn, .account-link, .bottom-nav a, .choice, .list-row:is(a), .cal-item, select, input:not([type=file])");
  const typed = all("select, textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file])");
  const written = all("body *").filter((part) => [...part.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()));
  return [
    ...pressed
      .filter((part) => Math.max(height(part), part.matches("[type=checkbox], [type=radio]") ? height(part.closest("label") ?? part) : 0) < 43.5)
      .map((part) => `"${name(part)}" is ${Math.round(height(part))}px tall`),
    ...typed.filter((part) => size(part) < 16).map((part) => `"${name(part)}" has ${size(part)}px text to type in`),
    ...written.filter((part) => size(part) < 12).map((part) => `"${name(part)}" is written in ${size(part)}px`),
  ];
}

/**
 * Runs inside the page, like findBadButtons. The names of yellow buttons beside another one: yellow is for the one main
 * action of a screen, or of the question or sheet on top of it. The play buttons of a recording that plays don't count:
 * they are yellow as signs of what is playing. Log in, at the top of a page that needs no login, doesn't count either.
 */
export function findSecondYellow(): string[] {
  const places = new Set<Element | null>();
  return [...document.querySelectorAll(".btn.primary, .tool-yellow, .bar-play")]
    .filter((button) => button.checkVisibility() && !button.matches(".topbar-end"))
    .filter((button) => {
      const place = button.closest('[role="dialog"], [role="alertdialog"]');
      const second = places.has(place);
      places.add(place);
      return second;
    })
    .map((button) => button.getAttribute("aria-label") ?? button.textContent ?? "");
}

/**
 * Runs inside the page, like findBadButtons. One line for each button that would look the same switched off. It switches
 * each off for a moment, by aria-disabled where the button has that attribute, and compares what can be seen of it and
 * of what is in it. The cursor doesn't count: a phone has none.
 */
export function findSameWhenOff(): string[] {
  // Or the style right after the change is still the old one.
  const still = document.createElement("style");
  still.textContent = "*, *::before, *::after { transition: none !important; }";
  document.head.append(still);
  const look = (button: Element) =>
    JSON.stringify(
      [button, ...button.querySelectorAll("*")].map((part) => {
        if (!part.checkVisibility({ visibilityProperty: true })) return null;
        const style = getComputedStyle(part);
        // A colour is seen only where something is drawn in it: words, an icon, a border with a width.
        const drawn = part instanceof SVGElement || [...part.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim());
        const borders = ["top", "right", "bottom", "left"].map((side) => parseFloat(style.getPropertyValue(`border-${side}-width`)) && style.getPropertyValue(`border-${side}-color`));
        return [style.opacity, style.filter, style.backgroundColor, drawn && style.color, borders];
      }),
    );
  const same = [...document.querySelectorAll("button")]
    // A recording's Play is disabled only while the recording loads, which isn't switched off: its card says "Loading…".
    .filter((button) => !button.matches(':disabled, [aria-disabled="true"], .track-play') && button.checkVisibility({ visibilityProperty: true }))
    .filter((button) => {
      const before = look(button);
      const aria = button.getAttribute("aria-disabled");
      if (aria === null) button.disabled = true;
      else button.setAttribute("aria-disabled", "true");
      const unchanged = look(button) === before;
      if (aria === null) button.disabled = false;
      else button.setAttribute("aria-disabled", aria);
      return unchanged;
    })
    .map((button) => `"${button.getAttribute("aria-label") ?? button.textContent}" doesn't look switched off`);
  still.remove();
  return same;
}
