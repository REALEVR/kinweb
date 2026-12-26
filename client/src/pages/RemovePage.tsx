import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type PersonView } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useTitle } from "../lib/useTitle";

/**
 * Removal / lockdown request. The brief calls this "an honest, working flow
 * from day one" — the API existed, but until now nothing in the app reached it,
 * so for a non-consenting subject it may as well not have existed.
 *
 * Works signed out on purpose: the person this is for usually has no account.
 */
export function RemovePage() {
  const { id } = useParams<{ id: string }>();
  useTitle("Remove a profile");
  return (
    <div className="narrow">
      <h1>Remove a profile about you</h1>
      <p className="sub">
        If a relative added you, or your child, to My Family Tree and you'd rather not be on it, you can have the
        profile hidden straight away. You don't need an account.
      </p>
      {id ? <RemovalForm personId={id} /> : <FindProfile />}
      <section className="panel panel-quiet">
        <h2 className="h2">What happens</h2>
        <ol className="plain-list">
          <li><strong>Immediately:</strong> the profile is locked. My Family Tree stops showing the name, dates, photo and notes to everyone — family included.</li>
          <li><strong>Its place is kept:</strong> an empty “removed” marker stays where you were, so your relatives' trees don't break apart. It says nothing about you.</li>
          <li><strong>If you asked for deletion:</strong> a person reviews the request and erases the personal data, and contacts you at the email you give.</li>
        </ol>
      </section>
    </div>
  );
}

function FindProfile() {
  const navigate = useNavigate();
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    // Accept a full profile link or a bare id.
    const m = link.trim().match(/\/p\/([a-z0-9]+)/i) ?? link.trim().match(/^([a-z0-9]{12,})$/i);
    if (!m) { setError("Paste the link to the profile — it ends in /p/ followed by a code, like /p/abc123."); return; }
    navigate(`/remove/${m[1]}`);
  }

  return (
    <form className="form panel" onSubmit={onSubmit}>
      <label>
        Link to the profile
        <input type="text" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…/p/…" />
        <span className="hint">
          Every profile page has a link at the bottom: “Ask for it to be hidden or deleted”. You can also paste the profile's address here.
        </span>
      </label>
      {error && <p className="err" role="alert">{error}</p>}
      <div><button type="submit">Continue</button></div>
    </form>
  );
}

function RemovalForm({ personId }: { personId: string }) {
  const { user } = useAuth();
  const [person, setPerson] = useState<PersonView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [kind, setKind] = useState<"LOCKDOWN" | "ERASE">("LOCKDOWN");
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    api<{ person: PersonView }>(`/api/people/${personId}`)
      .then((d) => setPerson(d.person))
      .catch((e: Error) => setLoadError(e.message));
  }, [personId]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const d = await api<{ request: { id: string } }>("/api/erasure", {
        method: "POST",
        body: JSON.stringify({
          personId,
          kind,
          reason: reason.trim() || undefined,
          contactEmail: email.trim() || undefined,
        }),
      });
      setDone(d.request.id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (loadError) return <p className="err">{loadError} <Link to="/remove">Try another link</Link></p>;
  if (!person) return <p className="empty">Loading…</p>;

  if (done) {
    return (
      <div className="panel panel-ok" role="status">
        <h2 className="h2">Done — the profile is hidden</h2>
        <p>
          My Family Tree no longer shows anything about this person.
          {kind === "ERASE" && " We'll review the deletion request and contact you."}
        </p>
        <p className="meta">Reference: <code>{done}</code>. Keep this if you need to contact us about it.</p>
      </div>
    );
  }

  if (person.visibility === "LOCKED") {
    return <div className="panel panel-ok"><p>This profile is already hidden. Nothing about the person is shown.</p></div>;
  }

  return (
    <form className="form panel" onSubmit={onSubmit}>
      <p className="meta">Profile: <strong>{person.displayName}</strong></p>
      <fieldset>
        <legend>What would you like?</legend>
        <label className="choice">
          <input type="radio" name="kind" checked={kind === "LOCKDOWN"} onChange={() => setKind("LOCKDOWN")} />
          <span><strong>Hide it</strong><br /><span className="hint">Stop showing anything about the person, right now.</span></span>
        </label>
        <label className="choice">
          <input type="radio" name="kind" checked={kind === "ERASE"} onChange={() => setKind("ERASE")} />
          <span><strong>Hide it and delete the data</strong><br /><span className="hint">Hidden now; a person then reviews and erases the details.</span></span>
        </label>
      </fieldset>
      {!user && (
        <label>
          Your email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          <span className="hint">So we can reach you about this request. We use it for nothing else.</span>
        </label>
      )}
      <label>
        Anything we should know? <span className="hint">(optional)</span>
        <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} />
      </label>
      <label className="check">
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} required />
        I am the person in this profile, or their parent, guardian or legal representative.
      </label>
      {error && <p className="err" role="alert">{error}</p>}
      <div>
        <button type="submit" className="btn-danger" disabled={busy || !confirm}>
          {busy ? "Sending…" : kind === "ERASE" ? "Hide and request deletion" : "Hide this profile"}
        </button>
      </div>
    </form>
  );
}
