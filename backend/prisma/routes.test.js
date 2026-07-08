import { registerHooks } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";

// Exercise real Express routing and JWT checks with a recording database double.
const calls = [];
globalThis.fixtureDb = {
  user: { findUnique: async ({where}) => ({id:where.id, fullname:"Example"}) },
  history: { deleteMany: async ({where}) => { calls.push(where); return {count:0}; } },
  article: { findUnique: async ({where}) => where.url === "https://example.com/" ? where : null },
  bookmark: {
    createMany: async ({data}) => calls.push(...data),
    deleteMany: async ({where}) => calls.push(where),
    findMany: async ({where}) => { calls.push(where); return []; },
  },
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "../prisma/client.js")
      return {shortCircuit:true, url:"data:text/javascript,export default globalThis.fixtureDb"};
    return next(specifier, context);
  }
});
process.env.JWT_SECRET = "test-only";
const app = express();
app.use(express.json());
for (const [path, file] of [["news","news"],["history","historyroutes"],["user","userroutes"]])
  app.use("/api/" + path, (await import("../routes/" + file + ".js")).default);

test("JWT routes constrain account reads, deletes and bookmarks", async t => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve,reject) => server.once("listening",resolve).once("error",reject));
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port + "/api/";
  const token = jwt.sign({userId:"alice"}, process.env.JWT_SECRET);
  function request(path, method="GET", body) {
    return fetch(base + path, { method, body: JSON.stringify(body), headers: {
      Authorization: "Bearer " + token, "Content-Type": "application/json"
    } });
  }
  const url = "https://example.com/";
  assert.equal((await fetch(base+"news/bookmarks")).status,401);
  assert.equal((await (await request("user/current")).json()).user._id,"alice");
  assert.equal((await request("news/bookmarks","PUT",{url:"unknown"})).status,404);
  assert.equal((await request("news/bookmarks","PUT",{url,userId:"bob"})).status,204);
  assert.equal((await request("news/bookmarks","DELETE",{url,userId:"bob"})).status,204);
  assert.equal((await request("news/bookmarks")).status,200);
  assert.equal((await request("history/report","DELETE")).status,404);
  assert.deepEqual(calls,[{userId:"alice",url},{userId:"alice",url},{userId:"alice"},{id:"report",userId:"alice"}]);
});
