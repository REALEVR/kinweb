import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useTitle } from "../lib/useTitle";

type Found = { person: { id: string; displayName: string }; invitedBy: string };
type Preview =
  | ({ status: "ok" } & Found)
  | ({ status: "yours" } & Found)
  | { status: "expired" }
  | { status: "invalid" }
  | { status: "claimed" }
  | { status: "unavailable" };

/**
 * Where an invite link lands. The invited person sees whose profile it is and
 * who sent it, signs in or creates an account, confirms "this is me", and is
 * taken straight to their family — with the relationships waiting on their
 * word at the top.
 */
export function ClaimPage() {
  const { token = "" } = useParams<{ token: string }>();
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasProfile, setHasProfile] = useState<boolean | null>(null);
  const [isMe, setIsMe] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useTitle("Claim your profile");

  useEffect(() => {
    api<Preview>(`/api/claims/invite/${encodeURIComponent(token)}`)
      .then(setPreview)
      .catch((e: Error) => setLoadError(e.message));
  }, [token, user?.id]);

  useEffect(() => {
    if (!user) { setHasProfile(null); return; }
    api<{ people: unknown[] }>("/api/people/mine").then((d) => setHasProfile(d.people.length > 0)).catch(() => setHasProfile(null));
  }, [user]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api("/api/claims", { method: "POST", body: JSON.stringify({ token, note: note.trim() || undefined }) });
      navigate("/me");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (loadError) return <Message title="We couldn't open this invite" body={loadError} />;
  if (!preview || !ready) return <p className="empty">Loading…</p>;

  if (preview.status === "expired") {
    return <Message title="This invite has expired" body="Invite links last 14 days. Ask the relative who sent it for a new one." />;
  }
  if (preview.status === "invalid") {
    return <Message title="This invite link isn't valid" body="It may have been copied incompletely. Ask the relative who sent it to send it again." />;
  }
  if (preview.status === "claimed") {
    return <Message title="This profile has already been claimed" body="Someone has already claimed it. If you think that's a mistake, contact the relative who invited you." />;
  }
  if (preview.status === "unavailable") {
    return <Message title="This profile can't be claimed" body="It may have been hidden at its subject's request, or the details on it don't allow claiming." />;
  }
  if (preview.status === "yours") {
    return <Message title="This is already your profile" body="You've claimed it. Head to your family to see who's waiting on your confirmation." cta={{ to: "/me", label: "Go to my family" }} />;
  }

  const { person, invitedBy } = preview;
  const here = `/claim/${encodeURIComponent(token)}`;

  return (
    <div className="narrow">
      <p className="eyebrow">You've been invited</p>
      <h1>{invitedBy} added you to your family tree</h1>
      <p className="sub">
        They made a profile for <strong>{person.displayName}</strong>. If that's you, claim it: you'll decide who can
        see it, correct anything that's wrong, and confirm how you're related to everyone.
      </p>

      {!user && (
        <div className="panel">
          <h2 className="h2">First, sign in or create an account</h2>
          <p className="meta">You'll come straight back here afterwards.</p>
          <div className="row-actions row-actions-start">
            <Link className="btn" to={`/signin?mode=register&next=${encodeURIComponent(here)}`}>Create an account</Link>
            <Link className="btn-ghost" to={`/signin?next=${encodeURIComponent(here)}`}>I already have one</Link>
          </div>
        </div>
      )}

      {user && hasProfile && (
        <div className="panel">
          <h2 className="h2">You already have a profile</h2>
          <p className="meta">
            Your account already has its own profile, so it can't claim this one too. Joining duplicate profiles
            isn't available yet. In the meantime, ask {invitedBy} to connect your existing profile instead.
          </p>
          <div className="row-actions row-actions-start"><Link className="btn-ghost" to="/me">Go to my family</Link></div>
        </div>
      )}

      {user && hasProfile === false && (
        <form className="form panel" onSubmit={onSubmit}>
          <label className="check">
            <input type="checkbox" checked={isMe} onChange={(e) => setIsMe(e.target.checked)} required />
            <span>I am {person.displayName}.</span>
          </label>
          <label>
            Anything to add? <span className="hint">(optional — kept with the claim, e.g. “I'm Amina's mother”)</span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          </label>
          {error && <p className="err" role="alert">{error}</p>}
          <p className="meta">
            Your profile stays <strong>family-only</strong> after you claim it. Only you can make it public, and you can
            hide or delete it at any time.
          </p>
          <div><button type="submit" disabled={busy || !isMe}>{busy ? "Claiming…" : "Claim my profile"}</button></div>
        </form>
      )}
    </div>
  );
}

function Message({ title, body, cta }: { title: string; body: string; cta?: { to: string; label: string } }) {
  return (
    <div className="state">
      <h1>{title}</h1>
      <p className="sub">{body}</p>
      <Link to={cta?.to ?? "/"} className="btn">{cta?.label ?? "Go to the home page"}</Link>
    </div>
  );
}
