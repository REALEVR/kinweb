import type { Person, Relationship } from "./types";

export type Graph = {
  parents: (id: string) => string[];
  children: (id: string) => string[];
  spouses: (id: string) => string[];
  sibs: (id: string) => string[];
  explicitSibs: (id: string) => string[];
};

export function buildGraph(persons: Person[], rels: Relationship[]): Graph {
  const ids = new Set(persons.map((p) => p.id));
  const m = { par: new Map<string, Set<string>>(), ch: new Map<string, Set<string>>(), sp: new Map<string, Set<string>>(), sb: new Map<string, Set<string>>(), xsb: new Map<string, Set<string>>() };
  const add = (map: Map<string, Set<string>>, a: string, b: string) => {
    if (!map.has(a)) map.set(a, new Set());
    map.get(a)!.add(b);
  };
  for (const r of rels) {
    const a = r.personAId, b = r.personBId;
    if (!ids.has(a) || !ids.has(b)) continue;
    if (r.type === "PARENT") { add(m.par, b, a); add(m.ch, a, b); }
    else if (r.type === "SPOUSE") { add(m.sp, a, b); add(m.sp, b, a); }
    else { add(m.sb, a, b); add(m.sb, b, a); add(m.xsb, a, b); add(m.xsb, b, a); }
  }
  for (const [c, ps] of m.par) for (const p of ps) for (const c2 of m.ch.get(p) ?? []) if (c2 !== c) add(m.sb, c, c2);
  const g = (map: Map<string, Set<string>>) => (id: string) => [...(map.get(id) ?? [])];
  return { parents: g(m.par), children: g(m.ch), spouses: g(m.sp), sibs: g(m.sb), explicitSibs: g(m.xsb) };
}

const LABEL: Record<string, string> = {
  P: "Parent", C: "Child", S: "Partner", B: "Sibling",
  PP: "Grandparent", CC: "Grandchild", PB: "Aunt or uncle", BC: "Niece or nephew",
  SP: "Parent-in-law", CS: "Child-in-law", SB: "Sibling-in-law", BS: "Sibling-in-law",
  PS: "Step-parent", SC: "Stepchild", PPP: "Great-grandparent", CCC: "Great-grandchild",
  PBC: "Cousin", PPB: "Great-aunt or uncle", BCC: "Grand-niece or nephew", PPS: "Step-grandparent",
  SPP: "Grandparent-in-law", SBC: "Niece or nephew by marriage", PBS: "Aunt or uncle by marriage",
  CSP: "Co-parent-in-law", SPB: "Aunt or uncle-in-law", BCS: "Niece or nephew-in-law",
  SCC: "Step-grandchild", CCS: "Grandchild-in-law",
};

export type Relative = { id: string; path: string; label: string };

/** Everyone within three steps who has a common family name for how they relate. */
export function relationsOf(id: string, g: Graph): Relative[] {
  const seen = new Map<string, string>([[id, ""]]);
  const q = [id];
  const out: Relative[] = [];
  while (q.length) {
    const x = q.shift()!;
    const p = seen.get(x)!;
    if (p.length >= 3) continue;
    const steps: [string, string[]][] = [["P", g.parents(x)], ["C", g.children(x)], ["S", g.spouses(x)], ["B", g.sibs(x)]];
    for (const [k, list] of steps)
      for (const y of list)
        if (!seen.has(y)) {
          seen.set(y, p + k);
          q.push(y);
          if (LABEL[p + k]) out.push({ id: y, path: p + k, label: LABEL[p + k] });
        }
  }
  return out;
}

export const CARD_W = 164, CARD_H = 62, GAP_X = 22, GAP_Y = 74;

export type TreeLayout = { x: Map<string, number>; y: Map<string, number>; width: number; height: number };

