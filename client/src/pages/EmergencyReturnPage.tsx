import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { api, type EmergencyContact } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useTitle } from "../lib/useTitle";
import { ContactDetails } from "../components/EmergencyContact";

interface Check { status: string; personId: string; ref: string; access: (EmergencyContact & { until: string }) | null }

/** Where Flutterwave sends people back to. What the address says about the
 *  payment is never believed: the server asks Flutterwave. */
export function EmergencyReturnPage() {
  const { user, ready } = useAuth();
  const [params] = useSearchParams();
  const ref = params.get("tx_ref");
  const transactionId = params.get("transaction_id") ?? undefined;
  const [check, setCheck] = useState<Check | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useTitle("Emergency contact");

  const ask = useCallback(() => {
    if (!ref) return;
    setError(null);
    api<Check>(`/api/emergency/unlocks/${encodeURIComponent(ref)}/check`, { method: "POST", body: JSON.stringify({ transactionId }) })
      .then(setCheck).catch((e: Error) => setError(e.message)).finally(() => setTries((n) => n + 1));
  }, [ref, transactionId]);
  useEffect(() => { if (user) ask(); }, [user, ask]);
  // Mobile money can take a little while to confirm.
  const waiting = check?.status === "PENDING" && !!transactionId;
  useEffect(() => {
    if (!waiting || tries >= 6) return;
    const t = setTimeout(ask, 4000);
    return () => clearTimeout(t);
  }, [waiting, tries, ask]);

  if (!ready) return <p className="empty">Loading…</p>;
  if (!user) return <Navigate to={`/signin?next=${encodeURIComponent(`/emergency/return?${params}`)}`} replace />;
  const back = check ? <Link to={`/p/${check.personId}`} className="btn">Back to their profile</Link> : <Link to="/me" className="btn">Back to my family</Link>;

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
  if (check.status === "PAID" && check.access) {
    return (
      <div className="narrow">
        <h1>Emergency contact unlocked</h1>
        {import.meta.env.VITE_DEMO && <p className="note">This is the demo: no money was taken, and these details are invented.</p>}
        <div className="panel"><ContactDetails contact={check.access} until={check.access.until} /></div>
        {back}
      </div>
    );
  }
  if (check.status === "PENDING") {
    return (
      <div className="state">
        <h1>{waiting && tries < 6 ? "Confirming your payment…" : "This payment hasn't gone through"}</h1>
        <p className="sub">
          {waiting && tries < 6 ? "This can take a minute. Keep this page open."
            : "If you were charged, check again in a few minutes. Otherwise you can go back and try again."}
        </p>
        <p className="meta">Reference: <code>{check.ref}</code></p>
        <div className="row-actions"><button onClick={ask}>Check again</button>{back}</div>
      </div>
    );
  }
  return (
    <div className="state">
      <h1>These details are no longer shared</h1>
      <p className="sub">
        {check.status === "REFUNDED" ? "Your payment has been refunded."
          : check.status === "REFUND_DUE" ? "They were withdrawn before you could see them, so you're owed a refund. We've recorded it."
          : "They've been withdrawn, or your time to see them has ended."}
      </p>
      <p className="meta">Reference: <code>{check.ref}</code></p>
      <div className="row-actions">{back}</div>
    </div>
  );
}
