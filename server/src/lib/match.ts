/**
 * Duplicate detection: how likely two profiles are the same person.
 *
 * Pure, and deliberately simple enough to explain to the person reviewing a
 * suggestion. It only ever produces suggestions — nothing is merged without
 * people on both sides agreeing (see merge.ts).
 */

export interface MatchInput {
  id: string;
  displayName: string;
  birthYear: number | null;
  deathYear: number | null;
  claimedByUserId: string | null;
  /** Normalised names of the person's direct relatives. */
  relativeNames: string[];
  /** Ids of the person's direct relatives. */
  relativeIds: string[];
}

export interface Match {
  score: number;
  /** Relatives the two have in common: the same profile, or the same name. */
  sharedRelatives: number;
}

/** Score at or above which a pair is suggested for review. */
export const SUGGEST_THRESHOLD = 0.6;
/** Birth years further apart than this can't be the same person. */
export const MAX_BIRTH_GAP = 5;

/**
 * Lower-case, accents and punctuation stripped, as a set of name tokens.
 * Order-insensitive on purpose: "Mukasa Joseph" and "Joseph Mukasa" are the
 * same name written two common ways.
 */
export function nameTokens(name: string): Set<string> {
  return new Set(
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9\s'-]/g, " ")
      .split(/[\s'-]+/)
      .filter((t) => t.length > 1)
  );
}

export function normaliseName(name: string): string {
  return [...nameTokens(name)].sort().join(" ");
}

/** 1 for the same tokens in any order, 0.85 when one name extends the other. */
export function nameSimilarity(a: string, b: string): number {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.size || !tb.size) return 0;
  const shared = [...ta].filter((t) => tb.has(t)).length;
  if (shared === ta.size && shared === tb.size) return 1;
  if (shared >= 2 && (shared === ta.size || shared === tb.size)) return 0.85;
  return (0.4 * shared) / Math.max(ta.size, tb.size);
}

export function scoreMatch(a: MatchInput, b: MatchInput): Match {
  const none = { score: 0, sharedRelatives: 0 };
  if (a.id === b.id) return none;

  // Can't be the same person.
  if (a.claimedByUserId && b.claimedByUserId && a.claimedByUserId !== b.claimedByUserId) return none;
  if (a.relativeIds.includes(b.id) || b.relativeIds.includes(a.id)) return none; // related to each other
  if (a.birthYear !== null && b.birthYear !== null && Math.abs(a.birthYear - b.birthYear) > MAX_BIRTH_GAP) return none;
  if (a.deathYear !== null && b.deathYear !== null && Math.abs(a.deathYear - b.deathYear) > 2) return none;

  const name = nameSimilarity(a.displayName, b.displayName);
  if (name < 0.85) return none;

  const years =
    a.birthYear !== null && b.birthYear !== null
      ? 1 - Math.abs(a.birthYear - b.birthYear) / (MAX_BIRTH_GAP + 1)
      : 0.5;

  const ids = new Set(a.relativeIds);
  const byId = b.relativeIds.filter((r) => ids.has(r)).length;
  const names = new Set(a.relativeNames.filter(Boolean));
  const byName = b.relativeNames.filter((n) => n && names.has(n)).length;
  const sharedRelatives = Math.max(byId, byName);

  let score = name * 0.6 + years * 0.2 + Math.min(1, sharedRelatives / 2) * 0.2;
  // One recorded as dead and the other not is a weaker match, not a bar: the
  // living-looking one is often an old entry nobody updated.
  if ((a.deathYear === null) !== (b.deathYear === null)) score -= 0.1;
  return { score: Math.max(0, Math.round(score * 100) / 100), sharedRelatives };
}
