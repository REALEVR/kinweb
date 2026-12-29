/**
 * Emergency contacts: the only code that reads EmergencyContact. The rules are
 * in emergencyRules.ts. Every reveal re-checks them, so a contact its owner has
 * withdrawn stops being shown at once.
 */
import type { Person } from "@prisma/client";
import { prisma } from "./prisma";
import { buildViewer } from "./graph";
import { ACCESS_HOURS, accessEnds, mayOfferContact, mayOpenContact } from "./emergencyRules";

export class EmergencyError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

const contactOf = (p: Person) =>
  p.claimedByUserId ? prisma.emergencyContact.findUnique({ where: { userId: p.claimedByUserId } }) : null;

/** What this viewer may know about emergency contact for this person. */
export async function emergencyState(person: Person, userId: string | null) {
  if (mayOfferContact(person, userId)) {
    const [contact, looks] = await Promise.all([
      contactOf(person),
      prisma.emergencyLook.findMany({
        where: { ownerId: userId! }, orderBy: { createdAt: "desc" }, take: 50,
        include: { viewer: { select: { displayName: true } } },
      }),
    ]);
    return {
      role: "owner" as const, hours: ACCESS_HOURS,
      contact: contact && { phone: contact.phone, email: contact.email, note: contact.note },
      seenBy: looks.map((l) => ({ id: l.id, name: l.viewer.displayName, reason: l.reason, at: l.createdAt })),
    };
  }
  // The claimant with no birth year on record gets told what's missing.
  if (userId && person.claimedByUserId === userId) return { role: "owner-blocked" as const };

  const contact = await contactOf(person);
  // The same answer whether there's no contact or they may not have it.
  if (!contact || !mayOpenContact(person, true, await buildViewer(userId))) return { role: "none" as const };

  const look = await prisma.emergencyLook.findFirst({
    where: { viewerId: userId!, personId: person.id, ownerId: person.claimedByUserId!, expiresAt: { gt: new Date() } },
    orderBy: { expiresAt: "desc" },
  });
  return {
    role: "relative" as const, hours: ACCESS_HOURS,
    access: look && { phone: contact.phone, email: contact.email, note: contact.note, until: look.expiresAt },
  };
}

export async function saveContact(person: Person, userId: string, c: { phone: string | null; email: string | null; note: string | null }) {
  if (!mayOfferContact(person, userId)) {
    throw new EmergencyError("You can add an emergency contact only to your own profile, once it shows you're 18 or over.", 403);
  }
  await prisma.emergencyContact.upsert({
    where: { userId }, create: { userId, ...c }, update: { ...c, consentAt: new Date() },
  });
}

/** Open it, leaving a record its owner sees. */
export async function openContact(person: Person, userId: string, reason: string) {
  const contact = await contactOf(person);
  if (!mayOpenContact(person, !!contact, await buildViewer(userId))) {
    throw new EmergencyError("There's no emergency contact you can see for this person.", 404);
  }
  await prisma.emergencyLook.create({
    data: { viewerId: userId, ownerId: person.claimedByUserId!, personId: person.id, reason, expiresAt: accessEnds(new Date()) },
  });
  return emergencyState(person, userId);
}
