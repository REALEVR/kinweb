import { Router } from "express";
import { prisma } from "../lib/prisma";
import { buildViewer } from "../lib/graph";
import { requireAuth } from "../middleware/auth.middleware";
import { isLocked, projectPerson, type Viewer } from "../lib/visibility";
import { mayRemoveRelationship } from "../lib/confirmation";
import { resolvePersonId } from "../lib/merge";
import { edgeStatuses, pendingFor, recompute, recomputeAround, type EdgeStatus, type Rel } from "../lib/relationships";

export const relationshipsRouter = Router();

type Relation = "PARENT" | "CHILD" | "SPOUSE" | "SIBLING";

/** How `other` relates to `self` along this edge. */
function relationOf(rel: Rel, selfId: string): Relation {
  if (rel.type === "PARENT") return rel.personAId === selfId ? "CHILD" : "PARENT";
  return rel.type as Relation;
}

type PersonRow = NonNullable<Awaited<ReturnType<typeof prisma.person.findUnique>>>;

/** What the client needs to show an edge's status and offer the right actions. */
function describe(rel: Rel, status: EdgeStatus, people: Map<string, PersonRow>, viewer: Viewer) {
  const me = viewer.userId;
  const touchesLocked = [rel.personAId, rel.personBId].some((id) => isLocked(people.get(id)!));
  const confirmedByMe = !!me && status.confirmers.has(me);
  return {
    id: rel.id,
    type: rel.type,
    a: rel.personAId,
    b: rel.personBId,
    confirmed: status.confirmed,
    have: status.have,
    need: status.need,
    // The people at the ends whose own say-so is still missing. Projected, so a
    // name only appears where the viewer may see it.
    awaiting: status.awaitingEndpoints
      .map((u) => status.endpointClaimantPerson.get(u)!)
      .map((pid) => projectPerson(people.get(pid)!, viewer)),
    confirmedByMe,
    canConfirm: !!me && !touchesLocked && status.voters.includes(me) && !confirmedByMe,
    canWithdraw: confirmedByMe,
    canRemove: mayRemoveRelationship(rel, [...status.endpointClaimantPerson.keys()], me),
  };
}

async function peopleById(ids: string[]) {
  const rows = await prisma.person.findMany({ where: { id: { in: [...new Set(ids)] } } });
  return new Map(rows.map((p) => [p.id, p]));
}

/** A person's own relationships, each with its confirmation status. */
relationshipsRouter.get("/people/:id/relationships", async (req, res, next) => {
  try {
    const person = await prisma.person.findUnique({ where: { id: await resolvePersonId(req.params.id) } });
    if (!person) return res.status(404).json({ error: "No such profile." });
    const viewer = await buildViewer(req.userId ?? null);
    // Same rule as the web view: who may not see the profile may not see whom
    // it's connected to, or who has vouched for what.
    if (projectPerson(person, viewer).visibility !== "FULL") return res.json({ relationships: [] });

    const rels = await prisma.relationship.findMany({
      where: { OR: [{ personAId: person.id }, { personBId: person.id }] },
      orderBy: { createdAt: "asc" },
    });
    const [statuses, people] = await Promise.all([
      edgeStatuses(rels),
      peopleById(rels.flatMap((r) => [r.personAId, r.personBId])),
    ]);
    res.json({
      relationships: rels.map((r) => {
        const otherId = r.personAId === person.id ? r.personBId : r.personAId;
        return {
          ...describe(r, statuses.get(r.id)!, people, viewer),
          relation: relationOf(r, person.id),
          other: projectPerson(people.get(otherId)!, viewer),
        };
      }),
    });
  } catch (err) { next(err); }
});

/** Relationships waiting on the signed-in user's confirmation. */
relationshipsRouter.get("/me/pending", requireAuth, async (req, res, next) => {
  try {
    const pending = await pendingFor(req.userId!);
    const viewer = await buildViewer(req.userId!);
    const people = await peopleById(pending.flatMap(({ rel }) => [rel.personAId, rel.personBId]));
    res.json({
      pending: pending.map(({ rel, status }) => ({
        ...describe(rel, status, people, viewer),
        personA: projectPerson(people.get(rel.personAId)!, viewer),
        personB: projectPerson(people.get(rel.personBId)!, viewer),
        addedByMe: rel.addedByUserId === req.userId,
      })),
    });
  } catch (err) { next(err); }
});

async function loadForAction(id: string, userId: string) {
  const rel = await prisma.relationship.findUnique({ where: { id } });
  if (!rel) return null;
  const [statuses, people, viewer] = await Promise.all([
    edgeStatuses([rel]),
    peopleById([rel.personAId, rel.personBId]),
    buildViewer(userId),
  ]);
  return { rel, status: statuses.get(rel.id)!, people, viewer };
}

relationshipsRouter.post("/relationships/:id/confirm", requireAuth, async (req, res, next) => {
  try {
    const ctx = await loadForAction(req.params.id, req.userId!);
    if (!ctx) return res.status(404).json({ error: "No such relationship." });
    const d = describe(ctx.rel, ctx.status, ctx.people, ctx.viewer);
    if (!d.canConfirm && !d.confirmedByMe) {
      return res.status(403).json({
        error: "Only the people in this relationship, and their close relatives on My Family Tree, can confirm it.",
      });
    }
    await prisma.relationshipConfirmation.upsert({
      where: { relationshipId_userId: { relationshipId: ctx.rel.id, userId: req.userId! } },
      update: {},
      create: { relationshipId: ctx.rel.id, userId: req.userId! },
    });
    const after = (await recompute([ctx.rel])).get(ctx.rel.id)!;
    res.json({ relationship: describe(ctx.rel, after, ctx.people, ctx.viewer) });
  } catch (err) { next(err); }
});

/** Take back your own confirmation. */
relationshipsRouter.delete("/relationships/:id/confirm", requireAuth, async (req, res, next) => {
  try {
    const ctx = await loadForAction(req.params.id, req.userId!);
    if (!ctx) return res.status(404).json({ error: "No such relationship." });
    await prisma.relationshipConfirmation.deleteMany({
      where: { relationshipId: ctx.rel.id, userId: req.userId! },
    });
    const after = (await recompute([ctx.rel])).get(ctx.rel.id)!;
    res.json({ relationship: describe(ctx.rel, after, ctx.people, ctx.viewer) });
  } catch (err) { next(err); }
});

/** "That's not right": remove the relationship from the graph. */
relationshipsRouter.delete("/relationships/:id", requireAuth, async (req, res, next) => {
  try {
    const ctx = await loadForAction(req.params.id, req.userId!);
    if (!ctx) return res.status(404).json({ error: "No such relationship." });
    if (!mayRemoveRelationship(ctx.rel, [...ctx.status.endpointClaimantPerson.keys()], req.userId!)) {
      return res.status(403).json({
        error: ctx.rel.addedByUserId === req.userId
          ? "Others have confirmed this relationship, so it can't be undone by one person. The people in it can still remove it."
          : "Only the people in this relationship, or whoever added it while it's unconfirmed, can remove it.",
      });
    }
    await prisma.relationship.delete({ where: { id: ctx.rel.id } });
    // Removing an edge changes who is within reach of whom, so votes on
    // nearby edges can change too.
    await recomputeAround([ctx.rel.personAId, ctx.rel.personBId]);
    res.json({ removed: true });
  } catch (err) { next(err); }
});
