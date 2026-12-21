/**
 * When is a relationship "confirmed"?
 *
 * The brief: "once both connected profiles' claimants agree, or a majority of
 * linked relatives do." That leaves room for interpretation, so the rule is
 * pinned down here, as a pure function, with tests (confirmation.test.ts):
 *
 * - **Voters** are the claimants of the two people the edge joins, plus the
 *   claimants of anyone within two steps of either of them. Two steps, not
 *   one, because the people who can vouch for a grandparent couple's marriage
 *   are usually the grandchildren.
 * - **Both ends claimed:** confirmed when both claimants have confirmed.
 * - **Otherwise:** every claimant at either end must confirm (nobody gets
 *   confirmed as someone's parent over their own silence), AND enough voters
 *   must agree: a majority, but never fewer than 2 — one person's say-so is
 *   not confirmation — and never more than 3. The cap is a deliberate
 *   departure from "majority": in a large clan a strict majority of every
 *   claimed relative would almost never be reached, leaving the feature
 *   dead in exactly the communities My Family Tree is launching with. Flagged for
 *   Product in docs/REVIEW.md.
 *
 * Only voters' confirmations count, and only voters may confirm.
 */

export const MIN_CONFIRMATIONS = 2;
export const MAX_CONFIRMATIONS_NEEDED = 3;
export const VOTER_RADIUS = 2;

export interface EdgeVoters {
  /** User ids of the claimants of the edge's two people (0, 1 or 2). */
  endpointClaimants: string[];
  /** User ids of claimants within VOTER_RADIUS steps of either person. */
  relativeClaimants: string[];
}

export interface ConfirmationState {
  confirmed: boolean;
  /** Everyone whose confirmation counts. */
  voters: string[];
  /** Confirmations from voters so far. */
  have: number;
  /** Confirmations needed in total. */
  need: number;
  /** Endpoint claimants who have not confirmed yet. */
  awaitingEndpoints: string[];
}

export function votersOf(v: EdgeVoters): string[] {
  return [...new Set([...v.endpointClaimants, ...v.relativeClaimants])];
}

export function neededConfirmations(voterCount: number, endpointClaimantCount: number): number {
  if (endpointClaimantCount >= 2) return 2;
  const majority = Math.floor(voterCount / 2) + 1;
  return Math.max(MIN_CONFIRMATIONS, Math.min(MAX_CONFIRMATIONS_NEEDED, majority));
}

export function confirmationState(v: EdgeVoters, confirmers: Iterable<string>): ConfirmationState {
  const voters = votersOf(v);
  const ends = [...new Set(v.endpointClaimants)];
  const by = new Set(confirmers);
  const have = voters.filter((u) => by.has(u)).length;
  const awaitingEndpoints = ends.filter((u) => !by.has(u));
  const need = neededConfirmations(voters.length, ends.length);
  const confirmed = awaitingEndpoints.length === 0 && have >= need;
  return { confirmed, voters, have, need, awaitingEndpoints };
}

/**
 * Who may take a relationship back out of the graph. The person at either end
 * who has claimed their profile — it's their own family, and a relationship
 * they say is wrong shouldn't stand on someone else's word. And whoever added
 * it, while it's still unconfirmed, to undo their own mistake; once others have
 * vouched for it, it's no longer only theirs to remove.
 */
export function mayRemoveRelationship(
  rel: { addedByUserId: string | null; confirmed: boolean },
  endpointClaimants: string[],
  userId: string | null
): boolean {
  if (userId === null) return false;
  if (endpointClaimants.includes(userId)) return true;
  return rel.addedByUserId === userId && !rel.confirmed;
}
