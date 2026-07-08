import test from "node:test";
import assert from "node:assert/strict";
import { transform, validate } from "./transform.js";

const base = { _id: "abc", createdAt: new Date("2026-01-01") };
const user = transform("user", { ...base, email: " A@EXAMPLE.com ", password: "existing-hash",
  resetOtp: "old", isOtpVerified: true, __v: 1 });
test("preserves identity and hash but invalidates reset sessions", () => {
  assert.equal(user.id, "abc");
  assert.equal(user.email, "a@example.com");
  assert.equal(user.password, "existing-hash");
  assert.equal(user.resetOtp, undefined);
  assert.equal(user.isOtpVerified, undefined);
});
test("references become strings, historical timestamps survive", () => {
  const history = transform("history", { ...base, userId: { toString: () => "abc" } });
  assert.equal(history.userId, "abc");
  assert.equal(history.updatedAt, base.createdAt);
  validate({ user: [user], history: [history], apiKey: [] });
});
test("orphaned rows stop import", () => {
  assert.throws(() => validate({user:[user], apiKey:[{userId:"bad"}]}), /owner/);
});
test("normalized duplicate accounts stop import", () => {
  assert.throws(() => validate({user:[user, {...user, id:"2"}], apiKey:[]}), /Duplicate/);
});
