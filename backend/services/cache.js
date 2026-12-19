import { logger } from "../utils/logger.js";

const memoryStore = new Map();
const MAX_MEM_ENTRIES = 500;
let redisClient = null;
let redisMode = "memory";

async function initRedis() {
  const url = process.env.REDIS_URL;
  if (!url) return;
  try {
    const { default: Redis } = await import("ioredis");
    const client = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
    });
    client.on("error", (err) => {
      if (redisMode === "redis") {
        logger.warn("redis_error_fallback_memory", { error: err.message });
      }
      redisMode = "memory";
    });
    await client.connect();
    await client.ping();
    redisClient = client;
    redisMode = "redis";
    logger.info("redis_connected");
  } catch (err) {
    logger.warn("redis_unavailable_using_memory", { error: err.message });
    redisClient = null;
    redisMode = "memory";
  }
}

initRedis().catch(() => {});

export async function cacheGet(key) {
  if (redisClient && redisMode === "redis") {
    try {
      const raw = await redisClient.get(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      // fallback to memory
    }
  }
  const hit = memoryStore.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    memoryStore.delete(key);
    return null;
  }
  return hit.value;
}

export async function cacheSet(key, value, ttlSeconds = 300) {
  if (redisClient && redisMode === "redis") {
    try {
      await redisClient.set(key, JSON.stringify(value), "EX", ttlSeconds);
      return;
    } catch {
      // fallback to memory
    }
  }
  if (memoryStore.size >= MAX_MEM_ENTRIES) {
    const oldestKey = memoryStore.keys().next().value;
    if (oldestKey) memoryStore.delete(oldestKey);
  }
  memoryStore.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export async function cacheDel(key) {
  memoryStore.delete(key);
  if (redisClient && redisMode === "redis") {
    try {
      await redisClient.del(key);
    } catch {
      // ignore
    }
  }
}

export async function cacheDelPrefix(prefix) {
  for (const k of memoryStore.keys()) {
    if (k.startsWith(prefix)) memoryStore.delete(k);
  }
  if (redisClient && redisMode === "redis") {
    try {
      const keys = await redisClient.keys(`${prefix}*`);
      if (keys.length) await redisClient.del(...keys);
    } catch {
      // ignore
    }
  }
}

export function cacheStatus() {
  return { mode: redisMode, memoryEntries: memoryStore.size };
}
