/**
 * The moderation console's actions: deciding removal requests and separating
 * wrongly merged profiles. The rules are in moderationRules.ts and
 * mergePlan.ts (planUndo); this carries them out, each in one transaction,
 * and writes every action to ModerationAction.
 *
 * Moderators see more than anyone else, so the console shows only what a
 * decision needs (a name, years, who asked and how they're linked to the
 * profile) and never bios, notes or the family around it. And a moderator
 * can't decide anything about their own family: someone else must.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { buildViewer } from "./graph";
import { recomputeAround } from "./relationships";
import { isUndoable, planUndo } from "./mergePlan";
import { ERASED_NAME, afterRejecting, erasedPersonData, scrubResolution, signalText } from "./moderationRules";

export class ModerationError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

/** Whether this account may use the console. Read fresh on every request. */
export async function isModerator(userId: string | undefined): Promise<boolean> {
  if (!userId) return false;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  return u?.role === "MODERATOR";
}

/** A moderator may not decide about a profile in their own family web. */
async function assertNotOwnFamily(moderatorId: string, personIds: string[]) {
  const viewer = await buildViewer(moderatorId);
  if (personIds.some((id) => viewer.relatedPersonIds.has(id))) {
    throw new ModerationError("This profile is in your own family, so another moderator needs to decide.", 403);
  }
}

const brief = (p: { id: string; displayName: string; birthYear: number | null; deathYear: number | null; claimedByUserId: string | null }) => ({
  id: p.id,
  displayName: p.displayName,
  birthYear: p.birthYear,
  deathYear: p.deathYear,
  claimed: !!p.claimedByUserId,
});

/* ─── Removal requests ─────────────────────────────────────────────────────── */

export async function removalQueue(moderatorId: string, status: string) {
  const viewer = await buildViewer(moderatorId);
  const rows = await prisma.erasureRequest.findMany({
    where: { status },
    orderBy: { createdAt: status === "PENDING" ? "asc" : "desc" },
    take: 100,
    include: {
      person: true,
      requestingUser: { select: { id: true, displayName: true, email: true } },
      resolvedBy: { select: { displayName: true } },
    },
  });
  const personIds = [...new Set(rows.map((r) => r.personId))];
  const [others, edgeRows] = await Promise.all([
    prisma.erasureRequest.groupBy({ by: ["personId"], where: { personId: { in: personIds } }, _count: true }),
    prisma.relationship.findMany({
      where: { OR: [{ personAId: { in: personIds } }, { personBId: { in: personIds } }] },
      select: { personAId: true, personBId: true },
    }),
  ]);
  const count = new Map(others.map((o) => [o.personId, o._count]));
  const relatives = (id: string) => edgeRows.filter((e) => e.personAId === id || e.personBId === id).length;

  return rows.map((r) => {
    const p = r.person;
    const signals = {
      requesterHasAccount: !!r.requestingUserId,
      requesterIsClaimant: !!r.requestingUserId && p.claimedByUserId === r.requestingUserId,
      requesterIsGuardian: !!r.requestingUserId && p.guardianUserId === r.requestingUserId,
      requesterAddedIt: !!r.requestingUserId && p.addedByUserId === r.requestingUserId,
    };
    return {
      id: r.id,
      kind: r.kind,
      status: r.status,
      reason: r.reason,
      createdAt: r.createdAt,
      resolvedAt: r.resolvedAt,
      resolvedBy: r.resolvedBy?.displayName ?? null,
      resolutionNote: r.resolutionNote,
      // How to reach whoever asked: the email they gave, or their account's.
      contact: r.contactEmail ?? r.requestingUser?.email ?? null,
      requester: r.requestingUser ? r.requestingUser.displayName : null,
      person: { ...brief(p), relatives: relatives(p.id), erased: p.displayName === ERASED_NAME && p.privacyTier === "LOCKED" },
      previousTier: r.previousTier,
      otherRequests: (count.get(p.id) ?? 1) - 1,
      signals: signalText(signals),
      ownFamily: viewer.relatedPersonIds.has(p.id),
    };
  });
}

