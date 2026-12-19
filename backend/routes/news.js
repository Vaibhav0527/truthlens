import express from "express";
import { pg } from "../config/database.js";
import isAuth from "../middlewares/isAuth.js";
import { cacheGet, cacheSet, cacheDelPrefix } from "../services/cache.js";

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
  const rows = feed.articles.filter((a) => /^https:\/\//.test(a.url) && a.url.length <= 1600);
  if (!rows.length) throw Error("No articles");
  await pg.$transaction(
    rows.map(({ url, title, topic, publisher, summary, published }) => {
      const fields = { title, topic, publisher, summary, published: new Date(published), fetchedAt };
      return pg.article.upsert({ where: { url }, create: { url, ...fields }, update: fields });
    })
  );
  delayed = feed.delayed || [];
  refreshAfter = Date.now() + 900000;
  await cacheDelPrefix("news:feed:");
}

router.get("/", async (req, res) => {
  if (Date.now() >= refreshAfter) {
    pending ??= refreshFeed()
      .catch(() => {
        delayed = ["Latest update"];
        refreshAfter = Date.now() + 60000;
      })
      .finally(() => {
        pending = null;
      });
    await pending;
  }

  const topic = req.query.topic ? String(req.query.topic).trim() : "";
  const search = req.query.q ? String(req.query.q).trim() : "";
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 100));

  const cacheKey = `news:feed:${topic}:${search}:${page}:${limit}`;
  const cached = await cacheGet(cacheKey);
  if (cached) return res.json(cached);

  const where = {
    published: { gte: new Date(Date.now() - 48 * 3600000) },
    ...(topic ? { topic } : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: "insensitive" } },
            { summary: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, articles] = await pg.$transaction([
    pg.article.count({ where }),
    pg.article.findMany({
      where,
      orderBy: { published: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  const payload = {
    articles,
    delayed,
    updated: Math.max(0, ...articles.map((a) => a.fetchedAt.getTime())) / 1000,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  };
  await cacheSet(cacheKey, payload, 180);
  res.json(payload);
});

// ─── BOOKMARKS ────────────────────────────────────────────────────────────────
router.use("/bookmarks", isAuth);
router.get("/bookmarks", async (req, res) => {
  const rows = await pg.bookmark.findMany({
    where: { userId: req.userId },
    include: { article: true },
    orderBy: { createdAt: "desc" },
  });
  res.json({ articles: rows.map((row) => row.article) });
});

router.put("/bookmarks", async (req, res) => {
  const url = req.body?.url;
  if (typeof url !== "string" || !(await pg.article.findUnique({ where: { url }, select: { url: true } })))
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

// ─── CROSS-DEVICE READING HISTORY ─────────────────────────────────────────────
router.use("/history", isAuth);
router.get("/history", async (req, res) => {
  const rows = await pg.readingHistory.findMany({
    where: { userId: req.userId },
    include: { article: true },
    orderBy: { readAt: "desc" },
    take: 50,
  });
  res.json({ articles: rows.map((r) => ({ ...r.article, readAt: r.readAt })) });
});

router.post("/history", async (req, res) => {
  const url = req.body?.url;
  if (typeof url !== "string" || !(await pg.article.findUnique({ where: { url }, select: { url: true } })))
    return res.status(404).json({ message: "Unknown article" });
  await pg.readingHistory.upsert({
    where: { userId_url: { userId: req.userId, url } },
    create: { userId: req.userId, url },
    update: { readAt: new Date() },
  });
  res.sendStatus(204);
});

// ─── USER NEWS PREFERENCES ────────────────────────────────────────────────────
router.use("/preferences", isAuth);
router.get("/preferences", async (req, res) => {
  const pref = await pg.userPreference.findUnique({ where: { userId: req.userId } });
  res.json({
    preferredTopics: pref?.preferredTopics || [],
    digestEnabled: pref?.digestEnabled || false,
    language: pref?.language || "en",
  });
});

router.put("/preferences", async (req, res) => {
  const preferredTopics = Array.isArray(req.body?.preferredTopics)
    ? req.body.preferredTopics.map(String).slice(0, 10)
    : [];
  const digestEnabled = Boolean(req.body?.digestEnabled);
  const language = String(req.body?.language || "en").slice(0, 10);
  const pref = await pg.userPreference.upsert({
    where: { userId: req.userId },
    create: { userId: req.userId, preferredTopics, digestEnabled, language },
    update: { preferredTopics, digestEnabled, language },
  });
  res.json({ success: true, preferences: pref });
});

// ─── INTELLIGENT NEWS PROXIES (CLUSTERS, TRENDING, BRIEFING, COMPARE, RECOMMEND)
router.get("/clusters", async (_req, res) => {
  const r = await fetch(source + "/news/clusters", { signal: AbortSignal.timeout(15000) });
  if (!r.ok) return res.status(r.status).json({ message: "Clustering unavailable" });
  res.json(await r.json());
});

router.get("/trending", async (_req, res) => {
  const r = await fetch(source + "/news/trending", { signal: AbortSignal.timeout(15000) });
  if (!r.ok) return res.status(r.status).json({ message: "Trending unavailable" });
  res.json(await r.json());
});

router.post("/briefing", async (req, res) => {
  const articles = Array.isArray(req.body?.articles) && req.body.articles.length
    ? req.body.articles
    : await pg.article.findMany({ orderBy: { published: "desc" }, take: 12 });
  const r = await fetch(source + "/news/briefing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ articles }),
    signal: AbortSignal.timeout(25000),
  });
  if (!r.ok) return res.status(r.status).json({ message: "Briefing unavailable" });
  res.json(await r.json());
});

router.post("/compare", async (req, res) => {
  const r = await fetch(source + "/news/compare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ articles: req.body?.articles || [] }),
    signal: AbortSignal.timeout(25000),
  });
  if (!r.ok) return res.status(r.status).json({ message: "Comparison unavailable" });
  res.json(await r.json());
});

router.get("/recommendations", isAuth, async (req, res) => {
  const [pref, historyRows, articles] = await Promise.all([
    pg.userPreference.findUnique({ where: { userId: req.userId } }),
    pg.readingHistory.findMany({ where: { userId: req.userId }, include: { article: true }, orderBy: { readAt: "desc" }, take: 15 }),
    pg.article.findMany({ where: { published: { gte: new Date(Date.now() - 48 * 3600000) } }, orderBy: { published: "desc" }, take: 60 }),
  ]);
  const r = await fetch(source + "/news/recommend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      articles,
      preferred_topics: pref?.preferredTopics || [],
      history_texts: historyRows.map((h) => `${h.article.title}. ${h.article.summary}`),
      top_k: 15,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) return res.status(r.status).json({ message: "Recommendations unavailable" });
  res.json(await r.json());
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  res.status(503).json({ message: "News storage unavailable" });
});

export default router;
