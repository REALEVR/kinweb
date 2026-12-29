import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { EXTENDED_LINKS, buildViewer, reach, wholeFamily } from "../lib/graph";
import { requireAuth } from "../middleware/auth.middleware";
import {
  effectiveTier,
  isKnownAdult,
  isKnownMinor,
  isSearchable,
  mayAddRelativeTo,
  mayEditDetails,
  mayInviteToClaim,
  mayShowInExtendedTree,
  projectPerson,
} from "../lib/visibility";
import { isStoredPhoto } from "../lib/profileFields";
import { recompute } from "../lib/relationships";
import { resolvePersonId, suggestDuplicates, visibleSuggestionCount } from "../lib/merge";

export const peopleRouter = Router();

// A profile merged into another lives on as a redirect: every route here acts
// on the profile it was merged into. GET /:id returns the survivor, so the
// client sees a different id and can correct its address bar.
peopleRouter.param("id", async (req, _res, next, id: string) => {
  try {
    req.params.id = await resolvePersonId(id);
    next();
  } catch (err) { next(err); }
});

const RELATIONSHIP_TYPES = ["PARENT", "SPOUSE", "SIBLING"] as const;

const year = z.number().int().min(1000).max(2200);

/** Optional one-line text; blank means none. */
const shortText = z.string().trim().max(80).transform((v) => v || null).nullable().optional();
const photo = z.string().refine(isStoredPhoto, "Choose a JPEG, PNG or WebP picture.");

const personFields = z.object({
  displayName: z.string().trim().min(1, "Enter a name.").max(120),
  birthYear: year.nullable().optional(),
  birthYearIsExact: z.boolean().optional(),
  deathYear: year.nullable().optional(),
  deathYearIsExact: z.boolean().optional(),
  bio: z.string().max(2000).nullable().optional(),
  occupation: shortText,
  residence: shortText,
  photoUrl: photo.nullable().optional(),
  deceasedNotes: z.string().max(2000).nullable().optional(),
});

/**
 * Dates must be possible. A birth year in the future also matters for privacy,
 * not just tidiness: isKnownMinor would read it as a child, and a death year
 * before the birth year makes "deceased" — which relaxes several rules — a typo
 * away. So these are rejected at the door.
 */
function dateError(v: { birthYear?: number | null; deathYear?: number | null }): { path: string; message: string } | null {
  const thisYear = new Date().getUTCFullYear();
  if (v.birthYear != null && v.birthYear > thisYear) {
    return { path: "birthYear", message: "Birth year can't be in the future." };
  }
  if (v.deathYear != null && v.deathYear > thisYear) {
    return { path: "deathYear", message: "Year of death can't be in the future." };
  }
  if (v.birthYear != null && v.deathYear != null && v.deathYear < v.birthYear) {
    return { path: "deathYear", message: "Year of death can't be before the birth year." };
  }
  return null;
}

function checkDates(
  v: { birthYear?: number | null; deathYear?: number | null },
  ctx: z.RefinementCtx
) {
  const e = dateError(v);
  if (e) ctx.addIssue({ code: "custom", path: [e.path], message: e.message });
}

/**
 * Open search. Every candidate is filtered through isSearchable, which excludes
 * minors and locked nodes unconditionally and family-only profiles for anyone
 * not already connected. The DB query is a prefilter, not the access decision.
 */
peopleRouter.get("/search", async (req, res, next) => {
  try {
    const q = String(req.query.q ?? "").trim();
    if (q.length < 2) return res.json({ results: [] });

    const viewer = await buildViewer(req.userId ?? null);
    const candidates = await prisma.person.findMany({
      where: { displayName: { contains: q, mode: "insensitive" }, lockedAt: null, mergedIntoId: null },
      take: 100,
    });

    const results = candidates
      .filter((p) => isSearchable(p, viewer))
      .slice(0, 25)
      .map((p) => projectPerson(p, viewer));

    res.json({ results });
  } catch (err) { next(err); }
});

