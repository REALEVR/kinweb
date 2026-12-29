import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useTitle } from "../lib/useTitle";

interface Check { status: string; ref: string; until: string | null }

/** Where Flutterwave sends people back to. What the address says about the
 *  payment is never believed: the server asks Flutterwave. */
export function TreePassReturnPage() {
  const { user, ready } = useAuth();
  const [params] = useSearchParams();
  const ref = params.get("tx_ref");
  const transactionId = params.get("transaction_id") ?? undefined;
  const [check, setCheck] = useState<Check | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useTitle("Extended family");

  const ask = useCallback(() => {
    if (!ref) return;
    setError(null);
    api<Check>(`/api/tree-pass/payments/${encodeURIComponent(ref)}/check`, { method: "POST", body: JSON.stringify({ transactionId }) })
      .then(setCheck).catch((e: Error) => setError(e.message)).finally(() => setTries((n) => n + 1));
  }, [ref, transactionId]);
  useEffect(() => { if (user) ask(); }, [user, ask]);
  // Mobile money can take a little while to confirm.
  const waiting = check?.status === "PENDING" && !!transactionId && tries < 6;
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(ask, 4000);
    return () => clearTimeout(t);
  }, [waiting, tries, ask]);

  if (!ready) return <p className="empty">Loading…</p>;
  if (!user) return <Navigate to={`/signin?next=${encodeURIComponent(`/tree-pass/return?${params}`)}`} replace />;
  const back = <Link to="/me" className="btn">Back to my family</Link>;

  if (!ref || error) {
    return (
      <div className="state">
        <h1>We couldn't check your payment</h1>
        <p className="sub">{error ?? "This page needs a payment reference."}</p>
        {ref && <p className="meta">Reference: <code>{ref}</code></p>}
        <div className="row-actions">{ref && <button onClick={ask}>Check again</button>}{back}</div>
      </div>
    );
  }
  if (!check) return <p className="empty" role="status">Checking your payment…</p>;
  if (check.status === "PAID") {
    return (
      <div className="state">
        <h1>Your extended family is open</h1>
        <p className="sub">
          {check.until && `Until ${new Date(check.until).toLocaleDateString(undefined, { dateStyle: "long" })}. `}
          It doesn't renew by itself.
        </p>
        {import.meta.env.VITE_DEMO && <p className="note">This is the demo: no money was taken.</p>}
        <Link to="/me?family=extended" className="btn">See my extended family</Link>
      </div>
    );
  }
  if (check.status === "REFUNDED") {
    return (
      <div className="state">
        <h1>This payment was refunded</h1>
        <p className="meta">Reference: <code>{check.ref}</code></p>
        {back}
      </div>
    );
  }
  return (
    <div className="state">
      <h1>{waiting ? "Confirming your payment…" : "This payment hasn't gone through"}</h1>
      <p className="sub">
        {waiting ? "This can take a minute. Keep this page open."
          : "If you were charged, check again in a few minutes. Otherwise you can go back and try again."}
      </p>
      <p className="meta">Reference: <code>{check.ref}</code></p>
      <div className="row-actions"><button onClick={ask}>Check again</button>{back}</div>
    </div>
  );
}
