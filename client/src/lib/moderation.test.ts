import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ageText, lifeText } from "./moderation";

describe("moderation helpers", () => {
  it("writes lifespans the way the rest of the site does", () => {
    assert.equal(lifeText({ birthYear: 1938, deathYear: 2015 }), "1938 – 2015");
    assert.equal(lifeText({ birthYear: null, deathYear: 1998 }), "? – 1998");
    assert.equal(lifeText({ birthYear: 1965, deathYear: null }), "b. 1965");
    assert.equal(lifeText({ birthYear: null, deathYear: null }), "no dates");
  });

  it("says how long a request has waited", () => {
    const now = new Date("2026-12-21T12:00:00Z");
    assert.equal(ageText("2026-12-21T08:00:00Z", now), "today");
    assert.equal(ageText("2026-12-20T08:00:00Z", now), "yesterday");
    assert.equal(ageText("2026-12-16T08:00:00Z", now), "5 days ago");
    assert.equal(ageText("2026-11-21T08:00:00Z", now), "4 weeks ago");
  });
});
