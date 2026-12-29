import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ANONYMOUS,
  effectiveTier,
  isKnownAdult,
  isKnownMinor,
  isSearchable,
  mayAddRelativeTo,
  mayBeClaimed,
  mayBePublic,
  mayEditDetails,
  mayInviteToClaim,
  mayShowInExtendedTree,
  mayShowAsMergeCandidate,
  maySpeakForInMerge,
  mayShowPhoto,
  PRIVATE_NAME,
  projectPerson,
  type PersonRecord,
  type Viewer,
} from "./visibility";

const NOW = new Date("2026-01-01T00:00:00Z");

function person(over: Partial<PersonRecord> = {}): PersonRecord {
  return {
    id: "p1",
    displayName: "Aminah N.",
    birthYear: 1980,
    birthYearIsExact: false,
    deathYear: null,
    deathYearIsExact: false,
    photoUrl: "https://example.test/a.jpg",
    bio: "Born in Kampala.", occupation: null, residence: null,
    deceasedNotes: null,
    privacyTier: "FAMILY_ONLY",
    claimedByUserId: null,
    guardianUserId: null,
    verified: false,
    lockedAt: null,
    extendedVisible: false,
    ...over,
  };
}

const family = (ids: string[]): Viewer => ({ userId: "u1", relatedPersonIds: new Set(ids) });
const stranger: Viewer = { userId: "u9", relatedPersonIds: new Set() };

describe("age determination", () => {
  it("treats a deceased person as an adult regardless of birth year", () => {
    assert.equal(isKnownAdult(person({ birthYear: null, deathYear: 1931 }), NOW), true);
    assert.equal(isKnownMinor(person({ birthYear: 2020, deathYear: 2021 }), NOW), false);
  });

  it("does NOT treat an unknown birth year as adult", () => {
    assert.equal(isKnownAdult(person({ birthYear: null }), NOW), false);
  });

  it("identifies a living minor", () => {
    assert.equal(isKnownMinor(person({ birthYear: 2015 }), NOW), true);
    assert.equal(isKnownMinor(person({ birthYear: 2007 }), NOW), false); // turns 19 in 2026
  });
});

describe("PUBLIC is never granted to a minor", () => {
  it("refuses public for a living minor even when the row says PUBLIC", () => {
    const p = person({ birthYear: 2015, privacyTier: "PUBLIC" });
    assert.equal(mayBePublic(p, NOW), false);
    assert.equal(effectiveTier(p, NOW), "FAMILY_ONLY");
  });

  it("refuses public when adulthood cannot be established", () => {
    const p = person({ birthYear: null, privacyTier: "PUBLIC" });
    assert.equal(effectiveTier(p, NOW), "FAMILY_ONLY");
  });

  it("allows public for a consenting adult who opted in", () => {
    assert.equal(effectiveTier(person({ privacyTier: "PUBLIC" }), NOW), "PUBLIC");
  });

  it("allows public for a deceased person with no birth year", () => {
    const p = person({ birthYear: null, deathYear: 1931, privacyTier: "PUBLIC" });
    assert.equal(effectiveTier(p, NOW), "PUBLIC");
  });
});

describe("default tier", () => {
  it("is FAMILY_ONLY, never PUBLIC", () => {
    assert.equal(effectiveTier(person(), NOW), "FAMILY_ONLY");
  });
});

describe("minor photos require a guardian", () => {
  it("hides a minor's photo with no guardian attached", () => {
    assert.equal(mayShowPhoto(person({ birthYear: 2015 }), NOW), false);
  });

  it("allows it once a guardian account is attached", () => {
    assert.equal(mayShowPhoto(person({ birthYear: 2015, guardianUserId: "u2" }), NOW), true);
  });

  it("strips the photo from the projection, not just the flag", () => {
    const p = person({ birthYear: 2015 });
    const view = projectPerson(p, family(["p1"]), NOW);
    assert.equal(view.visibility, "FULL");
    assert.equal(view.visibility === "FULL" ? view.photoUrl : "unset", null);
  });
});

describe("searchability", () => {
  it("never surfaces a minor, even to family", () => {
    assert.equal(isSearchable(person({ birthYear: 2015 }), family(["p1"]), NOW), false);
  });

  it("surfaces a public adult to anyone", () => {
    assert.equal(isSearchable(person({ privacyTier: "PUBLIC" }), ANONYMOUS, NOW), true);
  });

  it("surfaces a family-only profile to family but not strangers", () => {
    assert.equal(isSearchable(person(), family(["p1"]), NOW), true);
    assert.equal(isSearchable(person(), stranger, NOW), false);
  });
});

