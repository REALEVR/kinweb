import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useTitle } from "../lib/useTitle";
import {
  ACTION_LABEL, TIER_LABEL, ageText, lifeText,
  type LoggedAction, type MergeRow, type ModerationSummary, type RemovalRequest,
} from "../lib/moderation";

type Section = "removals" | "merges" | "log";
const SECTIONS: { id: Section; label: string }[] = [
  { id: "removals", label: "Removal requests" },
  { id: "merges", label: "Merges" },
  { id: "log", label: "Log" },
];

/**
 * The moderation console: removal requests to decide, merges to undo, and a
 * log of everything moderators did. It shows only what a decision needs; the
 * server enforces who may see it and refuses decisions about a moderator's
 * own family.
 */
export function ModerationPage() {
  const { user, ready } = useAuth();
  const [params, setParams] = useSearchParams();
  const section: Section = SECTIONS.find((s) => s.id === params.get("s"))?.id ?? "removals";
  const [summary, setSummary] = useState<ModerationSummary | null>(null);
  useTitle("Moderation");

  const loadSummary = useCallback(() => {
    api<ModerationSummary>("/api/moderation/summary").then(setSummary).catch(() => setSummary(null));
  }, []);
  useEffect(() => { if (user?.isModerator) loadSummary(); }, [user, loadSummary]);

  if (!ready) return <p className="empty">Loading…</p>;
  if (!user) return <Navigate to="/signin?next=%2Fmoderation" replace />;
  if (!user.isModerator) {
    return (
      <div className="state">
        <h1>Page not found</h1>
        <p className="sub">There's nothing here.</p>
        <Link to="/" className="btn">Go to the home page</Link>
      </div>
    );
  }

  return (
    <>
      <p className="eyebrow">Moderation</p>
      <h1>Moderation console</h1>
      {summary && (
        <p className="sub">
          {summary.pending === 0
            ? "No removal requests waiting."
            : `${summary.pending} removal ${summary.pending === 1 ? "request" : "requests"} waiting` +
              (summary.pendingErase ? `, ${summary.pendingErase} to delete` : "") +
              (summary.oldestPending ? `. Oldest: ${ageText(summary.oldestPending)}.` : ".")}
        </p>
      )}
      <p className="note note-top">
        You can see details here that families can't. Use them only to decide the request in front of you. Every
        decision is logged with your name.
      </p>
      <div className="seg mod-nav" role="group" aria-label="Sections">
        {SECTIONS.map((s) => (
          <button key={s.id} className={section === s.id ? "seg-btn active" : "seg-btn"} aria-pressed={section === s.id}
            onClick={() => setParams({ s: s.id })}>
            {s.label}
            {s.id === "removals" && summary?.pending ? <span className="mod-count">{summary.pending}</span> : null}
          </button>
        ))}
      </div>
      {section === "removals" && <Removals onChanged={loadSummary} />}
      {section === "merges" && <Merges />}
      {section === "log" && <Log />}
    </>
  );
}

/* ─── Removal requests ─────────────────────────────────────────────────────── */

function Removals({ onChanged }: { onChanged: () => void }) {
  const [status, setStatus] = useState<"PENDING" | "HONOURED" | "REJECTED">("PENDING");
  const [items, setItems] = useState<RemovalRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ requests: RemovalRequest[] }>(`/api/moderation/removals?status=${status}`)
      .then((d) => setItems(d.requests))
      .catch((e: Error) => setError(e.message));
  }, [status]);
  useEffect(load, [load]);

  return (
    <section aria-label="Removal requests">
      <div className="seg mod-filter" role="group" aria-label="Show">
        {(["PENDING", "HONOURED", "REJECTED"] as const).map((s) => (
          <button key={s} className={status === s ? "seg-btn active" : "seg-btn"} aria-pressed={status === s}
            onClick={() => { setNotice(null); setItems(null); setStatus(s); }}>
            {{ PENDING: "Waiting", HONOURED: "Honoured", REJECTED: "Rejected" }[s]}
          </button>
        ))}
      </div>
      {notice && <p className="ok" role="status">{notice}</p>}
      {error && <p className="err">{error}</p>}
      {items === null ? <p className="empty">Loading…</p> : items.length === 0 ? (
        <p className="empty">{status === "PENDING" ? "Nothing waiting. Removal requests appear here as soon as they're made." : "None yet."}</p>
      ) : (
        <ul className="mod-list">
          {items.map((r) => (
            <RemovalCard key={r.id} r={r} onDone={(msg) => { setNotice(msg); load(); onChanged(); }} />
          ))}
        </ul>
      )}
    </section>
  );
}

