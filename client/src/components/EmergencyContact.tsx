import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, firstName, type EmergencyContact as Contact, type EmergencyPrice, type EmergencyState, type PersonView } from "../lib/api";

const money = (p: EmergencyPrice) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: p.currency, minimumFractionDigits: 0 }).format(p.amount);
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * Emergency contact on a profile. Its owner adds and withdraws it here;
 * relatives pay to see it. Anyone else sees nothing at all, not even that
 * there is one.
 */
export function EmergencyPanel({ person }: { person: PersonView }) {
  const [state, setState] = useState<EmergencyState | null>(null);
  useEffect(() => {
    let live = true;
    setState(null);
    api<EmergencyState>(`/api/people/${person.id}/emergency`)
      .then((s) => { if (live) setState(s); })
      .catch(() => { if (live) setState({ role: "none" }); });
    return () => { live = false; };
  }, [person.id]);

  if (!state || state.role === "none") return null;
  if (state.role === "owner-blocked") {
    return (
      <section className="panel emergency">
        <h2 className="h2">Emergency contact</h2>
        <p className="meta">To add one, first add your birth year under “Edit details”. Only adults can share an emergency contact.</p>
      </section>
    );
  }
  return state.role === "owner"
    ? <OwnerPanel personId={person.id} state={state} onChange={setState} />
    : <RelativePanel person={person} state={state} />;
}

export function ContactDetails({ contact, until }: { contact: Contact; until: string }) {
  return (
    <div className="emergency-open">
      <dl className="facts">
        {contact.phone && <div><dt>Phone</dt><dd><a href={`tel:${contact.phone}`}>{contact.phone}</a></dd></div>}
        {contact.email && <div><dt>Email</dt><dd><a href={`mailto:${contact.email}`}>{contact.email}</a></dd></div>}
        {contact.note && <div><dt>Note</dt><dd>{contact.note}</dd></div>}
      </dl>
      <p className="meta">You can see this until {when(until)}.</p>
    </div>
  );
}

function RelativePanel({ person, state }: { person: PersonView; state: Extract<EmergencyState, { role: "relative" }> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const name = firstName(person.displayName);
  const cost = money(state.price);

  async function pay(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const d = await api<{ ref: string; link?: string }>(`/api/people/${person.id}/emergency/unlock`, {
        method: "POST", body: JSON.stringify({ reason: reason.trim() }),
      });
      if (d.link) window.location.assign(d.link);
      else navigate(`/emergency/return?tx_ref=${d.ref}`); // the demo, which takes no money
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="panel emergency" id="emergency">
      <div className="panel-head">
        <h2 className="h2">Emergency contact</h2>
        {!state.access && !open && state.paymentsOn && <button onClick={() => setOpen(true)}>Unlock for {cost}</button>}
      </div>
      {state.access ? <ContactDetails contact={state.access} until={state.access.until} /> : (
        <>
          <p>
            {name} has left contact details for relatives to use in an emergency. Unlocking them costs {cost} and
            lasts {state.price.hours} hours.
          </p>
          <p className="emergency-first">If someone is in danger now, call your local emergency number first.</p>
          {!state.paymentsOn && <p className="meta">Payments aren't switched on yet, so this can't be unlocked.</p>}
          {open && (
            <form className="form" onSubmit={pay}>
              <label>
                What's the emergency?
                <textarea rows={2} required minLength={10} maxLength={300} value={reason} autoFocus
                  onChange={(e) => setReason(e.target.value)} />
                <span className="hint">{name} will see your name, this reason and the time.</span>
              </label>
              <p className="meta">
                You pay on Flutterwave's page, from any country it accepts. We send Flutterwave your name and email for
                the receipt, and don't tell it whose details these are.
              </p>
              {error && <p className="err" role="alert">{error}</p>}
              <div className="row-actions row-actions-start">
                <button type="submit" disabled={busy || reason.trim().length < 10}>{busy ? "Opening payment…" : `Pay ${cost}`}</button>
                <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}

function OwnerPanel({ personId, state, onChange }: {
  personId: string; state: Extract<EmergencyState, { role: "owner" }>; onChange: (s: EmergencyState) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState(state.contact?.phone ?? "");
  const [email, setEmail] = useState(state.contact?.email ?? "");
  const [note, setNote] = useState(state.contact?.note ?? "");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cost = money(state.price);

  async function run(action: () => Promise<EmergencyState>) {
    setBusy(true);
    setError(null);
    try { onChange(await action()); setEditing(false); setAgree(false); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(() => api(`/api/people/${personId}/emergency`, { method: "PUT", body: JSON.stringify({ phone, email: email.trim(), note, agree }) }));
  };
  const withdraw = () => run(async () => {
    await api("/api/emergency-contact", { method: "DELETE" });
    setPhone(""); setEmail(""); setNote("");
    return { ...state, contact: null };
  });

  return (
    <section className="panel emergency" id="emergency">
      <div className="panel-head">
        <h2 className="h2">Your emergency contact</h2>
        {!editing && (
          <div className="row-actions">
            <button className="btn-ghost" onClick={() => setEditing(true)}>{state.contact ? "Change" : "Add"}</button>
            {state.contact && <button className="btn-ghost" onClick={withdraw} disabled={busy}>Stop sharing</button>}
          </div>
        )}
      </div>
      {!editing && (state.contact ? (
        <>
          <dl className="facts">
            {state.contact.phone && <div><dt>Phone</dt><dd>{state.contact.phone}</dd></div>}
            {state.contact.email && <div><dt>Email</dt><dd>{state.contact.email}</dd></div>}
            {state.contact.note && <div><dt>Note</dt><dd>{state.contact.note}</dd></div>}
          </dl>
          <p className="meta">Hidden from everyone. A relative can pay {cost} to see it for {state.price.hours} hours, and you'll see who did and why.</p>
        </>
      ) : (
        <p className="meta">Not shared. If you add one, relatives in your family web can pay {cost} to see it in an emergency.</p>
      ))}
      {editing && (
        <form className="form" onSubmit={save}>
          <div className="form-row">
            <label>Phone <span className="hint">(with country code)</span>
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+256 700 000000" autoComplete="tel" maxLength={30} />
            </label>
            <label>Email
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </label>
          </div>
          <label>Note <span className="hint">(optional: who else to ask for, allergies)</span>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </label>
          <label className="check">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required />
            I agree that any relative in my family web can see these details by paying {cost}. I can stop sharing at any time.
          </label>
          {error && <p className="err" role="alert">{error}</p>}
          <div className="row-actions row-actions-start">
            <button type="submit" disabled={busy || !agree || !(phone.trim() || email.trim())}>{busy ? "Saving…" : "Save"}</button>
            <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
      {!editing && error && <p className="err" role="alert">{error}</p>}
      {state.seenBy.length > 0 && (
        <>
          <h3 className="emergency-log-title">Who has seen it</h3>
          <ul className="plain-list">
            {state.seenBy.map((s) => <li key={s.id}><strong>{s.name}</strong>, {when(s.at)}: “{s.reason}”</li>)}
          </ul>
        </>
      )}
    </section>
  );
}
