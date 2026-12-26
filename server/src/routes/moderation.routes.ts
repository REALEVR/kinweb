import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.middleware";
import {
  ModerationError, actionLog, honourRemoval, isModerator, recentMerges, rejectRemoval, removalQueue, summary, undoMerge,
} from "../lib/moderation";

export const moderationRouter = Router();

/**
 * Moderators only, checked against the database on every request. Anyone
 * else gets a 404: the console's existence isn't something to advertise.
 */
async function requireModerator(req: Request, res: Response, next: NextFunction) {
  try {
    if (!(await isModerator(req.userId))) return res.status(404).json({ error: "Not found." });
    next();
  } catch (err) { next(err); }
}

moderationRouter.use(requireAuth, requireModerator);

function fail(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ModerationError) return res.status(err.status).json({ error: err.message });
  next(err);
}

const note = z.string().trim().max(2000);
/** Rejecting or undoing changes what someone asked for: say why. */
const requiredNote = note.min(3, "Say why, for the record.");

moderationRouter.get("/summary", async (_req, res, next) => {
  try { res.json(await summary()); } catch (err) { fail(err, res, next); }
});

moderationRouter.get("/removals", async (req, res, next) => {
  try {
    const status = z.enum(["PENDING", "HONOURED", "REJECTED"]).default("PENDING").parse(req.query.status ?? undefined);
    res.json({ requests: await removalQueue(req.userId!, status) });
  } catch (err) { fail(err, res, next); }
});

moderationRouter.post("/removals/:id/honour", async (req, res, next) => {
  try {
    const body = z.object({ note: note.optional() }).parse(req.body ?? {});
    await honourRemoval(String(req.params.id), req.userId!, body.note || null);
    res.json({ honoured: true });
  } catch (err) { fail(err, res, next); }
});

moderationRouter.post("/removals/:id/reject", async (req, res, next) => {
  try {
    const body = z.object({ note: requiredNote }).parse(req.body ?? {});
    res.json(await rejectRemoval(String(req.params.id), req.userId!, body.note));
  } catch (err) { fail(err, res, next); }
});

moderationRouter.get("/merges", async (req, res, next) => {
  try {
    res.json({ merges: await recentMerges(req.userId!, String(req.query.q ?? "").trim().slice(0, 100)) });
  } catch (err) { fail(err, res, next); }
});

moderationRouter.post("/merges/:id/undo", async (req, res, next) => {
  try {
    const body = z.object({ note: requiredNote }).parse(req.body ?? {});
    res.json(await undoMerge(String(req.params.id), req.userId!, body.note));
  } catch (err) { fail(err, res, next); }
});

moderationRouter.get("/log", async (_req, res, next) => {
  try { res.json({ actions: await actionLog() }); } catch (err) { fail(err, res, next); }
});
