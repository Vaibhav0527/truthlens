import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import axios from "axios";
import Footer from "../components/Footer";
import { BACKEND, verdictColor, verdictBg, verdictBorder, downloadReport } from "../utils/factcheckHelpers";

export default function SharedReportPage({ t, setPage }) {
  const { id } = useParams();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        const { data } = await axios.get(`${BACKEND}/api/history/public/${id}`);
        setReport(data.report);
      } catch (err) {
        setError(err.response?.data?.message || "Verification report not found");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [id]);

  const handleDownload = () => {
    if (!report) return;
    const isAi = report.input_type === "ai_image";
    downloadReport({
      inputType: report.input_type,
      userInput: report.original_input || "[Shared Report]",
      isAi,
      result: isAi
        ? {
            verdict: report.verdict,
            confidence_percentage: report.confidence,
            detailed_reasoning: report.explanation,
            visual_inconsistencies: report.visual_inconsistencies,
            ai_generation_indicators: report.ai_generation_indicators,
          }
        : {
            verdict: report.verdict,
            confidence: report.confidence,
            explanation: report.explanation,
            sources: report.sources,
          },
    });
  };

  return (
    <div style={{ paddingTop: 108, minHeight: "100vh", position: "relative", zIndex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ maxWidth: 860, width: "100%", margin: "0 auto", padding: "24px 28px 64px", flex: 1, boxSizing: "border-box" }}>
        <button
          onClick={() => setPage("landing")}
          style={{
            padding: "6px 14px", borderRadius: 8, border: `1px solid ${t.border}`,
            background: "transparent", color: t.muted, fontFamily: "'DM Mono',monospace",
            fontSize: 10, letterSpacing: ".08em", cursor: "pointer", marginBottom: 20,
          }}
        >
          ← BACK TO TRUTHLENS
        </button>

        {loading ? (
          <div style={{ padding: 48, textAlign: "center", color: t.muted, fontFamily: "'DM Mono',monospace" }}>
            LOADING SHARED REPORT...
          </div>
        ) : error ? (
          <div style={{ padding: 40, borderRadius: 16, background: t.card, border: `1px solid ${t.border}`, textAlign: "center", color: t.lo }}>
            {error}
          </div>
        ) : report && (
          <div style={{ background: t.card, border: `1px solid ${t.border}`, borderRadius: 18, padding: 32 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 18 }}>
              <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.accent, letterSpacing: ".1em" }}>
                PUBLIC VERIFICATION REPORT · {String(report.input_type || "").toUpperCase()}
              </span>
              <span style={{
                fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700,
                padding: "5px 12px", borderRadius: 8,
                background: verdictBg(report.verdict, t), color: verdictColor(report.verdict, t),
                border: `1px solid ${verdictBorder(report.verdict, t)}`,
              }}>
                {String(report.verdict).toUpperCase()} · {report.confidence ?? 0}%
              </span>
            </div>

            <h2 style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 22, fontWeight: 700, color: t.text, marginBottom: 18, lineHeight: 1.4 }}>
              {report.original_input}
            </h2>

            <p style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 15, color: t.text, lineHeight: 1.75, marginBottom: 22 }}>
              {report.explanation}
            </p>

            {report.sources?.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.muted, letterSpacing: ".1em", marginBottom: 8 }}>
                  SOURCES
                </div>
                {report.sources.map((s, i) => (
                  <div key={i} style={{ marginBottom: 4 }}>
                    <a href={s} target="_blank" rel="noreferrer" style={{ fontFamily: "'DM Mono',monospace", fontSize: 12, color: t.accent, wordBreak: "break-all" }}>
                      ↗ {s}
                    </a>
                  </div>
                ))}
              </div>
            )}

            <button
              onClick={handleDownload}
              style={{
                padding: "10px 20px", borderRadius: 10, background: t.accent,
                color: "#fff", border: "none", fontFamily: "'DM Mono',monospace",
                fontSize: 11, fontWeight: 700, letterSpacing: ".1em", cursor: "pointer",
              }}
            >
              DOWNLOAD PDF REPORT
            </button>
          </div>
        )}
      </div>
      <Footer />
    </div>
  );
}
