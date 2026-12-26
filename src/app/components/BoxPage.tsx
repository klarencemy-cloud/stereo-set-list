import type { ReactNode } from "react";
import { usePageTitle } from "./usePageTitle";

/** A page that is one short message or form, and what to do next. Over it the logo, with `logo`. */
export default function BoxPage({ title, logo, children }: { title: string; logo?: boolean; children: ReactNode }) {
  usePageTitle(title);
  return (
    <main className="page box-page">
      {logo && (
        <div className="box-intro">
          <img src="/logo-192.png" alt="" width={72} height={72} />
        </div>
      )}
      <div className="box">
        <h1 tabIndex={-1}>{title}</h1>
        {children}
      </div>
    </main>
  );
}