async function loadPending(requestId: string) {
  const r = await prisma.erasureRequest.findUnique({ where: { id: requestId } });
  if (!r) throw new ModerationError("No such request.", 404);
  if (r.status !== "PENDING") throw new ModerationError("This request has already been decided.");
  return r;
}

/** Every row that holds this person: the profile and duplicates merged into it. */
async function rowsOf(personId: string): Promise<string[]> {
  const merged = await prisma.person.findMany({ where: { mergedIntoId: personId }, select: { id: true } });
  return [personId, ...merged.map((m) => m.id)];
}

/**
 * Honour a request. A lockdown is already in force (removal locks first); this
 * records that it stands. An erasure also wipes the personal data, from the
 * profile, from duplicates merged into it, from claim notes and from the
 * stored records of merges, after which none of it can be recovered.
 */
export async function honourRemoval(requestId: string, moderatorId: string, note: string | null) {
  const r = await loadPending(requestId);
  await assertNotOwnFamily(moderatorId, [r.personId]);
  const ids = await rowsOf(r.personId);
  const owners = (await prisma.person.findMany({
    where: { id: { in: ids }, claimedByUserId: { not: null } }, select: { claimedByUserId: true },
  })).map((p) => p.claimedByUserId!);

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    let erased = 0;
    if (r.kind === "ERASE") {
      await tx.person.updateMany({ where: { id: { in: ids } }, data: { ...erasedPersonData(), lockedAt: now } });
      await tx.claimRequest.updateMany({ where: { personId: { in: ids } }, data: { evidence: "[erased]" } });
      // Their emergency contact goes too, and what relatives wrote about them
      // when paying to see it. The payments themselves stay on record.
      if (owners.length) await tx.emergencyContact.deleteMany({ where: { userId: { in: owners } } });
      await tx.emergencyUnlock.updateMany({ where: { personId: { in: ids } }, data: { reason: "[erased]" } });
      const merges = await tx.mergeSuggestion.findMany({
        where: { OR: [{ personAId: { in: ids } }, { personBId: { in: ids } }] },
        select: { id: true, status: true, resolution: true },
      });
      for (const m of merges) {
        if (m.status === "SUGGESTED") {
          await tx.mergeSuggestion.delete({ where: { id: m.id } });
        } else if (m.resolution) {
          await tx.mergeSuggestion.update({
            where: { id: m.id },
            data: { resolution: scrubResolution(m.resolution) as Prisma.InputJsonValue },
          });
        }
      }
      erased = ids.length;
    } else {
      // Belt and braces: make sure the lock the request applied still holds.
      await tx.person.updateMany({ where: { id: { in: ids }, lockedAt: null }, data: { lockedAt: now, privacyTier: "LOCKED" } });
    }
    await tx.erasureRequest.update({
      where: { id: r.id },
      data: { status: "HONOURED", resolvedAt: now, resolvedByUserId: moderatorId, resolutionNote: note },
    });
    await tx.moderationAction.create({
      data: {
        moderatorId,
        action: r.kind === "ERASE" ? "HONOUR_ERASE" : "HONOUR_LOCKDOWN",
        targetId: r.id,
        note,
        // Ids and counts only: the log must not keep what was erased.
        details: { personId: r.personId, rows: ids.length, erased },
      },
    });
  });
  await recomputeAround([r.personId]);
}

/**
 * Reject a request: it wasn't made by or for the person it's about. The
 * profile is unlocked, back to exactly how visible it was, unless something
 * else still keeps it locked (afterRejecting).
 */