/** The profiles the signed-in user has claimed as themselves. */
peopleRouter.get("/mine", requireAuth, async (req, res, next) => {
  try {
    const mine = await prisma.person.findMany({
      where: { claimedByUserId: req.userId! },
      orderBy: { createdAt: "asc" },
    });
    const viewer = await buildViewer(req.userId!);
    res.json({ people: mine.map((p) => projectPerson(p, viewer)) });
  } catch (err) { next(err); }
});

peopleRouter.get("/:id", async (req, res, next) => {
  try {
    const person = await prisma.person.findUnique({ where: { id: req.params.id } });
    if (!person) return res.status(404).json({ error: "No such profile." });
    const viewer = await buildViewer(req.userId ?? null);
    const isMine = !!req.userId && person.claimedByUserId === req.userId && !person.lockedAt;
    const view = projectPerson(person, viewer);
    res.json({
      person: view,
      // A distant relative of theirs whom a tree pass would show.
      inExtendedTree: view.visibility === "LIMITED" && !!req.userId && mayShowInExtendedTree(person) &&
        (await wholeFamily(req.userId)).has(person.id),
      // What the client may offer. The routes re-check; these only shape the UI.
      canAddRelative: mayAddRelativeTo(person, viewer),
      canEdit: mayEditDetails(person, viewer),
      canInvite: mayInviteToClaim(person, viewer),
      // Only the claimant learns the stored tier — it is theirs to change — and
      // the effective one, which can be narrower (see effectiveTier).
      ...(isMine
        ? { mine: true, privacyTier: person.privacyTier, effectiveTier: effectiveTier(person), extendedVisible: person.extendedVisible }
        : { mine: false }),
    });
  } catch (err) { next(err); }
});

/**
 * The family web around a person, for the force-directed view.
 * Nodes are projected individually — a locked or family-only node inside the
 * web still discloses only what the viewer is entitled to.
 */
peopleRouter.get("/:id/web", async (req, res, next) => {
  try {
    const root = await prisma.person.findUnique({ where: { id: req.params.id } });
    if (!root) return res.status(404).json({ error: "No such profile." });

    const viewer = await buildViewer(req.userId ?? null);
    const rootView = projectPerson(root, viewer);

    // Someone who may not see a profile may not map the family around it
    // either: the shape of a household is itself personal data. A locked or
    // limited root returns itself and nothing else.
    if (rootView.visibility !== "FULL") return res.json({ nodes: [rootView], edges: [] });

    // The whole extended tree in one picture comes with a tree pass, and only
    // around someone in it.
    const extended = req.query.extended === "1" && !!viewer.extendedPersonIds?.has(root.id);
    const depth = extended ? EXTENDED_LINKS : Math.min(Math.max(Number(req.query.depth) || 2, 1), 3);
    const { ids: seen } = await reach([root.id], depth, extended ? 300 : undefined);

    // Every edge among the people returned — not just the edges walked. Two
    // people on the outer ring (a grandparent couple, a niece and her mother)
    // are related to each other by an edge the walk never traverses, and
    // without it the tree draws a child with one parent and a widow(er).
    const ids = [...seen];
    const [people, rels] = await Promise.all([
      prisma.person.findMany({ where: { id: { in: ids } } }),
      prisma.relationship.findMany({ where: { personAId: { in: ids }, personBId: { in: ids } } }),
    ]);
    res.json({
      nodes: people.map((p) => projectPerson(p, viewer)),
      edges: rels.map((r) => ({ id: r.id, a: r.personAId, b: r.personBId, type: r.type, confirmed: r.confirmed })),
    });
  } catch (err) { next(err); }
});

/**
 * Create your own profile. Other people only enter the graph through
 * POST /:id/relatives, attached to someone — an unattached node would be
 * invisible even to the person who made it, and unreachable by its family.
 */
