/**
 * The privacy gate. Every read path that returns Person data must go through
 * `projectPerson` — the schema defaults mean nothing if a route can bypass this.
 *
 * The rules come straight from the "Privacy & legal" section of
 * docs/PROJECT_BRIEF.md, which calls them the load-bearing wall of the product.
 * They are implemented as code rather than documented as policy because this
 * product stores data about real people who never signed up.
 */

export type PrivacyTier = "FAMILY_ONLY" | "PUBLIC" | "LOCKED";

export interface PersonRecord {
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
  guardianUserId: string | null;
  verified: boolean;
  lockedAt: Date | null;
  /** They agreed to be seen in relatives' extended trees. */
  extendedVisible: boolean;
}

/** Who is asking. Built by lib/graph.ts. */
export interface Viewer {
  userId: string | null;
  /** The viewer's close family, themselves included, and whoever they added. */
  relatedPersonIds: ReadonlySet<string>;
  /** Close family reached only through confirmed relationships. */
  confirmedPersonIds?: ReadonlySet<string>;
  /**
   * Everyone around them, if they have a tree pass; otherwise empty. Being in
   * here isn't enough to be shown: see mayShowInExtendedTree.
   */
  extendedPersonIds?: ReadonlySet<string>;
}

export const ANONYMOUS: Viewer = { userId: null, relatedPersonIds: new Set() };

export const MINOR_AGE = 18;

export function isDeceased(p: Pick<PersonRecord, "deathYear">): boolean {
  return p.deathYear !== null;
}

/**
 * A person we can positively establish is an adult.
 *
 * Unknown birth year is deliberately NOT treated as adult. We cannot prove a
 * living person with no recorded birth year is over 18, and the brief's default
 * is the restrictive one. This only gates PUBLIC visibility and photos, so the
 * cost is "a claimant must supply a birth year before going public" — which a
 * person claiming their own profile can always do. Historical (deceased)
 * profiles, the main source of genealogical value, are unaffected.
 */
export function isKnownAdult(
  p: Pick<PersonRecord, "birthYear" | "deathYear">,
  now: Date = new Date()
): boolean {
  if (isDeceased(p)) return true;
  if (p.birthYear === null) return false;
  return now.getUTCFullYear() - p.birthYear >= MINOR_AGE;
}

/** A living person we can positively establish is under 18. */
export function isKnownMinor(
  p: Pick<PersonRecord, "birthYear" | "deathYear">,
  now: Date = new Date()
): boolean {
  if (isDeceased(p)) return false;
  if (p.birthYear === null) return false;
  return now.getUTCFullYear() - p.birthYear < MINOR_AGE;
}

export function isLocked(p: Pick<PersonRecord, "privacyTier" | "lockedAt">): boolean {
  return p.privacyTier === "LOCKED" || p.lockedAt !== null;
}

/**
 * Whether this profile is allowed to be PUBLIC at all, regardless of what the
 * stored tier says. Enforced on read as well as on write, so a row that somehow
 * reaches PUBLIC — a bad migration, a direct DB edit, a future bug — still does
 * not leak.
 */
export function mayBePublic(p: PersonRecord, now: Date = new Date()): boolean {
  if (isLocked(p)) return false;
  if (isKnownMinor(p, now)) return false;
  // Cannot establish adulthood → not public. See isKnownAdult.
  if (!isKnownAdult(p, now)) return false;
  return true;
}

/** A minor may only show a photo when a guardian account is attached. */
export function mayShowPhoto(p: PersonRecord, now: Date = new Date()): boolean {
  if (isLocked(p)) return false;
  if (isKnownMinor(p, now)) return p.guardianUserId !== null;
  return true;
}

/**
 * The effective tier: the stored tier narrowed by the rules above. Never widens.
 */
export function effectiveTier(p: PersonRecord, now: Date = new Date()): PrivacyTier {
  if (isLocked(p)) return "LOCKED";
  if (p.privacyTier === "PUBLIC" && mayBePublic(p, now)) return "PUBLIC";
  return "FAMILY_ONLY";
}

