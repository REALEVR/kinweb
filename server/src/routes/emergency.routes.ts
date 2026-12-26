import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { resolvePersonId } from "../lib/merge";
import { requireAuth } from "../middleware/auth.middleware";
import { rateLimit } from "../middleware/rateLimit.middleware";
import { EmergencyError, emergencyState, saveContact, settle, startUnlock } from "../lib/emergency";
import { PaymentProviderError, isGenuineWebhook } from "../lib/flutterwave";

export const emergencyRouter = Router();

async function loadPerson(id: string) {
  const person = await prisma.person.findUnique({ where: { id: await resolvePersonId(id) } });
  if (!person) throw new EmergencyError("No such profile.", 404);
  return person;
}

const text = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable().default(null);

const contactFields = z.object({
  // With the country code, because a relative may be calling from anywhere.
  phone: z.string().trim().transform((v) => v.replace(/[\s().-]/g, "") || null).nullable().default(null)
    .refine((v) => v === null || /^\+[1-9]\d{6,14}$/.test(v), "Start the phone number with + and your country code, like +256 700 000000."),
  email: z.union([z.literal("").transform(() => null), z.email("Enter a full email address."), z.null()]).default(null),
  note: text(300),
  agree: z.literal(true, "Tick the box to agree before saving."),
}).refine((v) => v.phone || v.email, "Add a phone number or an email address.");

emergencyRouter.get("/people/:id/emergency", async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await emergencyState(await loadPerson(req.params.id), req.userId ?? null));
  } catch (err) { next(err); }
});

emergencyRouter.put("/people/:id/emergency", requireAuth, async (req, res, next) => {
  try {
    const { agree: _agree, ...contact } = contactFields.parse(req.body);
    const person = await loadPerson(String(req.params.id));
    await saveContact(person, req.userId!, contact);
    res.json(await emergencyState(person, req.userId!));
  } catch (err) { next(err); }
});

/** Withdraw it. Always allowed, whatever state the profile is in. */
emergencyRouter.delete("/emergency-contact", requireAuth, async (req, res, next) => {
  try {
    await prisma.emergencyContact.deleteMany({ where: { userId: req.userId! } });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

emergencyRouter.post(
  "/people/:id/emergency/unlock",
  rateLimit({ name: "unlock", windowMs: 60 * 60_000, max: 20, message: "Too many attempts from this connection. Try again in an hour." }),
  requireAuth,
  async (req, res, next) => {
    try {
      const { reason } = z.object({ reason: z.string().trim().min(10, "Say what the emergency is, in a few words.").max(300) }).parse(req.body);
      res.status(201).json(await startUnlock(await loadPerson(String(req.params.id)), req.userId!, reason));
    } catch (err) { next(err); }
  }
);

/** The buyer is back from Flutterwave. Only they can ask about their payment. */
emergencyRouter.post("/emergency/unlocks/:ref/check", requireAuth, async (req, res, next) => {
  try {
    const { transactionId } = z.object({ transactionId: z.string().regex(/^\d{1,20}$/).optional() }).parse(req.body);
    let unlock = await prisma.emergencyUnlock.findUnique({ where: { id: String(req.params.ref) } });
    if (!unlock || unlock.buyerId !== req.userId) throw new EmergencyError("We don't have a payment with that reference.", 404);
    if (transactionId) {
      try { unlock = await settle(unlock, transactionId); }
      catch (err) { if (!(err instanceof PaymentProviderError)) throw err; }
    }
    // Show it straight away. If its owner withdrew it meanwhile, this is what
    // marks the payment for a refund, so read the status again afterwards.
    let access = null;
    if (unlock.status === "PAID") {
      const state = await emergencyState(await loadPerson(unlock.personId), req.userId!);
      access = state.role === "relative" ? state.access : null;
      unlock = await prisma.emergencyUnlock.findUniqueOrThrow({ where: { id: unlock.id } });
    }
    res.set("Cache-Control", "no-store");
    res.json({ status: unlock.status, personId: unlock.personId, ref: unlock.id, access });
  } catch (err) { next(err); }
});

/**
 * Flutterwave telling us about a charge, in case the buyer closed the page
 * before coming back. A failure answers 5xx so that Flutterwave tries again.
 */
emergencyRouter.post("/payments/flutterwave/webhook", async (req, res, next) => {
  try {
    if (!isGenuineWebhook(req.get("verif-hash"))) return res.status(401).json({ error: "Not from Flutterwave." });
    const parsed = z.object({ data: z.object({ id: z.union([z.number(), z.string()]), tx_ref: z.string() }) }).safeParse(req.body);
    const unlock = parsed.success ? await prisma.emergencyUnlock.findUnique({ where: { id: parsed.data.data.tx_ref } }) : null;
    // Other products may share this Flutterwave account: their events aren't ours.
    if (unlock && parsed.success) await settle(unlock, String(parsed.data.data.id));
    res.json({ ok: true });
  } catch (err) { next(err); }
});

emergencyRouter.use((err: unknown, _req: import("express").Request, res: import("express").Response, next: import("express").NextFunction) => {
  if (err instanceof EmergencyError) return res.status(err.status).json({ error: err.message });
  next(err);
});
