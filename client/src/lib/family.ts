/**
 * Pure family-graph logic for the client: who is whose relative, and where each
 * person sits in a generational tree. No React and no DOM here, so it can be
 * unit-tested directly (see family.test.ts).
 *
 * Edges follow the server's model: PARENT means `a` is the parent of `b`;
 * SPOUSE and SIBLING are symmetric.
 */

export interface Edge { a: string; b: string; type: string; confirmed?: boolean }

/** One step along a path: to a Parent, to a Child, to a Spouse, to a siBling. */
type Step = "P" | "C" | "S" | "B";

interface Adjacency {
  parents: Map<string, Set<string>>;
  children: Map<string, Set<string>>;
  spouses: Map<string, Set<string>>;
  siblings: Map<string, Set<string>>;
}

function add(map: Map<string, Set<string>>, k: string, v: string) {
  let s = map.get(k);
  if (!s) { s = new Set(); map.set(k, s); }
  s.add(v);
}

export function buildAdjacency(edges: Edge[]): Adjacency {
  const adj: Adjacency = { parents: new Map(), children: new Map(), spouses: new Map(), siblings: new Map() };
  for (const e of edges) {
    if (e.a === e.b) continue;
    if (e.type === "PARENT") { add(adj.parents, e.b, e.a); add(adj.children, e.a, e.b); }
    else if (e.type === "SPOUSE") { add(adj.spouses, e.a, e.b); add(adj.spouses, e.b, e.a); }
    else if (e.type === "SIBLING") { add(adj.siblings, e.a, e.b); add(adj.siblings, e.b, e.a); }
  }
  return adj;
}

const get = (m: Map<string, Set<string>>, k: string) => m.get(k) ?? new Set<string>();

function neighbours(adj: Adjacency, id: string): [string, Step][] {
  return [
    ...[...get(adj.parents, id)].map((n) => [n, "P"] as [string, Step]),
    ...[...get(adj.children, id)].map((n) => [n, "C"] as [string, Step]),
    ...[...get(adj.spouses, id)].map((n) => [n, "S"] as [string, Step]),
    ...[...get(adj.siblings, id)].map((n) => [n, "B"] as [string, Step]),
  ];
}

/** Shortest step-path from `focus` to every reachable person. */
function paths(adj: Adjacency, focus: string): Map<string, string> {
  const out = new Map<string, string>([[focus, ""]]);
  const queue = [focus];
  while (queue.length) {
    const id = queue.shift()!;
    for (const [n, step] of neighbours(adj, id)) {
      if (!out.has(n)) { out.set(n, out.get(id)! + step); queue.push(n); }
    }
  }
  return out;
}

/**
 * Gender-neutral kinship terms. The data model records no gender, and guessing
 * one from a name is exactly the kind of invented precision the brief warns
 * against — so "Parent", not "Mother".
 */
const KINSHIP: Record<string, string> = {
  "": "This person",
  P: "Parent",
  C: "Child",
  S: "Spouse / partner",
  PC: "Sibling",
  PP: "Grandparent",
  CC: "Grandchild",
  PPP: "Great-grandparent",
  CCC: "Great-grandchild",
  PPC: "Aunt or uncle",
  PCC: "Niece or nephew",
  PPCC: "Cousin",
  PPPP: "Great-great-grandparent",
  PPPC: "Great-aunt or uncle",
  PPPCC: "Parent's cousin",
  PPPCCC: "Second cousin",
  PCCC: "Grandniece or nephew",
  PPCCC: "Cousin's child",
  SP: "Parent-in-law",
  CS: "Child-in-law",
  PCS: "Sibling-in-law",
  SPC: "Sibling-in-law",
  PS: "Step-parent",
  SC: "Stepchild",
  CP: "Child's other parent",
  SPP: "Spouse's grandparent",
  PPS: "Step-grandparent",
  CCS: "Grandchild's spouse",
  PCCS: "Niece or nephew's spouse",
  PPCS: "Aunt or uncle's spouse",
};

/** "Grandparent", "Sibling-in-law", … for every person reachable from focus. */
export function kinshipLabels(focus: string, edges: Edge[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const [id, path] of paths(buildAdjacency(edges), focus)) {
    // A sibling edge is the same relationship as sharing a parent.
    const normal = path.replace(/B/g, "PC");
    out.set(id, KINSHIP[normal] ?? "Relative");
  }
  return out;
}

