import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { validateSignup, validateSignin, validateVerifyApiPayload } from "../validators/schemas.js";
import { verifyGoogleIdentity } from "../services/googleVerify.js";
import { cacheGet, cacheSet, cacheDel, cacheStatus } from "../services/cache.js";
import { errorHandler, notFoundHandler } from "../middlewares/errorHandler.js";

test("validators reject invalid signup, signin, and verify payloads", async (t) => {
  const app = express();
  app.use(express.json());
  app.post("/signup", validateSignup, (_req, res) => res.json({ ok: true }));
  app.post("/signin", validateSignin, (_req, res) => res.json({ ok: true }));
  app.post("/verify", validateVerifyApiPayload, (_req, res) => res.json({ ok: true }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  const server = app.listen(0, "127.0.0.1");
  await new Promise((res) => server.once("listening", res));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const r1 = await fetch(`${base}/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fullname: "A", email: "bad-email", password: "123" }),
  });
  assert.equal(r1.status, 400);

  const r2 = await fetch(`${base}/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fullname: "A", email: "a@example.com", password: "short" }),
  });
  assert.equal(r2.status, 400);

  const r3 = await fetch(`${base}/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: "ftp://invalid.com" }),
  });
  assert.equal(r3.status, 400);

  const r4 = await fetch(`${base}/unknown-route`);
  assert.equal(r4.status, 404);
});

test("google identity verification enforces idToken in production", async () => {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const res = await verifyGoogleIdentity({ fullname: "Spoof", email: "spoof@example.com" });
    assert.equal(res.ok, false);
    assert.equal(res.status, 401);
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test("cache service supports set, get, and delete in memory fallback mode", async () => {
  await cacheSet("phase1:test", { hello: "world" }, 60);
  const val = await cacheGet("phase1:test");
  assert.deepEqual(val, { hello: "world" });
  await cacheDel("phase1:test");
  assert.equal(await cacheGet("phase1:test"), null);
  assert.equal(cacheStatus().mode, "memory");
});
