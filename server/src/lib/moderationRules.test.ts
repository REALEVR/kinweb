import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { afterRejecting, erasedPersonData, scrubResolution, signalText, type RequestRow } from "./moderationRules";

const req = (id: string, over: Partial<RequestRow> = {}): RequestRow => ({
  id, status: "PENDING", previousTier: null, createdAt: new Date("2026-12-01"), ...over,
});

describe("afterRejecting", () => {
  it("restores the tier the profile had before it was locked", () => {
    assert.deepEqual(afterRejecting("r1", [req("r1", { previousTier: "PUBLIC" })]), { unlock: true, tier: "PUBLIC" });
  });

  it("keeps it locked while another request is waiting or was honoured", () => {
    const pending = afterRejecting("r1", [req("r1", { previousTier: "FAMILY_ONLY" }), req("r2")]);
    assert.equal(pending.unlock, false);
    const honoured = afterRejecting("r1", [req("r1", { previousTier: "FAMILY_ONLY" }), req("r2", { status: "HONOURED" })]);
    assert.equal(honoured.unlock, false);
  });

  it("ignores requests already rejected", () => {
    const r = afterRejecting("r2", [
      req("r1", { status: "REJECTED", previousTier: "PUBLIC", createdAt: new Date("2026-11-01") }),
      req("r2", { previousTier: "FAMILY_ONLY" }),
    ]);
    assert.deepEqual(r, { unlock: true, tier: "FAMILY_ONLY" });
  });

  it("won't guess a tier it has no record of", () => {
    assert.equal(afterRejecting("r1", [req("r1")]).unlock, false);
  });
});

describe("erasure", () => {
  it("removes every personal field and locks", () => {
    const d = erasedPersonData();
    assert.equal(d.privacyTier, "LOCKED");
    for (const k of ["birthYear", "deathYear", "photoUrl", "bio", "deceasedNotes", "claimedByUserId", "guardianUserId"] as const) {
      assert.equal(d[k], null, k);
    }
    assert.equal(d.displayName, "Erased profile");
  });

  it("drops the pre-merge snapshot from a merge record", () => {
    const r = scrubResolution({ survivorId: "S", survivorBefore: { displayName: "Esther Nabirye", bio: "x" } });
    assert.deepEqual(r, { survivorId: "S", survivorBefore: null, erased: true });
    assert.ok(!JSON.stringify(r).includes("Esther"));
  });
});

describe("signalText", () => {
  it("describes who asked without judging", () => {
    assert.deepEqual(
      signalText({ requesterIsClaimant: false, requesterIsGuardian: false, requesterAddedIt: false, requesterHasAccount: false }),
      ["Asked without an account, by email"]
    );
    assert.deepEqual(
      signalText({ requesterIsClaimant: true, requesterIsGuardian: false, requesterAddedIt: false, requesterHasAccount: true }),
      ["Asked by the person who claimed this profile"]
    );
  });
});