/** The direct relationship of `other` to `self`, or null if not direct. */
export type DirectRelation = "PARENT" | "CHILD" | "SPOUSE" | "SIBLING";

export function directRelation(self: string, other: string, edges: Edge[]): DirectRelation | null {
  for (const e of edges) {
    if (e.type === "PARENT") {
      if (e.a === other && e.b === self) return "PARENT";
      if (e.a === self && e.b === other) return "CHILD";
    } else if ((e.a === self && e.b === other) || (e.b === self && e.a === other)) {
      return e.type as DirectRelation;
    }
  }
  return null;
}

/* ─── Generational tree layout ──────────────────────────────────────────────
 *
 * A conventional family chart: ancestors above, descendants below, spouses side
 * by side. Each person gets a generation from a breadth-first walk out of the
 * focus (a parent is one row up, a child one row down, spouses and siblings
 * share a row). Rows are then placed outward from the focus row, each person
 * aiming for the centre of the relatives already placed in the row nearer the
 * focus, with couples kept together and overlaps swept apart.
 */

export interface TreeGeometry {
  cardWidth: number;
  cardHeight: number;
  colGap: number;
  rowGap: number;
}

export const DEFAULT_GEOMETRY: TreeGeometry = { cardWidth: 164, cardHeight: 68, colGap: 28, rowGap: 72 };

export interface PlacedNode { id: string; gen: number; x: number; y: number }

export type TreeLink =
  | { kind: "couple"; a: string; b: string; confirmed: boolean }
  | { kind: "descent"; parents: string[]; child: string; confirmed: boolean }
  | { kind: "sibling"; a: string; b: string; confirmed: boolean };

export interface TreeLayout {
  nodes: Map<string, PlacedNode>;
  links: TreeLink[];
  width: number;
  height: number;
}

export function generations(focus: string, adj: Adjacency): Map<string, number> {
  const gen = new Map<string, number>([[focus, 0]]);
  const queue = [focus];
  while (queue.length) {
    const id = queue.shift()!;
    const g = gen.get(id)!;
    for (const [n, step] of neighbours(adj, id)) {
      if (gen.has(n)) continue;
      gen.set(n, step === "P" ? g - 1 : step === "C" ? g + 1 : g);
      queue.push(n);
    }
  }
  return gen;
}

