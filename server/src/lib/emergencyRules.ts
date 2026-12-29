/**
 * The rules for emergency contacts, pure and tested (emergencyRules.test.ts).
 *
 * Free, because nobody should need a bank card in an emergency, and because
 * charging for someone's phone number is selling personal data. What protects
 * people instead: they add it themselves, only adults can, only close family
 * whose link has been confirmed can open it, and each look is on record.
 */
import { isDeceased, isKnownAdult, isLocked, type PersonRecord, type Viewer } from "./visibility";

export const ACCESS_HOURS = 72;

type Owner = Pick<PersonRecord, "id" | "birthYear" | "deathYear" | "privacyTier" | "lockedAt" | "claimedByUserId">;

/** Whether this user may add their own emergency contact to this profile. */
export function mayOfferContact(p: Owner, userId: string | null, now: Date = new Date()): boolean {
  return !!userId && p.claimedByUserId === userId && !isLocked(p) && !isDeceased(p) && isKnownAdult(p, now);
}

/**
 * Whether this viewer may be offered, and shown, this person's contact. Being
 * in the tree isn't enough: anyone can add a relationship, so every link
 * between the two has to have been confirmed.
 */
export function mayOpenContact(p: Owner, hasContact: boolean, viewer: Viewer, now: Date = new Date()): boolean {
  if (!viewer.userId || !hasContact) return false;
  if (!p.claimedByUserId || p.claimedByUserId === viewer.userId) return false;
  if (!mayOfferContact(p, p.claimedByUserId, now)) return false;
  return !!viewer.confirmedPersonIds?.has(p.id);
}

export function accessEnds(from: Date): Date {
  return new Date(from.getTime() + ACCESS_HOURS * 3_600_000);
}
