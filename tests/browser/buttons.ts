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
 * Runs inside the page, like findBadButtons. One line for each button or "Add photo" label on screen that looks the same
 * switched off as on: each is changed for a moment to the other of the two. A button that is on is switched off by
 * `disabled` (with aria-disabled too, where it has that attribute), and again by aria-disabled alone. It compares the
 * opacity, filter, background, border colours and the colour of words and icons, of it and what is in it, not of
 * ::before and ::after. The cursor doesn't count: a phone has none.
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
  const put = (part: Element, name: string, value: string | null) => (value === null ? part.removeAttribute(name) : part.setAttribute(name, value));
  /** What it looks like with these attributes, which are then put back. */
  const lookWith = (part: Element, attributes: Record<string, string | null>) => {
    const kept = Object.keys(attributes).map((name) => [name, part.getAttribute(name)] as const);
    for (const [name, value] of Object.entries(attributes)) put(part, name, value);
    const seen = look(part);
    for (const [name, value] of kept) put(part, name, value);
    return seen;
  };
  /** The attributes that would turn it from on to off, or back. */
  const others = (part: Element): Record<string, string | null>[] => {
    // A label can't be disabled: it has a class instead.
    if (part.matches(".file-btn")) return [{ class: part.classList.contains("disabled") ? part.className.replace(/\bdisabled\b/, "") : `${part.className} disabled` }];
    if (part.matches(':disabled, [aria-disabled="true"]')) return [{ disabled: null, "aria-disabled": null }];
    return [{ disabled: "", ...(part.hasAttribute("aria-disabled") && { "aria-disabled": "true" }) }, { "aria-disabled": "true" }];
  };
  const same = [...document.querySelectorAll("button, .file-btn")]
    .filter((part) => part.checkVisibility({ visibilityProperty: true }))
    .filter((part) => {
      const now = look(part);
      return others(part).some((attributes) => lookWith(part, attributes) === now);
    })
    .map((part) => `"${part.getAttribute("aria-label") ?? part.textContent}" doesn't look switched off`);
  still.remove();
  return same;
}
