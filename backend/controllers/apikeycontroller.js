import crypto from "crypto";
import fetch from "node-fetch";
import { pg, asDocument } from "../config/database.js";
import { cacheGet, cacheSet } from "../services/cache.js";

const PYTHON_API_URL = process.env.PYTHON_API_URL || "http://127.0.0.1:8000";

const hashKey = (rawKey) => crypto.createHash("sha256").update(rawKey).digest("hex");

export const listApiKeys = async (req, res) => {
  try {
    const keys = (await pg.apiKey.findMany({ where: { userId: req.userId },
      omit: { keyHash: true }, orderBy: { createdAt: "desc" } })).map(asDocument);
    return res.json({ success: true, keys });
  } catch (error) {
    return res.status(500).json({ success: false, message: "API request failed" });
  }
};

export const createApiKey = async (req, res) => {
  try {
    const name = (req.body?.name || "Default Key").trim().slice(0, 60);
    const randomHex = crypto.randomBytes(20).toString("hex");
    const rawKey = `tl_live_${randomHex}`;
    const keyPrefix = `${rawKey.slice(0, 14)}...${rawKey.slice(-4)}`;
    const keyHash = hashKey(rawKey);

    const doc = await pg.$transaction(async tx => {
      const userId = req.userId;
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
      if (await tx.apiKey.count({ where: { userId, isActive: true } }) >= 5) return null;
      return tx.apiKey.create({ data: { userId, name, keyPrefix, keyHash } });
    });
    if (!doc) return res.status(400).json({ success: false, message: "Maximum 5 active API keys allowed per account." });
    return res.status(201).json({
      success: true,
      rawKey,
      key: {
        _id: doc.id,
        name: doc.name,
        keyPrefix: doc.keyPrefix,
        usageCount: doc.usageCount,
        dailyLimit: doc.dailyLimit,
        isActive: doc.isActive,
        createdAt: doc.createdAt,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "API request failed" });
  }
};

export const revokeApiKey = async (req, res) => {
  try {
    const deleted = await pg.apiKey.deleteMany({ where: { id: req.params.id, userId: req.userId } });
    if (!deleted.count) {
      return res.status(404).json({ success: false, message: "API key not found" });
    }
    return res.json({ success: true, message: "API key revoked" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "API request failed" });
  }
};

// ─── ENTERPRISE PUBLIC API: POST /api/v1/verify ───────────────────────────────
export const verifyWithApiKey = async (req, res) => {
  try {
    const rawKey = req.headers["x-api-key"] || req.headers.authorization?.replace(/^Bearer\s+/i, "");
    if (!rawKey) {
      return res.status(401).json({ success: false, message: "Missing x-api-key header" });
    }

    const { claim, url } = req.body || {};
    if (!claim && !url) {
      return res.status(400).json({ success: false, message: "Provide either 'claim' or 'url' in request body" });
    }

    const keyHash = hashKey(String(rawKey).trim());
    const [keyDoc] = await pg.$queryRaw`
      UPDATE "ApiKey" SET
        "usageCount" = CASE WHEN "lastUsedAt"::date = (now() AT TIME ZONE 'UTC')::date
          THEN "usageCount" + 1 ELSE 1 END,
        "lastUsedAt" = now() AT TIME ZONE 'UTC', "updatedAt" = now() AT TIME ZONE 'UTC'
      WHERE "keyHash" = ${keyHash} AND "isActive" AND "dailyLimit" > 0
        AND ("lastUsedAt" IS NULL OR "lastUsedAt"::date <> (now() AT TIME ZONE 'UTC')::date OR "usageCount" < "dailyLimit")
      RETURNING "usageCount", "dailyLimit"`;
    if (!keyDoc) {
      const active = await pg.apiKey.findFirst({ where: { keyHash, isActive: true }, select: { id: true } });
      return res.status(active ? 429 : 401).json({ success: false,
        message: active ? "API key quota exceeded" : "Invalid or revoked API key" });
    }
    const cacheKey = `v1:verify:${crypto.createHash("sha256").update(String(url || claim).trim().toLowerCase()).digest("hex")}`;
    const cached = await cacheGet(cacheKey);
    if (cached) {
      return res.json({
        success: true,
        cached: true,
        requestId: crypto.randomUUID(),
        quota: {
          used: keyDoc.usageCount,
          limit: keyDoc.dailyLimit,
          remaining: Math.max(0, keyDoc.dailyLimit - keyDoc.usageCount),
        },
        data: cached,
      });
    }

    const endpoint = url ? `${PYTHON_API_URL}/check-url` : `${PYTHON_API_URL}/fact-check`;
    const payload = url ? { url } : { claim };

    const pyRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45000),
    });

    const data = await pyRes.json();
    if (!pyRes.ok) {
      return res.status(pyRes.status).json({ success: false, message: data?.detail || "Verification engine error" });
    }

    await cacheSet(cacheKey, data, 21600);

    return res.json({
      success: true,
      cached: false,
      requestId: crypto.randomUUID(),
      quota: {
        used: keyDoc.usageCount,
        limit: keyDoc.dailyLimit,
        remaining: Math.max(0, keyDoc.dailyLimit - keyDoc.usageCount),
      },
      data,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "API request failed" });
  }
};
