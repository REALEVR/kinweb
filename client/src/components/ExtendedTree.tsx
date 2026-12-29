import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type TreePass } from "../lib/api";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" });
const people = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function useTreePass(on: boolean, key: string): TreePass | null {
  const [pass, setPass] = useState<TreePass | null>(null);
  const load = useCallback(() => {
    if (!on) { setPass(null); return; }
    api<TreePass>("/api/tree-pass").then(setPass).catch(() => setPass(null));
  }, [on]);
  useEffect(load, [load, key]);
  return pass;
}

/** Opens Flutterwave's payment page (in the demo, goes straight to the result). */
function PayButton({ pass, label }: { pass: TreePass; label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const d = await api<{ ref: string; link?: string }>("/api/tree-pass/checkout", { method: "POST" });
      if (d.link) window.location.assign(d.link);
      else navigate(`/tree-pass/return?tx_ref=${d.ref}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <>
      <button onClick={pay} disabled={busy || !pass.paymentsOn}>{busy ? "Opening payment…" : label}</button>
      {error && <p className="err" role="alert">{error}</p>}
    </>
  );
}

export const money = (p: TreePass["price"]) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: p.currency, minimumFractionDigits: 0 }).format(p.amount);

/** On your own page: the offer of the extended tree, or the switch for it. */
export function ExtendedTreePanel({ pass, on, onToggle }: { pass: TreePass; on: boolean; onToggle: (on: boolean) => void }) {
  const cost = money(pass.price);
  if (pass.until) {
    return (
      <section className="panel extended">
        <div className="panel-head">
          <h2 className="h2">Extended family</h2>
          <button className={on ? "btn-ghost" : undefined} onClick={() => onToggle(!on)}>
            {on ? "Show close family only" : "Show my extended family"}
          </button>
        </div>
        <p className="meta">Open until {day(pass.until)}. It doesn't renew by itself, so you won't be charged again.</p>
        {pass.canRenew && <PayButton pass={pass} label={`Add another year for ${cost}`} />}
      </section>
    );
  }
  const { older, living } = pass.opens;
  // Nobody further out to show: nothing to offer, and nothing to sell.
  if (older + living === 0) return null;
  const found = [
    older && people(older, "relative from the past", "relatives from the past"),
    living && people(living, "living relative who agreed to be seen", "living relatives who agreed to be seen"),
  ].filter(Boolean).join(" and ");
  return (
    <section className="panel extended">
      <div className="panel-head">
        <h2 className="h2">See your extended family</h2>
        <PayButton pass={pass} label={`Open it for ${cost} a year`} />
      </div>
      <p>There's more of your family here: {found}.</p>
      <ul className="extended-facts">
        <li>Your close family, everyone you add and emergency contacts stay free.</li>
        <li>Living relatives who haven't agreed stay private, whoever pays.</li>
        <li>You pay once for a year, on Flutterwave's page. It doesn't renew by itself.</li>
      </ul>
      {!pass.paymentsOn && <p className="meta">Payments aren't switched on yet.</p>}
    </section>
  );
}

/** Your own choice about being seen by distant relatives. */
export function ExtendedVisibility({ personId, visible, onChange }: { personId: string; visible: boolean; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/people/${personId}/extended`, { method: "PATCH", body: JSON.stringify({ visible: !visible }) });
      onChange();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <div className="privacy">
      <div>
        <div className="name">Distant relatives: {visible ? "can see you" : "can't see you"}</div>
        <div className="meta">
          {visible
            ? "Distant relatives who pay for the extended tree can see your name, photo, age, occupation, where you live and what you wrote about yourself. Never your emergency contact."
            : "Distant relatives see only “Private relative”, even if they pay. If you agree, those who pay for the extended tree can see your name, photo, age, occupation, where you live and what you wrote about yourself."}
        </div>
        {error && <p className="err" role="alert">{error}</p>}
      </div>
      <button className="btn-ghost" onClick={toggle} disabled={busy}>{visible ? "Stop showing me" : "I agree, show me"}</button>
    </div>
  );
}