function RemovalCard({ r, onDone }: { r: RemovalRequest; onDone: (msg: string) => void }) {
  const [mode, setMode] = useState<"idle" | "erase" | "reject">("idle");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = r.person;
  const name = p.erased ? "Erased profile" : p.displayName;

  async function act(action: "honour" | "reject", e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const d = await api<{ unlocked?: boolean; tier?: string; why?: string }>(
        `/api/moderation/removals/${r.id}/${action}`,
        { method: "POST", body: JSON.stringify({ note: note.trim() || undefined }) }
      );
      onDone(
        action === "honour"
          ? r.kind === "ERASE" ? `Deleted. Nothing about ${name} is left except that the profile existed.` : `Honoured. ${name}'s profile stays hidden.`
          : d.unlocked
            ? `Rejected. ${name}'s profile is back, ${TIER_LABEL[d.tier!] ?? d.tier}.`
            : `Rejected, but the profile stays hidden: ${d.why}`
      );
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const pending = r.status === "PENDING";
  return (
    <li className="mod-item">
      <div className="mod-head">
        <div>
          <span className={r.kind === "ERASE" ? "tag tag-danger" : "tag"}>{r.kind === "ERASE" ? "Delete" : "Hide"}</span>{" "}
          <strong>{name}</strong>
          <span className="meta"> · {lifeText(p)}{p.claimed ? " · claimed" : ""} · {p.relatives} {p.relatives === 1 ? "relationship" : "relationships"}</span>
        </div>
        <span className="meta">{ageText(r.createdAt)}</span>
      </div>

      {r.reason ? <blockquote className="mod-reason">{r.reason}</blockquote> : <p className="meta">No reason given.</p>}
      <ul className="mod-signals">
        {r.signals.map((s) => <li key={s}>{s}</li>)}
        {r.otherRequests > 0 && <li>{r.otherRequests} other {r.otherRequests === 1 ? "request" : "requests"} about this profile</li>}
        {r.previousTier && <li>Was {TIER_LABEL[r.previousTier] ?? r.previousTier} before it was hidden</li>}
      </ul>
      {r.contact && (
        <p className="meta">
          Reply to <a href={`mailto:${r.contact}?subject=${encodeURIComponent("Your My Family Tree removal request")}`}>{r.contact}</a>
          {r.requester ? ` (account: ${r.requester})` : ""}
        </p>
      )}

      {!pending && (
        <p className="meta">
          {r.status === "HONOURED" ? "Honoured" : "Rejected"} by {r.resolvedBy ?? "a moderator"}
          {r.resolvedAt ? `, ${ageText(r.resolvedAt)}` : ""}{r.resolutionNote ? `: “${r.resolutionNote}”` : "."}
        </p>
      )}

      {pending && r.ownFamily && (
        <p className="note">This profile is in your own family, so another moderator needs to decide.</p>
      )}

      {pending && !r.ownFamily && mode === "idle" && (
        <div className="row-actions row-actions-start">
          {r.kind === "ERASE" ? (
            <button className="btn-danger" onClick={() => setMode("erase")}>Delete permanently…</button>
          ) : (
            <button onClick={() => act("honour")} disabled={busy}>Keep it hidden</button>
          )}
          <button className="btn-ghost" onClick={() => setMode("reject")}>Reject…</button>
        </div>
      )}

      {pending && mode === "erase" && (
        <form className="form mod-confirm" onSubmit={(e) => act("honour", e)}>
          <p>
            <strong>This deletes everything about {name}</strong>: name, dates, notes and photo, from this profile and any
            duplicates merged into it. It can't be undone. Their relationships stay, so their family's tree doesn't
            break, but they show as a locked profile.
          </p>
          <label>
            Note for the log <span className="hint">(optional)</span>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          </label>
          <div className="row-actions row-actions-start">
            <button className="btn-danger" type="submit" disabled={busy}>{busy ? "Deleting…" : "Delete permanently"}</button>
            <button className="btn-ghost" type="button" onClick={() => setMode("idle")} disabled={busy}>Cancel</button>
          </div>
        </form>
      )}

      {pending && mode === "reject" && (
        <form className="form mod-confirm" onSubmit={(e) => act("reject", e)}>
          <p>
            Reject this request if it wasn't made by or for the person it's about. The profile goes back to how it was
            {r.previousTier ? ` (${TIER_LABEL[r.previousTier] ?? r.previousTier})` : ""}, unless another request still
            keeps it hidden. Let them know why at the address above.
          </p>
          <label>
            Why? <span className="hint">(required, kept with the request)</span>
            <textarea rows={2} required minLength={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          </label>
          <div className="row-actions row-actions-start">
            <button type="submit" disabled={busy || note.trim().length < 3}>{busy ? "Rejecting…" : "Reject and restore"}</button>
            <button className="btn-ghost" type="button" onClick={() => setMode("idle")} disabled={busy}>Cancel</button>
          </div>
        </form>
      )}
      {error && <p className="err" role="alert">{error}</p>}
    </li>
  );
}

/* ─── Merges ───────────────────────────────────────────────────────────────── */

function Merges() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<MergeRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ merges: MergeRow[] }>(`/api/moderation/merges?q=${encodeURIComponent(query)}`)
      .then((d) => setItems(d.merges))
      .catch((e: Error) => setError(e.message));
  }, [query]);
  useEffect(load, [load]);

  return (
    <section aria-label="Merges">
      <p className="meta">
        Merges people approved, newest first. Undo one when a family tells you two different people were merged. The
        two profiles get their own relationships back, and the pair is never suggested again.
      </p>
      <form className="mod-search" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}>
        <label className="sr-only" htmlFor="merge-q">Find by name</label>
        <input id="merge-q" type="search" placeholder="Find by name" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className="btn-ghost">Find</button>
      </form>
      {notice && <p className="ok" role="status">{notice}</p>}
      {error && <p className="err">{error}</p>}
      {items === null ? <p className="empty">Loading…</p> : items.length === 0 ? (
        <p className="empty">{query ? "No merges match that name." : "No merges yet."}</p>
      ) : (
        <ul className="mod-list">
          {items.map((m) => <MergeCard key={m.id} m={m} onDone={(msg) => { setNotice(msg); load(); }} />)}
        </ul>
      )}
    </section>
  );
}

