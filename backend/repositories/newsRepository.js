import { pg } from "../config/database.js";

export const newsRepository = {
  upsertArticles: (rows, fetchedAt) =>
    pg.$transaction(
      rows.map(({ url, title, topic, publisher, summary, published }) => {
        const fields = { title, topic, publisher, summary, published: new Date(published), fetchedAt };
        return pg.article.upsert({ where: { url }, create: { url, ...fields }, update: fields });
      })
    ),

  findRecentArticles: async ({ topic, search, page = 1, limit = 25 }) => {
    const where = {
      published: { gte: new Date(Date.now() - 48 * 3600000) },
      ...(topic ? { topic: String(topic) } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: String(search), mode: "insensitive" } },
              { summary: { contains: String(search), mode: "insensitive" } },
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
    return { total, articles };
  },

  articleExists: (url) => pg.article.findUnique({ where: { url }, select: { url: true } }),

  getBookmarks: (userId) =>
    pg.bookmark.findMany({
      where: { userId },
      include: { article: true },
      orderBy: { createdAt: "desc" },
    }),

  addBookmark: (userId, url) =>
    pg.bookmark.createMany({ data: [{ userId, url }], skipDuplicates: true }),

  removeBookmark: (userId, url) => pg.bookmark.deleteMany({ where: { userId, url } }),

  upsertReadingHistory: (userId, url) =>
    pg.readingHistory.upsert({
      where: { userId_url: { userId, url } },
      create: { userId, url },
      update: { readAt: new Date() },
    }),

  getReadingHistory: (userId, limit = 50) =>
    pg.readingHistory.findMany({
      where: { userId },
      include: { article: true },
      orderBy: { readAt: "desc" },
      take: limit,
    }),

  getPreference: (userId) => pg.userPreference.findUnique({ where: { userId } }),

  upsertPreference: (userId, data) =>
    pg.userPreference.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    }),
};
