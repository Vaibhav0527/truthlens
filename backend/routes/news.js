import express from "express";
import { pg } from "../config/database.js";
import isAuth from "../middlewares/isAuth.js";

const router = express.Router();
const source = process.env.PYTHON_API_URL || "http://127.0.0.1:8000";
let pending;
let refreshAfter = 0;
let delayed = [];

async function refreshFeed() {
  const response = await fetch(source + "/news", { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Error("Feed unavailable");
  const feed = await response.json();
  const fetchedAt = new Date(feed.updated * 1000);
  if (!feed.articles?.length || !Number.isFinite(fetchedAt.getTime())) throw Error("Empty feed");
  const rows = feed.articles.filter(a => /^https:\/\//.test(a.url) && a.url.length <= 1600);
  if (!rows.length) throw Error("No articles");
  await pg.$transaction(rows.map(({ url, title, topic, publisher, summary, published }) => {
    const fields = { title, topic, publisher, summary, published: new Date(published), fetchedAt };
    return pg.article.upsert({ where: { url }, create: { url, ...fields }, update: fields });
  }));
  delayed = feed.delayed || [];
  refreshAfter = Date.now() + 900000;
}

router.get("/", async (_req, res) => {
  if (Date.now() >= refreshAfter) {
    pending ??= refreshFeed().catch(() => {
      delayed = ["Latest update"];
      refreshAfter = Date.now() + 60000;
    }).finally(() => { pending = null; });
    await pending;
  }
  const articles = await pg.article.findMany({
    where: { published: { gte: new Date(Date.now() - 48 * 3600000) } },
    orderBy: { published: "desc" }, take: 100,
  });
  res.json({ articles, delayed, updated: Math.max(0, ...articles.map(a => a.fetchedAt.getTime())) / 1000 });
});

router.use("/bookmarks", isAuth);
router.get("/bookmarks", async (req, res) => {
  const rows = await pg.bookmark.findMany({ where: { userId: req.userId },
    include: { article: true }, orderBy: { createdAt: "desc" } });
  res.json({ articles: rows.map(row => row.article) });
});

router.put("/bookmarks", async (req, res) => {
  const url = req.body?.url;
  if (typeof url !== "string" || !await pg.article.findUnique({ where: { url }, select: { url: true } }))
    return res.status(404).json({ message: "Unknown article" });
  const key = { userId: req.userId, url };
  await pg.bookmark.createMany({ data: [key], skipDuplicates: true });
  res.sendStatus(204);
});

router.delete("/bookmarks", async (req, res) => {
  const url = req.body?.url;
  if (typeof url !== "string") return res.sendStatus(400);
  await pg.bookmark.deleteMany({ where: { userId: req.userId, url } });
  res.sendStatus(204);
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  res.status(503).json({ message: "News storage unavailable" });
});
export default router;
