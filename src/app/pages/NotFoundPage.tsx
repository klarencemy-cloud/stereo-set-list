import { Link } from "react-router-dom";
import { ChevronLeftIcon } from "../components/Icons";
import { usePageTitle } from "../components/usePageTitle";

/** An address with no page of its own. */
export default function NotFoundPage() {
  usePageTitle("Not found");
  return (
    <main className="page">
      <div className="page-bar">
        <Link className="back-link" to="/">
          <ChevronLeftIcon />
          All gigs
        </Link>
      </div>
      <h1>Not found</h1>
      <p className="muted">This page doesn't exist. The address may be wrong.</p>
    </main>
  );
}