peopleRouter.post("/", requireAuth, async (req, res, next) => {
  try {
    const fields = personFields.extend({ claimAsSelf: z.boolean().optional() })
      .superRefine(checkDates)
      .parse(req.body);
    delete fields.claimAsSelf;

    const existing = await prisma.person.findFirst({ where: { claimedByUserId: req.userId! } });
    if (existing) {
      return res.status(409).json({ error: "You already have a profile.", personId: existing.id });
    }

    const person = await prisma.person.create({
      data: {
        ...fields,
        addedByUserId: req.userId!,
        // privacyTier is deliberately NOT settable here. Everything starts
        // FAMILY_ONLY (the schema default); going public is a separate,
        // explicit act by the claimant via PATCH /:id/privacy.
        claimedByUserId: req.userId!,
        claimedAt: new Date(),
      },
    });

    // Someone may already have added you, as a relative. Those suggestions
    // reach you (you speak for your own profile) and the relatives who added
    // the other one.
    await suggestDuplicates(person.id);

    const viewer = await buildViewer(req.userId!);
    res.status(201).json({ person: projectPerson(person, viewer), mergeSuggestions: await visibleSuggestionCount(req.userId!, person.id) });
  } catch (err) { next(err); }
});

/** A known minor's photo needs a guardian; say so rather than hide it silently. */
function photoError(v: { photoUrl?: string | null; birthYear?: number | null; deathYear?: number | null }, guardianUserId: string | null): string | null {
  const minor = isKnownMinor({ birthYear: v.birthYear ?? null, deathYear: v.deathYear ?? null });
  return v.photoUrl && minor && !guardianUserId ? "Photos of under-18s can't be added yet: they need a parent or guardian's account attached." : null;
}

/** Correct a profile's details. Claimant, or the adder of an unclaimed profile. */
peopleRouter.patch("/:id", requireAuth, async (req, res, next) => {
  try {
    const fields = personFields.partial().superRefine(checkDates).parse(req.body);

    const person = await prisma.person.findUnique({ where: { id: req.params.id } });
    if (!person) return res.status(404).json({ error: "No such profile." });

    const viewer = await buildViewer(req.userId!);
    if (!mayEditDetails(person, viewer)) {
      return res.status(403).json({
        error: person.claimedByUserId
          ? "Only the person who claimed this profile can edit it."
          : "Only the person who added this profile can edit it.",
      });
    }

    // Re-check dates against the stored values, not just the patch.
    const merged = { birthYear: person.birthYear, deathYear: person.deathYear, ...fields };
    const bad = dateError(merged);
    if (bad) return res.status(400).json({ error: bad.message });

    const noPhoto = photoError({ ...merged, photoUrl: fields.photoUrl }, person.guardianUserId);
    if (noPhoto) return res.status(400).json({ error: noPhoto });

    const updated = await prisma.person.update({ where: { id: person.id }, data: fields });
    // A corrected name or year can reveal (or rule out) a duplicate.
    if (fields.displayName !== undefined || fields.birthYear !== undefined || fields.deathYear !== undefined) {
      await suggestDuplicates(updated.id);
    }
    res.json({ person: projectPerson(updated, viewer) });
  } catch (err) { next(err); }
});

/**
 * Add a relative and link them. Possible duplicates become suggestions, never
 * merges: a wrong merge is worse than a missed one.
 */
