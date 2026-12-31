import type { ReactNode } from "react";

/** Where a setlist has no song in it, set breaks or not. */
export default function NoSongsYet({ children }: { children?: ReactNode }) {
  return (
    <div className="empty">
      <p>No songs in the setlist yet.</p>
      {children}
    </div>
  );
}
