import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { chooseSurvivor, mergeBlock, planEdges, planFields, type MergeablePerson } from "./mergePlan";

function person(over: Partial<MergeablePerson> = {}): MergeablePerson {
  return {
    id: "a", displayName: "Esther Nabirye", birthYear: null, birthYearIsExact: false,
    deathYear: null, deathYearIsExact: false, photoUrl: null, bio: null, deceasedNotes: null,
    privacyTier: "FAMILY_ONLY", claimedByUserId: null, claimedAt: null, guardianUserId: null,
    lockedAt: null, mergedIntoId: null, createdAt: new Date("2026-01-01"), ...over,
  };
}

describe("what can be merged", () => {
  it("refuses locked, already-merged and doubly-claimed profiles", () => {
    assert.equal(mergeBlock(person({ lockedAt: new Date() }), person({ id: "b" })), "locked");
    assert.equal(mergeBlock(person({ mergedIntoId: "x" }), person({ id: "b" })), "already-merged");
    assert.equal(mergeBlock(person({ claimedByUserId: "u1" }), person({ id: "b", claimedByUserId: "u2" })), "both-claimed");
    assert.equal(mergeBlock(person(), person({ id: "b" })), null);
  });
});

describe("which profile survives", () => {
  const edges = (n: Record<string, number>) => (p: MergeablePerson) => n[p.id] ?? 0;
  it("keeps the claimed profile", () => {
    const [s] = chooseSurvivor(person(), person({ id: "b", claimedByUserId: "u1" }), edges({ a: 9 }));
    assert.equal(s.id, "b");
  });
  it("otherwise keeps the one with more relationships, then the older", () => {
    assert.equal(chooseSurvivor(person(), person({ id: "b" }), edges({ b: 3 }))[0].id, "b");
    assert.equal(chooseSurvivor(person({ createdAt: new Date("2026-05-01") }), person({ id: "b" }), edges({}))[0].id, "b");
  });
});

describe("merging fields", () => {
  it("fills empty fields from the other profile", () => {
    const f = planFields(person({ birthYear: null }), person({ id: "b", birthYear: 1931, birthYearIsExact: true, deathYear: 1998 }));
    assert.equal(f.data.birthYear, 1931);
    assert.equal(f.data.birthYearIsExact, true);
    assert.equal(f.data.deathYear, 1998);
    assert.deepEqual(f.filled.sort(), ["birthYear", "deathYear"]);
  });

  it("keeps the survivor's value where both have one, by default", () => {
    assert.equal(planFields(person({ birthYear: 1930 }), person({ id: "b", birthYear: 1931 })).data.birthYear, 1930);
  });

  it("lets the person's own profile win when they fold it into a relative's", () => {
    const f = planFields(person({ displayName: "Joseph Mukasa", birthYear: 1960 }), person({ id: "b", displayName: "Joseph K. Mukasa", birthYear: 1961 }), "merged");
    assert.equal(f.data.displayName, "Joseph K. Mukasa");
    assert.equal(f.data.birthYear, 1961);
  });

  it("keeps both notes when they differ, once when they match", () => {
    assert.equal(planFields(person({ bio: "Farmer." }), person({ id: "b", bio: "Lived in Jinja." })).data.bio, "Farmer.\n\nLived in Jinja.");
    assert.equal(planFields(person({ bio: "Farmer." }), person({ id: "b", bio: "Farmer." })).data.bio, "Farmer.");
  });

  it("never widens visibility", () => {
    assert.equal(planFields(person({ privacyTier: "PUBLIC" }), person({ id: "b" })).data.privacyTier, "FAMILY_ONLY");
    assert.equal(planFields(person({ privacyTier: "PUBLIC" }), person({ id: "b", privacyTier: "PUBLIC" })).data.privacyTier, "PUBLIC");
  });

  it("carries a claim over to the survivor", () => {
    const f = planFields(person(), person({ id: "b", claimedByUserId: "u1", claimedAt: new Date("2026-02-02") }));
    assert.equal(f.data.claimedByUserId, "u1");
  });
});

describe("moving relationships", () => {
  it("re-points the merged profile's relationships to the survivor", () => {
    const p = planEdges("s", "m", [{ id: "e1", personAId: "m", personBId: "child", type: "PARENT" }]);
    assert.deepEqual(p.move, [{ id: "e1", personAId: "s", personBId: "child" }]);
  });

  it("folds a relationship the survivor already has", () => {
    const p = planEdges("s", "m", [
      { id: "e1", personAId: "s", personBId: "sarah", type: "PARENT" },
      { id: "e2", personAId: "m", personBId: "sarah", type: "PARENT" },
      { id: "e3", personAId: "erisa", personBId: "m", type: "SPOUSE" },
      { id: "e4", personAId: "s", personBId: "erisa", type: "SPOUSE" },
    ]);
    assert.deepEqual(p.fold, [{ from: "e2", into: "e1" }, { from: "e3", into: "e4" }]);
    assert.equal(p.move.length, 0);
  });

  it("refuses people related to each other, and contradictions", () => {
    assert.ok(planEdges("s", "m", [{ id: "e1", personAId: "s", personBId: "m", type: "SIBLING" }]).conflict);
    assert.ok(planEdges("s", "m", [
      { id: "e1", personAId: "s", personBId: "x", type: "PARENT" },
      { id: "e2", personAId: "x", personBId: "m", type: "PARENT" },
    ]).conflict);
  });
});
