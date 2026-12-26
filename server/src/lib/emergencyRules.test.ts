import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { accessEnds, mayOfferContact, mayUnlock, paysFor } from "./emergencyRules";
import { isStoredPhoto, MAX_PHOTO_CHARS } from "./profileFields";
import type { Viewer } from "./visibility";

const NOW = new Date("2026-06-01T00:00:00Z");
const p = (over = {}) => ({
  id: "p1", birthYear: 1990, deathYear: null, privacyTier: "FAMILY_ONLY", lockedAt: null, claimedByUserId: "owner", ...over,
});
const relative: Viewer = { userId: "u1", relatedPersonIds: new Set(["p1"]) };
const stranger: Viewer = { userId: "u2", relatedPersonIds: new Set() };

describe("who may offer an emergency contact", () => {
  it("only the person themselves", () => {
    assert.equal(mayOfferContact(p(), "owner", NOW), true);
    assert.equal(mayOfferContact(p(), "u1", NOW), false);
    assert.equal(mayOfferContact(p({ claimedByUserId: null }), "u1", NOW), false);
  });
  it("never a minor, or someone whose age we don't know", () => {
    assert.equal(mayOfferContact(p({ birthYear: 2012 }), "owner", NOW), false);
    assert.equal(mayOfferContact(p({ birthYear: null }), "owner", NOW), false);
  });
});

describe("who may unlock one", () => {
  it("a relative, when the person has added one", () => {
    assert.equal(mayUnlock(p(), true, relative, NOW), true);
    assert.equal(mayUnlock(p(), false, relative, NOW), false);
  });
  it("never a stranger, even for a public profile", () => {
    assert.equal(mayUnlock(p({ privacyTier: "PUBLIC" }), true, stranger, NOW), false);
    assert.equal(mayUnlock(p(), true, { userId: null, relatedPersonIds: new Set(["p1"]) }, NOW), false);
  });
  it("never for a locked, deceased, underage or unclaimed profile", () => {
    for (const over of [{ lockedAt: NOW }, { privacyTier: "LOCKED" }, { deathYear: 2020 }, { birthYear: 2012 }, { claimedByUserId: null }]) {
      assert.equal(mayUnlock(p(over), true, relative, NOW), false, JSON.stringify(over));
    }
  });
});

describe("what counts as payment", () => {
  const u = { id: "mft-1", amountCents: 1000, currency: "USD" };
  const c = { status: "successful", tx_ref: "mft-1", amount: 10, currency: "USD" };
  it("the full price, in the right currency, for this unlock", () => {
    assert.equal(paysFor(c, u), true);
    for (const bad of [{ status: "failed" }, { status: "pending" }, { tx_ref: "mft-2" }, { amount: 9.99 }, { amount: NaN }, { currency: "UGX" }]) {
      assert.equal(paysFor({ ...c, ...bad }, u), false, JSON.stringify(bad));
    }
  });
  it("lasts 72 hours", () => {
    assert.equal(accessEnds(NOW).toISOString(), "2026-06-04T00:00:00.000Z");
  });
});

describe("profile pictures", () => {
  const jpeg = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString("base64");
  it("accepts a small real picture", () => assert.equal(isStoredPhoto(jpeg), true));
  it("rejects web addresses, SVG, disguised files and anything too big", () => {
    for (const bad of ["https://example.test/a.jpg", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/jpeg;base64,PHN2Zz4=", jpeg + "A".repeat(MAX_PHOTO_CHARS)]) {
      assert.equal(isStoredPhoto(bad), false, bad.slice(0, 40));
    }
  });
});
