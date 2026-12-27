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

/** The scene and what is beside or under it: above it on a phone, beside it on a wide screen. By itself for a page that
 *  has no title or heading yet, while it loads. */
export function SceneLayout({ intro, inRing, over, className, children }: Pick<Props, "intro" | "inRing" | "over" | "className" | "children">) {
  return (
    <main className={["page scene-page", intro && "with-intro", className].filter(Boolean).join(" ")}>
      <Scene inRing={inRing} line={intro} over={over} />
      <div className="form-box scene-form">{children}</div>
    </main>
  );
}

/** A page that is one short message or form with a scene. */
export default function ScenePage({ title, children, last, ...scene }: Props) {
  usePageTitle(title);
  return (
    <SceneLayout {...scene}>
      <h1 tabIndex={-1} className={scene.intro ? "sr-only" : undefined}>{title}</h1>
      {children}
      {last && <div className="scene-last">{last}</div>}
    </SceneLayout>
  );
}
