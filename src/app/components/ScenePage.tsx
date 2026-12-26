import type { ReactNode } from "react";
import Scene from "./Scene";
import { usePageTitle } from "./usePageTitle";

interface Props {
  title: string;
  /** A line about the site, in the scene. The title is then only for screen readers. */
  intro?: string;
  /** What stands in the scene's ring: an icon, a letter, or the bolt, which makes it the logo. */
  inRing: ReactNode;
  /** A picture over the whole scene. */
  over?: ReactNode;
  /** For a page whose scene or parts differ in the stylesheet. */
  className?: string;
  /** The form or message. Buttons are as wide as it is. */
  children: ReactNode;
  /** What else can be done here, in the middle under it. */
  last?: ReactNode;
}

/** A page that is one short message or form with a scene: above it on a phone, beside it on a wide screen. */
export default function ScenePage({ title, intro, inRing, over, className, children, last }: Props) {
  usePageTitle(title);
  return (
    <main className={["page scene-page", intro && "with-intro", className].filter(Boolean).join(" ")}>
      <Scene inRing={inRing} line={intro} over={over} />
      <div className="scene-form">
        <h1 tabIndex={-1} className={intro ? "sr-only" : undefined}>{title}</h1>
        {children}
        {last && <div className="scene-last">{last}</div>}
      </div>
    </main>
  );
}
