import { Router, type Response } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { buildViewer } from "../lib/graph";
import { requireAuth } from "../middleware/auth.middleware";
import { mayBeClaimed, mayInviteToClaim, projectPerson } from "../lib/visibility";
import { INVITE_TTL_DAYS, signInvite, verifyInvite } from "../lib/claimToken";
import { recomputeAround } from "../lib/relationships";
import { MergeError, mergePeople, resolvePersonId } from "../lib/merge";
import { mergeBlock } from "../lib/mergePlan";

export const claimsRouter = Router();

/**
 * Create an invite-to-claim link for a relative. Only someone in the person's
 * family may, and only for a profile that can be claimed at all (living, adult
 * or of unknown age, unclaimed, not locked).
 */
claimsRouter.post("/people/:id/invite", requireAuth, async (req, res, next) => {
  try {
    const person = await prisma.person.findUnique({ where: { id: await resolvePersonId(req.params.id) } });
    if (!person) return res.status(404).json({ error: "No such profile." });
    const viewer = await buildViewer(req.userId!);
    if (!mayInviteToClaim(person, viewer)) {
      return res.status(403).json({
        error: !mayBeClaimed(person)
          ? "This profile can't be claimed: it's already claimed, locked, of someone under 18, or of someone who has died."
          : "You can only invite people in your own family.",
      });
    }
    res.json({ token: signInvite({ personId: person.id, invitedBy: req.userId! }), expiresInDays: INVITE_TTL_DAYS });
  } catch (err) { next(err); }
});

type Preview =
  | { status: "ok" | "yours"; person: { id: string; displayName: string }; invitedBy: string }
  | { status: "expired" | "invalid" | "claimed" | "unavailable" };

/**
 * What an invite link is for, before signing in. It discloses the profile's
 * name and the inviter's name — to whoever holds a link a relative chose to
 * send — and nothing else. A link that no longer works says only why.
 */
claimsRouter.get("/claims/invite/:token", async (req, res, next) => {
  try {
    const check = verifyInvite(req.params.token);
    if (!check.ok) return res.json({ status: check.reason } satisfies Preview);
    const [person, inviter] = await Promise.all([
      prisma.person.findUnique({ where: { id: await resolvePersonId(check.invite.personId) } }),
      prisma.user.findUnique({ where: { id: check.invite.invitedBy }, select: { displayName: true } }),
    ]);
    if (!person || !inviter) return res.json({ status: "invalid" } satisfies Preview);
    if (req.userId && person.claimedByUserId === req.userId && !person.lockedAt) {
      return res.json({ status: "yours", person: { id: person.id, displayName: person.displayName }, invitedBy: inviter.displayName } satisfies Preview);
    }
    if (person.claimedByUserId) return res.json({ status: "claimed" } satisfies Preview);
    if (!mayBeClaimed(person)) return res.json({ status: "unavailable" } satisfies Preview);
    res.json({ status: "ok", person: { id: person.id, displayName: person.displayName }, invitedBy: inviter.displayName } satisfies Preview);
  } catch (err) { next(err); }
});

/**
 * Claim a profile through an invite: "this is me". The invite is the evidence
 * — a relative who can see the profile vouched for who it should go to — and
 * the claim is recorded as an approved ClaimRequest naming them, so how any
 * account came to control any profile is always traceable.
 */
