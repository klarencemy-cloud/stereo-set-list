export interface Checked {
  /** Everything looked at, by its name or words. */
  checked: string[];
  /** One line for each thing that something else lies over, or that can't be seen at all. */
  problems: string[];
}

/**
 * Runs inside the page. Looks at every control and every piece of text showing, and lists those that something else lies
 * over wherever the page is scrolled to: taking its taps, or drawn on top of it.
 * It must not use anything from outside itself: the browser gets only this function's own text.
 * `within`: only there, for a panel that lies over the page on purpose.
 */
export function findCovered(within = "body"): Checked {
  const CONTROLS = "button, a[href], input, select, textarea";
  /** Lines that are tapped as well as read. */
  const TAPPED_LINES = ".stage-writing-notes .stage-row";
  /** Distance between the points looked at, in px: less than the smallest thing worth finding. */
  const STEP = 6;
  /** Where on the screen to scroll each thing to, from the top (0) to the bottom (1), until it is clear in one place.
   * On a phone on its side, only a little above the middle is clear of both the bars and a floating card. */
  const PLACES = [0.5, 0.3, 0.15, 0.7, 0.4];

  const words = (el: Element) => ((el as HTMLElement).innerText ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const nameOf = (el: Element) => el.getAttribute("aria-label") || words(el) || `<${el.tagName.toLowerCase()} class="${el.getAttribute("class") ?? ""}">`;
  const showing = (el: Element) => {
    const { width, height } = el.getBoundingClientRect();
    // 1px: text for screen readers only.
    return width > 1 && height > 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const hasOwnWords = (el: Element) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue!.trim() !== "");

  /** Whether these styles fill their box with something. Colours read as rgb(r, g, b), rgba(r, g, b, a) or color(... / a). */
  const filled = (s: CSSStyleDeclaration) => s.backgroundImage !== "none" || !/^rgba\(.*, 0\)$|\/ 0\)$/.test(s.backgroundColor);
  /** Whether an element's ::before or ::after draws anything. */
  const layerDraws = (el: Element) =>
    ["::before", "::after"].some((layer) => {
      const s = getComputedStyle(el, layer);
      return s.content !== "none" && s.content !== "normal" && (filled(s) || !/^""?$/.test(s.content));
    });
  /**
   * Whether `above` draws anything over `el`. An empty box round other things covers nothing. One that is itself round
   * `el` can only be above it by its ::before or ::after, which the browser reports as the element they belong to.
   */
  const drawsOver = (above: Element, el: Element) =>
    layerDraws(above) ||
    (!above.contains(el) && (hasOwnWords(above) || filled(getComputedStyle(above)) || above.matches("svg, svg *, img, canvas, input")));

  const targets = new Set<Element>();
  for (const el of document.querySelector(within)!.querySelectorAll("*")) {
    if (!showing(el)) continue;
    // A control's words are looked at with its box, unless it has none (display: contents).
    const control = el.closest(CONTROLS);
    if (control === el) targets.add(el);
    else if (hasOwnWords(el) && (!control || getComputedStyle(control).display === "contents")) {
      let line = el;
      while (getComputedStyle(line).display === "inline" && line.parentElement) line = line.parentElement;
      targets.add(line);
    }
  }

  const middle = (r: DOMRect) => [r.left + r.width / 2, r.top + r.height / 2] as const;

  /** Scrolls only what a finger can scroll. (scrollIntoView also moves boxes that hide what sticks out of them.) */
  const scrollTo = (el: Element, place: number) => {
    for (let box = el.parentElement; box && box !== document.body && box !== document.documentElement; box = box.parentElement) {
      const s = getComputedStyle(box);
      const [x, y] = middle(el.getBoundingClientRect());
      const [boxX, boxY] = middle(box.getBoundingClientRect());
      if (/auto|scroll/.test(s.overflowX)) box.scrollLeft += x - boxX;
      if (/auto|scroll/.test(s.overflowY)) box.scrollTop += y - boxY;
    }
    const [, y] = middle(el.getBoundingClientRect());
    window.scrollBy({ top: y - innerHeight * place, behavior: "instant" });
  };

  /** A control's whole box; for text, only where the words are. */
  const boxesOf = (el: Element) => {
    if (el.matches(CONTROLS)) return [el.getBoundingClientRect()];
    const range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
  };

  /** What lies over `el` at any point of it, by `counts`; "unseen" when none of it is on the screen. */
  const over = (el: Element, counts: (above: Element) => boolean): Element | "unseen" | null => {
    let seen = false;
    for (const r of boxesOf(el)) {
      for (let y = r.top + 2; y < r.bottom - 1; y += STEP) {
        for (let x = r.left + 2; x < r.right - 1; x += STEP) {
          // Most points have nothing over them, and asking for only the topmost thing is much quicker.
          const top = document.elementFromPoint(x, y);
          if (top && el.contains(top)) {
            seen = true;
            continue;
          }
          const stack = document.elementsFromPoint(x, y);
          const at = stack.findIndex((e) => el.contains(e));
          if (at < 0) continue;
          seen = true;
          const above = stack.slice(0, at).find(counts);
          if (above) return above;
        }
      }
    }
    return seen ? null : "unseen";
  };

  /** The same, but null as soon as there is a place to scroll to where nothing does. */
  const alwaysOver = (el: Element, counts: (above: Element) => boolean) => {
    // The same few things are above at most points, and scrolling doesn't change what they draw.
    const known = new Map<Element, boolean>();
    const countsOnce = (above: Element) => {
      if (!known.has(above)) known.set(above, counts(above));
      return known.get(above)!;
    };
    let by: Element | "unseen" | null = null;
    for (const place of PLACES) {
      scrollTo(el, place);
      const now = over(el, countsOnce);
      if (!now) return null;
      by ??= now;
    }
    return by;
  };

  const problems: string[] = [];
  const reported = new Set<Element>();
  const report = (el: Element, by: Element | "unseen" | null) => {
    if (!by || reported.has(el)) return;
    reported.add(el);
    if (by === "unseen") problems.push(`"${nameOf(el)}" can't be seen on the screen`);
    else {
      // Named by the button or card it belongs to, unless that is round both of them.
      const whole = by.closest(`${CONTROLS}, [aria-label]`);
      const cover = whole && !whole.contains(el) ? whole : by;
      problems.push(`"${nameOf(el)}" is covered by "${nameOf(cover)}${cover.contains(el) ? " (its ::before or ::after)" : ""}"`);
    }
  };

  // Taps first: whatever the browser gives a tap to.
  for (const el of targets) {
    if (!el.matches(`${CONTROLS}, ${TAPPED_LINES}`)) continue;
    const by = alwaysOver(el, () => true);
    if (by !== "unseen") report(el, by);
  }
  // Then reading: things that let taps through can still be drawn on top, so for this they all count as solid.
  const solid = document.createElement("style");
  solid.textContent = "*, *::before, *::after { pointer-events: auto !important; }";
  document.head.append(solid);
  for (const el of targets) {
    report(el, alwaysOver(el, (above) => showing(above) && drawsOver(above, el)));
  }
  solid.remove();
  return { checked: [...targets].map(nameOf), problems };
}
