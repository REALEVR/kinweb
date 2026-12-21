import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { buildViewer } from "../lib/graph";
import { requireAuth } from "../middleware/auth.middleware";
import { mayBeClaimed, mayInviteToClaim, projectPerson } from "../lib/visibility";
import { INVITE_TTL_DAYS, signInvite, verifyInvite } from "../lib/claimToken";
import { recomputeAround } from "../lib/relationships";

export const claimsRouter = Router();

/**
 * Create an invite-to-claim link for a relative. Only someone in the person's
 * family may, and only for a profile that can be claimed at all (living, adult
 * or of unknown age, unclaimed, not locked).
 */
claimsRouter.post("/people/:id/invite", requireAuth, async (req, res, next) => {
  try {
    const person = await prisma.person.findUnique({ where: { id: req.params.id } });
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
      prisma.person.findUnique({ where: { id: check.invite.personId } }),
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
    const { token, note } = z.object({
      token: z.string().min(1),
      note: z.string().max(2000).optional(),
    }).parse(req.body);

    const check = verifyInvite(token);
    if (!check.ok) {
      return res.status(400).json({
        error: check.reason === "expired"
          ? "This invite has expired. Ask the relative who sent it for a new one."
          : "This invite link isn't valid.",
      });
    }
    const { personId, invitedBy } = check.invite;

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
    if (existing) {
      return res.status(409).json({
        error: "You already have your own profile on Kinweb, so you can't claim a second one. Joining duplicate profiles isn't available yet.",
        personId: existing.id,
      });
    }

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
