import { useState, useRef, useEffect } from "react";
import axios from "axios";
import Ic from "../icons";
import { useReveal } from "../hooks/useReveal";
import TiltCard from "../components/TiltCard";
import Btn from "../components/Btn";
import TrustGauge from "../components/TrustGauge";
import Scanner from "../components/Scanner";
import { API, verdictColor, verdictBg, verdictBorder, downloadReport, LOADING_STEPS, saveToHistory } from "../utils/factcheckHelpers";
import Footer from "../components/Footer";

const CV_PREPROCESS_OPTIONS = [
  { id: "none", label: "None (Raw Image)", desc: "Use unedited original image" },
  { id: "preset_ocr", label: "Auto OCR Prep", desc: "Bilateral Denoise + CLAHE + Adaptive Binarization" },
  { id: "clahe", label: "CLAHE Contrast", desc: "Adaptive local contrast enhancement" },
  { id: "adaptive_gaussian", label: "Adaptive Binarization", desc: "Removes uneven lighting and shadows" },
  { id: "sharpen", label: "Unsharp Mask Sharpen", desc: "Amplifies blurred text edge transitions" },
  { id: "canny", label: "Canny Structural Edges", desc: "Extracts stroke outlines" },
];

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

// ─── IMAGE CHECK PAGE (ENHANCED WITH COMPUTER VISION PREPROCESSING) ───────────
export default function ImageCheckPage({ t, setPage }) {
  const [img, setImg] = useState(null);
  const [previewFiltered, setPreviewFiltered] = useState(null);
  const [imgFile, setImgFile] = useState(null);
  const [selectedCVFilter, setSelectedCVFilter] = useState("preset_ocr");
  const [previewingFilter, setPreviewingFilter] = useState(false);
  const [showFilteredPreview, setShowFilteredPreview] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState(null);
  const [extractedText, setExtractedText] = useState("");
  const [cvMetrics, setCvMetrics] = useState(null);
  const [error, setError] = useState(null);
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
      setPreviewFiltered(null);
      setShowFilteredPreview(false);
      setResult(null);
      setExtractedText("");
      setCvMetrics(null);
      setError(null);
    }
  };

  // Preview CV filter locally via backend
  const handlePreviewCVFilter = async (filterId) => {
    const targetFilter = filterId || selectedCVFilter;
    if (!imgFile || targetFilter === "none") {
      setShowFilteredPreview(false);
      return;
    }
    setPreviewingFilter(true);
    try {
      const fd = new FormData();
      fd.append("file", imgFile);
      fd.append("filter_type", targetFilter);
      const { data } = await axios.post(`${API}/cv/apply-filter`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (data.success) {
        setPreviewFiltered(data.image_data);
        setShowFilteredPreview(true);
      }
    } catch (err) {
      console.warn("CV Preview failed:", err);
    } finally {
      setPreviewingFilter(false);
    }
  };

  const runImageCheck = async () => {
    if (!imgFile) return;
    setAnalyzing(true);
    setResult(null);
    setExtractedText("");
    setCvMetrics(null);
    setError(null);

    try {
      const fd = new FormData();
      fd.append("file", imgFile);
      fd.append("cv_preprocess", selectedCVFilter);

      const { data } = await axios.post(`${API}/ocr`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setExtractedText(data.extracted_text || "");
      setResult(data.result);
      if (data.cv_metrics) {
        setCvMetrics(data.cv_metrics);
      }
      if (data.result) {
        saveToHistory({
          input_type: "image",
          original_input: data.extracted_text || imgFile.name || "[Image OCR]",
          verdict: data.result.verdict,
          confidence: data.result.confidence ?? 0,
          explanation: data.result.explanation || "",
          sources: data.result.sources || [],
        });
      }
    } catch (err) {
      setError(err.response?.data?.detail || err.message || "Something went wrong");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDownload = () => downloadReport({
    inputType: "Image OCR",
    userInput: extractedText || "[Image uploaded for OCR]",
    result,
    isAi: false,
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
          Image<br />OCR Check
        </div>
        <p style={{ fontFamily: "'Space Grotesk',sans-serif", color: t.muted, fontSize: 14, marginBottom: 24 }}>
          Extract text from images & verify claims with optional Computer Vision preprocessing
        </p>

        {/* Upload Container */}
        <div
          onClick={() => fileRef.current?.click()}
          data-mag
          style={{
            borderRadius: 16, border: `2px dashed ${img ? t.accent + "55" : t.border}`,
            minHeight: 220, display: "flex", flexDirection: "column", alignItems: "center",
            justifyContent: "center", cursor: "pointer", overflow: "hidden", position: "relative",
            background: img ? "transparent" : t.card, transition: "all .3s",
          }}
        >
          {img ? (
            <>
              <img
                src={showFilteredPreview && previewFiltered ? previewFiltered : img}
                alt="Upload preview"
                style={{ width: "100%", maxHeight: 280, objectFit: "contain", borderRadius: 14 }}
              />
              {showFilteredPreview && (
                <div style={{ position: "absolute", top: 12, right: 12, padding: "3px 8px", borderRadius: 4, background: t.accent, color: "#fff", fontFamily: "'DM Mono',monospace", fontSize: 9, fontWeight: 700 }}>
                  CV PREVIEW ACTIVE
                </div>
              )}
            </>
          ) : (
            <>
              <div style={{ color: t.faint, marginBottom: 12 }}><Ic.Img s={44} /></div>
              <p style={{ fontFamily: "'Space Grotesk',sans-serif", color: t.muted, fontSize: 14, fontWeight: 600 }}>Click to upload an image</p>
              <p style={{ fontFamily: "'DM Mono',monospace", color: t.faint, fontSize: 10, marginTop: 4, letterSpacing: ".12em" }}>JPG, PNG, WebP — text will be extracted via OCR</p>
            </>
          )}
        </div>
        <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={handleFile} />

        {/* ─── COMPUTER VISION PREPROCESSING SELECTOR ─── */}
        {img && (
          <div style={{ marginTop: 18, padding: "14px 16px", borderRadius: 12, background: t.card, border: `1px solid ${t.line}` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ color: t.accent }}><Ic.Sliders s={14} /></span>
                <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.text, fontWeight: 700, letterSpacing: ".1em" }}>
                  COMPUTER VISION PREPROCESSING
                </span>
              </div>
              {previewFiltered && (
                <button
                  onClick={() => setShowFilteredPreview(!showFilteredPreview)}
                  style={{
                    background: "transparent", border: "none", color: t.accent,
                    fontFamily: "'DM Mono',monospace", fontSize: 10, cursor: "pointer", textDecoration: "underline"
                  }}
                >
                  {showFilteredPreview ? "View Original" : "View Filtered"}
                </button>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {CV_PREPROCESS_OPTIONS.map((opt) => {
                const active = selectedCVFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    onClick={() => {
                      setSelectedCVFilter(opt.id);
                      if (opt.id !== "none") {
                        handlePreviewCVFilter(opt.id);
                      } else {
                        setShowFilteredPreview(false);
                      }
                    }}
                    style={{
                      padding: "8px 10px", borderRadius: 8, textAlign: "left",
                      background: active ? t.accent + "18" : "transparent",
                      border: `1px solid ${active ? t.accent : t.border}`,
                      color: active ? t.accent : t.muted,
                      cursor: "pointer", transition: "all .2s ease",
                    }}
                  >
                    <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 11, fontWeight: 700 }}>
                      {opt.label}
                    </div>
                    <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 9, opacity: 0.75, marginTop: 2 }}>
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
              <button
                onClick={() => setPage("vision")}
                style={{
                  background: "transparent", border: "none", color: t.muted,
                  fontFamily: "'DM Mono',monospace", fontSize: 10, cursor: "pointer",
                  display: "flex", alignItems: "center", gap: 4
                }}
              >
                <span>Open in full CV Studio</span>
                <Ic.Arr s={10} />
              </button>
            </div>
          </div>
        )}

        {/* Action Button */}
        {img && (
          <Btn
            t={t} sz="lg" icon={<Ic.Search s={16} />} onClick={runImageCheck}
            disabled={analyzing || previewingFilter}
            style={{ width: "100%", justifyContent: "center", marginTop: 14 }}
          >
            {analyzing ? "Extracting & Checking…" : selectedCVFilter !== "none" ? "Apply CV & Verify OCR" : "Extract & Verify"}
          </Btn>
        )}

        {/* Progress indicator */}
        {analyzing && (
          <div style={{ marginTop: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
              <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.muted, letterSpacing: ".1em" }}>
                AI verifying claim…
              </span>
            </div>
            <Scanner t={t} />
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              {LOADING_STEPS.map((s, i) => (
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
              Upload an image to extract<br />text and verify it
            </p>
          </div>
        )}

        {/* Results */}
        {result && (
          <div>
            {/* Trust Gauge */}
            <TiltCard t={t} glow style={{
              padding: 28, marginBottom: 16,
              opacity: rVis ? 1 : 0, transform: rVis ? "translateY(0)" : "translateY(28px)",
              transition: "all .9s cubic-bezier(0.16,1,0.3,1)",
            }}>
              <TrustGauge score={result.confidence ?? 0} verdict={result.verdict} t={t} />
            </TiltCard>

            {/* Verdict + Explanation */}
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
                  fontFamily: "'DM Mono',monospace",
                  background: verdictBg(result.verdict, t),
                  color: verdictColor(result.verdict, t),
                  border: `1px solid ${verdictBorder(result.verdict, t)}`,
                  letterSpacing: ".06em",
                }}>
                  {result.verdict?.toUpperCase()}
                </span>
              </h4>
              <p style={{
                fontFamily: "'Space Grotesk',sans-serif", fontSize: 14, color: t.muted,
                lineHeight: 1.7, whiteSpace: "pre-wrap",
              }}>
                {result.explanation}
              </p>
            </TiltCard>

            {/* Extracted Text */}
            {extractedText && (
              <TiltCard t={t} style={{
                padding: 24, marginBottom: 16,
                opacity: rVis ? 1 : 0, transform: rVis ? "translateY(0)" : "translateY(28px)",
                transition: "all .9s .15s cubic-bezier(0.16,1,0.3,1)",
              }}>
                <h4 style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 20, letterSpacing: ".08em", color: t.text, marginBottom: 12 }}>
                  EXTRACTED TEXT
                </h4>
                <div style={{
                  background: t.input, border: `1px solid ${t.border}`, borderRadius: 10,
                  padding: "14px 16px", fontFamily: "'DM Mono',monospace", fontSize: 12,
                  color: t.text, lineHeight: 1.7, whiteSpace: "pre-wrap", maxHeight: 180,
                  overflowY: "auto",
                }}>
                  {extractedText}
                </div>
              </TiltCard>
            )}

            {/* CV Diagnostics Card */}
            {cvMetrics && cvMetrics.dimensions && (
              <TiltCard t={t} style={{
                padding: 20, marginBottom: 16,
                opacity: rVis ? 1 : 0, transform: rVis ? "translateY(0)" : "translateY(28px)",
                transition: "all .9s .18s cubic-bezier(0.16,1,0.3,1)",
              }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                  <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.accent, fontWeight: 700, letterSpacing: ".1em" }}>
                    CV IMAGE DIAGNOSTICS
                  </span>
                  <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.muted }}>
                    {cvMetrics.dimensions} ({cvMetrics.megapixels} MP)
                  </span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                  <div style={{ padding: "8px 12px", background: t.card, borderRadius: 8, border: `1px solid ${t.line}` }}>
                    <div style={{ fontSize: 9, color: t.faint, fontFamily: "'DM Mono',monospace" }}>SHARPNESS</div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: t.text, marginTop: 2 }}>{cvMetrics.sharpness_score}</div>
                    <div style={{ fontSize: 9, color: t.muted }}>{cvMetrics.sharpness_rating}</div>
                  </div>
                  <div style={{ padding: "8px 12px", background: t.card, borderRadius: 8, border: `1px solid ${t.line}` }}>
                    <div style={{ fontSize: 9, color: t.faint, fontFamily: "'DM Mono',monospace" }}>CONTRAST</div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: t.text, marginTop: 2 }}>{cvMetrics.contrast_score}</div>
                    <div style={{ fontSize: 9, color: t.muted }}>Std. Dev.</div>
                  </div>
                  <div style={{ padding: "8px 12px", background: t.card, borderRadius: 8, border: `1px solid ${t.line}` }}>
                    <div style={{ fontSize: 9, color: t.faint, fontFamily: "'DM Mono',monospace" }}>PREPROCESSOR</div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: t.accent, marginTop: 2 }}>
                      {selectedCVFilter.toUpperCase()}
                    </div>
                    <div style={{ fontSize: 9, color: t.muted }}>OpenCV Engine</div>
                  </div>
                </div>
              </TiltCard>
            )}

            {/* Sources */}
            {result.sources && result.sources.length > 0 && (
              <TiltCard t={t} style={{
                padding: 24, marginBottom: 16,
                opacity: rVis ? 1 : 0, transform: rVis ? "translateY(0)" : "translateY(28px)",
                transition: "all .9s .2s cubic-bezier(0.16,1,0.3,1)",
              }}>
                <h4 style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 20, letterSpacing: ".08em", color: t.text, marginBottom: 16 }}>
                  SOURCES
                </h4>
                {result.sources.map((src, i) => (
                  <a
                    key={i} href={src} target="_blank" rel="noopener noreferrer" data-mag
                    style={{
                      display: "flex", alignItems: "center", gap: 8, marginBottom: i < result.sources.length - 1 ? 12 : 0,
                      fontFamily: "'DM Mono',monospace", fontSize: 12, color: t.accent,
                      textDecoration: "none", transition: "opacity .2s", lineHeight: 1.5,
                      wordBreak: "break-all",
                    }}
                    onMouseEnter={e => (e.currentTarget.style.opacity = ".7")}
                    onMouseLeave={e => (e.currentTarget.style.opacity = "1")}
                  >
                    <Ic.Arr s={12} />
                    {src}
                  </a>
                ))}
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
