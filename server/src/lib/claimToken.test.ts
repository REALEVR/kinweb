import { describe, it } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { signInvite, verifyInvite } from "./claimToken";
import { signToken, verifyToken } from "./auth";
import { env } from "./env";

describe("claim invites", () => {
  it("round-trips", () => {
    const r = verifyInvite(signInvite({ personId: "p1", invitedBy: "u1" }));
    assert.deepEqual(r, { ok: true, invite: { personId: "p1", invitedBy: "u1" } });
  });

  it("refuses a login token as an invite", () => {
    assert.equal(verifyInvite(signToken({ userId: "u1" })).ok, false);
  });

  it("can't be used as a login token", () => {
    const t = signInvite({ personId: "p1", invitedBy: "u1" });
    const asLogin = verifyToken(t);
    assert.equal(asLogin?.userId, undefined);
  });

  it("refuses a tampered or forged invite", () => {
    const t = signInvite({ personId: "p1", invitedBy: "u1" });
    assert.equal(verifyInvite(t.slice(0, -2) + "xx").ok, false);
    const forged = jwt.sign({ p: "p2", by: "u1", purpose: "kinweb-claim-invite" }, env.jwtSecret);
    assert.equal(verifyInvite(forged).ok, false);
  });

  it("reports an expired invite as expired", () => {
    const old = jwt.sign(
      { p: "p1", by: "u1", purpose: "kinweb-claim-invite", exp: Math.floor(Date.now() / 1000) - 10 },
      `${env.jwtSecret}:kinweb-claim-invite`
    );
    assert.deepEqual(verifyInvite(old), { ok: false, reason: "expired" });
  });
});