export function layoutTree(
  focus: string,
  ids: string[],
  edges: Edge[],
  geo: TreeGeometry = DEFAULT_GEOMETRY,
  /** Optional ordering hint within a row, e.g. birth year (older first). */
  sortKey: (id: string) => number = () => 0
): TreeLayout {
  const known = new Set(ids);
  const usable = edges.filter((e) => known.has(e.a) && known.has(e.b));
  const adj = buildAdjacency(usable);
  const gen = generations(focus, adj);
  const step = geo.cardWidth + geo.colGap;

  const rows = new Map<number, string[]>();
  for (const [id, g] of gen) {
    if (!rows.has(g)) rows.set(g, []);
    rows.get(g)!.push(id);
  }
  const x = new Map<string, number>();
  const inRow = (id: string, g: number) => gen.get(id) === g;

  /** Couples (spouses in the same row) move as one unit. */
  function units(row: string[], g: number): string[][] {
    const seen = new Set<string>();
    const out: string[][] = [];
    for (const id of row) {
      if (seen.has(id)) continue;
      const unit: string[] = [];
      const stack = [id];
      while (stack.length) {
        const n = stack.pop()!;
        if (seen.has(n)) continue;
        seen.add(n);
        unit.push(n);
        for (const s of get(adj.spouses, n)) if (inRow(s, g) && !seen.has(s)) stack.push(s);
      }
      out.push(unit);
    }
    return out;
  }

  /** Place units at their desired centres, left to right, without overlap. */
  function placeRow(us: { members: string[]; want: number }[]) {
    us.sort((p, q) => p.want - q.want);
    let cursor = -Infinity;
    const placed: { members: string[]; left: number; want: number }[] = [];
    for (const u of us) {
      const width = u.members.length * step;
      const left = Math.max(u.want - width / 2 + step / 2, cursor);
      placed.push({ members: u.members, left, want: u.want });
      cursor = left + width;
    }
    // Shift the whole row so, on average, units sit where they wanted to be.
    const shift = placed.reduce((s, u) => s + (u.want - (u.left + (u.members.length - 1) * step / 2)), 0) / (placed.length || 1);
    for (const u of placed) u.members.forEach((m, i) => x.set(m, u.left + shift + i * step));
  }

  // Focus row: siblings to the left (oldest first), focus, then everyone else.
  const focusRow = rows.get(0) ?? [focus];
  const sibs = new Set([
    ...get(adj.siblings, focus),
    ...[...get(adj.parents, focus)].flatMap((p) => [...get(adj.children, p)]),
  ]);
  sibs.delete(focus);
  const ordered = [
    ...focusRow.filter((id) => sibs.has(id)).sort((p, q) => sortKey(p) - sortKey(q)),
    focus,
    ...focusRow.filter((id) => id !== focus && !sibs.has(id)),
  ];
  // Units keep the order of their first member; the focus's own unit puts the
  // focus first so a spouse lands to its right.
  const fUnits = units(ordered, 0).map((u) => (u.includes(focus) ? [focus, ...u.filter((m) => m !== focus)] : u));
  let pos = 0;
  placeRow(fUnits.map((members) => {
    const want = pos + ((members.length - 1) * step) / 2;
    pos += members.length * step;
    return { members, want };
  }));

  const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;

  function placeOutward(g: number, inner: number, link: (id: string) => Set<string>) {
    const row = rows.get(g);
    if (!row) return;
    const want = new Map<string, number>();
    for (const id of row) {
      const anchors = [...link(id)].filter((n) => inRow(n, inner) && x.has(n)).map((n) => x.get(n)!);
      if (anchors.length) want.set(id, mean(anchors));
    }
    // Second pass: people tied only to someone in their own row (an aunt via a
    // sibling edge) sit beside that person.
    for (const id of row) {
      if (want.has(id)) continue;
      const near = [...get(adj.siblings, id), ...get(adj.spouses, id)].filter((n) => want.has(n));
      if (near.length) want.set(id, mean(near.map((n) => want.get(n)!)) - step * 0.5);
    }
    const fallback = Math.max(0, ...[...x.values()]) + step;
    const us = units([...row].sort((p, q) => sortKey(p) - sortKey(q)), g).map((members) => {
      const ws = members.filter((m) => want.has(m)).map((m) => want.get(m)!);
      // Within a couple, a partner whose own siblings share the row goes on the
      // outside, next to them (they're placed to the left), so the sibling line
      // doesn't cross the spouse. Otherwise, relatives further left go left.
      const hasSibs = (m: string) =>
        [...get(adj.siblings, m)].some((n) => inRow(n, g) && !members.includes(n) && !link(n).size);
      members.sort((p, q) =>
        Number(hasSibs(q)) - Number(hasSibs(p)) || (want.get(p) ?? Infinity) - (want.get(q) ?? Infinity));
      return { members, want: ws.length ? mean(ws) : fallback };
    });
    placeRow(us);
  }

  const gens = [...rows.keys()];
  const minGen = Math.min(...gens);
  const maxGen = Math.max(...gens);
  for (let g = -1; g >= minGen; g--) placeOutward(g, g + 1, (id) => get(adj.children, id));
  for (let g = 1; g <= maxGen; g++) placeOutward(g, g - 1, (id) => get(adj.parents, id));

  // Normalise to a positive canvas with a margin.
  const margin = 24;
  const minX = Math.min(...x.values());
  const nodes = new Map<string, PlacedNode>();
  for (const [id, g] of gen) {
    nodes.set(id, {
      id,
      gen: g,
      x: x.get(id)! - minX + margin,
      y: (g - minGen) * (geo.cardHeight + geo.rowGap) + margin,
    });
  }
  const maxX = Math.max(...[...nodes.values()].map((n) => n.x));
  const width = maxX + geo.cardWidth + margin;
  const height = (maxGen - minGen) * (geo.cardHeight + geo.rowGap) + geo.cardHeight + margin * 2;

  // Links
  const links: TreeLink[] = [];
  const confirmed = (a: string, b: string, type: string) =>
    usable.some((e) => e.type === type && ((e.a === a && e.b === b) || (type !== "PARENT" && e.a === b && e.b === a)) && e.confirmed !== false);

  for (const e of usable) {
    if (e.type === "SPOUSE" && gen.get(e.a) === gen.get(e.b)) {
      links.push({ kind: "couple", a: e.a, b: e.b, confirmed: confirmed(e.a, e.b, "SPOUSE") });
    }
  }
  for (const id of nodes.keys()) {
    const ps = [...get(adj.parents, id)].filter((p) => gen.get(p) === gen.get(id)! - 1);
    if (ps.length) {
      links.push({ kind: "descent", parents: ps, child: id, confirmed: ps.every((p) => confirmed(p, id, "PARENT")) });
    }
  }
  for (const e of usable) {
    if (e.type !== "SIBLING") continue;
    // Siblings who share a parent in view are already joined by that parent's line.
    const shared = [...get(adj.parents, e.a)].some((p) => get(adj.parents, e.b).has(p));
    if (!shared && gen.get(e.a) === gen.get(e.b)) {
      links.push({ kind: "sibling", a: e.a, b: e.b, confirmed: confirmed(e.a, e.b, "SIBLING") });
    }
  }

  return { nodes, links, width, height };
}

