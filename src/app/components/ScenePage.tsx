import type { ReactNode } from "react";
import Scene from "./Scene";
import { usePageTitle } from "./usePageTitle";

interface Props {
  title: string;
  /** The page's first sight, in the scene. The title is then only for screen readers. */
  intro?: string;
  /** What stands in the scene's ring: an icon, a letter, or the bolt, which makes it the logo. */
  inRing: ReactNode;
  /** The form or message. Buttons are as wide as it is. What else can be done there goes last, in a "scene-last". */
  children: ReactNode;
}

/** A page that is one short message or form with a scene: above it on a phone, beside it on a wide screen. */
export default function ScenePage({ title, intro, inRing, children }: Props) {
  usePageTitle(title);
  return (
    <main className={intro ? "page scene-page welcome" : "page scene-page"}>
      <div className="scene-form">
        <h1 tabIndex={-1} className={intro ? "sr-only" : undefined}>{title}</h1>
        {children}
      </div>
      <Scene inRing={inRing} line={intro} />
    </main>
  );
}
