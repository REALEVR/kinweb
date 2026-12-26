import { useCallback, useEffect, useState } from "react";
import {
  api, describeRelationship, firstName, waitingText,
  type PendingConfirmation, type PersonView, type RelationshipStatus,
} from "../lib/api";

/**
 * Confirm / take back / "that's not right" for one relationship. Removing asks
 * first: it takes the relationship out of everyone's tree.
 */
export function RelationshipActions({ rel, onChanged, compact }: {
  rel: RelationshipStatus; onChanged: () => void; compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  async function run(path: string, method: string) {
    setBusy(true);
    setError(null);
    try {
      await api(path, { method });
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  if (asking) {
    return (
      <div className="rel-actions rel-confirm-remove" role="group" aria-label="Confirm removal">
        <span className="meta">Remove this relationship from everyone's tree?</span>
        <button className="btn-danger btn-sm" disabled={busy} onClick={() => run(`/api/relationships/${rel.id}`, "DELETE")}>
          {busy ? "Removing…" : "Remove"}
        </button>
        <button className="btn-ghost btn-sm" onClick={() => setAsking(false)}>Keep it</button>
      </div>
    );
  }

  return (
    <div className="rel-actions">
      {rel.canConfirm && (
        <button className="btn-sm" disabled={busy} onClick={() => run(`/api/relationships/${rel.id}/confirm`, "POST")}>
          {compact ? "Confirm" : "Yes, that's right"}
        </button>
      )}
      {rel.canRemove && (
        <button className="btn-ghost btn-sm" disabled={busy} onClick={() => setAsking(true)}>
          That's not right
        </button>
      )}
      {rel.canWithdraw && !rel.canRemove && (
        <button className="btn-link" disabled={busy} onClick={() => run(`/api/relationships/${rel.id}/confirm`, "DELETE")}>
          Take back my confirmation
        </button>
      )}
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  );
}

export function StatusChip({ rel }: { rel: RelationshipStatus }) {
  return rel.confirmed
    ? <span className="chip chip-ok" title={`${rel.have} confirmations`}>✓ Confirmed</span>
    : <span className="chip chip-wait">{waitingText(rel)}</span>;
}

/**
 * "Needs your confirmation": relationships near you that are waiting on your
 * word. This is the brief's step 4 — each relative verifies the relationship —
 * and it's the first thing a newly claimed profile sees.
 */
/**
 * What's still needed, said to the person being asked. Everything in their
 * pending list waits on them, so the useful thing to say is what their
 * confirmation would do.
 */
export function pendingText(p: PendingConfirmation, myPersonId?: string): string {
  const otherEnds = p.awaiting.filter((a) => a.id !== myPersonId);
  const named = otherEnds.filter((a) => a.visibility === "FULL").map((a) => firstName(a.displayName));
  const afterMine = Math.max(p.need - p.have - 1, 0);
  if (otherEnds.length) {
    return `Also waiting for ${named.length ? named.join(" and ") : "the person themselves"}`;
  }
  if (afterMine === 0) {
    return p.awaiting.some((a) => a.id === myPersonId) && p.have >= p.need
      ? "Only your confirmation is missing"
      : "Your confirmation would complete it";
  }
  return `After yours, it needs ${afterMine} more ${afterMine === 1 ? "relative" : "relatives"}`;
}

export function PendingConfirmations({ onChanged, myPersonId }: { onChanged: () => void; myPersonId?: string }) {
  const [items, setItems] = useState<PendingConfirmation[] | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ pending: PendingConfirmation[] }>("/api/me/pending")
      .then((d) => setItems(d.pending))
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const visible = (items ?? []).filter((i) => !skipped.has(i.id));
  if (error) return <p className="err">{error}</p>;
  if (!items || visible.length === 0) return null;

  return (
    <section className="panel pending" aria-labelledby="pending-title">
      <div className="panel-head">
        <h2 className="h2" id="pending-title">
          Needs your confirmation <span className="tag tag-accent">{visible.length}</span>
        </h2>
      </div>
      <p className="meta">
        Your relatives added these. A relationship is confirmed once the people in it agree, or enough close
        relatives do — so your word counts.
      </p>
      <ul className="pending-list">
        {visible.map((p) => (
          <li key={p.id}>
            <div className="pending-text">
              <strong>{describeRelationship(p)}</strong>
              <span className="meta">
                {p.addedByMe ? "You added this · " : ""}{pendingText(p, myPersonId)}
              </span>
            </div>
            <div className="pending-actions">
              <RelationshipActions rel={p} onChanged={() => { load(); onChanged(); }} />
              {!p.canRemove && (
                <button className="btn-link" onClick={() => setSkipped(new Set([...skipped, p.id]))}>
                  Not sure — skip
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Invite a relative to claim their profile: a link to send them. WhatsApp
 * first, since that's how families in the launch market actually share.
 */
export function InvitePanel({ person, onClose }: { person: PersonView; onClose: () => void }) {
  const [link, setLink] = useState<string | null>(null);
  const [days, setDays] = useState(14);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const name = firstName(person.displayName);

  useEffect(() => {
    api<{ token: string; expiresInDays: number }>(`/api/people/${person.id}/invite`, { method: "POST" })
      .then((d) => { setLink(`${window.location.origin}/claim/${d.token}`); setDays(d.expiresInDays); })
      .catch((e: Error) => setError(e.message));
  }, [person.id]);

  const message = link
    ? `Hi ${name}, I've added you to our family tree on My Family Tree. Open this link to claim your profile, check what it says, and add the relatives you know: ${link}`
    : "";

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy automatically — select the link and copy it.");
    }
  }

  return (
    <section className="panel" aria-labelledby="invite-title">
      <div className="panel-head">
        <h2 className="h2" id="invite-title">Invite {name} to claim this profile</h2>
        <button className="btn-ghost" onClick={onClose}>Close</button>
      </div>
      <p className="meta">
        Send this link to {name} only. Whoever opens it can claim the profile as themselves — then {name} controls
        it: who can see it, what it says, and which relationships are right.
      </p>
      {error && <p className="err" role="alert">{error}</p>}
      {!link && !error && <p className="meta">Making a link…</p>}
      {link && (
        <>
          <div className="invite-link">
            <input type="text" readOnly value={link} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} />
            <button className="btn-ghost" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
          </div>
          <div className="row-actions row-actions-start">
            <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">
              Send on WhatsApp
            </a>
            <a className="btn-ghost" href={`mailto:?subject=${encodeURIComponent("Our family tree on My Family Tree")}&body=${encodeURIComponent(message)}`}>
              Send by email
            </a>
          </div>
          <p className="hint">The link works once and expires in {days} days.</p>
        </>
      )}
    </section>
  );
}
