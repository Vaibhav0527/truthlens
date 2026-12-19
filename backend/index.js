import crypto from "crypto";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import "dotenv/config";
import cookieParser from "cookie-parser";
import connectDB, { pg } from "./config/database.js";
import newsRouter from "./routes/news.js";
import authRouter from "./routes/authroutes.js";
import userRouter from "./routes/userroutes.js";
import historyRouter from "./routes/historyroutes.js";
import uploadRouter from "./routes/uploadroutes.js";
import apiKeyRouter from "./routes/apikeyroutes.js";
import jobsRouter from "./routes/jobs.js";
import { verifyWithApiKey } from "./controllers/apikeycontroller.js";
import { authLimiter, v1ApiLimiter } from "./middlewares/rateLimiter.js";
import { validateVerifyApiPayload } from "./validators/schemas.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorHandler.js";
import { cacheStatus } from "./services/cache.js";
import { logger } from "./utils/logger.js";

process.on("unhandledRejection", (reason) => {
  logger.error("unhandled_rejection", { error: reason?.message || String(reason) });
});

process.on("uncaughtException", (error) => {
  logger.error("uncaught_exception", { error: error.message });
});

const app = express();
const port = process.env.PORT || 4000;

const allowedOrigins = (
  process.env.CORS_ORIGINS ||
  "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"
)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(
  cors({
    origin(origin, cb) {
      if (!origin || allowedOrigins.includes(origin) || process.env.NODE_ENV !== "production") {
        return cb(null, true);
      }
      return cb(new Error("Not allowed by CORS"));
    },
    credentials: true,
  })
);
app.use(cookieParser());

app.use((req, res, next) => {
  req.requestId = req.headers["x-request-id"] || crypto.randomUUID();
  res.setHeader("x-request-id", req.requestId);
  next();
});

try {
  await connectDB();
} catch {
  logger.error("postgres_startup_failed");
  process.exit(1);
}

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "truthsearch-node", uptime: Math.round(process.uptime()) });
});

app.get("/ready", async (_req, res) => {
  try {
    await pg.$queryRaw`SELECT 1`;
    res.json({ ok: true, db: "connected", cache: cacheStatus() });
  } catch (err) {
    res.status(503).json({ ok: false, db: "disconnected", error: err.message });
  }
});

app.use("/api/news", newsRouter);
app.use("/api/auth", authLimiter, authRouter);
app.use("/api/user", userRouter);
app.use("/api/history", historyRouter);
app.use("/api/u", uploadRouter);
app.use("/api/keys", apiKeyRouter);
app.use("/api/jobs", jobsRouter);
app.post("/api/v1/verify", v1ApiLimiter, validateVerifyApiPayload, verifyWithApiKey);

app.get("/", (_req, res) => {
  res.send("API WORKING");
});

app.use(notFoundHandler);
app.use(errorHandler);

const server = app.listen(port, () => logger.info("server_started", { port }));

async function shutdown(signal) {
  logger.info("shutdown_started", { signal });
  server.close(async () => {
    try {
      await pg.$disconnect();
    } catch {
      // ignore disconnect error during shutdown
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