/**
 * Whether a tree pass may show this profile to a distant relative. This is
 * what keeps the pass from selling people's details: someone living appears
 * only if they claimed their profile, are an adult, and agreed to it. For
 * everyone else living, paying changes nothing. Children who died aren't shown
 * either; that is close family's to share.
 */
export function mayShowInExtendedTree(p: PersonRecord, now: Date = new Date()): boolean {
  if (isLocked(p)) return false;
  if (isDeceased(p)) return !(p.birthYear !== null && p.deathYear! - p.birthYear < MINOR_AGE);
  return p.extendedVisible && p.claimedByUserId !== null && isKnownAdult(p, now);
}

function seenThroughPass(p: PersonRecord, viewer: Viewer, now: Date): boolean {
  return !!viewer.extendedPersonIds?.has(p.id) && mayShowInExtendedTree(p, now);
}

/** Whether a profile may appear in open search results. */
export function isSearchable(p: PersonRecord, viewer: Viewer, now: Date = new Date()): boolean {
  if (isLocked(p)) return false;
  // Minors are never searchable, by anyone, including relatives.
  if (isKnownMinor(p, now)) return false;
  if (effectiveTier(p, now) === "PUBLIC") return true;
  // Family-only profiles surface only to people already connected to them.
  return viewer.relatedPersonIds.has(p.id) || seenThroughPass(p, viewer, now);
}

/** What a stranger sees in place of a living, family-only person's name. */
export const PRIVATE_NAME = "Private relative";

export type PersonView =
  | { id: string; visibility: "LOCKED"; displayName: "[removed]" }
  | {
      id: string;
      visibility: "FULL" | "LIMITED";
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
      verified: boolean;
      claimed: boolean;
    };

/**
 * The only sanctioned way to turn a Person row into something a client sees.
 *
 * A LOCKED node still returns its id so existing relationship edges keep
 * resolving — the graph does not silently break — but discloses nothing else.
 */
export function projectPerson(
  p: PersonRecord,
  viewer: Viewer,
  now: Date = new Date()
): PersonView {
  if (isLocked(p)) {
    return { id: p.id, visibility: "LOCKED", displayName: "[removed]" };
  }

  const tier = effectiveTier(p, now);
  const isSelf = viewer.userId !== null && p.claimedByUserId === viewer.userId;
  const isFamily = viewer.relatedPersonIds.has(p.id);
  const entitled = isSelf || isFamily || tier === "PUBLIC";
  const full = entitled || seenThroughPass(p, viewer, now);

  if (!full) {
    // Known to exist (an edge points at it) but nothing personal disclosed.
    // For a living person that includes their name: a name is personal data,
    // and showing "Grace Mukasa" to a stranger browsing her aunt's public tree
    // would make "family-only" mean "family-only, except who you are". The
    // genealogy convention is the same — living people render as "Private".
    // Deceased people keep their name, which is what makes a tree navigable.
    return {
      id: p.id,
      visibility: "LIMITED",
      displayName: isDeceased(p) ? p.displayName : PRIVATE_NAME,
      birthYear: null,
      birthYearIsExact: false,
      deathYear: null,
      deathYearIsExact: false,
      photoUrl: null,
      bio: null,
      occupation: null,
      residence: null,
      deceasedNotes: null,
      verified: p.verified,
      claimed: p.claimedByUserId !== null,
    };
  }

  return {
    id: p.id,
    visibility: "FULL",
    displayName: p.displayName,
    birthYear: p.birthYear,
    birthYearIsExact: p.birthYearIsExact,
    deathYear: p.deathYear,
    deathYearIsExact: p.deathYearIsExact,
    photoUrl: mayShowPhoto(p, now) ? p.photoUrl : null,
    bio: p.bio,
    occupation: p.occupation,
    // Where a child lives needs a guardian behind it, the same as their photo.
    residence: mayShowPhoto(p, now) ? p.residence : null,
    // How someone died stays with those who could already see it.
    deceasedNotes: entitled ? p.deceasedNotes : null,
    verified: p.verified,
    claimed: p.claimedByUserId !== null,
  };
}

/* ─── Write gate ────────────────────────────────────────────────────────────
 * Reads are gated above; writes need a gate too, or anyone with an account can
 * graft invented relatives onto a stranger's tree — which is both a data-quality
 * problem and, for a real family, a harassment vector.
 */

