import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { rateLimit } from "../middleware/rateLimit.middleware";
import { PassError, passState, settle, startPass } from "../lib/treePass";
import { PaymentProviderError, isGenuineWebhook } from "../lib/flutterwave";

export const treePassRouter = Router();

treePassRouter.get("/tree-pass", requireAuth, async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await passState(req.userId!));
  } catch (err) { next(err); }
});

treePassRouter.post(
  "/tree-pass/checkout",
  rateLimit({ name: "checkout", windowMs: 60 * 60_000, max: 20, message: "Too many attempts from this connection. Try again in an hour." }),
  requireAuth,
  async (req, res, next) => {
    try { res.status(201).json(await startPass(req.userId!)); }
    catch (err) { next(err); }
  }
);

/** The buyer is back from Flutterwave. Only they can ask about their payment. */
treePassRouter.post("/tree-pass/payments/:ref/check", requireAuth, async (req, res, next) => {
  try {
    const { transactionId } = z.object({ transactionId: z.string().regex(/^\d{1,20}$/).optional() }).parse(req.body);
    let pass = await prisma.treePass.findUnique({ where: { id: String(req.params.ref) } });
    if (!pass || pass.userId !== req.userId) throw new PassError("We don't have a payment with that reference.", 404);
    if (transactionId) {
      try { pass = await settle(pass, transactionId); }
      catch (err) { if (!(err instanceof PaymentProviderError)) throw err; }
    }
    res.set("Cache-Control", "no-store");
    res.json({ status: pass.status, ref: pass.id, until: pass.expiresAt });
  } catch (err) { next(err); }
});

/**
 * Flutterwave telling us about a charge, in case the buyer closed the page
 * before coming back. A failure answers 5xx so that Flutterwave tries again.
 */
treePassRouter.post("/payments/flutterwave/webhook", async (req, res, next) => {
  try {
    if (!isGenuineWebhook(req.get("verif-hash"))) return res.status(401).json({ error: "Not from Flutterwave." });
    const parsed = z.object({ data: z.object({ id: z.union([z.number(), z.string()]), tx_ref: z.string() }) }).safeParse(req.body);
    const pass = parsed.success ? await prisma.treePass.findUnique({ where: { id: parsed.data.data.tx_ref } }) : null;
    // Other products may share this Flutterwave account: their events aren't ours.
    if (pass && parsed.success) await settle(pass, String(parsed.data.data.id));
    res.json({ ok: true });
  } catch (err) { next(err); }
});

treePassRouter.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof PassError) return res.status(err.status).json({ error: err.message });
  next(err);
});
