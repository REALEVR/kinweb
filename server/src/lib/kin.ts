/**
 * Who counts as close family, from relationships alone. Pure, and tested in
 * kin.test.ts.
 *
 * Close family is worked out by kinship, not by counting links: a first cousin
 * can be four links away and a stranger's in-law two, so distance says little.
 * It is: partners, parents, grandparents, siblings, aunts and uncles, first
 * cousins, nieces and nephews, children down to great-grandchildren, the
 * partners of all of those, and a partner's own parents, siblings and children.
 * Anyone further out is extended family.
 */

export interface KinEdge { personAId: string; personBId: string; type: string; confirmed: boolean }

/** One step: to a Parent, a Child, a Spouse or a siBling. */
type Step = "P" | "C" | "S" | "B";

/**
 * Where a walk has got to. `up` and `down` count generations climbed and then
 * descended. `sib` marks someone reached over a sibling link, whose recorded
 * parent is therefore also a parent of the person before them.
 */
interface State { at: "blood" | "inlaw" | "step" | "end"; up: number; down: number; sib: boolean }

const START: State = { at: "blood", up: 0, down: 0, sib: false };
const MAX_UP = 2;
const MAX_DOWN = 2;
const MAX_OWN_DESCENDANTS = 3;

const to = (at: State["at"], up: number, down: number, sib = false): State => ({ at, up, down, sib });
const END = to("end", 0, 0);

function advance(s: State, step: Step): State | null {
  if (s.at === "end") return null;
  if (s.at === "step") return step === "C" ? END : null; // a step-parent's children
  if (s.at === "inlaw") {
    // A partner's parents, siblings and children, and nobody beyond them.
    if (step === "P") return s.up === 0 ? to("inlaw", 1, 0) : null;
    if (step === "C") return END;
    return step === "B" && s.up === 0 ? END : null;
  }
  switch (step) {
    case "P":
      if (s.down === 0) return s.up < MAX_UP ? to("blood", s.up + 1, 0) : null;
      if (s.sib) return to("blood", s.up, 0);
      return s.up === 0 && s.down === 1 ? END : null; // my child's other parent
    case "C":
      return s.down < (s.up === 0 ? MAX_OWN_DESCENDANTS : MAX_DOWN) ? to("blood", s.up, s.down + 1) : null;
    case "B":
      if (s.down === 0) return s.up < MAX_UP ? to("blood", s.up + 1, 1, true) : null;
      return s.sib ? s : to("blood", s.up, s.down);
    case "S":
      if (s.up === 0 && s.down === 0) return to("inlaw", 0, 0);
      return s.up === 1 && s.down === 0 ? to("step", 0, 0) : END;
  }
}

/** Everyone who is close family of any of `starts`, including themselves. */
export function closeFamily(starts: Iterable<string>, edges: KinEdge[]): Set<string> {
  const next = new Map<string, [string, Step][]>();
  const link = (from: string, other: string, step: Step) => {
    const list = next.get(from);
    if (list) list.push([other, step]); else next.set(from, [[other, step]]);
  };
  for (const e of edges) {
    if (e.type === "PARENT") { link(e.personBId, e.personAId, "P"); link(e.personAId, e.personBId, "C"); }
    else if (e.type === "SPOUSE") { link(e.personAId, e.personBId, "S"); link(e.personBId, e.personAId, "S"); }
    else if (e.type === "SIBLING") { link(e.personAId, e.personBId, "B"); link(e.personBId, e.personAId, "B"); }
  }
  const family = new Set<string>();
  // The same person can be reached as different kin, so what's visited is a
  // person in a state, not just a person.
  const seen = new Set<string>();
  const queue: [string, State][] = [...starts].map((id) => [id, START]);
  while (queue.length) {
    const [id, s] = queue.pop()!;
    const key = `${id}|${s.at}|${s.up}|${s.down}|${s.sib}`;
    if (seen.has(key)) continue;
    seen.add(key);
    family.add(id);
    for (const [other, step] of next.get(id) ?? []) {
      const n = advance(s, step);
      if (n) queue.push([other, n]);
    }
  }
  return family;
}