export function layoutTree(persons: Person[], g: Graph): TreeLayout | null {
  if (!persons.length) return null;
  const byId = new Map(persons.map((p) => [p.id, p]));
  const created = (id: string) => new Date(byId.get(id)!.createdAt).getTime();
  const ids = persons.map((p) => p.id);
  const gen = new Map<string, number>();
  const comp = new Map<string, number>();
  let c = 0;
  const start = [...ids].sort((a, b) => (byId.get(a)!.isSelf ? -1 : byId.get(b)!.isSelf ? 1 : created(a) - created(b)));
  for (const s of start) {
    if (gen.has(s)) continue;
    gen.set(s, 0); comp.set(s, c);
    const q = [s];
    while (q.length) {
      const x = q.shift()!, v = gen.get(x)!;
      const steps: [string[], number][] = [[g.parents(x), -1], [g.children(x), 1], [g.spouses(x), 0], [g.explicitSibs(x), 0]];
      for (const [list, d] of steps) for (const y of list) if (!gen.has(y)) { gen.set(y, v + d); comp.set(y, c); q.push(y); }
    }
    c++;
  }
  const gens = [...new Set(gen.values())].sort((a, b) => a - b);
  const rows = new Map<number, string[][]>();
  for (const gv of gens) {
    const mem = ids.filter((i) => gen.get(i) === gv).sort((a, b) => comp.get(a)! - comp.get(b)! || created(a) - created(b));
    const done = new Set<string>();
    const units: string[][] = [];
    for (const i of mem) {
      if (done.has(i)) continue;
      const u = [i]; done.add(i);
      for (const s of g.spouses(i)) if (gen.get(s) === gv && !done.has(s)) { u.push(s); done.add(s); }
      units.push(u);
    }
    rows.set(gv, units);
  }
  const pos = new Map<string, number>();
  const place = () => { for (const gv of gens) { let x = 0; for (const u of rows.get(gv)!) for (const i of u) pos.set(i, x++); } };
  place();
  const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  const sortRow = (gv: number, rel: (i: string) => string[]) => {
    const us = rows.get(gv)!;
    const k = new Map(us.map((u) => [u, mean(u.flatMap(rel).filter((p) => pos.has(p)).map((p) => pos.get(p)!)) ?? pos.get(u[0])!]));
    us.sort((a, b) => comp.get(a[0])! - comp.get(b[0])! || k.get(a)! - k.get(b)!);
    place();
  };
  for (let it = 0; it < 4; it++) {
    for (const gv of gens.slice(1)) sortRow(gv, (i) => g.parents(i).filter((p) => gen.get(p)! < gv));
    for (const gv of [...gens].reverse().slice(1)) sortRow(gv, g.children);
  }
  const X = new Map<string, number>(), Y = new Map<string, number>();
  gens.forEach((gv, ri) => {
    let cur = 0;
    let prevComp: number | null = null;
    for (const u of rows.get(gv)!) {
      const uw = u.length * CARD_W + (u.length - 1) * GAP_X;
      const ps = u.flatMap((i) => g.parents(i)).filter((p) => X.has(p));
      if (prevComp !== null && comp.get(u[0]) !== prevComp) cur += CARD_W;
      const want = ps.length ? mean(ps.map((p) => X.get(p)! + CARD_W / 2))! - uw / 2 : cur;
      const x = Math.max(want, cur);
      u.forEach((i, k) => { X.set(i, x + k * (CARD_W + GAP_X)); Y.set(i, ri * (CARD_H + GAP_Y)); });
      cur = x + uw + GAP_X * 1.6;
      prevComp = comp.get(u[0])!;
    }
  });
  const minX = Math.min(...X.values()), pad = 40;
  for (const [i, x] of X) X.set(i, x - minX + pad);
  for (const [i, y] of Y) Y.set(i, y + pad);
  return { x: X, y: Y, width: Math.max(...X.values()) + CARD_W + pad, height: Math.max(...Y.values()) + CARD_H + pad };
}

export type WebLayout = { x: Map<string, number>; y: Map<string, number>; width: number; height: number; edges: [string, string, string][] };

export function layoutWeb(persons: Person[], rels: Relationship[], g: Graph): WebLayout | null {
  const tree = layoutTree(persons, g);
  if (!tree) return null;
  const ids = persons.map((p) => p.id);
  const n = ids.length;
  const ix = new Map(ids.map((d, i) => [d, i]));
  const pts = ids.map((d, i) => ({ x: tree.x.get(d)! + ((i * 37) % 20) - 10, y: tree.y.get(d)! * 1.1, vx: 0, vy: 0 }));
  const edges: [string, string, string][] = rels.filter((r) => ix.has(r.personAId) && ix.has(r.personBId)).map((r) => [r.personAId, r.personBId, r.type]);
  for (let t = 0; t < 360; t++) {
    const a = 1 - t / 360;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        let dx = pts[i].x - pts[j].x, dy = pts[i].y - pts[j].y;
        const d2 = dx * dx + dy * dy + 0.01, f = 9000 / d2, d = Math.sqrt(d2);
        dx /= d; dy /= d;
        pts[i].vx += dx * f; pts[i].vy += dy * f; pts[j].vx -= dx * f; pts[j].vy -= dy * f;
      }
    for (const [a1, b1, ty] of edges) {
      const i = ix.get(a1)!, j = ix.get(b1)!;
      const L0 = ty === "SPOUSE" ? 80 : 110;
      let dx = pts[j].x - pts[i].x, dy = pts[j].y - pts[i].y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - L0) * 0.06;
      dx /= d; dy /= d;
      pts[i].vx += dx * f; pts[i].vy += dy * f; pts[j].vx -= dx * f; pts[j].vy -= dy * f;
    }
    let cx = 0, cy = 0;
    for (const p of pts) { cx += p.x; cy += p.y; }
    cx /= n; cy /= n;
    for (const p of pts) {
      p.vx += (cx - p.x) * 0.004; p.vy += (cy - p.y) * 0.004;
      p.x += Math.max(-30, Math.min(30, p.vx)) * a; p.y += Math.max(-30, Math.min(30, p.vy)) * a;
      p.vx *= 0.5; p.vy *= 0.5;
    }
  }
  const minX = Math.min(...pts.map((p) => p.x)), minY = Math.min(...pts.map((p) => p.y)), pad = 90;
  const X = new Map<string, number>(), Y = new Map<string, number>();
  ids.forEach((d, i) => { X.set(d, pts[i].x + pad - minX); Y.set(d, pts[i].y + pad - minY); });
  return { x: X, y: Y, width: Math.max(...X.values()) + pad, height: Math.max(...Y.values()) + pad + 40, edges };
}

export function lifespan(p: Person): string {
  const b = p.birthYear ? (p.birthApprox ? "c. " : "") + p.birthYear : "";
  if (p.deceased) {
    const d = p.deathYear ? (p.deathApprox ? "c. " : "") + p.deathYear : "";
    return b || d ? `${b || "?"} – ${d || "?"}` : "Passed away";
  }
  return b ? `Born ${b}` : "";
}

export const initials = (n: string) =>
  n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
export const firstName = (n: string) => n.split(/\s+/)[0] || n;
