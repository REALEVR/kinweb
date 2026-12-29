import { prisma } from "./prisma";
import { closeFamily, type KinEdge } from "./kin";
import type { Viewer } from "./visibility";
import { ANONYMOUS } from "./visibility";
import { hasActivePass } from "./treePass";

/** Links from you to the furthest close relative (a first cousin's partner is five). */
const CLOSE_LINKS = 6;
/** How far the extended tree goes. Bounded, or one shared ancestor would join up whole clans. */
export const EXTENDED_LINKS = 8;
/** Stops one enormous tree from being loaded whole. */
const MAX_PEOPLE = 3000;

const ownProfiles = async (userId: string) =>
  (await prisma.person.findMany({ where: { claimedByUserId: userId }, select: { id: true } })).map((p) => p.id);

/**
 * Everyone within `links` relationships of `starts`, and the relationships
 * walked. Application-level traversal, per the brief: a relational store with a
 * bounded walk handles the first hundreds of thousands of profiles.
 */
export async function reach(starts: string[], links: number, max = MAX_PEOPLE): Promise<{ ids: Set<string>; edges: KinEdge[] }> {
  const ids = new Set(starts);
  const edges = new Map<string, KinEdge>();
  let frontier = [...ids];
  for (let d = 0; d < links && frontier.length && ids.size < max; d++) {
    const rows = await prisma.relationship.findMany({
      where: { OR: [{ personAId: { in: frontier } }, { personBId: { in: frontier } }] },
      select: { id: true, personAId: true, personBId: true, type: true, confirmed: true },
    });
    frontier = [];
    for (const e of rows) {
      edges.set(e.id, e);
      for (const id of [e.personAId, e.personBId]) {
        if (!ids.has(id) && ids.size < max) { ids.add(id); frontier.push(id); }
      }
    }
  }
  return { ids, edges: [...edges.values()] };
}

/**
 * What someone may see: their close family, whoever they added themselves,
 * and, with a tree pass, the extended family around them.
 *
 * Paying never makes anyone "family". The extended set is kept apart because
 * it only ever allows reading, and only of people who may be shown in it (see
 * visibility.ts); editing, inviting, merging and emergency contacts use the
 * close set.
 */
export async function buildViewer(userId: string | null): Promise<Viewer> {
  if (!userId) return ANONYMOUS;
  const [own, added, pass] = await Promise.all([
    ownProfiles(userId),
    // Not once the person has claimed it: then it's theirs, and kinship decides.
    prisma.person.findMany({ where: { addedByUserId: userId, claimedByUserId: null, mergedIntoId: null }, select: { id: true } }),
    hasActivePass(userId),
  ]);
  const { ids, edges } = await reach(own, pass ? EXTENDED_LINKS : CLOSE_LINKS);
  const close = closeFamily(own, edges);
  for (const p of added) close.add(p.id);
  return {
    userId,
    relatedPersonIds: close,
    confirmedPersonIds: closeFamily(own, edges.filter((e) => e.confirmed)),
    extendedPersonIds: pass ? ids : new Set(),
  };
}

/** Everyone connected to this user, whatever they've paid. For working out what
 *  a pass would open, and for keeping moderators away from their own family. */
export async function wholeFamily(userId: string): Promise<Set<string>> {
  return (await reach(await ownProfiles(userId), EXTENDED_LINKS)).ids;
}
