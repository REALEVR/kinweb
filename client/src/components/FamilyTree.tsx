import { useLayoutEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { isPrivate, lifespan, type PersonView, type WebEdge } from "../lib/api";
import { DEFAULT_GEOMETRY as G, kinshipLabels, layoutTree, type PlacedNode } from "../lib/family";

/**
 * The conventional family chart: ancestors above, descendants below, couples
 * joined. This is the daily-use view (the brief's "pedigree/tree view as the
 * default"); FamilyWeb is the shareable one.
 *
 * Every card is a link that re-centres the tree on that person, so the whole
 * web is navigable one hop at a time without ever loading more than the
 * privacy-filtered neighbourhood the server returns.
 */
export function FamilyTree({ focusId, nodes, edges }: { focusId: string; nodes: PersonView[]; edges: WebEdge[] }) {
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const layout = useMemo(
    () => layoutTree(focusId, nodes.map((n) => n.id), edges, G, (id) => byId.get(id)?.birthYear ?? 9999),
    [focusId, nodes, edges, byId]
  );
  const kin = useMemo(() => kinshipLabels(focusId, edges), [focusId, edges]);
  const scroller = useRef<HTMLDivElement>(null);

  // Open with the focus person in view, not the canvas's top-left corner.
  useLayoutEffect(() => {
    const el = scroller.current;
    const f = layout.nodes.get(focusId);
    if (!el || !f) return;
    el.scrollLeft = f.x + G.cardWidth / 2 - el.clientWidth / 2;
  }, [layout, focusId]);

  const pos = (id: string) => layout.nodes.get(id);
  const midX = (n: PlacedNode) => n.x + G.cardWidth / 2;

  return (
    <div className="tree-scroll" ref={scroller} tabIndex={0} aria-label="Family tree. Scroll to see more.">
      <div className="tree-canvas" style={{ width: layout.width, height: layout.height }}>
        <svg className="tree-links" width={layout.width} height={layout.height} aria-hidden="true">
          {layout.links.map((l, i) => {
            const cls = l.confirmed ? "link" : "link link-unconfirmed";
            if (l.kind === "couple") {
              const [a, b] = [pos(l.a)!, pos(l.b)!].sort((p, q) => p.x - q.x);
              const y = a!.y + G.cardHeight / 2;
              return <line key={i} className={`${cls} link-couple`} x1={a!.x + G.cardWidth} y1={y} x2={b!.x} y2={y} />;
            }
            if (l.kind === "sibling") {
              const [a, b] = [pos(l.a)!, pos(l.b)!].sort((p, q) => p.x - q.x);
              const top = a!.y - 14;
              return (
                <path key={i} className={`${cls} link-sibling`}
                  d={`M${midX(a!)},${a!.y} V${top} H${midX(b!)} V${b!.y}`} />
              );
            }
            // Descent: from the parents (the middle of a couple, if both are
            // shown side by side) down to a shared bus, across, and down.
            const child = pos(l.child)!;
            const ps = l.parents.map((p) => pos(p)!).sort((p, q) => p.x - q.x);
            const adjacent = ps.length === 2 && Math.abs(ps[1]!.x - ps[0]!.x) <= G.cardWidth + G.colGap + 1;
            const busY = child.y - G.rowGap / 2;
            const sources = adjacent
              ? [{ x: (midX(ps[0]!) + midX(ps[1]!)) / 2, y: ps[0]!.y + G.cardHeight / 2 }]
              : ps.map((p) => ({ x: midX(p), y: p.y + G.cardHeight }));
            // Co-parents who aren't recorded as partners still get joined, or
            // the line to their child would start in empty space between them.
            const coupled = layout.links.some((o) => o.kind === "couple" && l.parents.includes(o.a) && l.parents.includes(o.b));
            return (
              <g key={i}>
                {adjacent && !coupled && (
                  <line className={cls} x1={ps[0]!.x + G.cardWidth} y1={sources[0]!.y} x2={ps[1]!.x} y2={sources[0]!.y} />
                )}
                {sources.map((s, j) => (
                  <path key={j} className={cls} d={`M${s.x},${s.y} V${busY} H${midX(child)} V${child.y}`} />
                ))}
              </g>
            );
          })}
        </svg>

        {[...layout.nodes.values()].map((n) => {
          const p = byId.get(n.id);
          if (!p) return null;
          const style = { left: n.x, top: n.y, width: G.cardWidth, height: G.cardHeight };
          const relation = n.id === focusId ? null : kin.get(n.id);
          if (p.visibility === "LOCKED") {
            return (
              <div key={n.id} className="tcard tcard-locked" style={style} title="Removed at this person's request">
                <span className="tcard-rel">{relation}</span>
                <span className="tcard-name">Removed</span>
                <span className="tcard-meta">at their request</span>
              </div>
            );
          }
          const cls = [
            "tcard",
            n.id === focusId && "tcard-focus",
            p.visibility === "LIMITED" && "tcard-limited",
            p.deathYear && "tcard-deceased",
          ].filter(Boolean).join(" ");
          return (
            <Link key={n.id} to={`/p/${n.id}`} className={cls} style={style}
              aria-current={n.id === focusId ? "page" : undefined}
              aria-label={`${p.displayName}${relation ? `, ${relation.toLowerCase()}` : ""}`}>
              <span className="tcard-rel">{n.id === focusId ? "Viewing" : relation}</span>
              <span className="tcard-name">{p.displayName}</span>
              <span className="tcard-meta">
                {isPrivate(p) ? "Living · family-only" : lifespan(p) ?? (p.visibility === "LIMITED" ? "Family-only" : "\u00a0")}
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