export async function rejectRemoval(requestId: string, moderatorId: string, note: string) {
  const r = await loadPending(requestId);
  await assertNotOwnFamily(moderatorId, [r.personId]);
  const all = await prisma.erasureRequest.findMany({ where: { personId: r.personId } });
  const outcome = afterRejecting(r.id, all);
  const ids = await rowsOf(r.personId);

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    if (outcome.unlock) {
      await tx.person.updateMany({ where: { id: { in: ids } }, data: { lockedAt: null, privacyTier: outcome.tier } });
    }
    await tx.erasureRequest.update({
      where: { id: r.id },
      data: { status: "REJECTED", resolvedAt: now, resolvedByUserId: moderatorId, resolutionNote: note },
    });
    await tx.moderationAction.create({
      data: {
        moderatorId,
        action: "REJECT_REMOVAL",
        targetId: r.id,
        note,
        details: outcome.unlock
          ? { personId: r.personId, unlocked: true, tier: outcome.tier }
          : { personId: r.personId, unlocked: false, why: outcome.reason },
      },
    });
  });
  if (outcome.unlock) await recomputeAround([r.personId]);
  return outcome.unlock ? { unlocked: true as const, tier: outcome.tier } : { unlocked: false as const, why: outcome.reason };
}

/* ─── Merges ───────────────────────────────────────────────────────────────── */

/** Why a merge can't be undone from the console, or null if it can. */
function undoBlock(s: { status: string; resolution: unknown }, survivor: { lockedAt: Date | null; mergedIntoId: string | null } | undefined, merged: { mergedIntoId: string | null; lockedAt: Date | null } | undefined, survivorId: string): string | null {
  if (s.status !== "ACCEPTED") return "Only a completed merge can be undone.";
  const r = s.resolution as Record<string, unknown> | null;
  if (r?.erased) return "One of these profiles was erased, so what it looked like before is gone.";
  if (!isUndoable(r)) return "This merge was recorded before merges could be undone. It needs a developer.";
  if (!survivor || !merged) return "One of these profiles no longer exists.";
  if (survivor.lockedAt || merged.lockedAt) return "This profile is locked by a removal request. Decide that first.";
  if (survivor.mergedIntoId) return "The merged profile has since been merged again. Undo that merge first.";
  if (merged.mergedIntoId !== survivorId) return "These profiles have changed since the merge in a way the console can't safely undo.";
  return null;
}

export async function recentMerges(moderatorId: string, q: string) {
  const viewer = await buildViewer(moderatorId);
  const rows = await prisma.mergeSuggestion.findMany({
    where: {
      status: { in: ["ACCEPTED", "REVERSED"] },
      ...(q
        ? { OR: [
            { personA: { displayName: { contains: q, mode: "insensitive" } } },
            { personB: { displayName: { contains: q, mode: "insensitive" } } },
          ] }
        : {}),
    },
    orderBy: { resolvedAt: "desc" },
    take: 50,
    include: { personA: true, personB: true, resolvedBy: { select: { displayName: true } } },
  });
  return rows.map((s) => {
    const r = (s.resolution ?? {}) as Record<string, unknown>;
    const survivorId = typeof r.survivorId === "string" ? r.survivorId : s.personAId;
    const [survivor, merged] = survivorId === s.personAId ? [s.personA, s.personB] : [s.personB, s.personA];
    return {
      id: s.id,
      status: s.status,
      resolvedAt: s.resolvedAt,
      resolvedBy: s.resolvedBy?.displayName ?? null,
      via: typeof r.via === "string" ? r.via : "review",
      approvals: Array.isArray(r.approvedBy) ? r.approvedBy.length : 0,
      survivor: brief(survivor),
      merged: brief(merged),
      undoBlocked: s.status === "REVERSED" ? null : undoBlock(s, survivor, merged, survivor.id),
      ownFamily: viewer.relatedPersonIds.has(survivor.id) || viewer.relatedPersonIds.has(merged.id),
    };
  });
}

/**
 * Separate two profiles merged by mistake. Relationships go back where they
 * were (planUndo), the merged profile reappears with its own links, and the
 * pair is marked REVERSED so it's never suggested again.
 */