peopleRouter.post("/:id/relatives", requireAuth, async (req, res, next) => {
  try {
    const body = personFields
      .extend({ type: z.enum(RELATIONSHIP_TYPES), direction: z.enum(["FROM", "TO"]).default("FROM") })
      .superRefine(checkDates)
      .parse(req.body);
    const { type, direction, ...fields } = body;
    const noPhoto = photoError(fields, null);
    if (noPhoto) return res.status(400).json({ error: noPhoto });

    const anchor = await prisma.person.findUnique({ where: { id: req.params.id } });
    if (!anchor) return res.status(404).json({ error: "No such profile." });

    const viewer = await buildViewer(req.userId!);
    if (!mayAddRelativeTo(anchor, viewer)) {
      return res.status(403).json({
        error: anchor.lockedAt
          ? "This profile was locked at its subject's request and can't be extended."
          : "You can only add relatives to people in your own family web.",
      });
    }

    const relative = await prisma.person.create({
      data: { ...fields, addedByUserId: req.userId! },
    });

    // PARENT is directional: personA is the parent of personB.
    const [personAId, personBId] =
      direction === "FROM" ? [anchor.id, relative.id] : [relative.id, anchor.id];

    const rel = await prisma.relationship.create({
      data: { personAId, personBId, type, addedByUserId: req.userId! },
    });
    // Adding a relative is saying the relationship is true, so it counts as
    // the adder's confirmation — if they are a voter on it (their own profile,
    // or a close relative's). It still needs others before it's confirmed.
    await prisma.relationshipConfirmation.create({ data: { relationshipId: rel.id, userId: req.userId! } });
    const status = (await recompute([rel])).get(rel.id)!;
    if (!status.voters.includes(req.userId!)) {
      await prisma.relationshipConfirmation.deleteMany({ where: { relationshipId: rel.id, userId: req.userId! } });
    }

    // Likely duplicates already in the graph, surfaced for people to judge
    // (lib/merge.ts). Scored after the relationship exists, so shared
    // relatives count as evidence.
    await suggestDuplicates(relative.id);

    // Rebuilt: the new relative is now inside the viewer's radius.
    const after = await buildViewer(req.userId!);
    res.status(201).json({
      person: projectPerson(relative, after),
      // Only the suggestions this user may see: the raw count would reveal
      // that a matching profile exists somewhere they can't look.
      mergeSuggestions: await visibleSuggestionCount(req.userId!, relative.id),
    });
  } catch (err) { next(err); }
});

/** Going public is an explicit act, and only the claimant may take it. */
peopleRouter.patch("/:id/privacy", requireAuth, async (req, res, next) => {
  try {
    const { privacyTier } = z
      .object({ privacyTier: z.enum(["FAMILY_ONLY", "PUBLIC"]) })
      .parse(req.body);

    const person = await prisma.person.findUnique({ where: { id: req.params.id } });
    if (!person) return res.status(404).json({ error: "No such profile." });
    if (person.claimedByUserId !== req.userId) {
      return res.status(403).json({ error: "Only the person who claimed this profile can change its visibility." });
    }
    if (person.lockedAt) {
      return res.status(409).json({ error: "This profile is locked and cannot be reopened here." });
    }

    const updated = await prisma.person.update({
      where: { id: person.id },
      data: { privacyTier },
    });
    const viewer = await buildViewer(req.userId!);
    // Note: effectiveTier may still narrow this to FAMILY_ONLY (e.g. a minor, or
    // an unverifiable birth year). The stored value is a request, not a grant.
    res.json({
      person: projectPerson(updated, viewer),
      privacyTier: updated.privacyTier,
      effectiveTier: effectiveTier(updated),
    });
  } catch (err) { next(err); }
});

/** Agreeing, or no longer agreeing, to be seen in relatives' extended trees. */
peopleRouter.patch("/:id/extended", requireAuth, async (req, res, next) => {
  try {
    const { visible } = z.object({ visible: z.boolean() }).parse(req.body);
    const person = await prisma.person.findUnique({ where: { id: String(req.params.id) } });
    if (!person) return res.status(404).json({ error: "No such profile." });
    if (person.claimedByUserId !== req.userId) {
      return res.status(403).json({ error: "Only the person who claimed this profile can choose this." });
    }
    if (person.lockedAt) return res.status(409).json({ error: "This profile is locked and cannot be reopened here." });
    if (visible && !isKnownAdult(person)) {
      return res.status(400).json({ error: "Add your birth year first. Only adults can be shown to extended family." });
    }
    await prisma.person.update({ where: { id: person.id }, data: { extendedVisible: visible } });
    res.json({ extendedVisible: visible });
  } catch (err) { next(err); }
});
