import { Router, type NextFunction, type Response } from "express";
import { requireAuth } from "../middleware/auth.middleware";
import { MergeError, approveSuggestion, dismissSuggestion, suggestionsFor } from "../lib/merge";

export const mergesRouter = Router();

function fail(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof MergeError) return res.status(err.status).json({ error: err.message });
  next(err);
}

/** Possible duplicates the signed-in user may help decide. */
mergesRouter.get("/", requireAuth, async (req, res, next) => {
  try {
    res.json({ suggestions: await suggestionsFor(req.userId!) });
  } catch (err) { fail(err, res, next); }
});

/** "Same person." Merges once someone has approved for each profile. */
mergesRouter.post("/:id/approve", requireAuth, async (req, res, next) => {
  try {
    const outcome = await approveSuggestion(String(req.params.id), req.userId!);
    res.json(outcome.merged
      ? { merged: true, survivorId: outcome.survivorId, moved: outcome.result.moved, folded: outcome.result.folded }
      : { merged: false, waitingOn: outcome.waitingOn });
  } catch (err) { fail(err, res, next); }
});

/** "Different people." */
mergesRouter.post("/:id/dismiss", requireAuth, async (req, res, next) => {
  try {
    await dismissSuggestion(String(req.params.id), req.userId!);
    res.json({ dismissed: true });
  } catch (err) { fail(err, res, next); }
});