/**
 * Whether the viewer may attach a new relative to `anchor`. Only people inside
 * their own family radius (their claimed node and the relatives it reaches) —
 * and never a locked node, whose subject asked for it to stop growing.
 */
export function mayAddRelativeTo(
  anchor: Pick<PersonRecord, "id" | "privacyTier" | "lockedAt" | "claimedByUserId">,
  viewer: Viewer
): boolean {
  if (viewer.userId === null) return false;
  if (isLocked(anchor)) return false;
  if (anchor.claimedByUserId === viewer.userId) return true;
  return viewer.relatedPersonIds.has(anchor.id);
}

/**
 * Whether the viewer may correct a profile's details (name, dates, notes).
 * A claimed profile belongs to its claimant alone. An unclaimed one may be
 * corrected by whoever added it — they are the source of what it says.
 */
export function mayEditDetails(
  p: Pick<PersonRecord, "privacyTier" | "lockedAt" | "claimedByUserId"> & { addedByUserId: string | null },
  viewer: Viewer
): boolean {
  if (viewer.userId === null) return false;
  if (isLocked(p)) return false;
  if (p.claimedByUserId !== null) return p.claimedByUserId === viewer.userId;
  return p.addedByUserId === viewer.userId;
}

/* ─── Claiming ──────────────────────────────────────────────────────────────
 * Claiming says "this profile is me". It grants control: visibility, edits,
 * and confirming relationships. So only a profile that could plausibly be the
 * claimant may be claimed.
 */

/**
 * Whether anyone may claim this profile as themselves. Not one already
 * claimed or locked; not a deceased person (they can't be anyone's "me"); and
 * not a known minor — under-18s don't hold My Family Tree accounts, and their profiles
 * are managed through a guardian instead.
 */
export function mayBeClaimed(
  p: Pick<PersonRecord, "privacyTier" | "lockedAt" | "claimedByUserId" | "birthYear" | "deathYear">,
  now: Date = new Date()
): boolean {
  if (isLocked(p)) return false;
  if (p.claimedByUserId !== null) return false;
  if (isDeceased(p)) return false;
  if (isKnownMinor(p, now)) return false;
  return true;
}

/** Whether the viewer may invite someone to claim this profile. Family only. */
export function mayInviteToClaim(
  p: Pick<PersonRecord, "id" | "privacyTier" | "lockedAt" | "claimedByUserId" | "birthYear" | "deathYear">,
  viewer: Viewer,
  now: Date = new Date()
): boolean {
  if (viewer.userId === null) return false;
  if (!mayBeClaimed(p, now)) return false;
  return viewer.relatedPersonIds.has(p.id);
}

/* ─── Merging duplicates ────────────────────────────────────────────────────
 * Merging two profiles fuses two sets of family records, so it needs someone
 * who may speak for EACH profile (see lib/merge.ts).
 */

/**
 * Whether the viewer may speak for this profile in a merge. A claimed profile
 * speaks for itself — only its claimant. An unclaimed one is spoken for by its
 * family: the same people who may add relatives to it.
 */
export function maySpeakForInMerge(
  p: Pick<PersonRecord, "id" | "privacyTier" | "lockedAt" | "claimedByUserId">,
  viewer: Viewer
): boolean {
  if (viewer.userId === null) return false;
  if (isLocked(p)) return false;
  if (p.claimedByUserId !== null) return p.claimedByUserId === viewer.userId;
  return viewer.relatedPersonIds.has(p.id);
}

/**
 * Whether a merge suggestion may be shown to this viewer with `other` as the
 * profile on the far side. Never if the viewer would see only "Private
 * relative" or a locked marker: a suggestion must not become a way to learn
 * that a living stranger exists. Those duplicates are resolved through an
 * invite ("claim and combine") instead, where the person themselves decides.
 */
export function mayShowAsMergeCandidate(other: PersonRecord, viewer: Viewer, now: Date = new Date()): boolean {
  const view = projectPerson(other, viewer, now);
  if (view.visibility === "LOCKED") return false;
  if (view.visibility === "LIMITED" && view.displayName === PRIVATE_NAME) return false;
  return true;
}
