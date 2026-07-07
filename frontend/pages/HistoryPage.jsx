import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import Footer from "../components/Footer";
import { BACKEND, getAuthConfig, verdictColor, verdictBg, verdictBorder, downloadReport } from "../utils/factcheckHelpers";

const TYPE_TABS = [
  { id: "", label: "ALL" },
  { id: "text", label: "TEXT" },
  { id: "image", label: "IMAGE OCR" },
  { id: "voice", label: "VOICE" },
  { id: "ai_image", label: "AI DETECT" },
];

const TYPE_LABELS = {
  text: "TEXT CLAIM",
  image: "IMAGE OCR",
  voice: "VOICE CHECK",
  ai_image: "AI FORENSICS",
};

export default function HistoryPage({ t, setPage }) {
  const { userData, authChecked } = useSelector((state) => state.user);
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState(null);
  const [pageNum, setPageNum] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [stats, setStats] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const fetchHistory = useCallback(async () => {
    if (!userData) {
      setItems([]);
      setPagination({ page: 1, pages: 1, total: 0 });
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(pageNum), limit: "15" });
      if (typeFilter) params.set("type", typeFilter);
      if (search.trim()) params.set("search", search.trim());

      const [histRes, statsRes] = await Promise.all([
        axios.get(`${BACKEND}/api/history?${params.toString()}`, getAuthConfig()),
        axios.get(`${BACKEND}/api/history/stats`, getAuthConfig()).catch(() => ({ data: { stats: null } })),
      ]);
      setItems(histRes.data.data || []);
      setPagination(histRes.data.pagination || { page: 1, pages: 1, total: 0 });
      setStats(statsRes.data?.stats || null);
    } catch (err) {
      if (err.response?.status === 401) {
        setItems([]);
      } else {
        setError(err.response?.data?.message || "Failed to load verification history");
      }
    } finally {
      setLoading(false);
    }
  }, [pageNum, typeFilter, search, userData]);

  useEffect(() => {
    const timer = setTimeout(fetchHistory, 200);
    return () => clearTimeout(timer);
  }, [fetchHistory]);

  const handleDelete = async (id, e) => {
    e.stopPropagation();
    try {
      await axios.delete(`${BACKEND}/api/history/${id}`, getAuthConfig());
      setItems((prev) => prev.filter((item) => item._id !== id));
      setPagination((prev) => ({ ...prev, total: Math.max(0, prev.total - 1) }));
    } catch (err) {
      setError(err.response?.data?.message || "Failed to delete item");
    }
  };

  const handleClearAll = async () => {
    try {
      await axios.delete(`${BACKEND}/api/history`, getAuthConfig());
      setItems([]);
      setPagination({ page: 1, pages: 1, total: 0 });
    } catch (err) {
      setError(err.response?.data?.message || "Failed to clear history");
    }
  };

  const handleShareItem = (id, e) => {
    e.stopPropagation();
    const shareUrl = `${window.location.origin}/report/${id}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  const handleDownloadItem = (item, e) => {
    e.stopPropagation();
    const isAi = item.input_type === "ai_image";
    downloadReport({
      inputType: TYPE_LABELS[item.input_type] || item.input_type,
      userInput: item.original_input || "[No input recorded]",
      isAi,
      result: isAi
        ? {
            verdict: item.verdict,
            confidence_percentage: item.confidence,
            detailed_reasoning: item.explanation,
            visual_inconsistencies: item.visual_inconsistencies,
            ai_generation_indicators: item.ai_generation_indicators,
          }
        : {
            verdict: item.verdict,
            confidence: item.confidence,
            explanation: item.explanation,
            sources: item.sources,
          },
    });
  };

  return (
    <div style={{ paddingTop: 104, minHeight: "100vh", position: "relative", zIndex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ maxWidth: 1120, width: "100%", margin: "0 auto", padding: "24px 28px 64px", flex: 1, boxSizing: "border-box" }}>
        {/* Header */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 16, marginBottom: 28 }}>
          <div>
            <button
              onClick={() => setPage("landing")}
              data-mag
              style={{
                display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 14px",
                borderRadius: 8, border: `1px solid ${t.border}`, background: "transparent",
                color: t.muted, fontFamily: "'DM Mono',monospace", fontSize: 10, letterSpacing: ".08em",
                cursor: "pointer", transition: "all .25s", marginBottom: 16,
              }}
            >
              ← BACK
            </button>
            <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 52, letterSpacing: ".03em", color: t.text, lineHeight: .95 }}>
              VERIFICATION HISTORY
            </div>
            <p style={{ fontFamily: "'Space Grotesk',sans-serif", color: t.muted, fontSize: 14, marginTop: 8 }}>
              {userData
                ? `Signed in as ${userData.fullname || userData.email} · ${pagination.total} saved checks`
                : `Guest session · ${pagination.total} saved checks (Sign in to sync your personal history)`}
            </p>
          </div>

          {items.length > 0 && (
            <button
              onClick={handleClearAll}
              style={{
                padding: "9px 16px", borderRadius: 10,
                border: `1px solid ${t.lo}45`, background: `${t.lo}12`,
                color: t.lo, fontFamily: "'DM Mono',monospace", fontSize: 11,
                fontWeight: 700, letterSpacing: ".08em", cursor: "pointer",
              }}
            >
              CLEAR ALL
            </button>
          )}
        </div>

        {/* Analytics Dashboard Bar */}
        {userData && stats && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginBottom: 24 }}>
            {[
              { label: "TOTAL CHECKS", val: stats.total, color: t.text },
              { label: "AVG CONFIDENCE", val: `${stats.avgConfidence}%`, color: t.accent },
              { label: "VERIFIED TRUE", val: stats.byVerdict?.True || 0, color: "#10b981" },
              { label: "FALSE / MISLEADING", val: (stats.byVerdict?.False || 0) + (stats.byVerdict?.Misleading || 0), color: t.lo },
            ].map((card) => (
              <div key={card.label} style={{ background: t.card, border: `1px solid ${t.border}`, borderRadius: 14, padding: "14px 18px" }}>
                <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.muted, letterSpacing: ".1em", marginBottom: 6 }}>
                  {card.label}
                </div>
                <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 32, color: card.color, lineHeight: 1 }}>
                  {card.val}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Filter & Search Bar */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", marginBottom: 24 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {TYPE_TABS.map((tab) => {
              const active = typeFilter === tab.id;
              return (
                <button
                  key={tab.id || "all"}
                  onClick={() => { setTypeFilter(tab.id); setPageNum(1); }}
                  style={{
                    padding: "8px 14px", borderRadius: 10,
                    background: active ? `${t.accent}20` : t.card,
                    border: `1px solid ${active ? t.accent : t.border}`,
                    color: active ? t.accent : t.muted,
                    fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700,
                    letterSpacing: ".08em", cursor: "pointer", transition: "all .2s",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div style={{ position: "relative", minWidth: 260, flex: "0 1 320px" }}>
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPageNum(1); }}
              placeholder="Search claims, verdicts, or explanations..."
              style={{
                width: "100%", padding: "10px 14px", borderRadius: 10,
                background: t.input, border: `1px solid ${t.border}`,
                color: t.text, fontFamily: "'Space Grotesk',sans-serif", fontSize: 14,
                outline: "none", boxSizing: "border-box",
              }}
            />
          </div>
        </div>

        {error && (
          <div style={{ padding: 14, borderRadius: 12, background: `${t.lo}15`, border: `1px solid ${t.lo}40`, color: t.lo, marginBottom: 20, fontFamily: "'Space Grotesk',sans-serif", fontSize: 14 }}>
            {error}
          </div>
        )}

        {/* List */}
        {!authChecked ? (
          <div style={{ padding: 48, textAlign: "center", color: t.muted, fontFamily: "'DM Mono',monospace", fontSize: 12 }}>
            CHECKING SESSION...
          </div>
        ) : !userData ? (
          <div style={{
            padding: 56, textAlign: "center", borderRadius: 18,
            background: t.card, border: `1px solid ${t.border}`,
          }}>
            <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 32, color: t.text, letterSpacing: ".05em", marginBottom: 8 }}>
              SIGN IN TO VIEW YOUR HISTORY
            </div>
            <p style={{ fontFamily: "'Space Grotesk',sans-serif", color: t.muted, fontSize: 14, marginBottom: 22 }}>
              Your verification history is private to your account. Sign in to access your saved checks.
            </p>
            <button
              onClick={() => navigate("/login")}
              style={{
                padding: "10px 22px", borderRadius: 10,
                background: t.accent, color: "#fff", border: "none",
                fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700,
                letterSpacing: ".1em", cursor: "pointer",
              }}
            >
              SIGN IN
            </button>
          </div>
        ) : loading ? (
          <div style={{ padding: 48, textAlign: "center", color: t.muted, fontFamily: "'DM Mono',monospace", fontSize: 12 }}>
            LOADING VERIFICATION LOGS...
          </div>
        ) : items.length === 0 ? (
          <div style={{
            padding: 56, textAlign: "center", borderRadius: 18,
            background: t.card, border: `1px solid ${t.border}`,
          }}>
            <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 30, color: t.text, letterSpacing: ".05em", marginBottom: 8 }}>
              NO HISTORY FOUND
            </div>
            <p style={{ fontFamily: "'Space Grotesk',sans-serif", color: t.muted, fontSize: 14, marginBottom: 20 }}>
              Run a Text, Image OCR, Voice, or AI Detection check and it will appear here automatically.
            </p>
            <button
              onClick={() => setPage("factcheck")}
              style={{
                padding: "10px 20px", borderRadius: 10,
                background: t.accent, color: "#fff", border: "none",
                fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700,
                letterSpacing: ".1em", cursor: "pointer",
              }}
            >
              START A CHECK
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {items.map((item) => {
              const expanded = expandedId === item._id;
              const vColor = verdictColor(item.verdict, t);
              return (
                <div
                  key={item._id}
                  onClick={() => setExpandedId(expanded ? null : item._id)}
                  style={{
                    background: t.card,
                    border: `1px solid ${expanded ? t.accent + "60" : t.border}`,
                    borderRadius: 16,
                    padding: "18px 22px",
                    cursor: "pointer",
                    transition: "border-color .2s, transform .2s",
                  }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <span style={{
                        fontFamily: "'DM Mono',monospace", fontSize: 10, fontWeight: 700,
                        padding: "4px 10px", borderRadius: 6,
                        background: `${t.accent}18`, color: t.accent,
                        border: `1px solid ${t.accent}35`, letterSpacing: ".08em",
                      }}>
                        {TYPE_LABELS[item.input_type] || item.input_type}
                      </span>
                      <span style={{
                        fontFamily: "'DM Mono',monospace", fontSize: 10, fontWeight: 700,
                        padding: "4px 10px", borderRadius: 6,
                        background: verdictBg(item.verdict, t), color: vColor,
                        border: `1px solid ${verdictBorder(item.verdict, t)}`, letterSpacing: ".08em",
                      }}>
                        {String(item.verdict || "UNVERIFIED").toUpperCase()} · {item.confidence ?? 0}%
                      </span>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.faint }}>
                        {item.createdAt ? new Date(item.createdAt).toLocaleString() : ""}
                      </span>
                      <button
                        onClick={(e) => handleShareItem(item._id, e)}
                        title="Copy Public Share Link"
                        style={{
                          padding: "5px 10px", borderRadius: 8,
                          background: "transparent", border: `1px solid ${t.accent}45`,
                          color: t.accent, fontFamily: "'DM Mono',monospace", fontSize: 10,
                          cursor: "pointer",
                        }}
                      >
                        {copiedId === item._id ? "COPIED!" : "SHARE"}
                      </button>
                      <button
                        onClick={(e) => handleDownloadItem(item, e)}
                        title="Download PDF Report"
                        style={{
                          padding: "5px 10px", borderRadius: 8,
                          background: "transparent", border: `1px solid ${t.border}`,
                          color: t.muted, fontFamily: "'DM Mono',monospace", fontSize: 10,
                          cursor: "pointer",
                        }}
                      >
                        PDF
                      </button>
                      <button
                        onClick={(e) => handleDelete(item._id, e)}
                        title="Delete"
                        style={{
                          padding: "5px 10px", borderRadius: 8,
                          background: "transparent", border: `1px solid ${t.lo}40`,
                          color: t.lo, fontFamily: "'DM Mono',monospace", fontSize: 10,
                          cursor: "pointer",
                        }}
                      >
                        DEL
                      </button>
                    </div>
                  </div>

                  <div style={{
                    fontFamily: "'Space Grotesk',sans-serif", fontSize: 16, fontWeight: 600,
                    color: t.text, marginTop: 12, lineHeight: 1.45,
                  }}>
                    {item.original_input || "[No input text]"}
                  </div>

                  {expanded && (
                    <div style={{ marginTop: 16, paddingTop: 14, borderTop: `1px solid ${t.line}` }}>
                      {item.explanation && (
                        <div style={{ marginBottom: 12 }}>
                          <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.muted, letterSpacing: ".1em", marginBottom: 6 }}>
                            ANALYSIS
                          </div>
                          <p style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 14, color: t.text, lineHeight: 1.65, margin: 0 }}>
                            {item.explanation}
                          </p>
                        </div>
                      )}

                      {item.sources?.length > 0 && (
                        <div style={{ marginBottom: 12 }}>
                          <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.muted, letterSpacing: ".1em", marginBottom: 6 }}>
                            SOURCES
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            {item.sources.map((src, i) => (
                              <a
                                key={i}
                                href={src.startsWith("http") ? src : undefined}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 13, color: t.accent, wordBreak: "break-all" }}
                              >
                                {src}
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {(item.visual_inconsistencies?.length > 0 || item.ai_generation_indicators?.length > 0) && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                          {[...(item.visual_inconsistencies || []), ...(item.ai_generation_indicators || [])].map((ind, i) => (
                            <span
                              key={i}
                              style={{
                                fontFamily: "'Space Grotesk',sans-serif", fontSize: 12,
                                padding: "4px 10px", borderRadius: 8,
                                background: `${t.mid}15`, border: `1px solid ${t.mid}35`, color: t.text,
                              }}
                            >
                              {ind}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {pagination.pages > 1 && (
          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 12, marginTop: 28 }}>
            <button
              disabled={pageNum <= 1}
              onClick={() => setPageNum((p) => Math.max(1, p - 1))}
              style={{
                padding: "8px 14px", borderRadius: 8, border: `1px solid ${t.border}`,
                background: t.card, color: t.text, cursor: pageNum <= 1 ? "not-allowed" : "pointer",
                opacity: pageNum <= 1 ? 0.5 : 1, fontFamily: "'DM Mono',monospace", fontSize: 11,
              }}
            >
              PREV
            </button>
            <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 12, color: t.muted }}>
              PAGE {pagination.page} / {pagination.pages}
            </span>
            <button
              disabled={pageNum >= pagination.pages}
              onClick={() => setPageNum((p) => Math.min(pagination.pages, p + 1))}
              style={{
                padding: "8px 14px", borderRadius: 8, border: `1px solid ${t.border}`,
                background: t.card, color: t.text, cursor: pageNum >= pagination.pages ? "not-allowed" : "pointer",
                opacity: pageNum >= pagination.pages ? 0.5 : 1, fontFamily: "'DM Mono',monospace", fontSize: 11,
              }}
            >
              NEXT
            </button>
          </div>
        )}
      </div>
      <Footer />
    </div>
  );
}
