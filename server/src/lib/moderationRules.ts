/**
 * The rules behind the moderation console, pure and tested
 * (moderationRules.test.ts). moderation.ts carries them out.
 */

/** What an erased profile is called. A locked profile never shows it anyway. */
export const ERASED_NAME = "Erased profile";

/**
 * A profile's fields after an honoured erasure: every personal detail gone,
 * locked for good. The row itself stays so the relationships around it don't
 * silently rewire, the same as a lockdown.
 */
export function erasedPersonData() {
  return {
    displayName: ERASED_NAME,
    birthYear: null,
    birthYearIsExact: false,
    deathYear: null,
    deathYearIsExact: false,
    photoUrl: null,
    bio: null,
    occupation: null,
    residence: null,
    deceasedNotes: null,
    privacyTier: "LOCKED",
    extendedVisible: false,
    claimedByUserId: null,
    claimedAt: null,
    guardianUserId: null,
    verified: false,
  } as const;
}

export interface RequestRow {
  id: string;
  status: string;
  previousTier: string | null;
  createdAt: Date;
}

/**
 * What rejecting this removal request does to the profile. It unlocks only if
 * nothing else still stands against it — another pending request, or one
 * already honoured — and then to exactly the tier it had before it was locked.
 * With no recorded tier (locked before requests recorded one) it stays locked:
 * guessing could make someone public.
 */
export function afterRejecting(requestId: string, requests: RequestRow[]): { unlock: false; reason: string } | { unlock: true; tier: string } {
  const others = requests.filter((r) => r.id !== requestId && (r.status === "PENDING" || r.status === "HONOURED"));
  if (others.some((r) => r.status === "HONOURED")) {
    return { unlock: false, reason: "Another removal request for this profile was honoured, so it stays locked." };
  }
  if (others.length) {
    return { unlock: false, reason: "Another removal request for this profile is still waiting. Decide that one too before it can be unlocked." };
  }
  const recorded = requests
    .filter((r) => r.previousTier && r.previousTier !== "LOCKED")
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (!recorded) return { unlock: false, reason: "There's no record of how visible this profile was before, so it stays locked." };
  return { unlock: true, tier: recorded.previousTier! };
}

/**
 * A merge's stored record, with the personal details erased. What the
 * survivor looked like before the merge is personal data like any other; once
 * it's gone the merge can no longer be undone, which is the point.
 */
export function scrubResolution(resolution: unknown): Record<string, unknown> | null {
  if (!resolution || typeof resolution !== "object") return null;
  const { survivorBefore: _gone, ...rest } = resolution as Record<string, unknown>;
  return { ...rest, survivorBefore: null, erased: true };
}

export interface Signals {
  requesterIsClaimant: boolean;
  requesterIsGuardian: boolean;
  requesterAddedIt: boolean;
  requesterHasAccount: boolean;
}

/**
 * Plain-language evidence for the moderator. None of it is a verdict: the
 * person a profile is about usually has no account at all, and that's the
 * case this flow exists for.
 */
export function signalText(s: Signals): string[] {
  const out: string[] = [];
  if (s.requesterIsClaimant) out.push("Asked by the person who claimed this profile");
  if (s.requesterIsGuardian) out.push("Asked by the profile's guardian");
  if (s.requesterAddedIt) out.push("Asked by the person who added this profile");
  if (!s.requesterHasAccount) out.push("Asked without an account, by email");
  else if (!s.requesterIsClaimant && !s.requesterIsGuardian && !s.requesterAddedIt) out.push("Asked by an account with no recorded link to this profile");
  return out;
}
