import { prisma } from "./prisma";
import { confirmationState, VOTER_RADIUS, type ConfirmationState } from "./confirmation";

/**
 * Database side of relationship confirmation. The rule itself lives in
 * confirmation.ts as a pure function; this module gathers its inputs (who the
 * voters are, who has confirmed) and keeps Relationship.confirmed — a cached
 * answer — in step whenever any input changes: a confirmation, a withdrawal, a
 * claim, an edge removed, a profile locked.
 */

export interface Rel {
  id: string;
  personAId: string;
  personBId: string;
  type: string;
  confirmed: boolean;
  addedByUserId: string | null;
}

export interface EdgeStatus extends ConfirmationState {
  /** userId → the person they've claimed, for the two ends of the edge. */
  endpointClaimantPerson: Map<string, string>;
  confirmers: Set<string>;
}

type Adjacency = Map<string, Set<string>>;

/** Edges out to `radius` steps from the seeds, as an adjacency map. */
async function loadAdjacency(seeds: string[], radius: number): Promise<Adjacency> {
  const adj: Adjacency = new Map();
  const link = (a: string, b: string) => {
    if (!adj.has(a)) adj.set(a, new Set());
    adj.get(a)!.add(b);
  };
  const seen = new Set(seeds);
  let frontier = [...seen];
  for (let d = 0; d < radius && frontier.length; d++) {
    const rels = await prisma.relationship.findMany({
      where: { OR: [{ personAId: { in: frontier } }, { personBId: { in: frontier } }] },
      select: { personAId: true, personBId: true },
    });
    const next: string[] = [];
    for (const r of rels) {
      link(r.personAId, r.personBId);
      link(r.personBId, r.personAId);
      for (const id of [r.personAId, r.personBId]) if (!seen.has(id)) { seen.add(id); next.push(id); }
    }
    frontier = next;
  }
  for (const s of seeds) if (!adj.has(s)) adj.set(s, new Set());
  return adj;
}

/** Everyone within `radius` steps of the seeds, in memory. */
function ball(adj: Adjacency, seeds: string[], radius: number): Set<string> {
  const seen = new Set(seeds);
  let frontier = [...seeds];
  for (let d = 0; d < radius && frontier.length; d++) {
    const next: string[] = [];
    for (const id of frontier) for (const n of adj.get(id) ?? []) if (!seen.has(n)) { seen.add(n); next.push(n); }
    frontier = next;
  }
  return seen;
}

/** Confirmation status of each edge, from the current state of the graph. */
export async function edgeStatuses(rels: Rel[]): Promise<Map<string, EdgeStatus>> {
  const out = new Map<string, EdgeStatus>();
  if (!rels.length) return out;

  const seeds = [...new Set(rels.flatMap((r) => [r.personAId, r.personBId]))];
  const adj = await loadAdjacency(seeds, VOTER_RADIUS);
  const everyone = ball(adj, seeds, VOTER_RADIUS);

  // A locked profile's claimant has asked to be invisible; they don't vote.
  const claimed = await prisma.person.findMany({
    where: { id: { in: [...everyone] }, claimedByUserId: { not: null }, lockedAt: null },
    select: { id: true, claimedByUserId: true },
  });
  const claimantOf = new Map(claimed.map((p) => [p.id, p.claimedByUserId!]));

  const confs = await prisma.relationshipConfirmation.findMany({
    where: { relationshipId: { in: rels.map((r) => r.id) } },
    select: { relationshipId: true, userId: true },
  });

  for (const r of rels) {
    const ends = [r.personAId, r.personBId];
    const endpointClaimantPerson = new Map<string, string>();
    for (const p of ends) { const u = claimantOf.get(p); if (u) endpointClaimantPerson.set(u, p); }
    const relativeClaimants = [...ball(adj, ends, VOTER_RADIUS)]
      .filter((p) => !ends.includes(p))
      .map((p) => claimantOf.get(p))
      .filter((u): u is string => !!u);
    const confirmers = new Set(confs.filter((c) => c.relationshipId === r.id).map((c) => c.userId));
    const state = confirmationState(
      { endpointClaimants: [...endpointClaimantPerson.keys()], relativeClaimants },
      confirmers
    );
    out.set(r.id, { ...state, endpointClaimantPerson, confirmers });
  }
  return out;
}

/** Bring the cached `confirmed` flag in line with the rule, for these edges. */
export async function recompute(rels: Rel[]): Promise<Map<string, EdgeStatus>> {
  const statuses = await edgeStatuses(rels);
  const changed = rels.filter((r) => statuses.get(r.id)!.confirmed !== r.confirmed);
  for (const r of changed) {
    await prisma.relationship.update({ where: { id: r.id }, data: { confirmed: statuses.get(r.id)!.confirmed } });
    r.confirmed = statuses.get(r.id)!.confirmed;
  }
  return statuses;
}

/**
 * Recompute every edge whose vote could involve these people: edges with an
 * end within VOTER_RADIUS steps of them. Call after a claim, a lock, or an
 * edge removal — anything that changes who the voters are.
 */
export async function recomputeAround(personIds: string[]): Promise<void> {
  if (!personIds.length) return;
  const adj = await loadAdjacency(personIds, VOTER_RADIUS);
  const near = [...ball(adj, personIds, VOTER_RADIUS)];
  const rels = await prisma.relationship.findMany({
    where: { OR: [{ personAId: { in: near } }, { personBId: { in: near } }] },
  });
  await recompute(rels);
}

/**
 * Relationships waiting on this user: they are a voter, haven't confirmed, and
 * the edge isn't confirmed yet. Edges touching a locked profile are left out —
 * there's nothing there to vouch for.
 */
export async function pendingFor(userId: string): Promise<{ rel: Rel; status: EdgeStatus }[]> {
  const mine = await prisma.person.findMany({
    where: { claimedByUserId: userId, lockedAt: null },
    select: { id: true },
  });
  if (!mine.length) return [];
  const adj = await loadAdjacency(mine.map((p) => p.id), VOTER_RADIUS);
  const near = [...ball(adj, mine.map((p) => p.id), VOTER_RADIUS)];
  const rels = await prisma.relationship.findMany({
    where: {
      confirmed: false,
      OR: [{ personAId: { in: near } }, { personBId: { in: near } }],
      personA: { lockedAt: null },
      personB: { lockedAt: null },
    },
    orderBy: { createdAt: "asc" },
  });
  const statuses = await edgeStatuses(rels);
  return rels
    .map((rel) => ({ rel, status: statuses.get(rel.id)! }))
    .filter(({ status }) => status.voters.includes(userId) && !status.confirmers.has(userId));
}
