import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { select } from "d3-selection";
import { zoom, zoomIdentity, zoomTransform, type ZoomBehavior } from "d3-zoom";
import { age, isPrivate, lifespan, type PersonView, type WebEdge } from "../lib/api";
import {
  familySides, generationLabel, kinshipLabels, layoutTree, relationPath,
  type PathLink, type TreeGeometry, type TreeLink,
} from "../lib/family";

/**
 * The conventional family chart: ancestors above, descendants below, couples
 * joined. This is the daily-use view (the brief's "pedigree/tree view as the
 * default"); FamilyWeb is the shareable one.
 *
 * What makes it readable rather than just drawn:
 *  - each row is a labelled generation band ("Grandparents", "Children"…);
 *  - each parent's side of the family has its own colour, named after that
 *    parent (we never guess maternal/paternal: the data records no gender);
 *  - pointing at or tabbing to anyone traces how they're related to the
 *    person in the middle and spells the chain out underneath;
 *  - drag to move, pinch or ctrl+scroll to zoom, with Fit and Centre buttons.
 *
 * Every card is a link that re-centres the tree on that person, so the whole
 * web is navigable one hop at a time without ever loading more than the
 * privacy-filtered neighbourhood the server returns. Nothing here can reveal
 * more than those projected nodes already do.
 */

const G: TreeGeometry = { cardWidth: 224, cardHeight: 88, colGap: 22, rowGap: 62 };
/** Room on the left of the canvas for the generation labels. */
const GUTTER = 136;
const MIN_K = 0.35;
const MAX_K = 2;

const STEP_WORD: Record<PathLink["step"], string> = {
  parent: "parent", child: "child", partner: "partner", sibling: "sibling",
};