describe("locked (erasure honoured) nodes", () => {
  const locked = person({ lockedAt: new Date("2025-12-01T00:00:00Z"), privacyTier: "PUBLIC" });

  it("discloses nothing but the id, even to family", () => {
    const view = projectPerson(locked, family(["p1"]), NOW);
    assert.equal(view.visibility, "LOCKED");
    assert.equal(view.displayName, "[removed]");
    assert.equal("bio" in view, false);
  });

  it("keeps the id so existing edges still resolve", () => {
    assert.equal(projectPerson(locked, ANONYMOUS, NOW).id, "p1");
  });

  it("is never public and never searchable", () => {
    assert.equal(effectiveTier(locked, NOW), "LOCKED");
    assert.equal(isSearchable(locked, family(["p1"]), NOW), false);
  });
});

describe("projection for strangers", () => {
  it("withholds personal fields from a family-only profile", () => {
    const view = projectPerson(person({ bio: "secret" }), stranger, NOW);
    assert.equal(view.visibility, "LIMITED");
    assert.equal(view.visibility === "LIMITED" ? view.bio : "unset", null);
    assert.equal(view.visibility === "LIMITED" ? view.birthYear : -1, null);
  });

  it("shows a claimant their own profile in full", () => {
    const p = person({ claimedByUserId: "u1", bio: "mine" });
    const view = projectPerson(p, { userId: "u1", relatedPersonIds: new Set() }, NOW);
    assert.equal(view.visibility, "FULL");
    assert.equal(view.visibility === "FULL" ? view.bio : null, "mine");
  });
});

describe("names in limited views", () => {
  it("withholds a living person's name from strangers", () => {
    const view = projectPerson(person({ displayName: "Grace M." }), stranger, NOW);
    assert.equal(view.visibility, "LIMITED");
    assert.equal(view.displayName, PRIVATE_NAME);
  });

  it("withholds a minor's name from anonymous visitors", () => {
    const view = projectPerson(person({ birthYear: 2016 }), ANONYMOUS, NOW);
    assert.equal(view.displayName, PRIVATE_NAME);
  });

  it("keeps a deceased person's name so the tree stays navigable", () => {
    const view = projectPerson(person({ displayName: "Esther N.", deathYear: 1998 }), stranger, NOW);
    assert.equal(view.visibility, "LIMITED");
    assert.equal(view.displayName, "Esther N.");
  });

  it("shows family the real name", () => {
    assert.equal(projectPerson(person(), family(["p1"]), NOW).displayName, "Aminah N.");
  });
});

describe("write gate", () => {
  it("lets a signed-in relative add to someone in their family radius", () => {
    assert.equal(mayAddRelativeTo(person(), family(["p1"])), true);
  });

  it("refuses strangers and anonymous visitors, even on a public profile", () => {
    assert.equal(mayAddRelativeTo(person({ privacyTier: "PUBLIC" }), stranger), false);
    assert.equal(mayAddRelativeTo(person({ privacyTier: "PUBLIC" }), ANONYMOUS), false);
  });

  it("refuses to grow a locked node, even for family", () => {
    const locked = person({ lockedAt: new Date("2025-12-01T00:00:00Z") });
    assert.equal(mayAddRelativeTo(locked, family(["p1"])), false);
  });

  it("lets only the claimant edit a claimed profile", () => {
    const p = { ...person({ claimedByUserId: "u2" }), addedByUserId: "u1" };
    assert.equal(mayEditDetails(p, family(["p1"])), false);
    assert.equal(mayEditDetails(p, { userId: "u2", relatedPersonIds: new Set() }), true);
  });

  it("lets whoever added an unclaimed profile correct it", () => {
    const p = { ...person(), addedByUserId: "u1" };
    assert.equal(mayEditDetails(p, family([])), true);
    assert.equal(mayEditDetails(p, stranger), false);
  });
});

