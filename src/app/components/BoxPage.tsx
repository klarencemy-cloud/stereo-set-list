import type { ReactNode } from "react";
import { usePageTitle } from "./usePageTitle";

/** A page that is one short message or form, and what to do next. */
export default function BoxPage({ title, children }: { title: string; children: ReactNode }) {
  usePageTitle(title);
  return (
    <main className="page box-page">
      <div className="box">
        <h1 tabIndex={-1}>{title}</h1>
        {children}
      </div>
    </main>
  );
}
