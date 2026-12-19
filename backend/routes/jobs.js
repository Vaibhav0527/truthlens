import crypto from "crypto";
import express from "express";
import fetch from "node-fetch";
import isAuth from "../middlewares/isAuth.js";
import { pg } from "../config/database.js";

const router = express.Router();
const PYTHON_API_URL = process.env.PYTHON_API_URL || "http://127.0.0.1:8000";

function internalHeaders(userId) {
  const token = process.env.INTERNAL_SERVICE_TOKEN;
  return {
    "Content-Type": "application/json",
    "x-user-id": String(userId),
    ...(token ? { "x-service-token": token } : {}),
  };
}

router.use(isAuth);

router.get("/", async (req, res) => {
  const jobs = await pg.backgroundJob.findMany({
    where: { userId: req.userId },
    orderBy: { createdAt: "desc" },
    take: 25,
  });
  res.json({ success: true, jobs });
});

router.post("/:type", async (req, res) => {
  const taskType = req.params.type;
  if (!["fact-check", "check-url"].includes(taskType)) {
    return res.status(400).json({ success: false, message: "Unsupported job type" });
  }

  const rawInput = String(req.body?.claim || req.body?.url || "").trim();
  if (!rawInput) {
    return res.status(400).json({ success: false, message: "Missing claim or url payload" });
  }
  const dedupKey = crypto.createHash("sha256").update(`${req.userId}:${taskType}:${rawInput.toLowerCase()}`).digest("hex");

  // User-scoped PostgreSQL deduplication (survives service restarts)
  const existing = await pg.backgroundJob.findFirst({
    where: {
      userId: req.userId,
      taskType: taskType.replace("-", "_"),
      status: { in: ["queued", "running", "completed"] },
      payload: { path: ["dedupKey"], equals: dedupKey },
    },
    orderBy: { createdAt: "desc" },
  });
  if (existing) {
    return res.status(202).json({ success: true, deduplicated: true, job: existing });
  }

  const pyRes = await fetch(`${PYTHON_API_URL}/jobs/${taskType}`, {
    method: "POST",
    headers: internalHeaders(req.userId),
    body: JSON.stringify(req.body || {}),
    signal: AbortSignal.timeout(15000),
  });
  const pyJob = await pyRes.json();
  if (!pyRes.ok) {
    return res.status(pyRes.status).json({ success: false, message: pyJob?.detail || "Job enqueue failed" });
  }

  const job = await pg.backgroundJob.upsert({
    where: { id: pyJob.job_id },
    create: {
      id: pyJob.job_id,
      userId: req.userId,
      taskType: pyJob.task_type || taskType.replace("-", "_"),
      status: pyJob.status || "queued",
      payload: { ...(req.body || {}), dedupKey },
    },
    update: {
      status: pyJob.status || "queued",
      result: pyJob.result ?? undefined,
      error: pyJob.error ?? undefined,
    },
  });

  return res.status(202).json({
    success: true,
    deduplicated: Boolean(pyJob.deduplicated),
    job,
  });
});

router.get("/:id", async (req, res) => {
  const job = await pg.backgroundJob.findFirst({
    where: { id: req.params.id, userId: req.userId },
  });
  if (!job) {
    return res.status(404).json({ success: false, message: "Job not found" });
  }

  if (job.status === "queued" || job.status === "running") {
    try {
      const pyRes = await fetch(`${PYTHON_API_URL}/jobs/${job.id}`, {
        headers: internalHeaders(req.userId),
        signal: AbortSignal.timeout(8000),
      });
      if (pyRes.ok) {
        const pyJob = await pyRes.json();
        const updated = await pg.backgroundJob.update({
          where: { id: job.id },
          data: {
            status: pyJob.status || job.status,
            result: pyJob.result ?? undefined,
            error: pyJob.error ?? undefined,
          },
        });
        return res.json({ success: true, job: updated });
      }
    } catch {
      // Return last persisted DB status if worker is restarting
    }
  }

  return res.json({ success: true, job });
});

export default router;
