import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, lifespan, type MergeSideView, type MergeSuggestionView } from "../lib/api";
import { approvalText, likelySurvivor, matchReasons } from "../lib/duplicates";

/**
 * Possible duplicate profiles this user can help resolve. Merging joins two
 * families' records, so each profile needs a yes from someone who speaks for
 * it — often one person covers both — and any "different people" ends it.
 */
export function PossibleDuplicates({ onChanged }: { onChanged: () => void }) {
  const [items, setItems] = useState<MergeSuggestionView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ suggestions: MergeSuggestionView[] }>("/api/merges")
      .then((d) => setItems(d.suggestions))
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  if (error) return <p className="err">{error}</p>;
  if (!items) return null;
  if (!items.length) return notice ? <p className="ok" role="status">{notice}</p> : null;

  return (
    <section className="panel dupes" aria-labelledby="dupes-title">
      <div className="panel-head">
        <h2 className="h2" id="dupes-title">
          Possible duplicates <span className="tag tag-accent">{items.length}</span>
        </h2>
      </div>
      <p className="meta">
        The same person may have been added twice, by different relatives. Compare the two and tell us. Merging
        keeps everything from both — details and relationships — in one profile.
      </p>
      {notice && <p className="ok" role="status">{notice}</p>}
      {items.map((s) => (
        <DuplicatePair key={s.id} s={s} onDone={(msg) => { setNotice(msg); load(); onChanged(); }} />
      ))}
    </section>
  );
}

function DuplicatePair({ s, onDone }: { s: MergeSuggestionView; onDone: (msg: string) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waiting = approvalText(s);
  const name = s.a.person.displayName;
  const keeps = likelySurvivor(s);

  async function act(action: "approve" | "dismiss") {
    setBusy(true);
    setError(null);
    try {
      const d = await api<{ merged?: boolean }>(`/api/merges/${s.id}/${action}`, { method: "POST" });
      onDone(
        action === "dismiss"
          ? `Got it — we won't suggest those two again.`
          : d.merged
            ? `Merged. ${name} now has one profile, with everything from both.`
            : `Thanks. We'll merge them once someone in the other family agrees.`
      );
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <article className="dupe" aria-label={`Possible duplicate: ${name}`}>
      <p className="dupe-why">{matchReasons(s).join(" · ")}</p>
      <div className="dupe-sides">
        <Side side={s.a} />
        <Side side={s.b} />
      </div>
      {waiting ? (
        <p className="meta">{waiting}</p>
      ) : confirming ? (
        <div className="dupe-confirm" role="group" aria-label="Confirm merge">
          <p>
            <strong>Merge these into one profile?</strong> Nothing is lost: relationships and notes from both are
            kept. Where the two disagree, like a spelling or a year,{" "}
            {keeps ? <>we keep what's on <strong>{keeps}</strong></> : "we keep the older profile's"}. Only My Family Tree
            support can separate them again.
          </p>
          <div className="row-actions row-actions-start">
            <button onClick={() => act("approve")} disabled={busy}>{busy ? "Merging…" : "Yes, merge them"}</button>
            <button className="btn-ghost" onClick={() => setConfirming(false)} disabled={busy}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="row-actions row-actions-start">
          <button onClick={() => setConfirming(true)} disabled={busy}>Same person</button>
          <button className="btn-ghost" onClick={() => act("dismiss")} disabled={busy}>Different people</button>
        </div>
      )}
      {error && <p className="err" role="alert">{error}</p>}
    </article>
  );
}

function Side({ side }: { side: MergeSideView }) {
  const p = side.person;
  const years = lifespan(p);
  return (
    <div className="dupe-side">
      <Link to={`/p/${p.id}`} className="dupe-name">{p.displayName}</Link>
      <p className="meta">
        {[years, side.claimed ? "claimed by them" : null].filter(Boolean).join(" · ") || "No dates recorded"}
      </p>
      {(p.bio || p.deceasedNotes) && <p className="dupe-bio">{p.bio || p.deceasedNotes}</p>}
      {side.relatives.length > 0 ? (
        <ul className="dupe-rels">
          {side.relatives.map((r, i) => (
            <li key={`${r.id}-${i}`}><span className="meta">{r.relation}</span> {r.displayName}</li>
          ))}
        </ul>
      ) : (
        <p className="meta">No relatives recorded</p>
      )}
    </div>
  );
}
