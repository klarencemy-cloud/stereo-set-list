import { useState } from "react";

/** What the one-form screens ask for, by the name of its box. */
export interface Typed {
  email: string;
  password: string;
  displayName: string;
  hqName: string;
  code: string;
}

export interface Boxes {
  typed: Typed;
  set: (changed: Partial<Typed>) => void;
  /** What is in the boxes of the form being sent, kept in `typed` too: some password managers fill them without telling the page. */
  read: (form: HTMLFormElement) => Typed;
}

/** What is typed in such a screen's boxes, kept from one of its forms to the next. */
export function useBoxes(start: Partial<Typed> = {}): Boxes {
  const [typed, setTyped] = useState<Typed>({ email: "", password: "", displayName: "", hqName: "", code: "", ...start });

  function read(form: HTMLFormElement): Typed {
    const now = { ...typed, ...(Object.fromEntries(new FormData(form)) as Partial<Typed>) };
    setTyped(now);
    return now;
  }

  return { typed, set: (changed) => setTyped((was) => ({ ...was, ...changed })), read };
}
