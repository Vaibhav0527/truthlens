import { useState, useRef, useEffect } from "react";
import axios from "axios";
import Ic from "../icons";
import { useReveal } from "../hooks/useReveal";
import TiltCard from "../components/TiltCard";
import Btn from "../components/Btn";
import TrustGauge from "../components/TrustGauge";
import Scanner from "../components/Scanner";
import { API, downloadReport, LOADING_STEPS, saveToHistory } from "../utils/factcheckHelpers";
import Footer from "../components/Footer";

// Helper to convert base64 data URI to a File object
function dataURItoFile(dataURI, filename = "preloaded.png") {
  const arr = dataURI.split(",");
  const mime = arr[0].match(/:(.*?);/)[1];
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new File([u8arr], filename, { type: mime });
}

// ─── AI DETECT PAGE (POWERED BY CV FORENSICS & LLM MULTIMODAL) ───────────────
export default function AIDetectPage({ t, setPage }) {
  const [img, setImg] = useState(null);
  const [imgFile, setImgFile] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [activeForensicTab, setActiveForensicTab] = useState("ela");
  const fileRef = useRef(null);
  const [rRef, rVis] = useReveal(0.04);

  // Check if an image was transferred from CV Studio
  useEffect(() => {
    const preloaded = sessionStorage.getItem("truthlens_preloaded_img");
    if (preloaded) {
      setImg(preloaded);
      try {
        const fileObj = dataURItoFile(preloaded, "studio_image.png");
        setImgFile(fileObj);
      } catch (e) {
        console.error("Failed to parse preloaded image file:", e);
      }
      sessionStorage.removeItem("truthlens_preloaded_img");
    }
  }, []);

  const handleFile = (e) => {
    const f = e.target.files[0];
    if (f) {
      setImg(URL.createObjectURL(f));
      setImgFile(f);
      setResult(null);
      setError(null);
    }
  };

  const runAiDetect = async () => {
    if (!imgFile) return;
    setAnalyzing(true);
    setResult(null);
    setError(null);

    try {
      const fd = new FormData();
      fd.append("file", imgFile);
      const { data } = await axios.post(`${API}/detect-ai-image`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 120000,
      });
      setResult(data);
      saveToHistory({
        input_type: "ai_image",
        original_input: imgFile.name || "[AI Image Detection]",
        verdict: data.verdict || "Uncertain",
        confidence: data.confidence_percentage ?? 0,
        explanation: data.detailed_reasoning || "",
        visual_inconsistencies: data.visual_inconsistencies || [],
        ai_generation_indicators: data.ai_generation_indicators || [],
      });
    } catch (err) {
      setError(err.response?.data?.detail || err.message || "AI detection failed");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDownload = () => downloadReport({
    inputType: "AI Image Detection & CV Forensics",
    userInput: "[Image uploaded for AI detection & Computer Vision forensic suite]",
    result,
    isAi: true,
  });

  return (
    <div className="responsive-grid-4" style={{ paddingTop: 84, minHeight: "100vh", display: "grid", gridTemplateColumns: "1fr 1fr", position: "relative", zIndex: 1 }}>

      {/* ───── LEFT: INPUT PANEL ───── */}
      <div className="responsive-section-padding responsive-panel-left" style={{ borderRight: `1px solid ${t.line}`, padding: "52px 48px", overflowY: "auto" }}>

        <button
          onClick={() => setPage("landing")}
          data-mag
          style={{
            display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 14px",
            borderRadius: 8, border: `1px solid ${t.border}`, background: "transparent",
            color: t.muted, fontFamily: "'DM Mono',monospace", fontSize: 10, letterSpacing: ".08em",
            cursor: "pointer", transition: "all .25s", marginBottom: 20,
          }}
          onMouseEnter={e => { e.currentTarget.style.color = t.accent; e.currentTarget.style.borderColor = t.accent + "50"; }}
          onMouseLeave={e => { e.currentTarget.style.color = t.muted; e.currentTarget.style.borderColor = t.border; }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="19 12 5 12" /><polyline points="12 19 5 12 12 5" /></svg>
          BACK
        </button>

        <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 48, letterSpacing: ".03em", color: t.text, lineHeight: .95, marginBottom: 8 }}>
          AI Image<br />Detection & CV
        </div>
        <p style={{ fontFamily: "'Space Grotesk',sans-serif", color: t.muted, fontSize: 14, marginBottom: 28 }}>
          Detect whether an image is AI-generated with multimodal reasoning and OpenCV forensic telemetry
        </p>

        {/* Upload Container */}
        <div
          onClick={() => fileRef.current?.click()}
          data-mag
          style={{
            borderRadius: 16, border: `2px dashed ${img ? t.accent + "55" : t.border}`,
            minHeight: 220, display: "flex", flexDirection: "column", alignItems: "center",
            justifyContent: "center", cursor: "pointer", overflow: "hidden",
            background: img ? "transparent" : t.card, transition: "all .3s",
          }}
        >
          {img ? (
            <img src={img} alt="Uploaded" style={{ width: "100%", maxHeight: 280, objectFit: "contain", borderRadius: 14 }} />
          ) : (
            <>
              <div style={{ color: t.faint, marginBottom: 12 }}><Ic.Eye s={44} /></div>
              <p style={{ fontFamily: "'Space Grotesk',sans-serif", color: t.muted, fontSize: 14, fontWeight: 600 }}>Click to upload an image</p>
              <p style={{ fontFamily: "'DM Mono',monospace", color: t.faint, fontSize: 10, marginTop: 4, letterSpacing: ".12em" }}>
                JPG, PNG, WebP — ELA, FFT, PRNU & AI analysis
              </p>
            </>
          )}
        </div>
        <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={handleFile} />

        {/* Action Buttons */}
        {img && (
          <div style={{ marginTop: 14, display: "flex", gap: 10 }}>
            <Btn
              t={t} sz="lg" icon={<Ic.Eye s={16} />} onClick={runAiDetect}
              disabled={analyzing}
              style={{ flex: 1, justifyContent: "center" }}
            >
              {analyzing ? "Analyzing Forensics…" : "Detect AI Image"}
            </Btn>
            <button
              onClick={() => {
                sessionStorage.setItem("truthlens_preloaded_img", img);
                setPage("vision");
              }}
              style={{
                padding: "0 16px", borderRadius: 10, background: t.card, border: `1px solid ${t.border}`,
                color: t.accent, cursor: "pointer", display: "flex", alignItems: "center", gap: 6,
                fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700,
              }}
            >
              <Ic.Sliders s={14} />
              CV STUDIO
            </button>
          </div>
        )}

        {/* Progress indicator */}
        {analyzing && (
          <div style={{ marginTop: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
              <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.muted, letterSpacing: ".1em" }}>
                Running Computer Vision Forensics & Multi-modal Analysis…
              </span>
            </div>
            <Scanner t={t} />
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              {["Error Level Analysis", "2D FFT Spectrum", "Noise Residual", "Deepfake Forensics"].map((s, i) => (
                <span key={s} style={{
                  fontFamily: "'DM Mono',monospace", fontSize: 10, padding: "4px 10px", borderRadius: 20,
                  letterSpacing: ".06em", color: t.accent, background: t.accent + "10",
                  border: `1px solid ${t.accent}30`, transition: "all .35s",
                  animation: `floatGlow 1.5s ${i * 0.3}s ease-in-out infinite`,
                }}>
                  ○ {s}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div style={{
            marginTop: 16, padding: "14px 18px", borderRadius: 10,
            background: "rgba(248,113,113,.08)", border: "1px solid rgba(248,113,113,.25)",
            display: "flex", alignItems: "flex-start", gap: 10,
          }}>
            <Ic.Alert s={16} />
            <span style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 13, color: "#f87171", lineHeight: 1.5 }}>{error}</span>
          </div>
        )}
      </div>

      {/* ───── RIGHT: RESULTS PANEL ───── */}
      <div ref={rRef} className="responsive-section-padding responsive-panel-right" style={{ padding: "52px 48px", overflowY: "auto", maxHeight: "calc(100vh - 68px)" }}>

        {/* Empty state */}
        {!result && !analyzing && !error && (
          <div style={{ textAlign: "center", paddingTop: 100, color: t.faint }}>
            <Ic.Shield s={52} />
            <p style={{ marginTop: 16, fontFamily: "'Space Grotesk',sans-serif", fontSize: 15, lineHeight: 1.7 }}>
              Upload an image to detect<br />if it's AI-generated or real
            </p>
          </div>
        )}

        {/* AI Detection Results */}
        {result && (
          <div>
            {/* Confidence Gauge */}
            <TiltCard t={t} glow style={{
              padding: 28, marginBottom: 16,
              opacity: rVis ? 1 : 0, transform: rVis ? "translateY(0)" : "translateY(28px)",
              transition: "all .9s cubic-bezier(0.16,1,0.3,1)",
            }}>
              <TrustGauge score={result.confidence_percentage ?? 0} verdict={result.verdict} t={t} />
            </TiltCard>

            {/* Verdict Card */}
            <TiltCard t={t} style={{
              padding: 24, marginBottom: 16,
              opacity: rVis ? 1 : 0, transform: rVis ? "translateY(0)" : "translateY(28px)",
              transition: "all .9s .1s cubic-bezier(0.16,1,0.3,1)",
            }}>
              <h4 style={{
                fontFamily: "'Bebas Neue',sans-serif", fontSize: 20, letterSpacing: ".08em",
                color: t.text, marginBottom: 16, display: "flex", alignItems: "center", gap: 10,
              }}>
                VERDICT
                <span style={{
                  padding: "3px 12px", borderRadius: 20, fontSize: 11, fontWeight: 700,
                  fontFamily: "'DM Mono',monospace", letterSpacing: ".06em",
                  background: result.verdict === "AI-Generated" ? t.lo + "15" : result.verdict === "Real Photograph" ? t.hi + "15" : t.mid + "15",
                  color: result.verdict === "AI-Generated" ? t.lo : result.verdict === "Real Photograph" ? t.hi : t.mid,
                  border: `1px solid ${result.verdict === "AI-Generated" ? t.lo + "35" : result.verdict === "Real Photograph" ? t.hi + "35" : t.mid + "35"}`,
                }}>
                  {result.verdict?.toUpperCase()}
                </span>
              </h4>

              <p style={{fontSize:13,lineHeight:1.6,marginBottom:14}}>This estimate can be wrong. Image patterns and editable metadata alone cannot prove who made an image.</p>
              {result.content_credentials && result.content_credentials.detected && (
                <div style={{
                  padding: "10px 14px", borderRadius: 8, marginBottom: 14,
                  background: "rgba(6,182,212,.1)", border: "1px solid rgba(6,182,212,.3)",
                  display: "flex", alignItems: "center", gap: 10
                }}>
                  <span style={{ fontSize: 18 }}>🛡️</span>
                  <div>
                    <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700, color: "#06b6d4", letterSpacing: ".06em" }}>
                      METADATA FOUND / SIGNATURE NOT VERIFIED
                    </div>
                    <div style={{ fontSize: 12, color: t.muted, marginTop: 2 }}>
                      Reported tool: <b style={{ color: t.text }}>{result.content_credentials.generator_tool}</b> ({result.content_credentials.standard})
                    </div>
                  </div>
                </div>
              )}

              <p style={{
                fontFamily: "'Space Grotesk',sans-serif", fontSize: 14, color: t.muted,
                lineHeight: 1.7, whiteSpace: "pre-wrap",
              }}>
                {result.detailed_reasoning}
              </p>
            </TiltCard>

            {/* ─── COMPUTER VISION FORENSIC ARTIFACTS TAB ─── */}
            {result.cv_forensics && result.cv_forensics.artifacts && (
              <TiltCard t={t} style={{
                padding: 24, marginBottom: 16,
                opacity: rVis ? 1 : 0, transform: rVis ? "translateY(0)" : "translateY(28px)",
                transition: "all .9s .14s cubic-bezier(0.16,1,0.3,1)",
              }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, flexWrap: "wrap", gap: 8 }}>
                  <h4 style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 20, letterSpacing: ".08em", color: t.text, margin: 0 }}>
                    CV FORENSIC PROOF & ARTIFACTS
                  </h4>
                  {/* Forensic Artifact Switcher */}
                  <div style={{ display: "flex", gap: 4, background: t.card, padding: 3, borderRadius: 8, border: `1px solid ${t.line}` }}>
                    {[
                      { id: "ela", label: "ELA MAP" },
                      { id: "fft_spectrum", label: "2D FFT" },
                      { id: "noise_residual", label: "NOISE PRNU" },
                      { id: "canny_edges", label: "CANNY" },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setActiveForensicTab(tab.id)}
                        style={{
                          padding: "3px 8px", borderRadius: 5,
                          background: activeForensicTab === tab.id ? t.accent : "transparent",
                          color: activeForensicTab === tab.id ? "#fff" : t.muted,
                          border: "none", cursor: "pointer",
                          fontFamily: "'DM Mono',monospace", fontSize: 9, fontWeight: 700,
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Active Forensic Visual Artifact */}
                <div style={{ borderRadius: 10, overflow: "hidden", maxHeight: 240, border: `1px solid ${t.line}`, background: "#06060c", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <img
                    src={result.cv_forensics.artifacts[activeForensicTab]}
                    alt={activeForensicTab}
                    style={{ maxHeight: 240, width: "100%", objectFit: "contain" }}
                  />
                </div>

                {/* Telemetry metrics bar */}
                {result.cv_forensics.metrics && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginTop: 12 }}>
                    <div style={{ padding: "8px 10px", background: t.card, borderRadius: 6, border: `1px solid ${t.line}` }}>
                      <div style={{ fontSize: 9, color: t.faint, fontFamily: "'DM Mono',monospace" }}>SHARPNESS VARIANCE</div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: t.accent, marginTop: 2 }}>
                        {result.cv_forensics.metrics.sharpness_score}
                      </div>
                    </div>
                    <div style={{ padding: "8px 10px", background: t.card, borderRadius: 6, border: `1px solid ${t.line}` }}>
                      <div style={{ fontSize: 9, color: t.faint, fontFamily: "'DM Mono',monospace" }}>NOISE RESIDUAL</div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: t.text, marginTop: 2 }}>
                        {result.cv_forensics.metrics.noise_estimate}
                      </div>
                    </div>
                    <div style={{ padding: "8px 10px", background: t.card, borderRadius: 6, border: `1px solid ${t.line}` }}>
                      <div style={{ fontSize: 9, color: t.faint, fontFamily: "'DM Mono',monospace" }}>ELA COMPRESSION MAX</div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: result.cv_forensics.metrics.ela_max_diff > 80 ? t.lo : t.hi, marginTop: 2 }}>
                        {result.cv_forensics.metrics.ela_max_diff}
                      </div>
                    </div>
                  </div>
                )}
              </TiltCard>
            )}

            {/* Visual Inconsistencies */}
            {result.visual_inconsistencies && result.visual_inconsistencies.length > 0 && (
              <TiltCard t={t} style={{
                padding: 24, marginBottom: 16,
                opacity: rVis ? 1 : 0, transform: rVis ? "translateY(0)" : "translateY(28px)",
                transition: "all .9s .18s cubic-bezier(0.16,1,0.3,1)",
              }}>
                <h4 style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 20, letterSpacing: ".08em", color: t.text, marginBottom: 16 }}>
                  VISUAL INCONSISTENCIES
                </h4>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {result.visual_inconsistencies.map((item, i) => (
                    <div key={i} style={{
                      display: "flex", alignItems: "flex-start", gap: 10,
                      padding: "10px 14px", borderRadius: 10,
                      background: t.lo + "08", border: `1px solid ${t.lo}20`,
                    }}>
                      <Ic.Alert s={14} />
                      <span style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 13, color: t.text, lineHeight: 1.6 }}>
                        {item}
                      </span>
                    </div>
                  ))}
                </div>
              </TiltCard>
            )}

            {/* AI Generation Indicators */}
            {result.ai_generation_indicators && result.ai_generation_indicators.length > 0 && (
              <TiltCard t={t} style={{
                padding: 24, marginBottom: 16,
                opacity: rVis ? 1 : 0, transform: rVis ? "translateY(0)" : "translateY(28px)",
                transition: "all .9s .22s cubic-bezier(0.16,1,0.3,1)",
              }}>
                <h4 style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 20, letterSpacing: ".08em", color: t.text, marginBottom: 16 }}>
                  AI GENERATION INDICATORS
                </h4>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {result.ai_generation_indicators.map((ind, i) => (
                    <span key={i} style={{
                      fontFamily: "'DM Mono',monospace", fontSize: 11, padding: "6px 14px", borderRadius: 20,
                      letterSpacing: ".04em", lineHeight: 1.5,
                      color: t.accent, background: t.accent + "10", border: `1px solid ${t.accent}30`,
                    }}>
                      {ind}
                    </span>
                  ))}
                </div>
              </TiltCard>
            )}

            {/* Download Report */}
            <Btn t={t} sz="lg" icon={<Ic.Download s={16} />} onClick={handleDownload}
              style={{ width: "100%", justifyContent: "center", marginTop: 4 }}
            >
              Download Report (PDF)
            </Btn>
          </div>
        )}
      </div>

      <Footer t={t} setPage={setPage} style={{ gridColumn: "1 / -1" }} />
    </div>
  );
}
