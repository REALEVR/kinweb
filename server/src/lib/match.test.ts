import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nameSimilarity, normaliseName, scoreMatch, SUGGEST_THRESHOLD, type MatchInput } from "./match";

function p(over: Partial<MatchInput> = {}): MatchInput {
  return {
    id: "a", displayName: "Joseph Mukasa", birthYear: null, deathYear: null,
    claimedByUserId: null, relativeNames: [], relativeIds: [], ...over,
  };
}

describe("name similarity", () => {
  it("ignores order, case, accents and punctuation", () => {
    assert.equal(nameSimilarity("Joseph Mukasa", "MUKASA, joseph"), 1);
    assert.equal(nameSimilarity("Esthér Nabirye", "Esther Nabirye"), 1);
    assert.equal(normaliseName("Mukasa Joseph"), normaliseName("joseph  mukasa"));
  });

  it("scores a name that extends the other just below a full match", () => {
    assert.equal(nameSimilarity("Joseph Mukasa", "Joseph Mukasa Kato"), 0.85);
  });

  it("scores one shared token low", () => {
    assert.ok(nameSimilarity("Joseph Kato", "Joseph Mukasa") < 0.5);
  });
});

describe("match scoring", () => {
  it("suggests the same name with no other information", () => {
    assert.ok(scoreMatch(p(), p({ id: "b" })).score >= SUGGEST_THRESHOLD);
  });

  it("scores higher with matching years and shared relatives", () => {
    const plain = scoreMatch(p({ birthYear: 1961 }), p({ id: "b", birthYear: 1961 })).score;
    const rich = scoreMatch(
      p({ birthYear: 1961, relativeNames: ["nabirye sarah"] }),
      p({ id: "b", birthYear: 1961, relativeNames: ["nabirye sarah"] })
    );
    assert.ok(rich.score > plain);
    assert.equal(rich.sharedRelatives, 1);
  });

  it("never matches people who are related to each other", () => {
    assert.equal(scoreMatch(p({ relativeIds: ["b"] }), p({ id: "b" })).score, 0);
  });

  it("never matches two different claimed accounts", () => {
    assert.equal(scoreMatch(p({ claimedByUserId: "u1" }), p({ id: "b", claimedByUserId: "u2" })).score, 0);
  });

  it("never matches birth years more than 5 apart, or different death years", () => {
    assert.equal(scoreMatch(p({ birthYear: 1950 }), p({ id: "b", birthYear: 1961 })).score, 0);
    assert.equal(scoreMatch(p({ deathYear: 1990 }), p({ id: "b", deathYear: 1998 })).score, 0);
  });

  it("doesn't suggest different names", () => {
    assert.equal(scoreMatch(p(), p({ id: "b", displayName: "Joseph Kato" })).score, 0);
  });
});