claimsRouter.post("/claims", requireAuth, async (req, res, next) => {
  try {
    const { token, note, combine } = z.object({
      token: z.string().min(1),
      note: z.string().max(2000).optional(),
      combine: z.boolean().optional(),
    }).parse(req.body);

    const check = verifyInvite(token);
    if (!check.ok) {
      return res.status(400).json({
        error: check.reason === "expired"
          ? "This invite has expired. Ask the relative who sent it for a new one."
          : "This invite link isn't valid.",
      });
    }
    const { invitedBy } = check.invite;
    // The invited profile may since have been merged into another.
    const personId = await resolvePersonId(check.invite.personId);

    const person = await prisma.person.findUnique({ where: { id: personId } });
    if (!person) return res.status(404).json({ error: "This profile no longer exists." });
    if (!mayBeClaimed(person)) {
      return res.status(409).json({
        error: person.claimedByUserId ? "This profile has already been claimed." : "This profile can't be claimed.",
      });
    }

    // The inviter must still be family now, not just when they made the link:
    // if the relationship that connected them was removed as wrong, their
    // vouching goes with it.
    if (!mayInviteToClaim(person, await buildViewer(invitedBy))) {
      return res.status(409).json({ error: "This invite is no longer valid. Ask a relative for a new one." });
    }

    const existing = await prisma.person.findFirst({ where: { claimedByUserId: req.userId! } });
    if (existing && !combine) {
      return res.status(409).json({
        error: "You already have your own profile on My Family Tree. You can combine it with this one instead.",
        personId: existing.id,
        canCombine: !mergeBlock(person, existing),
      });
    }
    if (existing) return combineAndClaim(res, { personId, existingId: existing.id, userId: req.userId!, invitedBy, note });

    // Conditional update: if two people redeem at once, only one wins.
    const won = await prisma.$transaction(async (tx) => {
      const { count } = await tx.person.updateMany({
        where: { id: personId, claimedByUserId: null, lockedAt: null },
        data: { claimedByUserId: req.userId!, claimedAt: new Date() },
      });
      if (count !== 1) return false;
      await tx.claimRequest.upsert({
        where: { personId_requestingUserId: { personId, requestingUserId: req.userId! } },
        update: { status: "APPROVED", resolvedAt: new Date(), invitedByUserId: invitedBy },
        create: {
          personId,
          requestingUserId: req.userId!,
          invitedByUserId: invitedBy,
          evidence: note?.trim() || "Claimed through an invite from a relative.",
          status: "APPROVED",
          resolvedAt: new Date(),
        },
      });
      return true;
    });
    if (!won) return res.status(409).json({ error: "This profile has just been claimed by someone else." });

    // A new claimant is a new voter on every relationship near them.
    await recomputeAround([personId]);

    const claimed = await prisma.person.findUniqueOrThrow({ where: { id: personId } });
    res.status(201).json({ person: projectPerson(claimed, await buildViewer(req.userId!)) });
  } catch (err) { next(err); }
});

/**
 * "Claim and combine": the invitee already made a profile of their own, and a
 * relative had separately added them. Both are the same person — the invite
 * is the relative's word for the profile they added, and the invitee speaks
 * for their own — so this is a merge with both sides' consent. The invited
 * profile survives (it's the one the family's links point at), the invitee's
 * own details win where both have one, and their claim moves across.
 */
async function combineAndClaim(
  res: Response,
  args: { personId: string; existingId: string; userId: string; invitedBy: string; note?: string }
) {
  const { personId, existingId, userId, invitedBy, note } = args;
  try {
    await mergePeople(personId, existingId, {
      prefer: "merged",
      approvedBy: [userId, invitedBy],
      resolvedBy: userId,
      via: "claim-and-combine",
    });
  } catch (err) {
    if (err instanceof MergeError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
  await prisma.claimRequest.upsert({
    where: { personId_requestingUserId: { personId, requestingUserId: userId } },
    update: { status: "APPROVED", resolvedAt: new Date(), invitedByUserId: invitedBy },
    create: {
      personId,
      requestingUserId: userId,
      invitedByUserId: invitedBy,
      evidence: note?.trim() || "Claimed through an invite from a relative, combined with their own profile.",
      status: "APPROVED",
      resolvedAt: new Date(),
    },
  });
  const claimed = await prisma.person.findUniqueOrThrow({ where: { id: personId } });
  return res.status(201).json({ person: projectPerson(claimed, await buildViewer(userId)), combined: true });
}