describe("claiming", () => {
  it("allows claiming an unclaimed living adult, or someone with no birth year", () => {
    assert.equal(mayBeClaimed(person(), NOW), true);
    assert.equal(mayBeClaimed(person({ birthYear: null }), NOW), true);
  });

  it("refuses claimed, locked, deceased and under-18 profiles", () => {
    assert.equal(mayBeClaimed(person({ claimedByUserId: "u2" }), NOW), false);
    assert.equal(mayBeClaimed(person({ lockedAt: new Date("2025-12-01T00:00:00Z") }), NOW), false);
    assert.equal(mayBeClaimed(person({ deathYear: 1998 }), NOW), false);
    assert.equal(mayBeClaimed(person({ birthYear: 2016 }), NOW), false);
  });

  it("lets only family send an invite to claim", () => {
    assert.equal(mayInviteToClaim(person(), family(["p1"]), NOW), true);
    assert.equal(mayInviteToClaim(person(), stranger, NOW), false);
    assert.equal(mayInviteToClaim(person(), ANONYMOUS, NOW), false);
  });
});

describe("merge review", () => {
  it("lets only the claimant speak for a claimed profile", () => {
    assert.equal(maySpeakForInMerge(person({ claimedByUserId: "u2" }), family(["p1"])), false);
    assert.equal(maySpeakForInMerge(person({ claimedByUserId: "u1" }), family([])), true);
  });

  it("lets family speak for an unclaimed profile, and nobody for a locked one", () => {
    assert.equal(maySpeakForInMerge(person(), family(["p1"])), true);
    assert.equal(maySpeakForInMerge(person(), stranger), false);
    assert.equal(maySpeakForInMerge(person({ lockedAt: new Date("2025-12-01T00:00:00Z") }), family(["p1"])), false);
  });

  it("never surfaces a living stranger as a duplicate", () => {
    assert.equal(mayShowAsMergeCandidate(person(), stranger, NOW), false);
  });

  it("can surface a deceased stranger, whose name is visible anyway", () => {
    assert.equal(mayShowAsMergeCandidate(person({ deathYear: 1998 }), stranger, NOW), true);
  });

  it("surfaces family and public profiles", () => {
    assert.equal(mayShowAsMergeCandidate(person(), family(["p1"]), NOW), true);
    assert.equal(mayShowAsMergeCandidate(person({ privacyTier: "PUBLIC" }), stranger, NOW), true);
  });
});

describe("the paid extended tree", () => {
  const pass: Viewer = { userId: "u1", relatedPersonIds: new Set(), extendedPersonIds: new Set(["p1"]) };
  const agreed = { claimedByUserId: "u9", extendedVisible: true };
  const ancestor = { birthYear: 1898, deathYear: 1969 };

  it("shows someone living only if they claimed their profile, are an adult and agreed", () => {
    assert.equal(projectPerson(person(agreed), pass, NOW).visibility, "FULL");
    for (const over of [{}, { claimedByUserId: "u9" }, { extendedVisible: true }, { ...agreed, birthYear: 2012 }, { ...agreed, birthYear: null }]) {
      const v = projectPerson(person(over), pass, NOW);
      assert.equal(v.visibility, "LIMITED", JSON.stringify(over));
      assert.equal(v.displayName, PRIVATE_NAME);
      assert.equal(isSearchable(person(over), pass, NOW), false);
    }
    assert.equal(projectPerson(person({ ...agreed, lockedAt: NOW }), pass, NOW).visibility, "LOCKED");
  });
  it("shows ancestors, without how they died, and not children who died", () => {
    const v = projectPerson(person({ ...ancestor, deceasedNotes: "Long illness." }), pass, NOW);
    assert.equal(v.visibility, "FULL");
    assert.equal(v.visibility === "FULL" && v.deceasedNotes, null);
    assert.equal(mayShowInExtendedTree(person({ birthYear: 1950, deathYear: 1957 }), NOW), false);
  });
  it("shows nothing extra without a pass, or outside your own family", () => {
    for (const viewer of [ANONYMOUS, { userId: "u1", relatedPersonIds: new Set<string>() }, { ...pass, extendedPersonIds: new Set(["someone else"]) }]) {
      assert.equal(projectPerson(person(agreed), viewer, NOW).visibility, "LIMITED");
      assert.equal(projectPerson(person(ancestor), viewer, NOW).visibility, "LIMITED");
    }
  });
  it("never lets a payment edit, extend, invite or merge", () => {
    const p = { ...person(), addedByUserId: "u9" };
    assert.equal(mayAddRelativeTo(p, pass), false);
    assert.equal(mayEditDetails(p, pass), false);
    assert.equal(mayInviteToClaim(p, pass, NOW), false);
    assert.equal(maySpeakForInMerge(p, pass), false);
  });
});
