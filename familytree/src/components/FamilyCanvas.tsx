import React, { useMemo } from "react";
import type { Person, Relationship } from "../lib/types";
import { CARD_H, CARD_W, GAP_Y, initials, layoutTree, layoutWeb, lifespan, type Graph } from "../lib/familyGraph";
import styles from "./FamilyCanvas.module.css";

type Props = {
  persons: Person[];
  relationships: Relationship[];
  graph: Graph;
  view: "tree" | "web";
  zoom: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  className?: string;
};

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export const FamilyCanvas: React.FC<Props> = ({ persons, relationships, graph: g, view, zoom, selectedId, onSelect, className }) => {
  const tree = useMemo(() => layoutTree(persons, g), [persons, g]);
  const web = useMemo(() => (view === "web" ? layoutWeb(persons, relationships, g) : null), [view, persons, relationships, g]);
  const keyNav = (id: string) => (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(id); }
  };

  if (view === "web" && web) {
    return (
      <svg className={`${styles.svg} ${className ?? ""}`} width={web.width * zoom} height={web.height * zoom} viewBox={`0 0 ${web.width} ${web.height}`} role="img" aria-label="Family web">
        {web.edges.map(([a, b, t], i) => (
          <line key={i} className={`${styles.link} ${t === "SPOUSE" ? styles.spouse : t === "SIBLING" ? styles.sibling : ""}`}
            x1={web.x.get(a)} y1={web.y.get(a)} x2={web.x.get(b)} y2={web.y.get(b)} />
        ))}
        {persons.map((p) => (
          <g key={p.id} data-id={p.id} className={`${styles.dot} ${p.isSelf ? styles.self : ""} ${p.id === selectedId ? styles.selected : ""}`}
            transform={`translate(${web.x.get(p.id)} ${web.y.get(p.id)})`} tabIndex={0} role="button" aria-label={p.name}
            onClick={() => onSelect(p.id)} onKeyDown={keyNav(p.id)}>
            <circle r={24} />
            <text className={styles.initials} textAnchor="middle" y={5}>{initials(p.name)}</text>
            <text className={styles.dotLabel} textAnchor="middle" y={42}>{short(p.name, 18)}</text>
          </g>
        ))}
      </svg>
    );
  }
  if (!tree) return null;
  const { x: X, y: Y } = tree;
  const lines: React.ReactNode[] = [];
  const drawn = new Set<string>();
  for (const p of persons)
    for (const s of g.spouses(p.id)) {
      const k = [p.id, s].sort().join();
      if (drawn.has(k)) continue;
      drawn.add(k);
      const [l, r] = X.get(p.id)! < X.get(s)! ? [p.id, s] : [s, p.id];
      lines.push(Y.get(l) === Y.get(r)
        ? <path key={"s" + k} className={`${styles.link} ${styles.spouse}`} d={`M${X.get(l)! + CARD_W} ${Y.get(l)! + CARD_H / 2}H${X.get(r)}`} />
        : <path key={"s" + k} className={`${styles.link} ${styles.spouse} ${styles.dashed}`} d={`M${X.get(l)! + CARD_W / 2} ${Y.get(l)! + CARD_H / 2}L${X.get(r)! + CARD_W / 2} ${Y.get(r)! + CARD_H / 2}`} />);
    }
  const groups = new Map<string, { ps: string[]; kids: string[] }>();
  for (const p of persons) {
    const ps = g.parents(p.id).sort();
    if (!ps.length) continue;
    const k = ps.join();
    if (!groups.has(k)) groups.set(k, { ps, kids: [] });
    groups.get(k)!.kids.push(p.id);
  }
  for (const [k, { ps, kids }] of groups) {
    const sameRow = ps.length === 2 && Y.get(ps[0]) === Y.get(ps[1]) && g.spouses(ps[0]).includes(ps[1]);
    const ox = sameRow ? (Math.min(X.get(ps[0])!, X.get(ps[1])!) + CARD_W + Math.max(X.get(ps[0])!, X.get(ps[1])!)) / 2 : ps.reduce((s, p) => s + X.get(p)! + CARD_W / 2, 0) / ps.length;
    const oy = sameRow ? Y.get(ps[0])! + CARD_H / 2 : Math.max(...ps.map((p) => Y.get(p)!)) + CARD_H;
    const bus = Math.min(...kids.map((c) => Y.get(c)!)) - GAP_Y / 2;
    const xs = kids.map((c) => X.get(c)! + CARD_W / 2);
    let d = `M${ox} ${oy}V${bus}M${Math.min(ox, ...xs)} ${bus}H${Math.max(ox, ...xs)}`;
    for (const c of kids) d += `M${X.get(c)! + CARD_W / 2} ${bus}V${Y.get(c)}`;
    if (!sameRow && ps.length > 1) for (const p of ps) d += `M${X.get(p)! + CARD_W / 2} ${Y.get(p)! + CARD_H}V${oy}H${ox}`;
    lines.push(<path key={"p" + k} className={styles.link} d={d} />);
  }
  for (const r of relationships) {
    if (r.type !== "SIBLING" || !X.has(r.personAId) || !X.has(r.personBId)) continue;
    if (g.parents(r.personAId).some((p) => g.parents(r.personBId).includes(p))) continue;
    const [l, rr] = X.get(r.personAId)! < X.get(r.personBId)! ? [r.personAId, r.personBId] : [r.personBId, r.personAId];
    const y = Math.min(Y.get(l)!, Y.get(rr)!) - 14;
    lines.push(<path key={"b" + r.id} className={`${styles.link} ${styles.sibling}`} d={`M${X.get(l)! + CARD_W / 2} ${Y.get(l)}V${y}H${X.get(rr)! + CARD_W / 2}V${Y.get(rr)}`} />);
  }
  return (
    <svg className={`${styles.svg} ${className ?? ""}`} width={tree.width * zoom} height={tree.height * zoom} viewBox={`0 0 ${tree.width} ${tree.height}`} role="img" aria-label="Family tree">
      {lines}
      {persons.map((p) => (
        <g key={p.id} data-id={p.id} className={`${styles.card} ${p.isSelf ? styles.self : ""} ${p.id === selectedId ? styles.selected : ""}`}
          transform={`translate(${X.get(p.id)} ${Y.get(p.id)})`} tabIndex={0} role="button" aria-label={p.name}
          onClick={() => onSelect(p.id)} onKeyDown={keyNav(p.id)}>
          <rect width={CARD_W} height={CARD_H} rx={12} />
          <text className={styles.name} x={14} y={26}>{short(p.name, 19)}</text>
          <text className={styles.dates} x={14} y={46}>{(p.deceased ? "† " : "") + (lifespan(p) || (p.isSelf ? "You" : ""))}</text>
        </g>
      ))}
    </svg>
  );
};
