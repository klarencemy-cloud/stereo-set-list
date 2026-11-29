import type { ReactNode } from "react";

/** A link to another site, opened in a new tab that can't reach back into this one. */
export default function ExternalLink({
  href,
  onClick,
  children,
}: {
  href: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <a className="source-link" href={href} target="_blank" rel="noopener noreferrer" onClick={onClick}>
      {children}
    </a>
  );
}
