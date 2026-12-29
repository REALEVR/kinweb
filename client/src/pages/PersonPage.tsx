import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  age, api, firstName, initials, isPrivate, lifespan,
  type PersonRelationship, type PersonView, type ProfileResponse, type WebEdge,
} from "../lib/api";
import { useAuth } from "../lib/auth";
import { useTitle } from "../lib/useTitle";
import { directRelation, kinshipLabels, type DirectRelation } from "../lib/family";
import { PersonCard } from "../components/PersonCard";
import { FamilyTree } from "../components/FamilyTree";
import { FamilyWeb } from "../components/FamilyWeb";
import { EmergencyPanel } from "../components/EmergencyContact";
import { ExtendedTreePanel, ExtendedVisibility, useTreePass } from "../components/ExtendedTree";
import { ProfileFields, type ProfileExtras } from "../components/ProfileFields";
import { InvitePanel, RelationshipActions, StatusChip } from "../components/Relationships";

const RELATION_LABEL: Record<DirectRelation, string> = {
  PARENT: "Parent",
  CHILD: "Child",
  SPOUSE: "Spouse / partner",
  SIBLING: "Sibling",
};

type View = "tree" | "web" | "list";
const VIEWS: { id: View; label: string }[] = [
  { id: "tree", label: "Family tree" },
  { id: "web", label: "Web" },
  { id: "list", label: "List" },
];

export function PersonPage() {
  const { id } = useParams<{ id: string }>();
  return id ? <PersonProfile personId={id} /> : null;
}

