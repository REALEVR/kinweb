/**
 * Planning a merge of two duplicate profiles — pure, so every rule is tested
 * (mergePlan.test.ts). merge.ts carries the plan out in one transaction.
 *
 * Two principles:
 * - **A merge never widens visibility.** The more restrictive tier wins; a
 *   locked profile can't be merged at all (it's an honoured erasure).
 * - **A merge loses nothing silently.** Empty fields are filled from the other
 *   profile; where both have free text that differs, both are kept; every
 *   relationship either moves or folds into an identical one.
 */

export interface MergeablePerson {
  id: string;
  displayName: string;
  birthYear: number | null;
  birthYearIsExact: boolean;
  deathYear: number | null;
  deathYearIsExact: boolean;
  photoUrl: string | null;
  bio: string | null;
  deceasedNotes: string | null;
  privacyTier: string;
  claimedByUserId: string | null;
  claimedAt: Date | null;
  guardianUserId: string | null;
  lockedAt: Date | null;
  mergedIntoId: string | null;
  createdAt: Date;
}

export type MergeBlock =
  | "locked"
  | "already-merged"
  | "both-claimed"
  | "same-person";

/** Why two profiles can't be merged, or null if they can. */
export function mergeBlock(a: MergeablePerson, b: MergeablePerson): MergeBlock | null {
  if (a.id === b.id) return "same-person";
  if (a.mergedIntoId || b.mergedIntoId) return "already-merged";
  if (a.lockedAt || b.lockedAt || a.privacyTier === "LOCKED" || b.privacyTier === "LOCKED") return "locked";
  if (a.claimedByUserId && b.claimedByUserId) return "both-claimed";
  return null;
}

/**
 * Which profile survives: a claimed one (its owner keeps it), else the one
 * with more relationships (fewer things move), else the older one.
 */
export function chooseSurvivor<T extends MergeablePerson>(
  a: T, b: T, edgeCount: (p: T) => number
): [survivor: T, merged: T] {
  if (a.claimedByUserId && !b.claimedByUserId) return [a, b];
  if (b.claimedByUserId && !a.claimedByUserId) return [b, a];
  const ea = edgeCount(a);
  const eb = edgeCount(b);
  if (ea !== eb) return ea > eb ? [a, b] : [b, a];
  return a.createdAt <= b.createdAt ? [a, b] : [b, a];
}

export interface FieldPlan {
  data: {
    displayName: string;
    birthYear: number | null;
    birthYearIsExact: boolean;
    deathYear: number | null;
    deathYearIsExact: boolean;
    photoUrl: string | null;
    bio: string | null;
    deceasedNotes: string | null;
    privacyTier: string;
    claimedByUserId: string | null;
    claimedAt: Date | null;
    guardianUserId: string | null;
  };
  /** Fields the surviving profile took from the other one. */
  filled: string[];
}

function joinText(first: string | null, second: string | null): string | null {
  const a = first?.trim() || null;
  const b = second?.trim() || null;
  if (!a) return b;
  if (!b || a === b || a.includes(b)) return a;
  return `${a}\n\n${b}`;
}

/**
 * The surviving profile's fields after the merge. `prefer` says whose values
 * win where both have one: normally the survivor's; but when someone claims a
 * relative's profile and folds their own self-made profile into it, their own
 * word about themselves wins ("merged").
 */
export function planFields(survivor: MergeablePerson, merged: MergeablePerson, prefer: "survivor" | "merged" = "survivor"): FieldPlan {
  const [first, second] = prefer === "survivor" ? [survivor, merged] : [merged, survivor];
  const filled: string[] = [];
  const pick = <K extends keyof MergeablePerson>(k: K): MergeablePerson[K] => {
    const v = first[k] ?? second[k];
    if (survivor[k] === null && merged[k] !== null) filled.push(k);
    else if (prefer === "merged" && merged[k] !== null && merged[k] !== survivor[k]) filled.push(k);
    return v;
  };

  const birthYear = pick("birthYear");
  const deathYear = pick("deathYear");
  const bio = joinText(first.bio, second.bio);
  const deceasedNotes = joinText(first.deceasedNotes, second.deceasedNotes);
  if (bio !== survivor.bio) filled.push("bio");
  if (deceasedNotes !== survivor.deceasedNotes) filled.push("deceasedNotes");
  const claimedByUserId = survivor.claimedByUserId ?? merged.claimedByUserId;

  return {
    data: {
      displayName: first.displayName,
      birthYear,
      birthYearIsExact: birthYear === first.birthYear ? first.birthYearIsExact : second.birthYearIsExact,
      deathYear,
      deathYearIsExact: deathYear === first.deathYear ? first.deathYearIsExact : second.deathYearIsExact,
      photoUrl: pick("photoUrl"),
      bio,
      deceasedNotes,
      // Never widens: public only if both were.
      privacyTier: survivor.privacyTier === "PUBLIC" && merged.privacyTier === "PUBLIC" ? "PUBLIC" : "FAMILY_ONLY",
      claimedByUserId,
      claimedAt: claimedByUserId === survivor.claimedByUserId ? survivor.claimedAt : merged.claimedAt,
      guardianUserId: survivor.guardianUserId ?? merged.guardianUserId,
    },
    filled: [...new Set(filled)],
  };
}

export interface EdgeRow { id: string; personAId: string; personBId: string; type: string }

export interface EdgePlan {
  /** Relationships re-pointed from the merged profile to the survivor. */
  move: { id: string; personAId: string; personBId: string }[];
  /** Relationships that would duplicate one the survivor already has. */
  fold: { from: string; into: string }[];
  conflict: string | null;
}

const key = (a: string, b: string, type: string) =>
  type === "PARENT" ? `${type}:${a}>${b}` : `${type}:${[a, b].sort().join("|")}`;

/**
 * Re-point every relationship of the merged profile to the survivor. One that
 * the survivor already has (Sarah's mother, entered twice) folds into the
 * existing one, confirmations and all. Merging two people who are related to
 * each other, or whose relationships would contradict (each other's parent),
 * is refused.
 */
export function planEdges(survivorId: string, mergedId: string, edges: EdgeRow[]): EdgePlan {
  const plan: EdgePlan = { move: [], fold: [], conflict: null };
  const existing = new Map<string, string>();
  for (const e of edges) {
    if (e.personAId === mergedId || e.personBId === mergedId) continue;
    existing.set(key(e.personAId, e.personBId, e.type), e.id);
  }
  for (const e of edges) {
    if (e.personAId !== mergedId && e.personBId !== mergedId) continue;
    const a = e.personAId === mergedId ? survivorId : e.personAId;
    const b = e.personBId === mergedId ? survivorId : e.personBId;
    if (a === b) {
      plan.conflict = "These two profiles are recorded as related to each other, so they can't be the same person.";
      return plan;
    }
    if (e.type === "PARENT" && existing.has(key(b, a, "PARENT"))) {
      plan.conflict = "Merging would make someone both the parent and the child of the same person.";
      return plan;
    }
    const k = key(a, b, e.type);
    const into = existing.get(k);
    if (into) plan.fold.push({ from: e.id, into });
    else { plan.move.push({ id: e.id, personAId: a, personBId: b }); existing.set(k, e.id); }
  }
  return plan;
}
