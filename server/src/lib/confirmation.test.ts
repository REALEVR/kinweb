import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { confirmationState, mayRemoveRelationship, neededConfirmations } from "./confirmation";

describe("relationship confirmation", () => {
  it("is confirmed when both claimed ends agree", () => {
    const v = { endpointClaimants: ["amina", "sarah"], relativeClaimants: ["david", "joseph"] };
    assert.equal(confirmationState(v, ["amina"]).confirmed, false);
    assert.equal(confirmationState(v, ["amina", "sarah"]).confirmed, true);
  });

  it("never confirms on one person's say-so", () => {
    const v = { endpointClaimants: ["amina"], relativeClaimants: [] };
    const s = confirmationState(v, ["amina"]);
    assert.equal(s.confirmed, false);
    assert.equal(s.need, 2);
  });

  it("needs the claimed end's own agreement, however many relatives agree", () => {
    const v = { endpointClaimants: ["sarah"], relativeClaimants: ["amina", "david", "joseph"] };
    const s = confirmationState(v, ["amina", "david", "joseph"]);
    assert.equal(s.confirmed, false);
    assert.deepEqual(s.awaitingEndpoints, ["sarah"]);
    // Four voters: a majority is 3, so Sarah plus one relative isn't enough.
    assert.equal(confirmationState(v, ["sarah", "amina"]).confirmed, false);
    assert.equal(confirmationState(v, ["sarah", "amina", "david"]).confirmed, true);
  });

  it("confirms an edge between two unclaimed people by a majority of relatives", () => {
    // A grandparent couple, vouched for by their grandchildren.
    const v = { endpointClaimants: [], relativeClaimants: ["amina", "david", "sarah"] };
    assert.equal(confirmationState(v, ["amina"]).confirmed, false);
    assert.equal(confirmationState(v, ["amina", "david"]).confirmed, true);
  });

  it("caps what's needed at 3, so a large clan can still confirm", () => {
    assert.equal(neededConfirmations(20, 0), 3);
    assert.equal(neededConfirmations(4, 1), 3);
    assert.equal(neededConfirmations(3, 0), 2);
    assert.equal(neededConfirmations(1, 1), 2);
  });

  it("ignores confirmations from people who aren't voters", () => {
    const v = { endpointClaimants: [], relativeClaimants: ["amina", "david"] };
    const s = confirmationState(v, ["amina", "stranger"]);
    assert.equal(s.have, 1);
    assert.equal(s.confirmed, false);
  });

  it("counts a person once even if they are both an end and a relative", () => {
    const v = { endpointClaimants: ["amina"], relativeClaimants: ["amina", "david"] };
    assert.equal(confirmationState(v, ["amina", "david"]).voters.length, 2);
    assert.equal(confirmationState(v, ["amina", "david"]).confirmed, true);
  });
});

describe("removing a relationship", () => {
  it("lets the person at either end remove it, confirmed or not", () => {
    assert.equal(mayRemoveRelationship({ addedByUserId: "amina", confirmed: true }, ["sarah"], "sarah"), true);
  });

  it("lets whoever added it undo it only while it's unconfirmed", () => {
    assert.equal(mayRemoveRelationship({ addedByUserId: "amina", confirmed: false }, [], "amina"), true);
    assert.equal(mayRemoveRelationship({ addedByUserId: "amina", confirmed: true }, [], "amina"), false);
  });

  it("refuses everyone else", () => {
    assert.equal(mayRemoveRelationship({ addedByUserId: "amina", confirmed: false }, ["sarah"], "david"), false);
    assert.equal(mayRemoveRelationship({ addedByUserId: "amina", confirmed: false }, ["sarah"], null), false);
  });
});
