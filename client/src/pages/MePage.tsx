import { useEffect, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { api, type PersonView } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useTitle } from "../lib/useTitle";
import { ProfileFields, type ProfileExtras } from "../components/ProfileFields";
import { PersonProfile } from "./PersonPage";
import { PendingConfirmations } from "../components/Relationships";
import { PossibleDuplicates } from "../components/Duplicates";

export function MePage() {
  const { user, ready } = useAuth();
  const [mine, setMine] = useState<PersonView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  useTitle("My family");

  useEffect(() => {
    if (!user) return;
    api<{ people: PersonView[] }>("/api/people/mine")
      .then((d) => setMine(d.people))
      .catch((e: Error) => setError(e.message));
  }, [user]);

  if (!ready) return <p className="empty">Loading…</p>;
  if (!user) return <Navigate to="/signin" replace />;
  if (error) return <p className="err">{error}</p>;
  if (mine === null) return <p className="empty">Loading…</p>;

  if (mine.length === 0) {
    return (
      <>
        <h1>Welcome, {user.displayName}</h1>
        <p className="sub">Let's start your family tree. It takes a minute.</p>
        <p className="note note-top">
          Did a relative send you an invite link? Open that link instead — it lets you claim the profile they
          already made for you, connected to your family. Creating a new profile here would make a duplicate.
        </p>
        <CreateSelf defaultName={user.displayName} onCreated={(p) => setMine([p])} />
      </>
    );
  }

  return (
    <PersonProfile
      personId={mine[0]!.id}
      refreshKey={refreshKey}
      intro={
        <>
          <p className="eyebrow">My family</p>
          <PendingConfirmations myPersonId={mine[0]!.id} onChanged={() => setRefreshKey((k) => k + 1)} />
          <PossibleDuplicates onChanged={() => setRefreshKey((k) => k + 1)} />
        </>
      }
    />
  );
}

function CreateSelf({ defaultName, onCreated }: { defaultName: string; onCreated: (p: PersonView) => void }) {
  const [displayName, setDisplayName] = useState(defaultName);
  const [birthYear, setBirthYear] = useState("");
  const [extras, setExtras] = useState<ProfileExtras>({ photoUrl: null, occupation: "", residence: "" });
  const [bio, setBio] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const d = await api<{ person: PersonView }>("/api/people", {
        method: "POST",
        body: JSON.stringify({
          displayName: displayName.trim(),
          birthYear: birthYear ? Number(birthYear) : null,
          bio: bio.trim() || null,
          ...extras,
          claimAsSelf: true,
        }),
      });
      onCreated(d.person);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <h2 className="h2">Step 1 of 2 — add yourself</h2>
      <p className="meta">
        You're the centre of your tree. Your profile starts <strong>family-only</strong>: only relatives
        you're connected to can see it. Next, you'll add your parents, children, partner or siblings.
      </p>
      <form className="form" onSubmit={onSubmit}>
        <label>
          Your full name
          <input type="text" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={120} autoComplete="name" />
        </label>
        <label>
          Birth year <span className="hint">(optional — needed later if you want a public profile)</span>
          <input type="number" inputMode="numeric" min={1900} max={new Date().getFullYear()} value={birthYear}
            onChange={(e) => setBirthYear(e.target.value)} placeholder="e.g. 1990" />
        </label>
        <ProfileFields value={extras} onChange={setExtras} />
        <label>
          A line about you <span className="hint">(optional)</span>
          <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={2000} />
        </label>
        {error && <p className="err" role="alert">{error}</p>}
        <div>
          <button type="submit" disabled={busy || !displayName.trim()}>
            {busy ? "Saving…" : "Create my profile"}
          </button>
        </div>
      </form>
    </div>
  );
}
