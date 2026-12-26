/**
 * The rules for emergency contacts, pure and tested (emergencyRules.test.ts).
 *
 * A phone number that can be bought is dangerous in the wrong hands, so three
 * things must all be true before anyone is even offered it: the person added
 * it themselves, they're an adult, and the buyer is in their family web. Being
 * able to pay is never enough, and a public profile doesn't change that.
 */
import { isDeceased, isKnownAdult, isLocked, type PersonRecord, type Viewer } from "./visibility";

export const PRICE = { cents: 1000, currency: "USD" } as const;
export const ACCESS_HOURS = 72;

type Owner = Pick<PersonRecord, "id" | "birthYear" | "deathYear" | "privacyTier" | "lockedAt" | "claimedByUserId">;

/** Whether this user may add their own emergency contact to this profile. */
export function mayOfferContact(p: Owner, userId: string | null, now: Date = new Date()): boolean {
  return !!userId && p.claimedByUserId === userId && !isLocked(p) && !isDeceased(p) && isKnownAdult(p, now);
}

/** Whether this viewer may be offered, and shown, this person's contact. */
export function mayUnlock(p: Owner, hasContact: boolean, viewer: Viewer, now: Date = new Date()): boolean {
  if (!viewer.userId || !hasContact) return false;
  if (!p.claimedByUserId || p.claimedByUserId === viewer.userId) return false;
  if (!mayOfferContact(p, p.claimedByUserId, now)) return false;
  return viewer.relatedPersonIds.has(p.id);
}

export interface VerifiedCharge { status: string; tx_ref: string; amount: number; currency: string }

/** Whether Flutterwave's own record of a charge really pays for this unlock. */
export function paysFor(c: VerifiedCharge, u: { id: string; amountCents: number; currency: string }): boolean {
  return c.status === "successful" && c.tx_ref === u.id && c.currency === u.currency &&
    Number.isFinite(c.amount) && Math.round(c.amount * 100) >= u.amountCents;
}

export function accessEnds(paidAt: Date): Date {
  return new Date(paidAt.getTime() + ACCESS_HOURS * 3_600_000);
}
