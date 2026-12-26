import { Link } from "react-router-dom";
import { ChevronLeftIcon } from "../components/Icons";
import ScenePage from "../components/ScenePage";

/** An address with no page of its own. */
export default function NotFoundPage() {
  return (
    <ScenePage title="Not found" inRing={<span>?</span>}>
      <p className="muted">This page doesn't exist. The address may be wrong.</p>
      <div className="actions">
        <Link className="btn primary" to="/">
          <ChevronLeftIcon />
          All gigs
        </Link>
      </div>
    </ScenePage>
  );
}