function initials(name: string): string {
  const words = name.replace(/[^\p{L}\s'-]/gu, "").split(/\s+/).filter(Boolean);
  return (words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?");
}

const firstName = (p?: PersonView) => (p && !isPrivate(p) && p.visibility !== "LOCKED" ? p.displayName.split(/\s+/)[0]! : null);

export function FamilyTree({ focusId, nodes, edges }: { focusId: string; nodes: PersonView[]; edges: WebEdge[] }) {
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const birth = useCallback((id: string) => byId.get(id)?.birthYear ?? 9999, [byId]);
  const layout = useMemo(
    () => layoutTree(focusId, nodes.map((n) => n.id), edges, G, birth),
    [focusId, nodes, edges, birth]
  );
  const kin = useMemo(() => kinshipLabels(focusId, edges), [focusId, edges]);
  const sides = useMemo(() => familySides(focusId, edges, birth), [focusId, edges, birth]);
  const focus = byId.get(focusId);
  const focusFirst = firstName(focus);

  // Generation bands, top to bottom.
  const bands = useMemo(() => {
    const rows = new Map<number, number>();
    for (const n of layout.nodes.values()) rows.set(n.gen, n.y);
    return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([gen, y]) => ({ gen, y }));
  }, [layout]);

  const confirmedCount = edges.filter((e) => e.confirmed).length;

  // ─── Pan and zoom ──────────────────────────────────────────────────────────
  const viewRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<ZoomBehavior<HTMLDivElement, unknown> | null>(null);
  const animTimer = useRef<number>();
  const [scale, setScale] = useState(1);
  const W = layout.width + GUTTER;
  const H = layout.height;

  // A layout effect, because the opening position below needs the zoom set up:
  // as a plain effect it ran too late, and the tree opened at its top-left.
  useLayoutEffect(() => {
    const view = viewRef.current;
    const stage = stageRef.current;
    if (!view || !stage) return;
    const z = zoom<HTMLDivElement, unknown>()
      .scaleExtent([MIN_K, MAX_K])
      // A plain scroll wheel keeps scrolling the page; pinch (which browsers
      // report as ctrl+wheel) and ctrl/cmd+scroll zoom the tree.
      .filter((ev: Event & { ctrlKey?: boolean; metaKey?: boolean; button?: number }) =>
        ev.type === "wheel" ? !!(ev.ctrlKey || ev.metaKey) : !ev.button)
      .on("zoom", (ev) => {
        const t = ev.transform;
        stage.style.transform = `translate(${t.x}px, ${t.y}px) scale(${t.k})`;
        setScale(t.k);
      });
    zoomRef.current = z;
    const s = select(view).call(z).on("dblclick.zoom", null);
    return () => { s.on(".zoom", null); };
  }, []);

  /** Move the view, gliding unless the person prefers reduced motion. */
  const moveTo = useCallback((x: number, y: number, k: number, animate = true) => {
    const view = viewRef.current;
    const stage = stageRef.current;
    const z = zoomRef.current;
    if (!view || !stage || !z) return;
    if (animate) {
      stage.classList.add("ftree-gliding");
      window.clearTimeout(animTimer.current);
      animTimer.current = window.setTimeout(() => stage.classList.remove("ftree-gliding"), 420);
    }
    select(view).call(z.transform, zoomIdentity.translate(x, y).scale(k));
  }, []);

  const fitScale = useCallback(() => {
    const view = viewRef.current;
    if (!view) return 1;
    return Math.max(MIN_K, Math.min(1, (view.clientWidth - 24) / W, (view.clientHeight - 24) / H));
  }, [W, H]);

  const fit = useCallback((animate = true) => {
    const view = viewRef.current;
    if (!view) return;
    const k = fitScale();
    moveTo((view.clientWidth - W * k) / 2, (view.clientHeight - H * k) / 2, k, animate);
  }, [W, H, fitScale, moveTo]);

  const centreOn = useCallback((id: string, k?: number, animate = true) => {
    const view = viewRef.current;
    const n = layout.nodes.get(id);
    if (!view || !n) return;
    const kk = k ?? zoomTransform(view).k;
    moveTo(
      view.clientWidth / 2 - (GUTTER + n.x + G.cardWidth / 2) * kk,
      view.clientHeight / 2 - (n.y + G.cardHeight / 2) * kk,
      kk,
      animate
    );
  }, [layout, moveTo]);

  // Open showing the whole family if it fits legibly, otherwise the focus
  // person at a comfortable size. Re-centring on someone else glides.
  const opened = useRef(false);
  useLayoutEffect(() => {
    const k = fitScale();
    if (k >= 0.7) fit(opened.current);
    else centreOn(focusId, (viewRef.current?.clientWidth ?? 800) < 600 ? 0.62 : 0.85, opened.current);
    opened.current = true;
  }, [layout, focusId, fit, fitScale, centreOn]);

  const zoomBy = (factor: number) => {
    const view = viewRef.current;
    if (view && zoomRef.current) {
      stageRef.current?.classList.add("ftree-gliding");
      window.clearTimeout(animTimer.current);
      animTimer.current = window.setTimeout(() => stageRef.current?.classList.remove("ftree-gliding"), 420);
      select(view).call(zoomRef.current.scaleBy, factor);
    }
  };

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const view = viewRef.current;
    const z = zoomRef.current;
    if (!view || !z) return;
    const pan: Record<string, [number, number]> = {
      ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60],
    };
    if (pan[e.key]) {
      e.preventDefault();
      const k = zoomTransform(view).k;
      select(view).call(z.translateBy, pan[e.key]![0] / k, pan[e.key]![1] / k);
    } else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomBy(1.25); }
    else if (e.key === "-") { e.preventDefault(); zoomBy(0.8); }
    else if (e.key === "0") { e.preventDefault(); fit(); }
  }

  /** Keep a card that receives keyboard focus inside the viewport. */
  function revealCard(id: string) {
    const view = viewRef.current;
    const n = layout.nodes.get(id);
    if (!view || !n) return;
    view.scrollTop = 0;
    view.scrollLeft = 0;
    const t = zoomTransform(view);
    const left = t.x + (GUTTER + n.x) * t.k;
    const top = t.y + n.y * t.k;
    const outside = left < 0 || top < 0 ||
      left + G.cardWidth * t.k > view.clientWidth || top + G.cardHeight * t.k > view.clientHeight;
    if (outside) centreOn(id);
  }

  // ─── How are we related? ───────────────────────────────────────────────────
  const [hover, setHover] = useState<string | null>(null);
  useEffect(() => setHover(null), [focusId]);
  const path = useMemo(
    () => (hover && hover !== focusId ? relationPath(focusId, hover, edges) : null),
    [hover, focusId, edges]
  );
  const onPath = useMemo(() => {
    if (!path) return null;
    const ids = new Set([focusId, ...path.map((l) => l.to)]);
    const pairs = new Set(path.flatMap((l) => [`${l.from}|${l.to}`, `${l.to}|${l.from}`]));
    const siblings = new Set(path.filter((l) => l.step === "sibling").flatMap((l) => [l.from, l.to]));
    /** Is the line between these two people part of the path? A child's line
     *  also carries the step between siblings who share that parent. */
    const lit = (a: string, b: string) => pairs.has(`${a}|${b}`);
    const litDescent = (parent: string, child: string) => lit(parent, child) || siblings.has(child);
    return { ids, lit, litDescent };
  }, [path, focusId]);

  const nameOf = (id: string) => {
    const p = byId.get(id);
    if (!p) return "someone";
    return p.visibility === "LOCKED" ? "a removed profile" : p.displayName;
  };

  // ─── Drawing ───────────────────────────────────────────────────────────────
  const pos = (id: string) => layout.nodes.get(id)!;
  const midX = (id: string) => pos(id).x + G.cardWidth / 2;

  function drawLink(l: TreeLink, i: number) {
    const cls = (isLit: boolean) =>
      ["link", !l.confirmed && "link-unconfirmed", onPath && (isLit ? "link-lit" : "link-dim")].filter(Boolean).join(" ");
    if (l.kind === "couple") {
      const [a, b] = [pos(l.a), pos(l.b)].sort((p, q) => p.x - q.x);
      const y = a!.y + G.cardHeight / 2;
      return <line key={i} className={`${cls(!!onPath?.lit(l.a, l.b))} link-couple`} x1={a!.x + G.cardWidth} y1={y} x2={b!.x} y2={y} />;
    }
    if (l.kind === "sibling") {
      const [a, b] = [l.a, l.b].sort((p, q) => pos(p).x - pos(q).x);
      const top = pos(a!).y - 16;
      return <path key={i} className={`${cls(!!onPath?.lit(l.a, l.b))} link-sibling`}
        d={`M${midX(a!)},${pos(a!).y} V${top} H${midX(b!)} V${pos(b!).y}`} />;
    }
    // Descent: a branch from the parents (the middle of a couple, if both are
    // shown side by side) curving down to the child.
    const child = pos(l.child);
    const ps = [...l.parents].sort((p, q) => pos(p).x - pos(q).x);
    const adjacent = ps.length === 2 && Math.abs(pos(ps[1]!).x - pos(ps[0]!).x) <= G.cardWidth + G.colGap + 1;
    const cx = child.x + G.cardWidth / 2;
    const sources = adjacent
      ? [{ ids: ps, x: (pos(ps[0]!).x + pos(ps[1]!).x + G.cardWidth) / 2, y: pos(ps[0]!).y + G.cardHeight / 2 }]
      : ps.map((p) => ({ ids: [p], x: pos(p).x + G.cardWidth / 2, y: pos(p).y + G.cardHeight }));
    // Co-parents who aren't recorded as partners still get joined, or the
    // line to their child would start in empty space between them.
    const coupled = layout.links.some((o) => o.kind === "couple" && l.parents.includes(o.a) && l.parents.includes(o.b));
    // Lit lines are drawn last so they sit on top of the dimmed ones.
    const paths = sources.map((s, j) => {
      const isLit = !!onPath && s.ids.some((p) => onPath.litDescent(p, l.child));
      return { isLit, el: <path key={j} className={cls(isLit)} d={branch(s.x, s.y, cx, child.y)} /> };
    }).sort((p, q) => Number(p.isLit) - Number(q.isLit));
    return (
      <g key={i}>
        {adjacent && !coupled && (
          <line className={cls(false)} x1={pos(ps[0]!).x + G.cardWidth} y1={sources[0]!.y} x2={pos(ps[1]!).x} y2={sources[0]!.y} />
        )}
        {paths.map((p) => p.el)}
      </g>
    );
  }

  const generationsShown = bands.length;
  const legendSides = sides.parents.map((id, i) => {
    const name = firstName(byId.get(id));
    const unnamed = sides.parents.length === 1 ? "A parent's side" : i === 0 ? "One parent's side" : "Other parent's side";
    return { i, label: name ? `${byId.get(id)!.displayName}'s side` : unnamed };
  });

  return (
    <div className="ftree">
      <div className="ftree-bar">
        <p className="ftree-summary">
          <strong>{generationsShown}</strong> {generationsShown === 1 ? "generation" : "generations"}
          <span aria-hidden="true"> · </span>
          <strong>{confirmedCount}</strong> of {edges.length} relationships confirmed
        </p>
        <ul className="ftree-legend" aria-label="Key">
          {legendSides.map((s) => (
            <li key={s.i}><span className={`swatch side-${s.i}`} aria-hidden="true" />{s.label}</li>
          ))}
          {edges.some((e) => !e.confirmed) && (
            <li title="Nobody has confirmed these relationships yet. The List view shows who still needs to.">
              <svg width="26" height="8" aria-hidden="true"><line className="link link-unconfirmed" x1="1" y1="4" x2="25" y2="4" /></svg>
              Not yet confirmed
            </li>
          )}
        </ul>
      </div>

      <div className="ftree-view" ref={viewRef} tabIndex={0} onKeyDown={onKeyDown}
        role="group" aria-roledescription="family tree"
        aria-label={`Family tree around ${nameOf(focusId)}. Drag or use the arrow keys to move, plus and minus to zoom.`}>
        <div className="ftree-stage" ref={stageRef} style={{ width: W, height: H }}>
          {bands.map((b, i) => (
            <div key={b.gen} className={`ftree-band${i % 2 ? " ftree-band-alt" : ""}${b.gen === 0 ? " ftree-band-focus" : ""}`}
              style={{ top: b.y - G.rowGap / 2 + 6, height: G.cardHeight + G.rowGap - 12 }}>
              <span className="ftree-band-label" style={{ width: GUTTER - 24 }}>
                {b.gen === 0 && !focusFirst ? "Same generation" : generationLabel(b.gen, focusFirst ?? "")}
              </span>
            </div>
          ))}

          <svg key={focusId} className="tree-links ftree-links" width={W} height={H} aria-hidden="true">
            <g transform={`translate(${GUTTER},0)`}>{layout.links.map(drawLink)}</g>
          </svg>

          {[...layout.nodes.values()].map((n) => {
            const p = byId.get(n.id);
            if (!p) return null;
            const isFocus = n.id === focusId;
            const relation = isFocus ? null : kin.get(n.id);
            const side = sides.sideOf.get(n.id);
            const style = { left: GUTTER + n.x, top: n.y, width: G.cardWidth, height: G.cardHeight };
            const state = onPath ? (onPath.ids.has(n.id) ? " tcard-lit" : " tcard-dim") : "";
            const sideCls = side === undefined ? "" : ` side-${side}`;
            const hoverProps = {
              onMouseEnter: () => setHover(n.id),
              onMouseLeave: () => setHover((h) => (h === n.id ? null : h)),
            };

            if (p.visibility === "LOCKED") {
              return (
                <div key={n.id} className={`tcard tcard-locked${sideCls}${state}`} style={style} {...hoverProps}
                  title="Removed at this person's request">
                  <span className="tcard-avatar" aria-hidden="true">–</span>
                  <span className="tcard-body">
                    <span className="tcard-rel">{relation}</span>
                    <span className="tcard-name">Removed</span>
                    <span className="tcard-meta">at their request</span>
                  </span>
                </div>
              );
            }

            const priv = isPrivate(p);
            const cls = [
              "tcard",
              isFocus && "tcard-focus",
              p.visibility === "LIMITED" && "tcard-limited",
              p.deathYear && "tcard-deceased",
            ].filter(Boolean).join(" ") + sideCls + state;
            const meta = priv
              ? "Living · family only"
              : (p.deathYear ? lifespan(p) : age(p)) ?? (p.visibility === "LIMITED" ? "Family only" : null);
            const facts = [meta, p.occupation].filter(Boolean).join(" · ");
            return (
              <Link key={n.id} to={`/p/${n.id}`} className={cls} style={style} draggable={false} {...hoverProps}
                onFocus={() => { setHover(n.id); revealCard(n.id); }}
                onBlur={() => setHover((h) => (h === n.id ? null : h))}
                aria-current={isFocus ? "page" : undefined}
                aria-label={`${p.displayName}${relation ? `, ${relation.toLowerCase()}` : ""}${facts && !priv ? `, ${facts}` : ""}${p.residence ? `, ${p.residence}` : ""}${p.deathYear ? ", in memory" : ""}${p.claimed && !priv ? ", on My Family Tree" : ""}`}>
                <span className="tcard-avatar" aria-hidden="true">
                  {priv ? <LockIcon /> : p.photoUrl ? <img src={p.photoUrl} alt="" /> : initials(p.displayName)}
                  {/* Never on a private card: whether a hidden relative has an
                      account is itself something they haven't chosen to share. */}
                  {p.claimed && !priv && <span className="tcard-joined" title="Has joined My Family Tree" />}
                </span>
                <span className="tcard-body">
                  <span className="tcard-rel">
                    {isFocus ? "Viewing" : relation}
                    {meta && !priv && <span className="tcard-age"> · {meta.replace("About", "about")}</span>}
                  </span>
                  <span className="tcard-name">{p.displayName}</span>
                  {(priv ? meta : p.occupation) && <span className="tcard-meta">{priv ? meta : p.occupation}</span>}
                  {p.residence && <span className="tcard-meta tcard-place">{p.residence}</span>}
                </span>
              </Link>
            );
          })}
        </div>

        <div className="ftree-controls" onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => zoomBy(0.8)} aria-label="Zoom out"
            disabled={scale <= MIN_K + 0.001}>−</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => zoomBy(1.25)} aria-label="Zoom in"
            disabled={scale >= MAX_K - 0.001}>+</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => fit()}>Fit</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => centreOn(focusId, Math.max(scale, 0.85))}>
            Centre
          </button>
        </div>
        <p className="ftree-hint" aria-hidden="true">Drag to move · pinch or ctrl+scroll to zoom</p>
      </div>

      <p className="ftree-path" aria-live="polite">
        {path && hover ? (
          <>
            <strong>{kin.get(hover) ?? "Relative"}</strong>
            <span className="ftree-chain">
              {nameOf(focusId)}
              {path.map((l) => (
                <span key={l.to}>
                  <span className="ftree-arrow" aria-hidden="true">→</span>
                  <span className="sr-only">, whose </span>
                  <em>{STEP_WORD[l.step]}</em> {nameOf(l.to)}
                </span>
              ))}
            </span>
          </>
        ) : (
          <span className="muted">Point at anyone, or tab to them, to see how they're related to {nameOf(focusId)}.</span>
        )}
      </p>
    </div>
  );
}

/** A branch: one smooth curve from a parent down to a child. */
function branch(x1: number, y1: number, x2: number, y2: number): string {
  if (Math.abs(x2 - x1) < 1) return `M${x1},${y1} V${y2}`;
  const mid = (y1 + y2) / 2;
  return `M${x1},${y1} C${x1},${mid} ${x2},${mid} ${x2},${y2}`;
}

function LockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}