/** A person's profile and the family around them. Also the body of "My family". */
export function PersonProfile({ personId, intro, refreshKey = 0 }: {
  personId: string; intro?: React.ReactNode; refreshKey?: number;
}) {
  const { user } = useAuth();
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [nodes, setNodes] = useState<PersonView[]>([]);
  const [edges, setEdges] = useState<WebEdge[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<"add" | "edit" | "invite" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const view: View = (["tree", "web", "list"] as const).find((v) => v === params.get("view")) ?? "tree";
  const extended = params.get("family") === "extended";
  const setParam = (key: string, value: string | null) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });

  const load = useCallback(() => {
    setError(null);
    Promise.all([
      api<ProfileResponse>(`/api/people/${personId}`),
      api<{ nodes: PersonView[]; edges: WebEdge[] }>(`/api/people/${personId}/web${extended ? "?extended=1" : ""}`)
        .catch(() => ({ nodes: [] as PersonView[], edges: [] as WebEdge[] })),
    ])
      .then(([p, w]) => {
        // A merged duplicate answers with the profile it was merged into: put
        // that one's address in the bar, so links and reloads use it.
        if (p.person.id !== personId) {
          navigate({ pathname: `/p/${p.person.id}`, search: window.location.search }, { replace: true });
          return;
        }
        setProfile(p); setNodes(w.nodes); setEdges(w.edges);
      })
      .catch((e: Error) => setError(e.message));
  }, [personId, navigate, extended]);

  // Reload when the signed-in user changes: what they may see changes with it.
  useEffect(() => { setPanel(null); setNotice(null); load(); }, [load, user?.id]);
  // Something outside this component changed the family (a confirmation from
  // the pending panel): refresh without closing what's open.
  useEffect(() => { if (refreshKey) load(); }, [refreshKey, load]);
  const pass = useTreePass(!!profile?.mine, `${user?.id}-${refreshKey}-${nodes.length}`);
  useTitle(profile?.person.visibility === "FULL" ? profile.person.displayName : profile ? "Profile" : null);

  if (error) {
    return (
      <div className="state">
        <h1>We couldn't open this profile</h1>
        <p className="sub">{error}</p>
        <Link to="/" className="btn">Back to search</Link>
      </div>
    );
  }
  if (!profile) return <ProfileSkeleton />;

  const { person, mine } = profile;

  if (person.visibility === "LOCKED") {
    return (
      <div className="state">
        <h1>This profile has been removed</h1>
        <p className="sub">
          The person it described asked for it to be hidden, so My Family Tree shows nothing about them.
          Their place in the family is kept so relatives' trees don't break.
        </p>
        <Link to="/" className="btn">Back to search</Link>
      </div>
    );
  }

  if (person.visibility === "LIMITED") {
    return (
      <div className="state">
        <div className="avatar avatar-muted" aria-hidden="true">{isPrivate(person) ? "?" : initials(person.displayName)}</div>
        <h1>{person.displayName}</h1>
        <p className="sub">
          {profile.inExtendedTree
            ? "They're part of your extended family, beyond your close relatives. The extended tree shows their profile."
            : <>This profile is visible to the person's close family only. {user
              ? "You aren't connected to them closely enough to see it."
              : "If you're related, sign in to see it."}</>}
        </p>
        <div className="row-actions">
          {profile.inExtendedTree && <Link to="/me" className="btn">About the extended tree</Link>}
          {!user && <Link to="/signin" className="btn">Sign in</Link>}
          <Link to="/" className="btn-ghost">Back to search</Link>
        </div>
        <RemovalLink personId={person.id} />
      </div>
    );
  }

  const years = lifespan(person);
  const name = firstName(person.displayName);

  return (
    <>
      {intro}
      <div className="profile-head">
        <div className="avatar">
          {person.photoUrl ? <img src={person.photoUrl} alt={person.displayName} /> : <span aria-hidden="true">{initials(person.displayName)}</span>}
        </div>
        <div className="profile-id">
          <h1>{person.displayName}</h1>
          <p className="sub">
            {years ?? "No dates recorded"}
            {mine && <span className="tag tag-accent">you</span>}
            {person.claimed && !mine && <span className="tag">claimed</span>}
            {person.verified && <span className="tag">verified</span>}
          </p>
        </div>
        <div className="profile-actions">
          {profile.canEdit && (
            <button className="btn-ghost" onClick={() => setPanel(panel === "edit" ? null : "edit")}
              aria-expanded={panel === "edit"}>Edit details</button>
          )}
          {profile.canInvite && (
            <button className="btn-ghost" onClick={() => setPanel(panel === "invite" ? null : "invite")}
              aria-expanded={panel === "invite"}>Invite to claim</button>
          )}
          {profile.canAddRelative && (
            <button onClick={() => setPanel(panel === "add" ? null : "add")} aria-expanded={panel === "add"}>
              + Add a relative
            </button>
          )}
        </div>
      </div>

      {(age(person) || person.occupation || person.residence) && (
        <dl className="facts">
          {age(person) && <div><dt>Age</dt><dd>{age(person)}</dd></div>}
          {person.occupation && <div><dt>Occupation</dt><dd>{person.occupation}</dd></div>}
          {person.residence && <div><dt>{person.deathYear ? "Lived in" : "Lives in"}</dt><dd>{person.residence}</dd></div>}
        </dl>
      )}
      {person.bio && <p className="bio">{person.bio}</p>}
      {person.deceasedNotes && <p className="bio bio-notes">{person.deceasedNotes}</p>}

      {notice && <p className="ok" role="status">{notice}</p>}

      {panel === "add" && (
        <AddRelative anchor={person} onClose={() => setPanel(null)}
          onAdded={(msg) => { setNotice(msg); setPanel(null); load(); }} />
      )}
      {panel === "invite" && <InvitePanel person={person} onClose={() => setPanel(null)} />}
      {panel === "edit" && (
        <EditDetails person={person} onClose={() => setPanel(null)}
          onSaved={() => { setNotice("Details saved."); setPanel(null); load(); }} />
      )}

      {mine && profile.privacyTier && (
        <PrivacyControl personId={person.id} tier={profile.privacyTier}
          effective={profile.effectiveTier ?? "FAMILY_ONLY"} hasBirthYear={!!person.birthYear} onChange={load} />
      )}

      {mine && profile.extendedVisible !== undefined && person.birthYear && (
        <ExtendedVisibility personId={person.id} visible={profile.extendedVisible} onChange={load} />
      )}

      <EmergencyPanel key={`${person.id}-${user?.id ?? ""}-${person.birthYear ?? ""}`} person={person} />

      {mine && pass && (
        <ExtendedTreePanel pass={pass} on={extended} onToggle={(v) => setParam("family", v ? "extended" : null)} />
      )}

      <div className="views">
        <ViewTabs view={view} onChange={(v) => setParam("view", v === "tree" ? null : v)} />
        <span className="views-count">{nodes.length} {nodes.length === 1 ? "person" : "people"} in view</span>
      </div>

      <div id={`panel-${view}`} role="tabpanel" aria-labelledby={`tab-${view}`}>
        {nodes.length <= 1 ? (
          <EmptyFamily name={name} canAdd={profile.canAddRelative} onAdd={() => setPanel("add")} />
        ) : view === "tree" ? (
          <FamilyTree focusId={person.id} nodes={nodes} edges={edges} />
        ) : view === "web" ? (
          <FamilyWeb focusId={person.id} focusName={person.displayName} nodes={nodes} edges={edges} />
        ) : (
          <FamilyList focus={person} nodes={nodes} edges={edges} onChanged={load} />
        )}
      </div>

      {!user && (
        <p className="note">
          <Link to="/signin">Sign in</Link> to add relatives and to see family-only profiles you're connected to.
          Living relatives appear as "Private relative" to anyone outside their family.
        </p>
      )}

      <RemovalLink personId={person.id} />
    </>
  );
}

