/**
 * Duplicate profiles: finding them, deciding who may approve a merge, and
 * carrying a merge out.
 *
 * The same grandmother gets entered twice, once by each grandchild, and the
 * two families' records never meet. Merging her fixes that, but it also joins
 * two family webs, so it is never automatic and never one-sided:
 *
 * - **Both sides consent.** Each profile needs an approver who may speak for
 *   it (maySpeakForInMerge): its claimant if it's claimed, else its family.
 *   One person can cover both sides when they are family of both. A single
 *   "different people" dismisses the suggestion for good.
 * - **Suggestions don't disclose.** A suggestion is only ever shown to someone
 *   who speaks for one side, and only when the other side is something they
 *   could see anyway (mayShowAsMergeCandidate) — never "a living stranger
 *   shares your mother's name".
 * - **Nothing is deleted.** The merged profile is kept, hidden, with
 *   mergedIntoId pointing at the survivor; links to it redirect, and the
 *   suggestion's `resolution` records what moved, so a merge can be audited
 *   and reversed by hand.
 *
 * The rules themselves are pure and tested in match.ts and mergePlan.ts.
 */
import type { Person, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { buildViewer } from "./graph";
import { recomputeAround } from "./relationships";
import { SUGGEST_THRESHOLD, nameTokens, normaliseName, scoreMatch, type MatchInput } from "./match";
import {
  chooseSurvivor, mergeBlock, planEdges, planFields,
  type MergeRecord, type RecordedEdge, type SavedFields,
} from "./mergePlan";
import { mayShowAsMergeCandidate, maySpeakForInMerge, projectPerson, type Viewer } from "./visibility";

export class MergeError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

/** Follow a merged profile to the one it now lives in. */
export async function resolvePersonId(id: string): Promise<string> {
  let current = id;
  // Chains are flattened on every merge, so one hop is normal; the bound is a
  // guard against a hand-edited cycle, not an expected depth.
  for (let hop = 0; hop < 5; hop++) {
    const row = await prisma.person.findUnique({ where: { id: current }, select: { mergedIntoId: true } });
    if (!row?.mergedIntoId) return current;
    current = row.mergedIntoId;
  }
  return current;
}

/* ─── Finding duplicates ───────────────────────────────────────────────────── */

const CANDIDATE_LIMIT = 50;

/** Direct relatives of each of these people: ids and normalised names. */
async function neighbours(ids: string[]): Promise<Map<string, { ids: string[]; names: string[] }>> {
  const rels = await prisma.relationship.findMany({
    where: { OR: [{ personAId: { in: ids } }, { personBId: { in: ids } }] },
    include: {
      personA: { select: { id: true, displayName: true, lockedAt: true } },
      personB: { select: { id: true, displayName: true, lockedAt: true } },
    },
  });
  const out = new Map(ids.map((id) => [id, { ids: [] as string[], names: [] as string[] }]));
  for (const r of rels) {
    for (const [self, other] of [[r.personA, r.personB], [r.personB, r.personA]] as const) {
      const entry = out.get(self.id);
      if (!entry) continue;
      entry.ids.push(other.id);
      // A locked relative's name isn't evidence anyone may use.
      if (!other.lockedAt) entry.names.push(normaliseName(other.displayName));
    }
  }
  return out;
}

function matchInput(p: Person, n: { ids: string[]; names: string[] } | undefined): MatchInput {
  return {
    id: p.id,
    displayName: p.displayName,
    birthYear: p.birthYear,
    deathYear: p.deathYear,
    claimedByUserId: p.claimedByUserId,
    relativeIds: n?.ids ?? [],
    relativeNames: n?.names ?? [],
  };
}

const sortedPair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

/**
 * Look for profiles that may be the same person as this one, and record a
 * suggestion for each likely match. Run after a profile is created or its
 * name or years change. Pairs a human already judged are left alone.
 * Returns how many suggestions are open for this person afterwards — a count
 * for internal use only: shown to a user it would tell them a profile they
 * can't see exists. Users get suggestionsFor / visibleSuggestionCount.
 */
export async function suggestDuplicates(personId: string): Promise<number> {
  const person = await prisma.person.findUnique({ where: { id: personId } });
  if (!person || person.lockedAt || person.mergedIntoId) return 0;

  const tokens = [...nameTokens(person.displayName)].filter((t) => t.length >= 3);
  if (!tokens.length) return 0;

  const candidates = await prisma.person.findMany({
    where: {
      id: { not: person.id },
      lockedAt: null,
      mergedIntoId: null,
      OR: tokens.map((t) => ({ displayName: { contains: t, mode: "insensitive" as const } })),
    },
    take: CANDIDATE_LIMIT,
  });
  if (!candidates.length) return 0;

  const near = await neighbours([person.id, ...candidates.map((c) => c.id)]);
  const self = matchInput(person, near.get(person.id));

  for (const c of candidates) {
    const m = scoreMatch(self, matchInput(c, near.get(c.id)));
    if (m.score < SUGGEST_THRESHOLD) continue;
    const [a, b] = sortedPair(person.id, c.id);
    const existing = await prisma.mergeSuggestion.findUnique({
      where: { personAId_personBId: { personAId: a, personBId: b } },
    });
    if (existing && existing.status !== "SUGGESTED") continue;
    await prisma.mergeSuggestion.upsert({
      where: { personAId_personBId: { personAId: a, personBId: b } },
      update: { matchScore: m.score, sharedRelatives: m.sharedRelatives },
      create: { personAId: a, personBId: b, matchScore: m.score, sharedRelatives: m.sharedRelatives },
    });
  }

  return prisma.mergeSuggestion.count({
    where: { status: "SUGGESTED", OR: [{ personAId: person.id }, { personBId: person.id }] },
  });
}

/* ─── Who may decide ───────────────────────────────────────────────────────── */

export type Side = "A" | "B";

/** Which sides of a pair this viewer may speak for. */
export function sidesFor(a: Person, b: Person, viewer: Viewer): Side[] {
  const sides: Side[] = [];
  if (maySpeakForInMerge(a, viewer)) sides.push("A");
  if (maySpeakForInMerge(b, viewer)) sides.push("B");
  return sides;
}

/**
 * Whether this viewer may see the suggestion at all: they speak for a side,
 * and the profile on the far side is one they could see anyway.
 */
export function mayReview(a: Person, b: Person, viewer: Viewer): boolean {
  const sides = sidesFor(a, b, viewer);
  if (!sides.length) return false;
  if (sides.length === 2) return true;
  return mayShowAsMergeCandidate(sides[0] === "A" ? b : a, viewer);
}

/**
 * Which sides the recorded approvals cover now. Re-derived each time rather
 * than stored: if an approver stops being family (a relationship is removed
 * as wrong), their approval stops counting.
 */
async function coverage(a: Person, b: Person, approverIds: string[]): Promise<Set<Side>> {
  const covered = new Set<Side>();
  for (const userId of approverIds) {
    for (const side of sidesFor(a, b, await buildViewer(userId))) covered.add(side);
    if (covered.size === 2) break;
  }
  return covered;
}

/* ─── Merging ──────────────────────────────────────────────────────────────── */

export interface MergeOptions {
  /** Whose values win where both profiles have one. */
  prefer?: "survivor" | "merged";
  /** Users whose approval the merge rests on, for the record. */
  approvedBy: string[];
  /** Who completed it. */
  resolvedBy: string;
  /** Why, when it didn't come from a suggestion (e.g. "claim-and-combine"). */
  via?: string;
}

export interface MergeResult {
  survivorId: string;
  mergedId: string;
  moved: number;
  folded: number;
  filled: string[];
}

/**
 * Merge `mergedId` into `survivorId`, in one transaction. The caller has
 * already established consent; this re-checks only what makes a merge
 * impossible (locks, two claimants, contradictory relationships).
 */
export async function mergePeople(survivorId: string, mergedId: string, opts: MergeOptions): Promise<MergeResult> {
  const result = await prisma.$transaction(async (tx) => {
    const [survivor, merged] = await Promise.all([
      tx.person.findUnique({ where: { id: survivorId } }),
      tx.person.findUnique({ where: { id: mergedId } }),
    ]);
    if (!survivor || !merged) throw new MergeError("One of these profiles no longer exists.", 404);
    const block = mergeBlock(survivor, merged);
    if (block) throw new MergeError(BLOCK_MESSAGES[block]);

    const edges = await tx.relationship.findMany({
      where: { OR: [{ personAId: { in: [survivorId, mergedId] } }, { personBId: { in: [survivorId, mergedId] } }] },
    });
    // Every edge a moved edge could duplicate or contradict touches the
    // survivor, so these are all planEdges needs.
    const plan = planEdges(survivorId, mergedId, edges);
    if (plan.conflict) throw new MergeError(plan.conflict);

    // The merged profile's relationships as they are now, confirmations and
    // all, so a moderator can separate the two again (planUndo).
    const ownEdges = edges.filter((e) => e.personAId === mergedId || e.personBId === mergedId);
    const confirmations = await tx.relationshipConfirmation.findMany({
      where: { relationshipId: { in: edges.map((e) => e.id) } },
      select: { relationshipId: true, userId: true },
    });
    const confirmersOf = (id: string) => confirmations.filter((c) => c.relationshipId === id).map((c) => c.userId);
    const edgesBefore: RecordedEdge[] = ownEdges.map((e) => ({
      id: e.id, personAId: e.personAId, personBId: e.personBId, type: e.type,
      addedByUserId: e.addedByUserId, confirmers: confirmersOf(e.id),
    }));
    const chained = (await tx.person.findMany({ where: { mergedIntoId: mergedId }, select: { id: true } })).map((p) => p.id);

    // Same relationship entered on both sides: keep one, carrying over every
    // confirmation the other had.
    const foldCopied: MergeRecord["foldCopied"] = [];
    for (const { from, into } of plan.fold) {
      const already = new Set(confirmersOf(into));
      const added = confirmersOf(from).filter((u) => !already.has(u));
      await tx.relationshipConfirmation.createMany({
        data: added.map((userId) => ({ relationshipId: into, userId })),
        skipDuplicates: true,
      });
      if (added.length) foldCopied.push({ into, userIds: added });
      await tx.relationship.delete({ where: { id: from } });
    }
    for (const m of plan.move) {
      await tx.relationship.update({ where: { id: m.id }, data: { personAId: m.personAId, personBId: m.personBId } });
    }

    const fields = planFields(survivor, merged, opts.prefer);
    // Clear the merged profile's claim first: the claim moves, it isn't shared.
    await tx.person.update({
      where: { id: mergedId },
      data: { mergedIntoId: survivorId, claimedByUserId: null, claimedAt: null },
    });
    await tx.person.update({ where: { id: survivorId }, data: fields.data });
    // Anything merged into the merged profile now points straight at the survivor.
    await tx.person.updateMany({ where: { mergedIntoId: mergedId }, data: { mergedIntoId: survivorId } });

    const record: MergeRecord = {
      survivorId,
      mergedId,
      filled: fields.filled,
      folded: plan.fold,
      edgesBefore,
      foldCopied,
      chained,
      // What the survivor looked like before, so the merge can be undone.
      survivorBefore: savedFields(survivor),
      mergedBefore: { claimedByUserId: merged.claimedByUserId, claimedAt: merged.claimedAt?.toISOString() ?? null },
    };
    const resolution = {
      ...record,
      prefer: opts.prefer ?? "survivor",
      moved: plan.move.map((m) => m.id),
      approvedBy: opts.approvedBy,
      ...(opts.via ? { via: opts.via } : {}),
    } as unknown as Prisma.InputJsonValue;

    const [a, b] = sortedPair(survivorId, mergedId);
    await tx.mergeSuggestion.upsert({
      where: { personAId_personBId: { personAId: a, personBId: b } },
      update: { status: "ACCEPTED", resolvedAt: new Date(), resolvedByUserId: opts.resolvedBy, resolution },
      create: {
        personAId: a,
        personBId: b,
        matchScore: 1,
        status: "ACCEPTED",
        resolvedAt: new Date(),
        resolvedByUserId: opts.resolvedBy,
        resolution,
      },
    });
    // Other open suggestions about the merged profile are now about the
    // survivor, and get re-scored below; drop them rather than repoint them.
    await tx.mergeSuggestion.deleteMany({
      where: { status: "SUGGESTED", OR: [{ personAId: mergedId }, { personBId: mergedId }] },
    });

    return { survivorId, mergedId, moved: plan.move.length, folded: plan.fold.length, filled: fields.filled };
  });

  // Who votes on what changes when two profiles become one.
  await recomputeAround([survivorId]);
  await suggestDuplicates(survivorId);
  return result;
}

function savedFields(p: Person): SavedFields {
  return {
    displayName: p.displayName,
    birthYear: p.birthYear,
    birthYearIsExact: p.birthYearIsExact,
    deathYear: p.deathYear,
    deathYearIsExact: p.deathYearIsExact,
    photoUrl: p.photoUrl,
    bio: p.bio,
    occupation: p.occupation,
    residence: p.residence,
    deceasedNotes: p.deceasedNotes,
    privacyTier: p.privacyTier,
    claimedByUserId: p.claimedByUserId,
    claimedAt: p.claimedAt?.toISOString() ?? null,
    guardianUserId: p.guardianUserId,
  };
}

export const BLOCK_MESSAGES = {
  "same-person": "That's the same profile.",
  "already-merged": "One of these profiles has already been merged.",
  locked: "One of these profiles was locked at its subject's request and can't be merged.",
  "both-claimed": "Both profiles belong to someone, so they can't be the same person.",
} as const;

async function edgeCounts(ids: string[]): Promise<Map<string, number>> {
  const rels = await prisma.relationship.findMany({
    where: { OR: [{ personAId: { in: ids } }, { personBId: { in: ids } }] },
    select: { personAId: true, personBId: true },
  });
  const counts = new Map(ids.map((id) => [id, 0]));
  for (const r of rels) {
    for (const id of [r.personAId, r.personBId]) if (counts.has(id)) counts.set(id, counts.get(id)! + 1);
  }
  return counts;
}

/* ─── Reviewing suggestions ────────────────────────────────────────────────── */

async function loadOpen(suggestionId: string) {
  const s = await prisma.mergeSuggestion.findUnique({
    where: { id: suggestionId },
    include: { personA: true, personB: true, approvals: { select: { userId: true } } },
  });
  if (!s) throw new MergeError("No such suggestion.", 404);
  return s;
}

export type ApproveResult =
  | { merged: true; survivorId: string; result: MergeResult }
  | { merged: false; waitingOn: Side[] };

/**
 * "Same person." Records the approval; once both sides are covered, merges.
 */
export async function approveSuggestion(suggestionId: string, userId: string): Promise<ApproveResult> {
  const s = await loadOpen(suggestionId);
  const viewer = await buildViewer(userId);
  // Not visible to them reads the same as not there.
  if (!mayReview(s.personA, s.personB, viewer)) throw new MergeError("No such suggestion.", 404);
  if (s.status !== "SUGGESTED") throw new MergeError("This suggestion has already been decided.");
  const block = mergeBlock(s.personA, s.personB);
  if (block) throw new MergeError(BLOCK_MESSAGES[block]);

  await prisma.mergeApproval.upsert({
    where: { suggestionId_userId: { suggestionId, userId } },
    update: {},
    create: { suggestionId, userId },
  });

  const approvers = [...new Set([userId, ...s.approvals.map((a) => a.userId)])];
  const covered = await coverage(s.personA, s.personB, approvers);
  if (covered.size < 2) {
    return { merged: false, waitingOn: (["A", "B"] as Side[]).filter((side) => !covered.has(side)) };
  }

  const counts = await edgeCounts([s.personAId, s.personBId]);
  const [survivor, merged] = chooseSurvivor(s.personA, s.personB, (p) => counts.get(p.id) ?? 0);
  const result = await mergePeople(survivor.id, merged.id, { approvedBy: approvers, resolvedBy: userId });
  return { merged: true, survivorId: survivor.id, result };
}

/** "Different people." Final: the pair is never suggested again. */
export async function dismissSuggestion(suggestionId: string, userId: string): Promise<void> {
  const s = await loadOpen(suggestionId);
  if (!mayReview(s.personA, s.personB, await buildViewer(userId))) throw new MergeError("No such suggestion.", 404);
  if (s.status !== "SUGGESTED") throw new MergeError("This suggestion has already been decided.");
  await prisma.mergeSuggestion.update({
    where: { id: suggestionId },
    data: { status: "DISMISSED", resolvedAt: new Date(), resolvedByUserId: userId },
  });
}

const RELATION_LABEL: Record<string, [asA: string, asB: string]> = {
  PARENT: ["Parent of", "Child of"],
  SPOUSE: ["Partner of", "Partner of"],
  SIBLING: ["Sibling of", "Sibling of"],
};

/** How many open suggestions about this person the user may review. */
export async function visibleSuggestionCount(userId: string, personId: string): Promise<number> {
  return (await suggestionsFor(userId)).filter((s) => s.a.person.id === personId || s.b.person.id === personId).length;
}

/**
 * The open suggestions this user may review, each with both profiles as this
 * user may see them, their relatives (so the two can be compared), and where
 * the approvals stand.
 */
export async function suggestionsFor(userId: string) {
  const viewer = await buildViewer(userId);
  const ids = [...viewer.relatedPersonIds];
  if (!ids.length) return [];

  const open = await prisma.mergeSuggestion.findMany({
    where: { status: "SUGGESTED", OR: [{ personAId: { in: ids } }, { personBId: { in: ids } }] },
    include: { personA: true, personB: true, approvals: { select: { userId: true } } },
    orderBy: { matchScore: "desc" },
    take: 50,
  });
  const visible = open.filter((s) => !mergeBlock(s.personA, s.personB) && mayReview(s.personA, s.personB, viewer));
  if (!visible.length) return [];

  const personIds = visible.flatMap((s) => [s.personAId, s.personBId]);
  const rels = await prisma.relationship.findMany({
    where: { OR: [{ personAId: { in: personIds } }, { personBId: { in: personIds } }] },
    include: { personA: true, personB: true },
  });
  const relativesOf = (id: string) =>
    rels
      .filter((r) => r.personAId === id || r.personBId === id)
      .map((r) => {
        const isA = r.personAId === id;
        const other = isA ? r.personB : r.personA;
        const view = projectPerson(other, viewer);
        return { relation: RELATION_LABEL[r.type]?.[isA ? 0 : 1] ?? r.type, id: view.id, displayName: view.displayName };
      });

  const out = [];
  for (const s of visible) {
    const mine = sidesFor(s.personA, s.personB, viewer);
    const approverIds = s.approvals.map((a) => a.userId);
    const covered = await coverage(s.personA, s.personB, approverIds);
    out.push({
      id: s.id,
      score: s.matchScore,
      sharedRelatives: s.sharedRelatives,
      a: { person: projectPerson(s.personA, viewer), relatives: relativesOf(s.personAId), claimed: !!s.personA.claimedByUserId },
      b: { person: projectPerson(s.personB, viewer), relatives: relativesOf(s.personBId), claimed: !!s.personB.claimedByUserId },
      mySides: mine,
      approvedByMe: approverIds.includes(userId),
      covered: [...covered],
    });
  }
  return out;
}
