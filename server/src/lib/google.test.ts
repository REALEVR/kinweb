import test from "node:test";
import assert from "node:assert/strict";
import { decideGoogleSignIn, verifyGoogleCredential } from "./google";

test("a known Google account signs in, even if its email has changed", () => {
  assert.equal(decideGoogleSignIn({}, null), "SIGN_IN");
  assert.equal(decideGoogleSignIn({}, {}), "SIGN_IN");
});

test("a new Google account with an unused email gets a new account", () => {
  assert.equal(decideGoogleSignIn(null, null), "CREATE");
});

test("a password account with the same email is never taken over or shared", () => {
  assert.equal(decideGoogleSignIn(null, {}), "USE_PASSWORD");
});

test("a forged credential is refused", async () => {
  assert.equal(await verifyGoogleCredential("not.a.token"), null);
});
