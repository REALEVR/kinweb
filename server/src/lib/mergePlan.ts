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
  occupation: string | null;
  residence: string | null;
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
    occupation: string | null;
    residence: string | null;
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
  // The name isn't filled (there's always one) but can be replaced.
  if (first.displayName !== survivor.displayName) filled.push("displayName");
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
      occupation: pick("occupation"),
      residence: pick("residence"),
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

/* ─── Undoing a merge ────────────────────────────────────────────────────────
 * A moderator can separate two profiles merged by mistake. merge.ts records
 * what it needs for that in MergeSuggestion.resolution (a MergeRecord); this
 * works out what to change back, given what has happened since.
 */

/** A relationship of the merged profile, as it was before the merge. */
export interface RecordedEdge {
  id: string;
  personAId: string;
  personBId: string;
  type: string;
  addedByUserId: string | null;
  confirmers: string[];
}

/** The fields merge.ts saves from the survivor before overwriting them. */
export interface SavedFields {
  displayName: string;
  birthYear: number | null;
  birthYearIsExact: boolean;
  deathYear: number | null;
  deathYearIsExact: boolean;
  photoUrl: string | null;
  bio: string | null;
  occupation: string | null;
  residence: string | null;
  deceasedNotes: string | null;
  privacyTier: string;
  claimedByUserId: string | null;
  claimedAt: string | null;
  guardianUserId: string | null;
}

export interface MergeRecord {
  survivorId: string;
  mergedId: string;
  filled: string[];
  folded: { from: string; into: string }[];
  /** Every relationship that touched the merged profile, before. */
  edgesBefore: RecordedEdge[];
  /** Confirmations the merge added to a kept relationship while folding. */
  foldCopied: { into: string; userIds: string[] }[];
  /** Profiles that had been merged into the merged one, re-pointed. */
  chained: string[];
  survivorBefore: SavedFields;
  mergedBefore: { claimedByUserId: string | null; claimedAt: string | null };
}

/** Whether a stored resolution carries everything an undo needs. */
export function isUndoable(r: unknown): r is MergeRecord {
  if (!r || typeof r !== "object") return false;
  const m = r as Partial<MergeRecord>;
  return typeof m.survivorId === "string" && typeof m.mergedId === "string" &&
    Array.isArray(m.edgesBefore) && Array.isArray(m.foldCopied) && Array.isArray(m.chained) &&
    !!m.survivorBefore && !!m.mergedBefore;
}

export interface UndoPlan {
  /** Relationships to point back at the merged profile. */
  restore: { id: string; personAId: string; personBId: string }[];
  /** Relationships that were folded away, to recreate as they were. */
  recreate: RecordedEdge[];
  /** Confirmations to take back off the relationships they were folded into. */
  uncopy: { relationshipId: string; userId: string }[];
  /** Relationships removed by someone since the merge: left removed. */
  skipped: string[];
  /** Survivor fields to put back. */
  survivorData: Partial<Omit<SavedFields, "claimedAt">> & { claimedAt?: Date | null };
  /** The merged profile's claim, if the merge had moved it. */
  mergedClaim: { claimedByUserId: string; claimedAt: Date | null } | null;
}

const FIELD_GROUPS: Record<string, (keyof SavedFields)[]> = {
  displayName: ["displayName"],
  birthYear: ["birthYear", "birthYearIsExact"],
  deathYear: ["deathYear", "deathYearIsExact"],
  photoUrl: ["photoUrl"],
  bio: ["bio"],
  occupation: ["occupation"],
  residence: ["residence"],
  deceasedNotes: ["deceasedNotes"],
};

/**
 * What to change to separate the two profiles again. Two rules:
 * - **What people did since stays done.** A relationship removed after the
 *   merge isn't brought back; one added to the survivor stays with it.
 * - **Undoing never widens visibility.** The merge may have narrowed the
 *   survivor to family-only; it stays so, and its claimant can reopen it.
 */
export function planUndo(
  record: MergeRecord,
  now: { existingEdgeIds: Set<string>; survivorClaimedBy: string | null }
): UndoPlan {
  const foldedFrom = new Map(record.folded.map((f) => [f.from, f.into]));
  const plan: UndoPlan = { restore: [], recreate: [], uncopy: [], skipped: [], survivorData: {}, mergedClaim: null };

  for (const e of record.edgesBefore) {
    const into = foldedFrom.get(e.id);
    if (into === undefined) {
      if (now.existingEdgeIds.has(e.id)) plan.restore.push({ id: e.id, personAId: e.personAId, personBId: e.personBId });
      else plan.skipped.push(e.id);
    } else if (now.existingEdgeIds.has(into)) {
      plan.recreate.push(e);
    } else {
      // The relationship it was folded into has been removed as wrong since.
      plan.skipped.push(e.id);
    }
  }
  for (const c of record.foldCopied) {
    if (!now.existingEdgeIds.has(c.into)) continue;
    for (const userId of c.userIds) plan.uncopy.push({ relationshipId: c.into, userId });
  }

  const before = record.survivorBefore;
  const data: Record<string, unknown> = {};
  for (const f of record.filled) for (const k of FIELD_GROUPS[f] ?? []) data[k] = before[k];
  plan.survivorData = data as UndoPlan["survivorData"];

  // The merge moved the merged profile's claim to the survivor (claim and
  // combine): move it back, if the same person still holds it.
  const moved = record.mergedBefore.claimedByUserId;
  if (moved && before.claimedByUserId !== moved && now.survivorClaimedBy === moved) {
    plan.survivorData.claimedByUserId = before.claimedByUserId;
    plan.survivorData.claimedAt = before.claimedAt ? new Date(before.claimedAt) : null;
    plan.mergedClaim = { claimedByUserId: moved, claimedAt: record.mergedBefore.claimedAt ? new Date(record.mergedBefore.claimedAt) : null };
  }
  return plan;
}
