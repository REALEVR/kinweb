import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { passEnds, paysFor, whyNotBuy } from "./passRules";

const NOW = new Date("2026-06-01T00:00:00Z");
const inDays = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

describe("what counts as payment", () => {
  const p = { id: "mft-1", amountCents: 1000, currency: "USD" };
  const c = { status: "successful", tx_ref: "mft-1", amount: 10, currency: "USD" };
  it("the full price, in the right currency, for this pass", () => {
    assert.equal(paysFor(c, p), true);
    for (const bad of [{ status: "failed" }, { status: "pending" }, { tx_ref: "mft-2" }, { amount: 9.99 }, { amount: NaN }, { currency: "UGX" }]) {
      assert.equal(paysFor({ ...c, ...bad }, p), false, JSON.stringify(bad));
    }
  });
});

describe("how long a pass lasts", () => {
  it("a year, added to any time left", () => {
    assert.deepEqual(passEnds(NOW, null), inDays(365));
    assert.deepEqual(passEnds(NOW, inDays(20)), inDays(385));
    assert.deepEqual(passEnds(NOW, inDays(-20)), inDays(365));
  });
});

describe("who may buy one", () => {
  it("someone with extended family to see", () => {
    assert.equal(whyNotBuy({ until: null, available: 3, now: NOW }), null);
    assert.equal(whyNotBuy({ until: inDays(-1), available: 3, now: NOW }), null);
  });
  it("never when it would open nothing", () => assert.ok(whyNotBuy({ until: null, available: 0, now: NOW })));
  it("only in the last month if they already have one", () => {
    assert.ok(whyNotBuy({ until: inDays(200), available: 3, now: NOW }));
    assert.equal(whyNotBuy({ until: inDays(10), available: 0, now: NOW }), null);
  });
});
