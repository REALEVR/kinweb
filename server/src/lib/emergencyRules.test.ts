import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { accessEnds, mayOfferContact, mayOpenContact } from "./emergencyRules";
import { isStoredPhoto, MAX_PHOTO_CHARS } from "./profileFields";
import type { Viewer } from "./visibility";

const NOW = new Date("2026-06-01T00:00:00Z");
const p = (over = {}) => ({
  id: "p1", birthYear: 1990, deathYear: null, privacyTier: "FAMILY_ONLY", lockedAt: null, claimedByUserId: "owner", ...over,
});
const relative: Viewer = { userId: "u1", relatedPersonIds: new Set(["p1"]), confirmedPersonIds: new Set(["p1"]) };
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

describe("who may open one", () => {
  it("a close relative with a confirmed link, when the person has added one", () => {
    assert.equal(mayOpenContact(p(), true, relative, NOW), true);
    assert.equal(mayOpenContact(p(), false, relative, NOW), false);
  });
  it("not over a link nobody has confirmed, or by paying for the extended tree", () => {
    assert.equal(mayOpenContact(p(), true, { ...relative, confirmedPersonIds: new Set() }, NOW), false);
    assert.equal(mayOpenContact(p({ extendedVisible: true }), true, { ...stranger, extendedPersonIds: new Set(["p1"]) }, NOW), false);
  });
  it("never a stranger, even for a public profile", () => {
    assert.equal(mayOpenContact(p({ privacyTier: "PUBLIC" }), true, stranger, NOW), false);
    assert.equal(mayOpenContact(p(), true, { ...relative, userId: null }, NOW), false);
  });
  it("never for a locked, deceased, underage or unclaimed profile", () => {
    for (const over of [{ lockedAt: NOW }, { privacyTier: "LOCKED" }, { deathYear: 2020 }, { birthYear: 2012 }, { claimedByUserId: null }]) {
      assert.equal(mayOpenContact(p(over), true, relative, NOW), false, JSON.stringify(over));
    }
  });
  it("for 72 hours", () => assert.equal(accessEnds(NOW).toISOString(), "2026-06-04T00:00:00.000Z"));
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