/* ─── Reading the tree ───────────────────────────────────────────────────────
 * Helpers behind the tree's "how are we related?" path, the colour for each
 * side of the family, and the generation labels.
 */

export type PathStep = "parent" | "child" | "partner" | "sibling";

export interface PathLink { from: string; to: string; step: PathStep }

const STEP_NAME: Record<Step, PathStep> = { P: "parent", C: "child", S: "partner", B: "sibling" };

/**
 * The shortest chain of relationships from `focus` to `target`, each link read
 * as "to is from's <step>": Amina → (parent) Sarah → (parent) Esther. Empty if
 * they're the same person, null if they aren't connected in view.
 */
export function relationPath(focus: string, target: string, edges: Edge[]): PathLink[] | null {
  if (focus === target) return [];
  const adj = buildAdjacency(edges);
  const prev = new Map<string, { from: string; step: Step }>();
  const seen = new Set([focus]);
  const queue = [focus];
  while (queue.length) {
    const id = queue.shift()!;
    for (const [n, step] of neighbours(adj, id)) {
      if (seen.has(n)) continue;
      seen.add(n);
      prev.set(n, { from: id, step });
      if (n === target) queue.length = 0;
      else queue.push(n);
    }
  }
  if (!prev.has(target)) return null;
  const out: PathLink[] = [];
  for (let at = target; at !== focus; ) {
    const p = prev.get(at)!;
    out.unshift({ from: p.from, to: at, step: STEP_NAME[p.step] });
    at = p.from;
  }
  return out;
}

/**
 * Which side of the family each relative belongs to: the people reached
 * through one of the focus's parents but not the other (that parent's own
 * parents, siblings, their children…). Shared relatives, like the focus's
 * full siblings, and the focus's own household belong to neither side.
 * Sides are named after the parents, never "maternal" and "paternal": the
 * data records no gender, and guessing one would be invented precision.
 */
export function familySides(focus: string, edges: Edge[], parentOrder: (id: string) => number = () => 0): {
  parents: string[];
  sideOf: Map<string, number>;
} {
  const adj = buildAdjacency(edges);
  const parents = [...get(adj.parents, focus)].sort((a, b) => parentOrder(a) - parentOrder(b));
  // With more than two parents in view (a step-parent, or a duplicate not yet
  // merged) "sides" stop meaning anything, so don't colour any.
  if (parents.length > 2) return { parents: [], sideOf: new Map() };
  const reached = parents.map((p) => {
    const blocked = new Set([focus, ...parents.filter((q) => q !== p)]);
    const seen = new Set([p]);
    const queue = [p];
    while (queue.length) {
      const id = queue.shift()!;
      for (const [n] of neighbours(adj, id)) {
        if (seen.has(n) || blocked.has(n)) continue;
        seen.add(n);
        queue.push(n);
      }
    }
    return seen;
  });
  const sideOf = new Map<string, number>();
  reached.forEach((set, side) => {
    for (const id of set) {
      const elsewhere = reached.some((other, j) => j !== side && other.has(id));
      if (!elsewhere) sideOf.set(id, side);
    }
  });
  return { parents, sideOf };
}

/** "Grandparents' generation", "Amina's generation", "Children's generation", … */
export function generationLabel(gen: number, focusName: string): string {
  // Rows hold aunts, cousins and in-laws too, so they name a generation,
  // not only the focus's own parents or children.
  const up = ["", "Parents' generation", "Grandparents' generation", "Great-grandparents' generation"];
  const down = ["", "Children's generation", "Grandchildren's generation", "Great-grandchildren's generation"];
  if (gen === 0) return `${focusName}'s generation`;
  if (gen < 0) return up[-gen] ?? `${-gen} generations up`;
  return down[gen] ?? `${gen} generations down`;
}
