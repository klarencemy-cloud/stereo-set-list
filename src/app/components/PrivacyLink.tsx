import { Link } from "react-router-dom";

/** Opens in a tab of its own, so what is typed on this page stays. */
export default function PrivacyLink() {
  return (
    <Link className="text-button" to="/privacy" target="_blank">
      Privacy
    </Link>
  );
}