function ViewTabs({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // Arrow keys move between tabs, per the WAI-ARIA tabs pattern.
  function onKey(e: KeyboardEvent, i: number) {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    const next = (i + d + VIEWS.length) % VIEWS.length;
    onChange(VIEWS[next]!.id);
    refs.current[next]?.focus();
  }
  return (
    <div className="seg seg-tabs" role="tablist" aria-label="How to show the family">
      {VIEWS.map((v, i) => (
        <button key={v.id} id={`tab-${v.id}`} ref={(el) => { refs.current[i] = el; }}
          role="tab" aria-selected={view === v.id} aria-controls={`panel-${v.id}`}
          tabIndex={view === v.id ? 0 : -1}
          className={view === v.id ? "seg-btn active" : "seg-btn"}
          onClick={() => onChange(v.id)} onKeyDown={(e) => onKey(e, i)}>
          {v.label}
        </button>
      ))}
    </div>
  );
}

function EmptyFamily({ name, canAdd, onAdd }: { name: string; canAdd: boolean; onAdd: () => void }) {
  return (
    <div className="empty-family">
      <svg width="120" height="80" viewBox="0 0 120 80" aria-hidden="true">
        <line x1="60" y1="40" x2="20" y2="14" className="ef-line" />
        <line x1="60" y1="40" x2="100" y2="14" className="ef-line" />
        <line x1="60" y1="40" x2="60" y2="72" className="ef-line" />
        <circle cx="20" cy="14" r="8" className="ef-ghost" />
        <circle cx="100" cy="14" r="8" className="ef-ghost" />
        <circle cx="60" cy="72" r="8" className="ef-ghost" />
        <circle cx="60" cy="40" r="12" className="ef-me" />
      </svg>
      <h2 className="h2">{canAdd ? `Start ${name}'s web` : "No relatives visible yet"}</h2>
      <p className="meta">
        {canAdd
          ? "Add a parent, child, partner or sibling. Start with whoever you know best — approximate years are fine."
          : "Relatives appear here as they're added and as you're connected to them."}
      </p>
      {canAdd && <button onClick={onAdd}>+ Add the first relative</button>}
    </div>
  );
}

function FamilyList({ focus, nodes, edges, onChanged }: {
  focus: PersonView; nodes: PersonView[]; edges: WebEdge[]; onChanged: () => void;
}) {
  const [rels, setRels] = useState<PersonRelationship[] | null>(null);
  const loadRels = useCallback(() => {
    api<{ relationships: PersonRelationship[] }>(`/api/people/${focus.id}/relationships`)
      .then((d) => setRels(d.relationships))
      .catch(() => setRels([]));
  }, [focus.id]);
  // Refetch when the family changes (edges is a new array after every load).
  useEffect(loadRels, [loadRels, edges]);

  const kin = kinshipLabels(focus.id, edges);
  const order: DirectRelation[] = ["PARENT", "SPOUSE", "SIBLING", "CHILD"];
  const direct = [...(rels ?? [])].sort((x, y) => order.indexOf(x.relation) - order.indexOf(y.relation));
  const directIds = new Set(direct.map((d) => d.other.id));
  // Before the statuses arrive, fall back to reading direct relatives off the edges.
  const fallbackIds = new Set(
    nodes.filter((n) => n.id !== focus.id && directRelation(focus.id, n.id, edges)).map((n) => n.id)
  );
  const extended = nodes.filter((n) => n.id !== focus.id && !directIds.has(n.id) && !(rels === null && fallbackIds.has(n.id)));

  return (
    <>
      <h2 className="h2">Close family <span className="tag">{rels ? direct.length : fallbackIds.size}</span></h2>
      {rels === null ? (
        <p className="meta">Loading…</p>
      ) : (
        <ul className="rel-list">
          {direct.map((r) => (
            <li key={r.id} className={r.confirmed ? "rel-item" : "rel-item rel-item-wait"}>
              <PersonCard person={r.other} relation={RELATION_LABEL[r.relation]} />
              <div className="rel-status">
                <StatusChip rel={r} />
                <RelationshipActions rel={r} compact onChanged={onChanged} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {extended.length > 0 && (
        <>
          <h2 className="h2">Wider family <span className="tag">{extended.length}</span></h2>
          <div className="list list-grid">
            {extended.map((n) => <PersonCard key={n.id} person={n} relation={kin.get(n.id)} />)}
          </div>
        </>
      )}
    </>
  );
}

function RemovalLink({ personId }: { personId: string }) {
  return (
    <p className="removal">
      Is this profile about you, or your child? <Link to={`/remove/${personId}`}>Ask for it to be hidden or deleted</Link>
      {" "}— no account needed.
    </p>
  );
}

/* ─── Forms ──────────────────────────────────────────────────────────────── */

const THIS_YEAR = new Date().getFullYear();

function YearInput({ label, hint, value, onChange, required }: {
  label: string; hint?: string; value: string; onChange: (v: string) => void; required?: boolean;
}) {
  return (
    <label>
      {label} {hint && <span className="hint">{hint}</span>}
      <input type="number" inputMode="numeric" min={1000} max={THIS_YEAR} value={value} required={required}
        onChange={(e) => onChange(e.target.value)} placeholder="e.g. 1964" />
    </label>
  );
}

function AddRelative({ anchor, onAdded, onClose }: {
  anchor: PersonView; onAdded: (msg: string) => void; onClose: () => void;
}) {
  const [relation, setRelation] = useState<DirectRelation>("PARENT");
  const [displayName, setDisplayName] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [deceased, setDeceased] = useState(false);
  const [deathYear, setDeathYear] = useState("");
  const [extras, setExtras] = useState<ProfileExtras>({ photoUrl: null, occupation: "", residence: "" });
  const [bio, setBio] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const name = firstName(anchor.displayName);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    // PARENT edges are directional (a is parent of b). "Parent" means the new
    // person is the parent, so the edge runs TO the anchor; "Child" runs FROM it.
    const type = relation === "CHILD" ? "PARENT" : relation;
    const direction = relation === "PARENT" ? "TO" : "FROM";
    try {
      const d = await api<{ person: PersonView; mergeSuggestions: number }>(
        `/api/people/${anchor.id}/relatives`,
        {
          method: "POST",
          body: JSON.stringify({
            type,
            direction,
            displayName: displayName.trim(),
            birthYear: birthYear ? Number(birthYear) : null,
            deathYear: deceased && deathYear ? Number(deathYear) : null,
            bio: bio.trim() || null,
            ...extras,
          }),
        }
      );
      onAdded(
        `${d.person.displayName} added as ${name}'s ${RELATION_LABEL[relation].toLowerCase()}.` +
          (d.mergeSuggestions > 0
            ? " They may already be on My Family Tree — compare them under “Possible duplicates” on My family."
            : "")
      );
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="add-title">
      <div className="panel-head">
        <h2 className="h2" id="add-title">Add a relative of {name}</h2>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
      </div>
      <form className="form" onSubmit={onSubmit}>
        <fieldset>
          <legend>They are {name}'s…</legend>
          <div className="seg" role="radiogroup">
            {(Object.keys(RELATION_LABEL) as DirectRelation[]).map((r) => (
              <button type="button" key={r} role="radio" aria-checked={relation === r}
                className={relation === r ? "seg-btn active" : "seg-btn"} onClick={() => setRelation(r)}>
                {RELATION_LABEL[r]}
              </button>
            ))}
          </div>
        </fieldset>
        <label>
          Full name
          <input type="text" required value={displayName} onChange={(e) => setDisplayName(e.target.value)}
            autoFocus maxLength={120} autoComplete="off" />
        </label>
        <div className="form-row">
          <YearInput label="Birth year" hint="(approximate is fine)" value={birthYear} onChange={setBirthYear} />
          <label className="check">
            <input type="checkbox" checked={deceased} onChange={(e) => setDeceased(e.target.checked)} />
            Has passed away
          </label>
          {deceased && <YearInput label="Year of death" value={deathYear} onChange={setDeathYear} />}
        </div>
        <ProfileFields value={extras} onChange={setExtras} lived={deceased} />
        <label>
          Notes <span className="hint">(optional)</span>
          <textarea rows={2} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={2000} />
        </label>
        {error && <p className="err" role="alert">{error}</p>}
        <p className="meta">
          Everyone you add starts <strong>family-only</strong>. Living relatives show as "Private relative" to
          anyone outside the family, and only the person themselves can make their profile public.
        </p>
        <div>
          <button type="submit" disabled={busy || !displayName.trim()}>
            {busy ? "Adding…" : "Add to the family"}
          </button>
        </div>
      </form>
    </section>
  );
}

function EditDetails({ person, onSaved, onClose }: { person: PersonView; onSaved: () => void; onClose: () => void }) {
  const [displayName, setDisplayName] = useState(person.displayName);
  const [birthYear, setBirthYear] = useState(person.birthYear ? String(person.birthYear) : "");
  const [deathYear, setDeathYear] = useState(person.deathYear ? String(person.deathYear) : "");
  const [extras, setExtras] = useState<ProfileExtras>({
    photoUrl: person.photoUrl ?? null, occupation: person.occupation ?? "", residence: person.residence ?? "",
  });
  const [bio, setBio] = useState(person.bio ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api(`/api/people/${person.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          displayName: displayName.trim(),
          birthYear: birthYear ? Number(birthYear) : null,
          deathYear: deathYear ? Number(deathYear) : null,
          bio: bio.trim() || null,
          occupation: extras.occupation,
          residence: extras.residence,
          // Only when changed: a photo hidden from this editor mustn't be wiped.
          ...(extras.photoUrl !== (person.photoUrl ?? null) ? { photoUrl: extras.photoUrl } : {}),
        }),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="edit-title">
      <div className="panel-head">
        <h2 className="h2" id="edit-title">Edit details</h2>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
      </div>
      <form className="form" onSubmit={onSubmit}>
        <label>
          Full name
          <input type="text" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={120} />
        </label>
        <div className="form-row">
          <YearInput label="Birth year" value={birthYear} onChange={setBirthYear} />
          <YearInput label="Year of death" hint="(leave empty if living)" value={deathYear} onChange={setDeathYear} />
        </div>
        <ProfileFields value={extras} onChange={setExtras} lived={!!deathYear} />
        <label>
          About
          <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={2000} />
        </label>
        {error && <p className="err" role="alert">{error}</p>}
        <div>
          <button type="submit" disabled={busy || !displayName.trim()}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </section>
  );
}

function PrivacyControl({ personId, tier, effective, hasBirthYear, onChange }: {
  personId: string; tier: string; effective: string; hasBirthYear: boolean; onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestedPublic = tier === "PUBLIC";
  const isPublic = effective === "PUBLIC";

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/people/${personId}/privacy`, {
        method: "PATCH",
        body: JSON.stringify({ privacyTier: requestedPublic ? "FAMILY_ONLY" : "PUBLIC" }),
      });
      onChange();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Tell the truth about the effective tier. Before, the UI said "Public"
  // whenever the claimant had asked for it, even when the privacy gate was
  // still holding the profile at family-only.
  let explain: string;
  if (isPublic) explain = "Anyone can find your profile in search and see your photo, age, occupation and where you live. Never your emergency contact.";
  else if (requestedPublic && !hasBirthYear) explain = "You chose public, but your profile stays family-only until you add your birth year — we can't show a profile publicly without knowing its owner is an adult.";
  else if (requestedPublic) explain = "You chose public, but your profile stays family-only: profiles of under-18s are never public.";
  else explain = "Only your close family, up to first cousins, can see your details.";

  return (
    <div className={`privacy${requestedPublic && !isPublic ? " privacy-warn" : ""}`}>
      <div>
        <div className="name">
          Your visibility: {isPublic ? "Public" : "Family only"}
        </div>
        <div className="meta">{explain}</div>
        {error && <p className="err" role="alert">{error}</p>}
      </div>
      <button className="btn-ghost" onClick={toggle} disabled={busy}>
        {requestedPublic ? "Make family-only" : "Make public"}
      </button>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className="skeleton" aria-busy="true" aria-label="Loading profile">
      <div className="profile-head">
        <div className="avatar sk" />
        <div style={{ flex: 1 }}>
          <div className="sk sk-line" style={{ width: "40%", height: 26 }} />
          <div className="sk sk-line" style={{ width: "20%" }} />
        </div>
      </div>
      <div className="sk sk-block" />
    </div>
  );
}
