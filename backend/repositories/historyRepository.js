import { pg, asDocument } from "../config/database.js";

export const historyRepository = {
  create: async (data) => asDocument(await pg.history.create({ data })),

  findPaginated: async ({ userId, type, search, page, limit }) => {
    const where = { userId };
    if (type) where.input_type = String(type);
    if (search) {
      where.OR = ["original_input", "explanation", "verdict"].map((field) => ({
        [field]: { contains: String(search), mode: "insensitive" },
      }));
    }
    const [total, rows] = await pg.$transaction([
      pg.history.count({ where }),
      pg.history.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { total, items: rows.map(asDocument) };
  },

  deleteByIdAndUser: (id, userId) => pg.history.deleteMany({ where: { id, userId } }),

  clearByUser: (userId) => pg.history.deleteMany({ where: { userId } }),

  getStatsByUser: (userId) =>
    pg.history.findMany({
      where: { userId },
      select: { input_type: true, verdict: true, confidence: true },
    }),

  findPublicById: async (id) =>
    asDocument(await pg.history.findUnique({ where: { id }, omit: { userId: true } })),
};
