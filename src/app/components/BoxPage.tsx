import type { ReactNode } from "react";
import { usePageTitle } from "./usePageTitle";

/**
 * A page that is one short message or form, and what to do next. With an `intro`, that and the logo are its first sight,
 * and the title is for screen readers. `logo` shows the logo alone.
 */
export default function BoxPage({ title, intro, logo, children }: { title: string; intro?: string; logo?: boolean; children: ReactNode }) {
  usePageTitle(title);
  return (
    <main className="page box-page">
      {(intro || logo) && (
        <div className="box-intro">
          <img src="/logo-192.png" alt="" width={72} height={72} />
          {intro && <p className="muted">{intro}</p>}
        </div>
      )}
      <div className="box">
        <h1 tabIndex={-1} className={intro ? "sr-only" : undefined}>{title}</h1>
        {children}
      </div>
    </main>
  );
}
