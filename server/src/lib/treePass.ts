/**
 * The tree pass: one payment opens the extended tree for a year. What it opens
 * is decided in visibility.ts; this only sells it and remembers who has it.
 */
import { randomBytes } from "node:crypto";
import type { TreePass } from "@prisma/client";
import { prisma } from "./prisma";
import { env } from "./env";
import { PASS_DAYS, PRICE, RENEW_WITHIN_DAYS, passEnds, paysFor, whyNotBuy } from "./passRules";
import { PaymentProviderError, openCheckout, paymentsOn, verifyCharge } from "./flutterwave";
import { buildViewer, wholeFamily } from "./graph";
import { mayShowInExtendedTree, projectPerson, isDeceased } from "./visibility";

export class PassError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

type Db = Pick<typeof prisma, "treePass">;

/** When this person's pass runs out, or null if they've none running. */
export async function passUntil(userId: string, db: Db = prisma): Promise<Date | null> {
  const p = await db.treePass.findFirst({
    where: { userId, status: "PAID", expiresAt: { gt: new Date() } }, orderBy: { expiresAt: "desc" }, select: { expiresAt: true },
  });
  return p?.expiresAt ?? null;
}

export const hasActivePass = async (userId: string) => (await passUntil(userId)) !== null;

/** How many people the pass opens for this user beyond what they see free. */
async function available(userId: string): Promise<{ older: number; living: number }> {
  const [viewer, ids] = await Promise.all([buildViewer(userId), wholeFamily(userId)]);
  const free = { ...viewer, extendedPersonIds: new Set<string>() };
  const people = await prisma.person.findMany({ where: { id: { in: [...ids].filter((id) => !viewer.relatedPersonIds.has(id)) } } });
  const opens = people.filter((p) => mayShowInExtendedTree(p) && projectPerson(p, free).visibility !== "FULL");
  const older = opens.filter(isDeceased).length;
  return { older, living: opens.length - older };
}

export async function passState(userId: string) {
  const [until, opens] = await Promise.all([passUntil(userId), available(userId)]);
  return {
    price: { amount: PRICE.cents / 100, currency: PRICE.currency, days: PASS_DAYS },
    paymentsOn: paymentsOn(),
    until,
    canRenew: until !== null && until.getTime() - Date.now() <= RENEW_WITHIN_DAYS * 86_400_000,
    opens,
  };
}

export async function startPass(userId: string) {
  const [until, opens] = await Promise.all([passUntil(userId), available(userId)]);
  const no = whyNotBuy({ until, available: opens.older + opens.living });
  if (no) throw new PassError(no);
  if (!paymentsOn()) throw new PassError("Payments aren't switched on yet. You haven't been charged.", 503);

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const pass = await prisma.treePass.create({
    data: { id: `mft-${randomBytes(16).toString("hex")}`, userId, amountCents: PRICE.cents, currency: PRICE.currency },
  });
  try {
    const link = await openCheckout({
      txRef: pass.id, cents: PRICE.cents, currency: PRICE.currency,
      redirectUrl: `${env.publicUrl}/tree-pass/return`, email: user.email, name: user.displayName,
    });
    return { ref: pass.id, link };
  } catch (err) {
    await prisma.treePass.delete({ where: { id: pass.id } });
    if (!(err instanceof PaymentProviderError)) throw err;
    // eslint-disable-next-line no-console
    console.error(err.message);
    throw new PassError("We couldn't open the payment page. You haven't been charged; try again in a moment.", 502);
  }
}

/**
 * Record a payment, after asking Flutterwave whether it really happened. Called
 * when the buyer comes back and by the webhook, in either order or repeatedly;
 * the first to succeed settles it. What the browser or webhook claims is only
 * ever used to know which transaction to ask about.
 */
export async function settle(pass: TreePass, transactionId: string): Promise<TreePass> {
  if (pass.status !== "PENDING") return pass;
  if (!paysFor(await verifyCharge(transactionId), pass)) return pass;
  return prisma.$transaction(async (tx) => {
    // One at a time per person, so two payments add two years and not one.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${pass.userId} FOR UPDATE`;
    const paidAt = new Date();
    await tx.treePass.updateMany({
      where: { id: pass.id, status: "PENDING" },
      data: { status: "PAID", providerId: transactionId, paidAt, expiresAt: passEnds(paidAt, await passUntil(pass.userId, tx)) },
    });
    return tx.treePass.findUniqueOrThrow({ where: { id: pass.id } });
  });
}