function MergeCard({ m, onDone }: { m: MergeRow; onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function undo(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const d = await api<{ restored: number; recreated: number; skipped: number }>(
        `/api/moderation/merges/${m.id}/undo`, { method: "POST", body: JSON.stringify({ note: note.trim() }) }
      );
      const moved = d.restored + d.recreated;
      onDone(
        `Separated. ${m.merged.displayName} is its own profile again, with ${moved} ${moved === 1 ? "relationship" : "relationships"}` +
          (d.skipped ? `; ${d.skipped} removed since the merge stayed removed.` : ".")
      );
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <li className="mod-item">
      <div className="mod-head">
        <div>
          {m.status === "REVERSED" && <><span className="tag">Undone</span>{" "}</>}
          <strong>{m.merged.displayName}</strong> <span className="meta">({lifeText(m.merged)})</span>
          <span className="meta"> merged into </span>
          <strong>{m.survivor.displayName}</strong> <span className="meta">({lifeText(m.survivor)})</span>
        </div>
        <span className="meta">{m.resolvedAt ? ageText(m.resolvedAt) : ""}</span>
      </div>
      <p className="meta">
        {m.via === "claim-and-combine"
          ? `Combined by ${m.resolvedBy ?? "the person"} when claiming their profile.`
          : `Approved by ${m.approvals} ${m.approvals === 1 ? "person" : "people"}; completed by ${m.resolvedBy ?? "a relative"}.`}
      </p>
      {m.status === "ACCEPTED" && (m.undoBlocked ? (
        <p className="meta">Can't be undone here: {m.undoBlocked}</p>
      ) : m.ownFamily ? (
        <p className="note">These profiles are in your own family, so another moderator needs to decide.</p>
      ) : !open ? (
        <div className="row-actions row-actions-start"><button className="btn-ghost" onClick={() => setOpen(true)}>Undo merge…</button></div>
      ) : (
        <form className="form mod-confirm" onSubmit={undo}>
          <p>
            <strong>Separate these two profiles?</strong> Each gets back the relationships it had, and details copied
            across are taken back. Anything people changed since the merge stays as they left it.
          </p>
          <label>
            Why? <span className="hint">(required, for the log)</span>
            <textarea rows={2} required minLength={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          </label>
          <div className="row-actions row-actions-start">
            <button type="submit" disabled={busy || note.trim().length < 3}>{busy ? "Separating…" : "Separate them"}</button>
            <button className="btn-ghost" type="button" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
          </div>
        </form>
      ))}
      {error && <p className="err" role="alert">{error}</p>}
    </li>
  );
}

/* ─── Log ──────────────────────────────────────────────────────────────────── */

function Log() {
  const [items, setItems] = useState<LoggedAction[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ actions: LoggedAction[] }>("/api/moderation/log").then((d) => setItems(d.actions)).catch((e: Error) => setError(e.message));
  }, []);
  if (error) return <p className="err">{error}</p>;
  if (!items) return <p className="empty">Loading…</p>;
  if (!items.length) return <p className="empty">No moderation actions yet.</p>;
  return (
    <ul className="mod-list mod-log" aria-label="Moderation log">
      {items.map((a) => (
        <li key={a.id} className="mod-item">
          <div className="mod-head">
            <span><strong>{ACTION_LABEL[a.action] ?? a.action}</strong> <span className="meta">by {a.moderator}</span></span>
            <time className="meta" dateTime={a.createdAt}>{new Date(a.createdAt).toLocaleString()}</time>
          </div>
          {a.note && <p className="mod-note">“{a.note}”</p>}
        </li>
      ))}
    </ul>
  );
}
