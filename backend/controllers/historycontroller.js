import { pg, asDocument } from "../config/database.js";

const normalizeStringArray = (arr) => {
  if (!Array.isArray(arr)) return [];
  return arr.map((item) => {
    if (typeof item === "string") return item;
    if (item && typeof item === "object") return item.url || item.title || JSON.stringify(item);
    return String(item ?? "");
  }).filter(Boolean);
};

// ─── SAVE HISTORY ─────────────────────────────────────────────────────────────
export const saveHistory = async (req, res) => {
  try {
    const {
      input_type,
      original_input,
      verdict,
      confidence,
      explanation,
      sources,
      visual_inconsistencies,
      ai_generation_indicators,
    } = req.body;

    const userId = req.userId || null;

    const entryData = {
      userId: userId ? String(userId) : null,
      input_type: input_type || "text",
      original_input: String(original_input || "").slice(0, 5000),
      verdict: verdict || "Unverified",
      confidence: typeof confidence === "number" ? Math.min(100, Math.max(0, confidence)) : 0,
      explanation: String(explanation || "").slice(0, 10000),
      sources: normalizeStringArray(sources),
      visual_inconsistencies: normalizeStringArray(visual_inconsistencies),
      ai_generation_indicators: normalizeStringArray(ai_generation_indicators),
      createdAt: new Date().toISOString(),
    };

    const data = asDocument(await pg.history.create({ data: entryData }));
    return res.status(201).json({ success: true, data });
  } catch (error) {
    console.error("Save History Error:", error.message);
    return res.status(500).json({ success: false, message: "History request failed" });
  }
};

// ─── GET HISTORY ──────────────────────────────────────────────────────────────
export const getHistory = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const type = req.query.type;
    const search = req.query.search;
    const userId = req.userId || null;

    const where = { userId };
    if (type) where.input_type = String(type);
    if (search) where.OR = ["original_input", "explanation", "verdict"].map(field => ({
      [field]: { contains: String(search), mode: "insensitive" },
    }));
    const [total, rows] = await pg.$transaction([
      pg.history.count({ where }),
      pg.history.findMany({ where, orderBy: [{createdAt:"desc"}, {id:"desc"}],
        skip: (page - 1) * limit, take: limit }),
    ]);
    return res.json({ success: true, data: rows.map(asDocument),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 } });
  } catch (error) {
    console.error("Get History Error:", error.message);
    return res.status(500).json({ success: false, message: "History request failed" });
  }
};

// ─── DELETE HISTORY ───────────────────────────────────────────────────────────
export const deleteHistory = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId || null;

    const deleted = await pg.history.deleteMany({ where: { id, userId } });
    if (!deleted.count) return res.status(404).json({ success: false, message: "History item not found" });
    return res.json({ success: true, message: "History item deleted" });
  } catch (error) {
    console.error("Delete History Error:", error.message);
    return res.status(500).json({ success: false, message: "History request failed" });
  }
};

// ─── CLEAR HISTORY ────────────────────────────────────────────────────────────
export const clearHistory = async (req, res) => {
  try {
    const userId = req.userId || null;

    await pg.history.deleteMany({ where: { userId } });
    return res.json({ success: true, message: "History cleared" });
  } catch (error) {
    console.error("Clear History Error:", error.message);
    return res.status(500).json({ success: false, message: "History request failed" });
  }
};

// ─── HISTORY ANALYTICS STATS ──────────────────────────────────────────────────
export const getHistoryStats = async (req, res) => {
  try {
    const userId = req.userId || null;
    const docs = await pg.history.findMany({ where: { userId },
      select: { input_type: true, verdict: true, confidence: true } });
    const total = docs.length;
    const byType = {};
    const byVerdict = {};
    let confSum = 0;

    for (const d of docs) {
      byType[d.input_type] = (byType[d.input_type] || 0) + 1;
      const v = String(d.verdict || "Unverified");
      byVerdict[v] = (byVerdict[v] || 0) + 1;
      confSum += Number(d.confidence || 0);
    }

    return res.json({
      success: true,
      stats: {
        total,
        avgConfidence: total ? Math.round(confSum / total) : 0,
        byType,
        byVerdict,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "History request failed" });
  }
};

// ─── PUBLIC SHAREABLE REPORT ──────────────────────────────────────────────────
export const getPublicReport = async (req, res) => {
  try {
    const { id } = req.params;
    const doc = asDocument(await pg.history.findUnique({ where: { id }, omit: { userId: true } }));
    if (!doc) {
      return res.status(404).json({ success: false, message: "Report not found" });
    }
    return res.json({ success: true, report: doc });
  } catch (error) {
    return res.status(500).json({ success: false, message: "History request failed" });
  }
};
