import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY,
  type SimulationLinkDatum, type SimulationNodeDatum,
} from "d3-force";
import { select } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior } from "d3-zoom";
import { initials, isPrivate, type PersonView, type WebEdge } from "../lib/api";
import { buildAdjacency, generations } from "../lib/family";

interface SimNode extends SimulationNodeDatum { id: string; gen: number }
interface SimLink extends SimulationLinkDatum<SimNode> { type: string; confirmed: boolean }

const R = 22;

/**
 * The "spider web": a force-directed view of the family around one person.
 *
 * The simulation runs to completion synchronously (a few hundred ticks for a
 * few dozen people is a millisecond or two) and renders once, so the picture is
 * stable — no jitter, nothing moving for people who prefer reduced motion, and
 * the same layout every time for the same family. A gentle vertical pull by
 * generation keeps elders above and children below, so it still reads as a
 * family rather than a hairball.
 */
export function FamilyWeb({
  focusId, focusName, nodes, edges,
}: { focusId: string; focusName: string; nodes: PersonView[]; edges: WebEdge[] }) {
  const navigate = useNavigate();
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown>>();
  const [exporting, setExporting] = useState(false);

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const sim = useMemo(() => {
    const gen = generations(focusId, buildAdjacency(edges));
    const simNodes: SimNode[] = nodes.map((n) => ({
      id: n.id,
      gen: gen.get(n.id) ?? 0,
      // Deterministic start: a spiral, so the same family lays out the same way.
      x: n.id === focusId ? 0 : Math.cos(hash(n.id)) * 120,
      y: n.id === focusId ? 0 : (gen.get(n.id) ?? 0) * 90 + Math.sin(hash(n.id)) * 40,
      ...(n.id === focusId ? { fx: 0, fy: 0 } : {}),
    }));
    const ids = new Set(simNodes.map((n) => n.id));
    const simLinks: SimLink[] = edges
      .filter((e) => ids.has(e.a) && ids.has(e.b))
      .map((e) => ({ source: e.a, target: e.b, type: e.type, confirmed: e.confirmed }));

    forceSimulation(simNodes)
      .force("link", forceLink<SimNode, SimLink>(simLinks).id((d) => d.id)
        .distance((l) => (l.type === "SPOUSE" ? 64 : l.type === "SIBLING" ? 96 : 104))
        .strength((l) => (l.type === "SPOUSE" ? 0.9 : 0.6)))
      .force("charge", forceManyBody().strength(-420))
      .force("collide", forceCollide(R + 26))
      .force("x", forceX(0).strength(0.04))
      .force("y", forceY<SimNode>((d) => d.gen * 110).strength(0.12))
      .stop()
      .tick(320);

    const xs = simNodes.map((n) => n.x!);
    const ys = simNodes.map((n) => n.y!);
    const pad = 70;
    const box = {
      x: Math.min(...xs) - pad, y: Math.min(...ys) - pad,
      w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2,
    };
    return { nodes: simNodes, links: simLinks, box };
  }, [focusId, nodes, edges]);

  // Pan and zoom (mouse, trackpad, touch). Reset whenever the family changes.
  useEffect(() => {
    const svg = svgRef.current;
    const g = gRef.current;
    if (!svg || !g) return;
    const z = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.4, 3])
      .on("zoom", (ev) => g.setAttribute("transform", ev.transform.toString()));
    zoomRef.current = z;
    const s = select(svg).call(z);
    s.call(z.transform, zoomIdentity);
    return () => { s.on(".zoom", null); };
  }, [sim]);

  const zoomBy = (k: number) => {
    if (svgRef.current && zoomRef.current) select(svgRef.current).call(zoomRef.current.scaleBy, k);
  };
  const reset = () => {
    if (svgRef.current && zoomRef.current) select(svgRef.current).call(zoomRef.current.transform, zoomIdentity);
  };

  async function exportPng() {
    if (!svgRef.current) return;
    setExporting(true);
    try {
      await downloadPng(svgRef.current, sim.box, `${focusName}'s family web`, `my-family-tree-${slug(focusName)}.png`);
    } finally {
      setExporting(false);
    }
  }

  const { box } = sim;
  return (
    <div className="web">
      <div className="web-toolbar">
        <div className="legend" aria-label="Legend">
          <span><i className="lg lg-parent" /> Parent–child</span>
          <span><i className="lg lg-spouse" /> Partners</span>
          <span><i className="lg lg-sibling" /> Siblings</span>
          <span><i className="lg lg-unconfirmed" /> Not yet confirmed</span>
        </div>
        <div className="web-actions">
          <button className="btn-icon" onClick={() => zoomBy(1.3)} aria-label="Zoom in">+</button>
          <button className="btn-icon" onClick={() => zoomBy(1 / 1.3)} aria-label="Zoom out">−</button>
          <button className="btn-ghost" onClick={reset}>Reset</button>
          <button className="btn-ghost" onClick={exportPng} disabled={exporting}>
            {exporting ? "Saving…" : "Save as image"}
          </button>
        </div>
      </div>

      <svg ref={svgRef} className="web-svg" viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        role="img" aria-label={`Family web around ${focusName}: ${nodes.length} people`}>
        <g ref={gRef}>
          {sim.links.map((l, i) => {
            const s = l.source as SimNode;
            const t = l.target as SimNode;
            return (
              <line key={i} x1={s.x} y1={s.y} x2={t.x} y2={t.y}
                stroke={l.type === "SPOUSE" ? "var(--accent)" : "var(--edge)"}
                strokeWidth={l.type === "SPOUSE" ? 3 : 1.6}
                strokeDasharray={l.type === "SIBLING" ? "5 5" : undefined}
                strokeOpacity={l.confirmed ? 1 : 0.45} />
            );
          })}
          {sim.nodes.map((n) => {
            const p = byId.get(n.id)!;
            const focus = n.id === focusId;
            const locked = p.visibility === "LOCKED";
            const priv = isPrivate(p);
            const label = locked ? "Removed" : p.displayName;
            const go = () => { if (!locked && !focus) navigate(`/p/${n.id}?view=web`); };
            return (
              <g key={n.id} transform={`translate(${n.x},${n.y})`}
                className={locked || focus ? "web-node" : "web-node web-node-link"}
                role={locked || focus ? undefined : "link"}
                tabIndex={locked || focus ? undefined : 0}
                aria-label={locked || focus ? undefined : `Open ${label}`}
                onClick={go}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }}>
                {focus && <circle r={R + 7} fill="none" stroke="var(--accent)" strokeWidth={2} strokeOpacity={0.5} />}
                <circle r={R}
                  fill={focus ? "var(--accent)" : locked || priv ? "var(--paper)" : "var(--card)"}
                  stroke={locked ? "var(--locked)" : "var(--accent)"}
                  strokeWidth={1.6}
                  strokeDasharray={locked || priv ? "3 3" : undefined} />
                <text textAnchor="middle" dy="0.35em" fontSize={13} fontWeight={700}
                  fill={focus ? "var(--on-accent)" : locked ? "var(--locked)" : "var(--accent)"}>
                  {locked ? "—" : priv ? "?" : initials(p.displayName)}
                </text>
                <text textAnchor="middle" y={R + 16} fontSize={12} fontWeight={focus ? 700 : 500}
                  fill={locked ? "var(--locked)" : "var(--ink)"} className="web-label">
                  {truncate(label, 22)}
                </text>
                {p.visibility === "FULL" && (p.birthYear || p.deathYear) && (
                  <text textAnchor="middle" y={R + 30} fontSize={10.5} fill="var(--muted)" className="web-label">
                    {p.deathYear ? `${p.birthYear ?? "?"}–${p.deathYear}` : `b. ${p.birthYear}`}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <p className="hint web-hint">Drag to pan, scroll or pinch to zoom. Select anyone to centre the web on them.</p>
    </div>
  );
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
function truncate(s: string, n: number) { return s.length > n ? `${s.slice(0, n - 1)}…` : s; }
function slug(s: string) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "family"; }

/**
 * Render the web to a PNG. The brief treats the exported web as the product's
 * social-share object. It contains exactly what the viewer can see on screen —
 * private relatives stay "Private relative" in the image too.
 */
async function downloadPng(svg: SVGSVGElement, box: { x: number; y: number; w: number; h: number }, title: string, filename: string) {
  const css = getComputedStyle(document.documentElement);
  const resolve = (s: string) => s.replace(/var\((--[a-z-]+)\)/g, (_, v: string) => css.getPropertyValue(v).trim() || "#888");

  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelector("g")?.removeAttribute("transform"); // export the whole web, not the zoomed view
  const header = 56;
  const footer = 34;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("viewBox", `${box.x} ${box.y - header} ${box.w} ${box.h + header + footer}`);
  clone.setAttribute("width", String(box.w));
  clone.setAttribute("height", String(box.h + header + footer));
  clone.setAttribute("font-family", "ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif");

  const ns = "http://www.w3.org/2000/svg";
  const bg = document.createElementNS(ns, "rect");
  Object.entries({ x: box.x, y: box.y - header, width: box.w, height: box.h + header + footer, fill: "var(--paper)" })
    .forEach(([k, v]) => bg.setAttribute(k, String(v)));
  clone.insertBefore(bg, clone.firstChild);
  const addText = (text: string, y: number, size: number, weight: number, fill: string) => {
    const t = document.createElementNS(ns, "text");
    Object.entries({ x: box.x + 24, y, "font-size": size, "font-weight": weight, fill })
      .forEach(([k, v]) => t.setAttribute(k, String(v)));
    t.textContent = text;
    clone.appendChild(t);
  };
  addText(title, box.y - header + 34, 20, 700, "var(--ink)");
  addText("✦ My Family Tree · living relatives' details are private", box.y + box.h + 22, 11, 400, "var(--muted)");

  const markup = resolve(new XMLSerializer().serializeToString(clone));
  const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    await new Promise<void>((ok, fail) => { img.onload = () => ok(); img.onerror = () => fail(new Error("render failed")); img.src = url; });
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = box.w * scale;
    canvas.height = (box.h + header + footer) * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, box.w, box.h + header + footer);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } finally {
    URL.revokeObjectURL(url);
  }
}