export async function undoMerge(suggestionId: string, moderatorId: string, note: string) {
  const s = await prisma.mergeSuggestion.findUnique({ where: { id: suggestionId } });
  if (!s) throw new ModerationError("No such merge.", 404);
  const rec = s.resolution as Record<string, unknown> | null;
  const survivorId = typeof rec?.survivorId === "string" ? rec.survivorId : s.personAId;
  const mergedId = survivorId === s.personAId ? s.personBId : s.personAId;
  const [survivor, merged] = await Promise.all([
    prisma.person.findUnique({ where: { id: survivorId } }),
    prisma.person.findUnique({ where: { id: mergedId } }),
  ]);
  const blocked = undoBlock(s, survivor ?? undefined, merged ?? undefined, survivorId);
  if (blocked) throw new ModerationError(blocked);
  await assertNotOwnFamily(moderatorId, [survivorId, mergedId]);
  const record = s.resolution;
  if (!isUndoable(record)) throw new ModerationError("This merge can't be undone.");

  const existing = await prisma.relationship.findMany({
    where: { id: { in: [...record.edgesBefore.map((e) => e.id), ...record.folded.map((f) => f.into)] } },
    select: { id: true },
  });
  const plan = planUndo(record, {
    existingEdgeIds: new Set(existing.map((e) => e.id)),
    survivorClaimedBy: survivor!.claimedByUserId,
  });

  await prisma.$transaction(async (tx) => {
    for (const e of plan.restore) {
      await tx.relationship.update({ where: { id: e.id }, data: { personAId: e.personAId, personBId: e.personBId } });
    }
    for (const c of plan.uncopy) {
      await tx.relationshipConfirmation.deleteMany({ where: { relationshipId: c.relationshipId, userId: c.userId } });
    }
    for (const e of plan.recreate) {
      await tx.relationship.create({
        data: { id: e.id, personAId: e.personAId, personBId: e.personBId, type: e.type, addedByUserId: e.addedByUserId },
      });
      await tx.relationshipConfirmation.createMany({
        data: e.confirmers.map((userId) => ({ relationshipId: e.id, userId })),
        skipDuplicates: true,
      });
    }
    // Release the claim from the survivor before giving it back.
    await tx.person.update({ where: { id: survivorId }, data: plan.survivorData });
    await tx.person.update({
      where: { id: mergedId },
      data: { mergedIntoId: null, ...(plan.mergedClaim ?? {}) },
    });
    if (record.chained.length) {
      await tx.person.updateMany({ where: { id: { in: record.chained }, mergedIntoId: survivorId }, data: { mergedIntoId: mergedId } });
    }
    await tx.mergeSuggestion.update({
      where: { id: s.id },
      data: {
        status: "REVERSED",
        resolution: { ...(s.resolution as object), undoneAt: new Date().toISOString(), undoneBy: moderatorId } as Prisma.InputJsonValue,
      },
    });
    await tx.moderationAction.create({
      data: {
        moderatorId,
        action: "UNDO_MERGE",
        targetId: s.id,
        note,
        details: {
          survivorId, mergedId,
          restored: plan.restore.length, recreated: plan.recreate.length,
          skipped: plan.skipped, claimReturned: !!plan.mergedClaim,
        },
      },
    });
  });
  await recomputeAround([survivorId, mergedId]);
  return { restored: plan.restore.length, recreated: plan.recreate.length, skipped: plan.skipped.length };
}

/* ─── Overview and log ─────────────────────────────────────────────────────── */

export async function summary() {
  const [pending, pendingErase, oldest, merges] = await Promise.all([
    prisma.erasureRequest.count({ where: { status: "PENDING" } }),
    prisma.erasureRequest.count({ where: { status: "PENDING", kind: "ERASE" } }),
    prisma.erasureRequest.findFirst({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    prisma.mergeSuggestion.count({ where: { status: "ACCEPTED", resolvedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
  ]);
  return { pending, pendingErase, oldestPending: oldest?.createdAt ?? null, mergesLast30Days: merges };
}

export async function actionLog() {
  const rows = await prisma.moderationAction.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { moderator: { select: { displayName: true } } },
  });
  return rows.map((a) => ({
    id: a.id,
    action: a.action,
    targetId: a.targetId,
    note: a.note,
    moderator: a.moderator.displayName,
    createdAt: a.createdAt,
    details: a.details,
  }));
}
