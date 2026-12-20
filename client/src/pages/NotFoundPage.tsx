import { Link } from "react-router-dom";
import { useTitle } from "../lib/useTitle";

export function NotFoundPage() {
  useTitle("Page not found");
  return (
    <div className="state">
      <h1>That page isn't here</h1>
      <p className="sub">The link may be mistyped, or the page may have moved.</p>
      <Link to="/" className="btn">Go to the home page</Link>
    </div>
  );
}
