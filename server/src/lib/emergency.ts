/**
 * Emergency contacts: the only code that reads EmergencyContact. The rules are
 * in emergencyRules.ts. Every reveal re-checks them, so a contact its owner has
 * withdrawn stops being shown at once, even to someone who paid.
 */
import { randomBytes } from "node:crypto";
import type { EmergencyUnlock, Person } from "@prisma/client";
import { prisma } from "./prisma";
import { env } from "./env";
import { buildViewer } from "./graph";
import { ACCESS_HOURS, PRICE, accessEnds, mayOfferContact, mayUnlock, paysFor } from "./emergencyRules";
import { PaymentProviderError, openCheckout, paymentsOn, verifyCharge } from "./flutterwave";

export class EmergencyError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

const price = { amount: PRICE.cents / 100, currency: PRICE.currency, hours: ACCESS_HOURS };

const contactOf = (p: Person) =>
  p.claimedByUserId ? prisma.emergencyContact.findUnique({ where: { userId: p.claimedByUserId } }) : null;

/** What this viewer may know about emergency contact for this person. */
export async function emergencyState(person: Person, userId: string | null) {
  if (mayOfferContact(person, userId)) {
    const [contact, unlocks] = await Promise.all([
      contactOf(person),
      prisma.emergencyUnlock.findMany({
        where: { ownerId: userId!, viewedAt: { not: null } },
        orderBy: { viewedAt: "desc" }, take: 50,
        include: { buyer: { select: { displayName: true } } },
      }),
    ]);
    return {
      role: "owner" as const, price,
      contact: contact && { phone: contact.phone, email: contact.email, note: contact.note },
      seenBy: unlocks.map((u) => ({ id: u.id, name: u.buyer.displayName, reason: u.reason, at: u.viewedAt })),
    };
  }
  // The claimant with no birth year on record gets told what's missing.
  if (userId && person.claimedByUserId === userId) return { role: "owner-blocked" as const };

  const viewer = await buildViewer(userId);
  const contact = await contactOf(person);
  // The same answer whether there's no contact or they may not have it.
  if (!contact || !mayUnlock(person, true, viewer)) {
    await flagUnseen(person.id, userId);
    return { role: "none" as const };
  }

  const paid = await prisma.emergencyUnlock.findFirst({
    where: { buyerId: userId!, personId: person.id, ownerId: person.claimedByUserId!, status: "PAID", expiresAt: { gt: new Date() } },
    orderBy: { expiresAt: "desc" },
  });
  if (!paid) return { role: "relative" as const, price, paymentsOn: paymentsOn(), access: null };
  if (!paid.viewedAt) await prisma.emergencyUnlock.update({ where: { id: paid.id }, data: { viewedAt: new Date() } });
  return {
    role: "relative" as const, price, paymentsOn: paymentsOn(),
    access: { phone: contact.phone, email: contact.email, note: contact.note, until: paid.expiresAt },
  };
}

/** Paid, but withdrawn before it was ever shown: they're owed their money. */
async function flagUnseen(personId: string, buyerId: string | null) {
  if (!buyerId) return;
  const { count } = await prisma.emergencyUnlock.updateMany({
    where: { personId, buyerId, status: "PAID", viewedAt: null }, data: { status: "REFUND_DUE" },
  });
  // eslint-disable-next-line no-console
  if (count) console.warn(`${count} emergency unlock(s) need refunding: npm run refunds -w server`);
}

export async function saveContact(person: Person, userId: string, c: { phone: string | null; email: string | null; note: string | null }) {
  if (!mayOfferContact(person, userId)) {
    throw new EmergencyError("You can add an emergency contact only to your own profile, once it shows you're 18 or over.", 403);
  }
  await prisma.emergencyContact.upsert({
    where: { userId }, create: { userId, ...c }, update: { ...c, consentAt: new Date() },
  });
}

export async function startUnlock(person: Person, userId: string, reason: string) {
  const viewer = await buildViewer(userId);
  const contact = await contactOf(person);
  if (!mayUnlock(person, !!contact, viewer)) throw new EmergencyError("There's no emergency contact you can see for this person.", 404);
  if (!paymentsOn()) throw new EmergencyError("Payments aren't switched on yet, so this contact can't be unlocked. You haven't been charged.", 503);
  const active = await prisma.emergencyUnlock.findFirst({
    where: { buyerId: userId, personId: person.id, ownerId: person.claimedByUserId!, status: "PAID", expiresAt: { gt: new Date() } },
  });
  if (active) throw new EmergencyError("You've already unlocked this contact. Reload the page to see it.");

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const unlock = await prisma.emergencyUnlock.create({
    data: {
      id: `mft-${randomBytes(16).toString("hex")}`,
      buyerId: userId, ownerId: person.claimedByUserId!, personId: person.id,
      reason, amountCents: PRICE.cents, currency: PRICE.currency,
    },
  });
  try {
    const link = await openCheckout({
      txRef: unlock.id, cents: PRICE.cents, currency: PRICE.currency,
      redirectUrl: `${env.clientOrigin}/emergency/return`, email: user.email, name: user.displayName,
    });
    return { ref: unlock.id, link };
  } catch (err) {
    await prisma.emergencyUnlock.delete({ where: { id: unlock.id } });
    if (!(err instanceof PaymentProviderError)) throw err;
    // eslint-disable-next-line no-console
    console.error(err.message);
    throw new EmergencyError("We couldn't open the payment page. You haven't been charged; try again in a moment.", 502);
  }
}

/**
 * Record a payment, after asking Flutterwave whether it really happened. Called
 * when the buyer comes back and by the webhook, in either order or repeatedly;
 * the first to succeed settles it. What the browser or webhook claims is only
 * ever used to know which transaction to ask about.
 */
export async function settle(unlock: EmergencyUnlock, transactionId: string): Promise<EmergencyUnlock> {
  if (unlock.status !== "PENDING") return unlock;
  const charge = await verifyCharge(transactionId);
  if (!paysFor(charge, unlock)) return unlock;
  const paidAt = new Date();
  await prisma.emergencyUnlock.updateMany({
    where: { id: unlock.id, status: "PENDING" },
    data: { status: "PAID", providerId: transactionId, paidAt, expiresAt: accessEnds(paidAt) },
  });
  return prisma.emergencyUnlock.findUniqueOrThrow({ where: { id: unlock.id } });
}
