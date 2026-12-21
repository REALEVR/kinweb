import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { recompute } from "../src/lib/relationships";
import { suggestDuplicates } from "../src/lib/merge";

/**
 * Seeds a small Ugandan family web. Deliberately includes the awkward cases —
 * a minor, a deceased great-grandparent with no known birth year, and a locked
 * node — so the privacy rules are visible in the running app, not just in tests.
 *
 * Two accounts, Amina and her brother David, have claimed their profiles and
 * confirmed relationships, so every confirmation state is on show: confirmed,
 * waiting on one person, and needing more relatives. Sarah (their mother) is
 * unclaimed — sign in as Amina and invite her to see the claim flow.
 *
 * Everything here is invented. No real person is represented.
 */
async function main() {
  const passwordHash = await bcrypt.hash("password123", 10);

  const amina = await prisma.user.upsert({
    where: { email: "amina@example.com" },
    update: {},
    create: { email: "amina@example.com", passwordHash, displayName: "Amina" },
  });

  const davidUser = await prisma.user.upsert({
    where: { email: "david@example.com" },
    update: {},
    create: { email: "david@example.com", passwordHash, displayName: "David" },
  });

  // Can open the moderation console. Deliberately has no profile, so no
  // family: a moderator can't decide about their own relatives.
  await prisma.user.upsert({
    where: { email: "moderator@example.com" },
    update: {},
    create: { email: "moderator@example.com", passwordHash, displayName: "Moderator", role: "MODERATOR" },
  });

  const mk = (data: Parameters<typeof prisma.person.create>[0]["data"]) =>
    prisma.person.create({ data });

  // Claimed her own profile, opted in to public.
  const aminaP = await mk({
    displayName: "Amina Nakato",
    birthYear: 1992, birthYearIsExact: true,
    bio: "Software engineer in Kampala. Started this web.",
    privacyTier: "PUBLIC",
    claimedByUserId: amina.id, claimedAt: new Date(),
    addedByUserId: amina.id, verified: true,
  });

  // Living relatives — default FAMILY_ONLY, untouched.
  const mother = await mk({
    displayName: "Sarah Nabirye", birthYear: 1965,
    bio: "Teacher. Remembers everyone's birthdays.", addedByUserId: amina.id,
  });
  const father = await mk({
    displayName: "Joseph Mukasa", birthYear: 1961, addedByUserId: amina.id,
  });
  const brother = await mk({
    displayName: "David Mukasa", birthYear: 1997, addedByUserId: amina.id,
    // Claimed by David himself, through an invite from Amina.
    claimedByUserId: davidUser.id, claimedAt: new Date(),
  });

  // A minor: never public, never searchable, photo withheld (no guardian).
  const niece = await mk({
    displayName: "Grace Mukasa", birthYear: 2016,
    photoUrl: "https://example.test/grace.jpg",
    addedByUserId: amina.id,
  });

  // Deceased, no known birth year — the common genealogical case. Cause of
  // death stays freeform text, never a structured health field.
  const grandmother = await mk({
    displayName: "Esther Nabirye", birthYear: null, deathYear: 1998,
    deceasedNotes: "Died in Jinja. Family remembers a long illness; no records kept.",
    privacyTier: "PUBLIC", addedByUserId: amina.id,
  });

  // More deceased ancestors and an in-law, so the tree has real shape: both
  // grandparent couples, and a daughter-in-law who is Grace's mother.
  const grandfather = await mk({
    displayName: "Erisa Kato", birthYear: 1931, deathYear: 1987,
    bio: "Coffee farmer near Mukono.", privacyTier: "PUBLIC", addedByUserId: amina.id,
  });
  const paternalGrandmother = await mk({
    displayName: "Florence Namusoke", birthYear: 1938, deathYear: 2015,
    privacyTier: "PUBLIC", addedByUserId: amina.id,
  });
  const sisterInLaw = await mk({
    displayName: "Ruth Akello", birthYear: 1998, addedByUserId: amina.id,
  });

  // Someone who asked to be removed. Stays in the graph so edges resolve; shows
  // nothing.
  const locked = await mk({
    displayName: "Withheld", birthYear: 1970,
    privacyTier: "LOCKED", lockedAt: new Date(), addedByUserId: amina.id,
  });

  const rel = (personAId: string, personBId: string, type: string) =>
    prisma.relationship.create({
      data: { personAId, personBId, type, addedByUserId: amina.id },
    });

  // PARENT: personA is the parent of personB.
  const motherAmina = await rel(mother.id, aminaP.id, "PARENT");
  const fatherAmina = await rel(father.id, aminaP.id, "PARENT");
  const motherDavid = await rel(mother.id, brother.id, "PARENT");
  const fatherDavid = await rel(father.id, brother.id, "PARENT");
  const estherSarah = await rel(grandmother.id, mother.id, "PARENT");
  const davidGrace = await rel(brother.id, niece.id, "PARENT");
  const ruthGrace = await rel(sisterInLaw.id, niece.id, "PARENT");
  const davidRuth = await rel(brother.id, sisterInLaw.id, "SPOUSE");
  const erisaSarah = await rel(grandfather.id, mother.id, "PARENT");
  const erisaEsther = await rel(grandfather.id, grandmother.id, "SPOUSE");
  const florenceJoseph = await rel(paternalGrandmother.id, father.id, "PARENT");
  const parents = await rel(mother.id, father.id, "SPOUSE");
  const siblings = await rel(aminaP.id, brother.id, "SIBLING");
  const withheld = await rel(locked.id, father.id, "SIBLING");

  // A duplicate, the way they really happen: David added his grandmother
  // himself, name in the other order, not knowing Amina already had. My Family Tree
  // suggests merging them (same name, same year of death, a shared child), and
  // either grandchild can approve — both are family of both profiles.
  const estherAgain = await mk({
    displayName: "Nabirye Esther", birthYear: 1940, deathYear: 1998,
    bio: "Sold matoke at Jinja market for forty years.", addedByUserId: davidUser.id,
  });
  const estherAgainSarah = await prisma.relationship.create({
    data: { personAId: estherAgain.id, personBId: mother.id, type: "PARENT", addedByUserId: davidUser.id },
  });

  const all = [motherAmina, fatherAmina, motherDavid, fatherDavid, estherSarah, davidGrace, ruthGrace,
    davidRuth, erisaSarah, erisaEsther, florenceJoseph, parents, siblings, withheld, estherAgainSarah];
  const confirm = (userId: string, rels: typeof all) =>
    prisma.relationshipConfirmation.createMany({ data: rels.map((r) => ({ relationshipId: r.id, userId })) });

  // Amina vouches for everything she added, except the edge to a locked profile.
  await confirm(amina.id, all.filter((r) => r !== withheld && r !== estherAgainSarah));
  // David vouches for his own household and parents, but hasn't yet reviewed
  // the grandparents — so those wait on him in his "Needs your confirmation".
  await confirm(davidUser.id, [motherAmina, fatherAmina, motherDavid, fatherDavid, davidGrace, ruthGrace, davidRuth, parents, siblings, estherAgainSarah]);
  await prisma.claimRequest.create({
    data: {
      personId: brother.id, requestingUserId: davidUser.id, invitedByUserId: amina.id,
      evidence: "Claimed through an invite from a relative.", status: "APPROVED", resolvedAt: new Date(),
    },
  });

  // Two removal requests waiting for a moderator. The subject of "Withheld"
  // asked for everything to be deleted, not just hidden; someone with no link
  // to the family had Florence's profile hidden, wrongly, and a moderator can
  // put it back exactly as it was (public).
  await prisma.erasureRequest.create({
    data: {
      personId: locked.id, kind: "ERASE", contactEmail: "withheld@example.com",
      reason: "This is me. I asked for it to be hidden; now please delete it.",
    },
  });
  await prisma.person.update({ where: { id: paternalGrandmother.id }, data: { lockedAt: new Date(), privacyTier: "LOCKED" } });
  await prisma.erasureRequest.create({
    data: {
      personId: paternalGrandmother.id, kind: "LOCKDOWN", contactEmail: "random@example.com",
      reason: "remove this", previousTier: "PUBLIC",
    },
  });

  // Let the real rule decide what's confirmed, rather than asserting it.
  const statuses = await recompute(all);
  const confirmedCount = [...statuses.values()].filter((s) => s.confirmed).length;
  const duplicates = await suggestDuplicates(estherAgain.id);

  console.log("Seed complete:");
  console.log({
    signIn: ["amina@example.com / password123", "david@example.com / password123", "moderator@example.com / password123 (moderation console)"],
    relationships: `${confirmedCount} of ${all.length} confirmed`,
    people: 11,
    mergeSuggestions: duplicates,
    demonstrates: [
      "PUBLIC (claimed adult, opted in)",
      "FAMILY_ONLY (default for living relatives)",
      "minor — never public/searchable, photo withheld",
      "deceased with unknown birth year — public is allowed",
      "LOCKED — erasure honoured, edges intact",
      "a duplicate profile (Esther, entered twice) waiting for review",
      "two removal requests waiting for a moderator",
    ],
  });
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
