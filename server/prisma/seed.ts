import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { recompute } from "../src/lib/relationships";
import { suggestDuplicates } from "../src/lib/merge";

/**
 * Seeds a small Ugandan family web. Deliberately includes the awkward cases —
 * a minor, a deceased great-grandparent with no known birth year, and a locked
 * node — so the privacy rules are visible in the running app, not just in tests.
 *
 * A second branch shows the extended tree: Miriam, the granddaughter of
 * Amina's great-aunt, added the great-grandparents and agreed to be seen by
 * distant relatives. Her father and brother haven't, so they stay private.
 *
 * Two accounts, Amina and her brother David, have claimed their profiles and
 * confirmed relationships, so every confirmation state is on show: confirmed,
 * waiting on one person, and needing more relatives. Sarah (their mother) is
 * unclaimed — sign in as Amina and invite her to see the claim flow.
 *
 * Everything here is invented. No real person is represented.
 */

/** A drawn portrait, so the sample profiles have pictures of nobody real. */
function portrait(o: { bg: string; skin: string; hair: string; top: string; style: "short" | "long" | "wrap" | "bald"; glasses?: boolean }): string {
  const back = o.style === "long" ? `<path d="M29 44c0-34 62-34 62 0v36H29z" fill="${o.hair}"/>` : "";
  const front = {
    short: `<path d="M35 47c-3-32 53-32 50 0-6-13-44-13-50 0z" fill="${o.hair}"/>`,
    long: `<path d="M34 52c0-34 52-34 52 0-10-16-38-18-52 0z" fill="${o.hair}"/>`,
    wrap: `<path d="M31 45c-4-38 62-38 58 0-14-9-44-9-58 0z" fill="${o.hair}"/><circle cx="60" cy="13" r="9" fill="${o.hair}"/>`,
    bald: `<path d="M35 56c0 30 50 30 50 0-3 11-10 14-25 14s-22-3-25-14z" fill="${o.hair}"/>`,
  }[o.style];
  const glasses = o.glasses ? '<g fill="none" stroke="#2b2117" stroke-width="2"><circle cx="50" cy="54" r="7"/><circle cx="70" cy="54" r="7"/><path d="M57 54h6"/></g>' : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="${o.bg}"/>${back}` +
    `<path d="M16 122c2-30 22-38 44-38s42 8 44 38z" fill="${o.top}"/><path d="M50 74h20v14c-4 7-16 7-20 0z" fill="${o.skin}"/>` +
    `<ellipse cx="60" cy="54" rx="25" ry="28" fill="${o.skin}"/>${front}` +
    `<g fill="#2b1a10"><circle cx="50" cy="54" r="2.6"/><circle cx="70" cy="54" r="2.6"/></g>${glasses}` +
    `<path d="M51 67c5 6 13 6 18 0" fill="none" stroke="#2b1a10" stroke-width="2.4" stroke-linecap="round"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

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
    bio: "Started this web.", occupation: "Software engineer", residence: "Kampala, Uganda",
    photoUrl: portrait({ bg: "#e8c98f", skin: "#8a5638", hair: "#1d1410", top: "#12684c", style: "long" }),
    privacyTier: "PUBLIC",
    claimedByUserId: amina.id, claimedAt: new Date(),
    addedByUserId: amina.id, verified: true,
  });

  // Living relatives — default FAMILY_ONLY, untouched.
  const mother = await mk({
    displayName: "Sarah Nabirye", birthYear: 1965,
    bio: "Remembers everyone's birthdays.", occupation: "Teacher", residence: "Jinja, Uganda", addedByUserId: amina.id,
    photoUrl: portrait({ bg: "#d9b6c8", skin: "#7a4a30", hair: "#a1437a", top: "#5b2747", style: "wrap" }),
  });
  const father = await mk({
    displayName: "Joseph Mukasa", birthYear: 1961, addedByUserId: amina.id,
    occupation: "Civil engineer", residence: "Jinja, Uganda",
    photoUrl: portrait({ bg: "#a9c4dc", skin: "#6b4029", hair: "#8d8a86", top: "#26415c", style: "short", glasses: true }),
  });
  const brother = await mk({
    displayName: "David Mukasa", birthYear: 1997, addedByUserId: amina.id,
    occupation: "Nurse", residence: "London, UK",
    photoUrl: portrait({ bg: "#b8d3c0", skin: "#7d4c31", hair: "#1d1410", top: "#2c6da6", style: "short" }),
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
    occupation: "Coffee farmer", residence: "Mukono, Uganda",
    photoUrl: portrait({ bg: "#cfc3a6", skin: "#5f3a26", hair: "#d8d3ca", top: "#6e5420", style: "bald" }), privacyTier: "PUBLIC", addedByUserId: amina.id,
  });
  const paternalGrandmother = await mk({
    displayName: "Florence Namusoke", birthYear: 1938, deathYear: 2015,
    privacyTier: "PUBLIC", addedByUserId: amina.id,
  });
  const sisterInLaw = await mk({
    displayName: "Ruth Akello", birthYear: 1998, addedByUserId: amina.id,
    occupation: "Chef", residence: "London, UK",
    photoUrl: portrait({ bg: "#efc7a4", skin: "#8f5a3a", hair: "#3a2015", top: "#b3372b", style: "long" }),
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

  // The other branch, added by Miriam and so not Amina's or David's to see free.
  const miriamUser = await prisma.user.upsert({
    where: { email: "miriam@example.com" }, update: {},
    create: { email: "miriam@example.com", passwordHash, displayName: "Miriam" },
  });
  const byMiriam = { addedByUserId: miriamUser.id };
  const yokana = await mk({ ...byMiriam, displayName: "Yokana Kato", birthYear: 1898, deathYear: 1969, occupation: "Boat builder", residence: "Mukono, Uganda",
    bio: "Built fishing boats on Lake Victoria.", photoUrl: portrait({ bg: "#c9bda0", skin: "#553322", hair: "#d8d3ca", top: "#4a3a22", style: "bald" }) });
  const anna = await mk({ ...byMiriam, displayName: "Anna Nalubega", birthYear: 1904, deathYear: 1981, occupation: "Basket weaver", residence: "Mukono, Uganda",
    photoUrl: portrait({ bg: "#d6c3b0", skin: "#6b4029", hair: "#7c5a1e", top: "#5b4a2a", style: "wrap" }) });
  const lidia = await mk({ ...byMiriam, displayName: "Lidia Kato", birthYear: 1935, deathYear: 2010, occupation: "Midwife", residence: "Entebbe, Uganda",
    photoUrl: portrait({ bg: "#c4cfd6", skin: "#6b4029", hair: "#2c5f73", top: "#1d4252", style: "wrap" }) });
  const peter = await mk({ ...byMiriam, displayName: "Peter Ssali", birthYear: 1960, occupation: "Driver", residence: "Entebbe, Uganda" });
  const miriam = await mk({ ...byMiriam, displayName: "Miriam Ssali", birthYear: 1990, occupation: "Architect", residence: "Nairobi, Kenya",
    claimedByUserId: miriamUser.id, claimedAt: new Date(), extendedVisible: true,
    photoUrl: portrait({ bg: "#e3c7a8", skin: "#7d4c31", hair: "#1d1410", top: "#8a5a12", style: "long" }) });
  const isaac = await mk({ ...byMiriam, displayName: "Isaac Ssali", birthYear: 1994, residence: "Entebbe, Uganda" });
  const wider = await Promise.all(([
    [yokana.id, grandfather.id, "PARENT"], [anna.id, grandfather.id, "PARENT"], [yokana.id, lidia.id, "PARENT"], [anna.id, lidia.id, "PARENT"],
    [yokana.id, anna.id, "SPOUSE"], [lidia.id, peter.id, "PARENT"], [peter.id, miriam.id, "PARENT"], [peter.id, isaac.id, "PARENT"],
  ] as const).map(([personAId, personBId, type]) => prisma.relationship.create({ data: { personAId, personBId, type, ...byMiriam } })));
  await confirm(miriamUser.id, wider);

  // David agreed that close relatives may open this in an emergency. The number
  // and address are invented (example.com can't receive mail).
  await prisma.emergencyContact.create({
    data: {
      userId: davidUser.id, phone: "+256700000000", email: "david.emergency@example.com",
      note: "If I don't answer, ask for Ruth. Allergic to penicillin.",
    },
  });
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
  const statuses = await recompute([...all, ...wider]);
  const confirmedCount = [...statuses.values()].filter((s) => s.confirmed).length;
  const duplicates = await suggestDuplicates(estherAgain.id);

  console.log("Seed complete:");
  console.log({
    signIn: ["amina@example.com / password123", "david@example.com / password123", "miriam@example.com / password123 (extended family)", "moderator@example.com / password123 (moderation console)"],
    relationships: `${confirmedCount} of ${all.length + wider.length} confirmed`,
    people: 17,
    mergeSuggestions: duplicates,
    demonstrates: [
      "PUBLIC (claimed adult, opted in)",
      "FAMILY_ONLY (default for living relatives)",
      "minor — never public/searchable, photo withheld",
      "deceased with unknown birth year — public is allowed",
      "LOCKED — erasure honoured, edges intact",
      "extended family, seen with a tree pass (npm run passes -w server -- grant amina@example.com)",
      "a duplicate profile (Esther, entered twice) waiting for review",
      "two removal requests waiting for a moderator",
    ],
  });
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
