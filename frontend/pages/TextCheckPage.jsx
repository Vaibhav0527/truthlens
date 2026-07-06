import { useState, useRef } from "react";
import { useLocation } from "react-router-dom";
import axios from "axios";
import Ic from "../icons";
import { useReveal } from "../hooks/useReveal";
import TiltCard from "../components/TiltCard";
import Btn from "../components/Btn";
import TrustGauge from "../components/TrustGauge";
import Scanner from "../components/Scanner";
import { API, verdictColor, verdictBg, verdictBorder, downloadReport, saveToHistory } from "../utils/factcheckHelpers";

const MODES = [
  { id: "claim", label: "CLAIM / TEXT" },
  { id: "url", label: "ARTICLE URL" },
  { id: "doc", label: "DOCUMENT" },
];

const TIER_COLORS = {
  "High Authority": "#10b981",
  "Established": "#60a5fa",
  "General Web": "#a78bfa",
};

// ─── TEXT / MULTI-AGENT / URL / DOC CHECK PAGE ───────────────────────────────
export default function TextCheckPage({ t, setPage }) {
  const story = useLocation().state?.story;
  const [mode, setMode] = useState(story ? "url" : "claim");
  const [claim, setClaim] = useState(story?.title || "");
  const [urlInput, setUrlInput] = useState(story?.url || "");
  const [docFile, setDocFile] = useState(null);
  const [extractedMeta, setExtractedMeta] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [agentSteps, setAgentSteps] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);
  const [rRef, rVis] = useReveal(0.04);

  const runStreamedClaimCheck = async (text) => {
    setAgentSteps([]);
    const response = await fetch(`${API}/fact-check/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ claim: text }),
    });
    if (!response.ok || !response.body) {
      const { data } = await axios.post(`${API}/fact-check`, { claim: text });
      return data;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalData = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() || "";

      for (const block of blocks) {
        const lines = block.split("\n");
        let eventName = "message";
        let dataLine = "";
        for (const ln of lines) {
          if (ln.startsWith("event:")) eventName = ln.slice(6).trim();
          if (ln.startsWith("data:")) dataLine += ln.slice(5).trim();
        }
        if (!dataLine) continue;
        try {
          const parsed = JSON.parse(dataLine);
          if (eventName === "step") {
            setAgentSteps((prev) => {
              const idx = prev.findIndex((s) => s.agent === parsed.agent);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = parsed;
                return next;
              }
              return [...prev, parsed];
            });
          } else if (eventName === "final") {
            finalData = parsed;
          }
        } catch {
          // Ignore malformed SSE chunk
        }
      }
    }
    return finalData;
  };

  const runCheck = async () => {
    setAnalyzing(true);
    setResult(null);
    setError(null);
    setExtractedMeta(null);
    setAgentSteps([]);

    try {
      if (mode === "claim") {
        if (!claim.trim()) return;
        const data = await runStreamedClaimCheck(claim.trim());
        if (!data) throw new Error("No verdict received from Multi-Agent pipeline");
        setResult(data);
        saveToHistory({
          input_type: "text",
          original_input: claim.trim(),
          verdict: data.verdict,
          confidence: data.confidence ?? 0,
          explanation: data.explanation || "",
          sources: data.sources || [],
        });
      } else if (mode === "url") {
        if (!urlInput.trim()) return;
        const { data } = await axios.post(`${API}/check-url`, { url: urlInput.trim() }, { timeout: 120000 });
        setExtractedMeta({ title: data.title, excerpt: data.excerpt, source: data.url });
        setResult(data.result);
        if (data.result?.agent_trace) setAgentSteps(data.result.agent_trace);
        if (data.result) {
          saveToHistory({
            input_type: "text",
            original_input: `[URL] ${data.title || urlInput.trim()} (${urlInput.trim()})`,
            verdict: data.result.verdict,
            confidence: data.result.confidence ?? 0,
            explanation: data.result.explanation || "",
            sources: data.result.sources || [],
          });
        }
      } else if (mode === "doc") {
        if (!docFile) return;
        const fd = new FormData();
        fd.append("file", docFile);
        const { data } = await axios.post(`${API}/check-document`, fd, {
          headers: { "Content-Type": "multipart/form-data" },
          timeout: 120000,
        });
        setExtractedMeta({ title: data.filename, excerpt: data.excerpt, source: `${data.char_count} chars` });
        setResult(data.result);
        if (data.result?.agent_trace) setAgentSteps(data.result.agent_trace);
        if (data.result) {
          saveToHistory({
            input_type: "text",
            original_input: `[DOC] ${data.filename}`,
            verdict: data.result.verdict,
            confidence: data.result.confidence ?? 0,
            explanation: data.result.explanation || "",
            sources: data.result.sources || [],
          });
        }
      }
    } catch (err) {
      setError(err.response?.data?.detail || err.message || "Verification failed");
    } finally {
      setAnalyzing(false);
    }
  };

  const canSubmit =
    (mode === "claim" && claim.trim()) ||
    (mode === "url" && urlInput.trim()) ||
    (mode === "doc" && docFile);

  const handleDownload = () => downloadReport({
    inputType: mode === "url" ? "Article URL" : mode === "doc" ? "Document" : "Text Claim",
    userInput: mode === "url" ? urlInput : mode === "doc" ? docFile?.name : claim,
    result,
    isAi: false,
  });

  return (
    <div className="responsive-grid-4" style={{ paddingTop: 84, minHeight: "100vh", display: "grid", gridTemplateColumns: "1fr 1fr", position: "relative", zIndex: 1 }}>

      {/* ───── LEFT: INPUT PANEL ───── */}
      <div className="responsive-section-padding responsive-panel-left" style={{ borderRight: `1px solid ${t.line}`, padding: "52px 48px", overflowY: "auto" }}>

        <button onClick={() => setPage("landing")} data-mag style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 14px", borderRadius: 8, border: `1px solid ${t.border}`, background: "transparent", color: t.muted, fontFamily: "'DM Mono',monospace", fontSize: 10, letterSpacing: ".08em", cursor: "pointer", transition: "all .25s", marginBottom: 20 }}>
          ← BACK
        </button>

        <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 54, letterSpacing: ".03em", color: t.text, lineHeight: .95, marginBottom: 10 }}>
          Multi-Agent<br />Fact Check
        </div>
        <p style={{ fontFamily: "'Space Grotesk',sans-serif", color: t.muted, fontSize: 15, marginBottom: 22, lineHeight: 1.5 }}>
          Claim analysis + live evidence search + citation checks
        </p>

        {/* Mode Switcher */}
        <div style={{ display: "flex", gap: 8, marginBottom: 18, flexWrap: "wrap" }}>
          {MODES.map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => { setMode(m.id); setError(null); }}
                style={{
                  padding: "8px 14px", borderRadius: 10,
                  background: active ? `${t.accent}20` : t.card,
                  border: `1px solid ${active ? t.accent : t.border}`,
                  color: active ? t.accent : t.muted,
                  fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700,
                  letterSpacing: ".08em", cursor: "pointer", transition: "all .2s",
                }}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {mode === "claim" && (
          <>
            <textarea
              value={claim} onChange={e => setClaim(e.target.value)}
              placeholder={'Enter a single claim or a multi-sentence paragraph...\n\nExample: "The Great Wall of China is visible from space, and Python was named after Monty Python."'}
              style={{
                width: "100%", height: 180, background: t.input, border: `1px solid ${t.border}`,
                borderRadius: 14, padding: "18px 20px", color: t.text, fontSize: 15, lineHeight: 1.7,
                resize: "vertical", outline: "none", fontFamily: "'Space Grotesk',sans-serif",
                boxSizing: "border-box", transition: "border-color .25s, box-shadow .25s",
              }}
            />

            <div style={{ marginTop: 14, marginBottom: 18 }}>
              <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.muted, letterSpacing: ".14em", marginBottom: 10, fontWeight: 700 }}>
                TRY A MULTI-CLAIM OR SAMPLE:
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {[
                  "The Great Wall of China is visible from space with the naked eye.",
                  "Python was named after Monty Python, and humans only use 10 percent of their brains.",
                  "Drinking 8 glasses of water daily is medically proven mandatory.",
                ].map((sample, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setClaim(sample)}
                    style={{
                      fontFamily: "'Space Grotesk',sans-serif", fontSize: 13,
                      padding: "8px 14px", borderRadius: 20,
                      background: t.card, border: `1px solid ${t.border}`,
                      color: t.muted, cursor: "pointer", textAlign: "left",
                    }}
                  >
                    "{sample.slice(0, 44)}..."
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {mode === "url" && (
          <div style={{ marginBottom: 20 }}>
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://www.bbc.com/news/..."
              style={{
                width: "100%", background: t.input, border: `1px solid ${t.border}`,
                borderRadius: 14, padding: "16px 18px", color: t.text, fontSize: 15,
                outline: "none", fontFamily: "'Space Grotesk',sans-serif", boxSizing: "border-box",
              }}
            />
            <p style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 13, color: t.muted, marginTop: 10 }}>
              Fetches the webpage, extracts key factual claims automatically, and verifies each against RAG + live sources.
            </p>
          </div>
        )}

        {mode === "doc" && (
          <div style={{ marginBottom: 20 }}>
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.md,.csv,.json,.pdf"
              onChange={(e) => setDocFile(e.target.files?.[0] || null)}
              style={{ display: "none" }}
            />
            <div
              onClick={() => fileRef.current?.click()}
              style={{
                border: `1.5px dashed ${t.border}`, borderRadius: 14, padding: "36px 20px",
                textAlign: "center", cursor: "pointer", background: t.card,
              }}
            >
              <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 12, color: t.accent, marginBottom: 6 }}>
                {docFile ? `SELECTED: ${docFile.name}` : "CLICK TO UPLOAD DOCUMENT (.TXT, .MD, .PDF)"}
              </div>
              <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 13, color: t.muted }}>
                Extracts claims from your document and runs the Multi-Agent verification pipeline
              </div>
            </div>
          </div>
        )}

        <Btn t={t} sz="lg" onClick={runCheck} disabled={!canSubmit || analyzing}
          style={{ width: "100%", justifyContent: "center", marginTop: 4 }}
          icon={<Ic.Search s={18} />}
        >
          {analyzing ? "Multi-Agent Pipeline Running…" : "Verify with Multi-Agent AI"}
        </Btn>

        {/* Live Agent Execution Trace */}
        {(analyzing || agentSteps.length > 0) && (
          <div style={{ marginTop: 22, padding: 16, borderRadius: 14, background: t.card, border: `1px solid ${t.border}` }}>
            <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.accent, letterSpacing: ".12em", marginBottom: 10, fontWeight: 700 }}>
              LIVE MULTI-AGENT TRACE
            </div>
            {analyzing && <Scanner t={t} />}
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: analyzing ? 12 : 0 }}>
              {agentSteps.map((s, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, fontSize: 12, fontFamily: "'DM Mono',monospace" }}>
                  <span style={{ color: s.status === "completed" ? "#10b981" : t.accent }}>
                    {s.status === "completed" ? "✓" : "●"} {s.agent}
                  </span>
                  <span style={{ color: t.muted, fontSize: 11, textAlign: "right" }}>
                    {s.detail}{s.duration_ms ? ` (${s.duration_ms}ms)` : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div style={{
            marginTop: 16, padding: "14px 18px", borderRadius: 10,
            background: "rgba(248,113,113,.08)", border: "1px solid rgba(248,113,113,.25)",
            display: "flex", alignItems: "flex-start", gap: 10,
          }}>
            <Ic.Alert s={16} />
            <span style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 14, color: "#f87171", lineHeight: 1.5 }}>{error}</span>
          </div>
        )}
      </div>

      {/* ───── RIGHT: RESULTS PANEL ───── */}
      <div ref={rRef} className="responsive-section-padding responsive-panel-right" style={{ padding: "52px 48px", overflowY: "auto", maxHeight: "calc(100vh - 68px)" }}>

        {!result && !analyzing && !error && (
          <div style={{ textAlign: "center", paddingTop: 100, color: t.faint }}>
            <Ic.Shield s={58} />
            <p style={{ marginTop: 18, fontFamily: "'Space Grotesk',sans-serif", fontSize: 17, lineHeight: 1.7 }}>
              Submit a claim, article URL, or document<br />to run the Multi-Agent + RAG pipeline
            </p>
          </div>
        )}

        {result && (
          <div>
            {extractedMeta && (
              <TiltCard t={t} style={{ padding: 18, marginBottom: 16 }}>
                <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.accent, letterSpacing: ".1em", marginBottom: 4 }}>
                  EXTRACTED CONTENT · {extractedMeta.source}
                </div>
                <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 15, fontWeight: 700, color: t.text, marginBottom: 6 }}>
                  {extractedMeta.title}
                </div>
                <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 13, color: t.muted, lineHeight: 1.5 }}>
                  {extractedMeta.excerpt}
                </div>
              </TiltCard>
            )}

            <TiltCard t={t} glow style={{
              padding: 28, marginBottom: 16,
              opacity: rVis ? 1 : 0, transform: rVis ? "translateY(0)" : "translateY(28px)",
              transition: "all .9s cubic-bezier(0.16,1,0.3,1)",
            }}>
              <TrustGauge score={result.confidence ?? 0} verdict={result.verdict} t={t} />
              {result.rag_hits?.length > 0 && (
                <div style={{
                  marginTop: 14, padding: "8px 12px", borderRadius: 10,
                  background: "rgba(16,185,129,.1)", border: "1px solid rgba(16,185,129,.3)",
                  fontFamily: "'DM Mono',monospace", fontSize: 11, color: "#10b981",
                  textAlign: "center",
                }}>
                  Related claims: {result.rag_hits.length} / lexical similarity {result.rag_hits[0].similarity}
                </div>
              )}
            </TiltCard>

            <TiltCard t={t} style={{ padding: 26, marginBottom: 16 }}>
              <h4 style={{
                fontFamily: "'Bebas Neue',sans-serif", fontSize: 24, letterSpacing: ".08em",
                color: t.text, marginBottom: 14, display: "flex", alignItems: "center", gap: 12,
              }}>
                VERDICT
                <span style={{
                  padding: "4px 14px", borderRadius: 20, fontSize: 12, fontWeight: 700,
                  fontFamily: "'DM Mono',monospace",
                  background: verdictBg(result.verdict, t),
                  color: verdictColor(result.verdict, t),
                  border: `1px solid ${verdictBorder(result.verdict, t)}`,
                }}>
                  {result.verdict?.toUpperCase()}
                </span>
              </h4>
              <p style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 15, color: t.text, lineHeight: 1.75, whiteSpace: "pre-wrap" }}>
                {result.explanation}
              </p>
            </TiltCard>

            {/* Claim-by-Claim Breakdown */}
            {result.claims_breakdown?.length > 1 && (
              <TiltCard t={t} style={{ padding: 24, marginBottom: 16 }}>
                <h4 style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 22, letterSpacing: ".08em", color: t.text, marginBottom: 14 }}>
                  CLAIM-BY-CLAIM BREAKDOWN ({result.claims_breakdown.length})
                </h4>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {result.claims_breakdown.map((cb, idx) => (
                    <div key={idx} style={{ padding: 14, borderRadius: 12, background: t.input, border: `1px solid ${t.border}` }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
                        <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.muted }}>CLAIM #{idx + 1}</span>
                        <span style={{
                          fontFamily: "'DM Mono',monospace", fontSize: 10, fontWeight: 700,
                          padding: "2px 8px", borderRadius: 6,
                          background: verdictBg(cb.verdict, t), color: verdictColor(cb.verdict, t),
                        }}>
                          {String(cb.verdict).toUpperCase()} · {cb.confidence}%
                        </span>
                      </div>
                      <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 14, fontWeight: 600, color: t.text, marginBottom: 4 }}>
                        {cb.claim}
                      </div>
                      <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 13, color: t.muted, lineHeight: 1.5 }}>
                        {cb.explanation}
                      </div>
                    </div>
                  ))}
                </div>
              </TiltCard>
            )}

            {/* Source Credibility + URLs */}
            {(result.source_scores?.length > 0 || result.sources?.length > 0) && (
              <TiltCard t={t} style={{ padding: 24, marginBottom: 16 }}>
                <h4 style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 22, letterSpacing: ".08em", color: t.text, marginBottom: 14 }}>
                  SOURCES & CREDIBILITY
                </h4>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {(result.source_scores?.length > 0
                    ? result.source_scores
                    : result.sources.map((u) => ({ url: u, tier: "General Web", score: 62 }))
                  ).map((src, i) => (
                    <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                      <a
                        href={src.url} target="_blank" rel="noopener noreferrer"
                        style={{ fontFamily: "'DM Mono',monospace", fontSize: 12, color: t.accent, wordBreak: "break-all", flex: "1 1 220px" }}
                      >
                        ↗ {src.url}
                      </a>
                      <span style={{
                        fontFamily: "'DM Mono',monospace", fontSize: 10, fontWeight: 700,
                        padding: "3px 8px", borderRadius: 6,
                        color: TIER_COLORS[src.tier] || t.accent,
                        border: `1px solid ${(TIER_COLORS[src.tier] || t.accent)}45`,
                        whiteSpace: "nowrap",
                      }}>
                        {src.tier} · {src.score}%
                      </span>
                    </div>
                  ))}
                </div>
              </TiltCard>
            )}

            <Btn t={t} sz="lg" icon={<Ic.Download s={18} />} onClick={handleDownload}
              style={{ width: "100%", justifyContent: "center", marginTop: 4 }}
            >
              Download Report (PDF)
            </Btn>
          </div>
        )}
      </div>
    </div>
  );
}
