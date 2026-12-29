import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type PersonView } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useTitle } from "../lib/useTitle";
import { PersonCard } from "../components/PersonCard";

export function HomePage() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PersonView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const { user } = useAuth();
  useTitle(null);

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); setState("idle"); return; }
    setState("loading");
    let live = true;
    const t = setTimeout(() => {
      setError(null);
      api<{ results: PersonView[] }>(`/api/people/search?q=${encodeURIComponent(q.trim())}`)
        .then((d) => { if (live) { setResults(d.results); setState("done"); } })
        .catch((e: Error) => { if (live) { setError(e.message); setState("done"); } });
    }, 250);
    // Ignore a slow response to an older query, so results never "jump back".
    return () => { live = false; clearTimeout(t); };
  }, [q, user?.id]);

  return (
    <>
      <section className="hero">
        <div className="hero-text">
          <p className="eyebrow">Family history, together</p>
          <h1>One shared family web, built one true connection at a time.</h1>
          <p className="sub">
            Add yourself, connect your parents, children and siblings, and watch your tree join up with
            your cousins' trees — with privacy that protects the living.
          </p>
          <div className="hero-actions">
            {user
              ? <Link to="/me" className="btn btn-lg">Open my family tree</Link>
              : <>
                  <Link to="/signin?mode=register" className="btn btn-lg">Start your family tree</Link>
                  <Link to="/signin" className="btn-ghost btn-lg">Sign in</Link>
                </>}
          </div>
        </div>
        <HeroWeb />
      </section>

      <section className="search-block" aria-labelledby="search-title">
        <h2 className="h2" id="search-title">Find a relative</h2>
        <div className="search-field">
          <input id="search" type="search" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, e.g. Nakato" aria-label="Search for a person by name"
            autoComplete="off" />
        </div>
        <div aria-live="polite">
          {error && <p className="err">{error}</p>}
          {state === "loading" && <p className="meta search-status">Searching…</p>}
          {state === "done" && !error && results.length === 0 && (
            <p className="meta search-status">
              No profiles you can see match “{q.trim()}”. Living people are only findable by their own family
              {user ? "." : " — sign in if you're related."}
            </p>
          )}
          {results.length > 0 && (
            <div className="list list-grid">
              {results.map((p) => <PersonCard key={p.id} person={p} />)}
            </div>
          )}
        </div>
      </section>

      <section className="steps" aria-labelledby="how-title">
        <h2 className="h2" id="how-title">How it works</h2>
        <ol className="step-list">
          <li><span className="step-n">1</span><strong>Add yourself.</strong> Your profile is the centre of your web, and it starts family-only.</li>
          <li><span className="step-n">2</span><strong>Add who you know.</strong> Parents, children, partners, siblings — names and rough years are enough.</li>
          <li><span className="step-n">3</span><strong>Watch it join up.</strong> When a relative is already on My Family Tree, we flag the match for a person to confirm — never merged automatically.</li>
        </ol>
      </section>

      <section className="promises" id="privacy" aria-labelledby="privacy-title">
        <h2 className="h2" id="privacy-title">Privacy that protects the living</h2>
        <div className="promise-grid">
          <div className="promise"><strong>Family-only by default</strong><p>Every new profile is visible only to that person's close family. Being seen by distant relatives, or by everyone, is the person's own choice.</p></div>
          <div className="promise"><strong>Living people stay private</strong><p>Outside the family, a living relative shows as “Private relative” — no name, no dates.</p></div>
          <div className="promise"><strong>Children are never public</strong><p>Under-18s are never searchable or public, and their photos need a guardian's account.</p></div>
          <div className="promise"><strong>You can always leave</strong><p>Anyone can have a profile about them hidden at once — even without an account. <Link to="/remove">How removal works</Link>.</p></div>
        </div>
      </section>
    </>
  );
}

/** A small decorative family web for the hero. */
function HeroWeb() {
  const nodes: [number, number, number][] = [
    [150, 110, 18], [80, 50, 11], [220, 50, 11], [60, 150, 10], [240, 160, 10],
    [150, 190, 12], [30, 90, 7], [270, 100, 7], [110, 230, 7], [200, 235, 7], [150, 30, 8],
  ];
  const links = [[0,1],[0,2],[1,2],[0,3],[0,4],[0,5],[1,6],[2,7],[5,8],[5,9],[1,10],[2,10],[3,6],[4,7]];
  return (
    <svg className="hero-web" viewBox="0 0 300 260" aria-hidden="true">
      {links.map(([a, b], i) => (
        <line key={i} x1={nodes[a!]![0]} y1={nodes[a!]![1]} x2={nodes[b!]![0]} y2={nodes[b!]![1]} />
      ))}
      {nodes.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} className={i === 0 ? "hw-me" : undefined} />)}
    </svg>
  );
}
