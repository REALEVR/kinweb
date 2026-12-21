import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MergeSideView, MergeSuggestionView, PersonView } from "./api";
import { approvalText, likelySurvivor, matchReasons } from "./duplicates";

const side = (p: Partial<PersonView>, claimed = false): MergeSideView => ({
  person: { id: p.displayName ?? "x", visibility: "FULL", displayName: "Esther Nabirye", ...p },
  claimed,
  relatives: [],
});

const pair = (over: Partial<MergeSuggestionView> = {}): MergeSuggestionView => ({
  id: "s1",
  score: 0.8,
  sharedRelatives: 1,
  a: side({ displayName: "Esther Nabirye", deathYear: 1998 }),
  b: side({ displayName: "Nabirye Esther", birthYear: 1940, deathYear: 1998 }),
  mySides: ["A", "B"],
  approvedByMe: false,
  covered: [],
  ...over,
});

describe("matchReasons", () => {
  it("explains a reordered name, a shared death year and a shared relative", () => {
    assert.deepEqual(matchReasons(pair()), ["Same name, in a different order", "both died 1998", "a relative in common"]);
  });

  it("mentions differing birth years rather than hiding them", () => {
    const s = pair({ a: side({ displayName: "Esther Nabirye", birthYear: 1938 }), b: side({ displayName: "Esther Nabirye", birthYear: 1940 }), sharedRelatives: 0 });
    assert.deepEqual(matchReasons(s), ["Same name", "born 1938 and 1940"]);
  });
});

describe("approvalText", () => {
  it("says nothing before this user has answered", () => {
    assert.equal(approvalText(pair()), null);
  });

  it("names who the merge is waiting on", () => {
    const s = pair({ approvedByMe: true, covered: ["A"], mySides: ["A"] });
    assert.match(approvalText(s)!, /someone in Nabirye Esther's family/);
    const claimed = pair({ approvedByMe: true, covered: ["B"], mySides: ["B"], a: side({ displayName: "Esther Nabirye" }, true) });
    assert.match(approvalText(claimed)!, /Waiting for Esther Nabirye to agree/);
  });
});

describe("likelySurvivor", () => {
  it("prefers the claimed profile, then the better-connected one", () => {
    const rel = { relation: "Parent of", id: "r", displayName: "Sarah Nabirye" };
    const base = pair();
    assert.equal(likelySurvivor({ ...base, b: { ...base.b, claimed: true } }), "Nabirye Esther");
    assert.equal(likelySurvivor({ ...base, a: { ...base.a, relatives: [rel, rel] }, b: { ...base.b, relatives: [rel] } }), "Esther Nabirye");
    assert.equal(likelySurvivor(base), null);
  });
});
