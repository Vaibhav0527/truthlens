import { pg, asDocument } from "../config/database.js";

export const apiKeyRepository = {
  listByUser: async (userId) =>
    (
      await pg.apiKey.findMany({
        where: { userId },
        omit: { keyHash: true },
        orderBy: { createdAt: "desc" },
      })
    ).map(asDocument),

  createWithLimit: (userId, { name, keyPrefix, keyHash }) =>
    pg.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
      if ((await tx.apiKey.count({ where: { userId, isActive: true } })) >= 5) return null;
      return tx.apiKey.create({ data: { userId, name, keyPrefix, keyHash } });
    }, { maxWait: 10000, timeout: 15000 }),

  revokeByIdAndUser: (id, userId) => pg.apiKey.deleteMany({ where: { id, userId } }),

  consumeQuotaAtomic: async (keyHash) => {
    const [row] = await pg.$queryRaw`
      UPDATE "ApiKey" SET
        "usageCount" = CASE WHEN "lastUsedAt"::date = (now() AT TIME ZONE 'UTC')::date
          THEN "usageCount" + 1 ELSE 1 END,
        "lastUsedAt" = now() AT TIME ZONE 'UTC',
        "updatedAt" = now() AT TIME ZONE 'UTC'
      WHERE "keyHash" = ${keyHash} AND "isActive" AND "dailyLimit" > 0
        AND ("lastUsedAt" IS NULL OR "lastUsedAt"::date <> (now() AT TIME ZONE 'UTC')::date OR "usageCount" < "dailyLimit")
      RETURNING "usageCount", "dailyLimit"`;
    return row || null;
  },

  findActiveByHash: (keyHash) =>
    pg.apiKey.findFirst({ where: { keyHash, isActive: true }, select: { id: true } }),
};
