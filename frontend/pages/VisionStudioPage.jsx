import { useState, useRef, useEffect } from "react";
import axios from "axios";
import Ic from "../icons";
import { useReveal } from "../hooks/useReveal";
import TiltCard from "../components/TiltCard";
import Btn from "../components/Btn";
import Scanner from "../components/Scanner";
import { API } from "../utils/factcheckHelpers";
import Footer from "../components/Footer";

// ─── FILTER CATEGORIES & DEFINITIONS ──────────────────────────────────────────
const FILTER_CATEGORIES = [
  { id: "all", label: "ALL FILTERS" },
  { id: "enhancement", label: "ENHANCEMENT & CONTRAST" },
  { id: "blur", label: "SMOOTHING & NOISE" },
  { id: "edges", label: "EDGES & GRADIENTS" },
  { id: "threshold", label: "BINARIZATION & OCR" },
  { id: "forensics", label: "DIGITAL FORENSICS" },
  { id: "channels", label: "COLOR CHANNELS" },
];

const PRESETS = [
  { id: "preset_ocr", label: "📄 OCR DOCUMENT PREP", filter: "preset_ocr", desc: "Bilateral Denoise + CLAHE + Adaptive Gaussian Binarization" },
  { id: "ela", label: "🔬 FORENSIC ELA", filter: "ela", desc: "Error Level Analysis detecting JPEG compression discrepancies" },
  { id: "fft_spectrum", label: "⚡ 2D FFT SPECTRUM", filter: "fft_spectrum", desc: "Fourier Transform exposing periodic GAN & diffusion grid artifacts" },
  { id: "noise_residual", label: "📡 SENSOR NOISE (PRNU)", filter: "noise_residual", desc: "High-pass residual detecting synthetic surface smoothing" },
  { id: "canny", label: "📐 CANNY EDGES", filter: "canny", desc: "Multi-stage hysteresis edge extraction" },
  { id: "preset_clarity", label: "✨ CLARITY & SHARPEN", filter: "preset_clarity", desc: "Bilateral smoothing + CLAHE + Unsharp mask" },
];

const FILTERS = [
  // Enhancement
  { id: "grayscale", name: "Grayscale", cat: "enhancement", desc: "Luminance weighting (0.299R + 0.587G + 0.114B)" },
  { id: "clahe", name: "CLAHE Contrast", cat: "enhancement", desc: "Contrast Limited Adaptive Histogram Equalization" },
  { id: "hist_equalize", name: "Histogram Equalization", cat: "enhancement", desc: "Global contrast stretching across luminance" },
  { id: "sharpen", name: "Sharpen (Unsharp Mask)", cat: "enhancement", desc: "Laplacian high-boost edge sharpening" },
  { id: "emboss", name: "3D Emboss", cat: "enhancement", desc: "Directional 3D relief convolution kernel" },
  { id: "invert", name: "Invert (Negative)", cat: "enhancement", desc: "Bitwise color inversion" },

  // Smoothing
  { id: "gaussian_blur", name: "Gaussian Blur", cat: "blur", desc: "Gaussian kernel smoothing for noise reduction" },
  { id: "median_blur", name: "Median Filter", cat: "blur", desc: "Non-linear impulse / salt-and-pepper noise filter" },
  { id: "bilateral", name: "Bilateral Filter", cat: "blur", desc: "Edge-preserving smoothing preserving sharp boundaries" },
  { id: "box_blur", name: "Box Blur", cat: "blur", desc: "Normalized spatial neighborhood averaging" },

  // Edges
  { id: "canny", name: "Canny Edge Detection", cat: "edges", desc: "Hysteresis gradient edge detector" },
  { id: "sobel", name: "Sobel Gradient", cat: "edges", desc: "First-order spatial derivative magnitude" },
  { id: "laplacian", name: "Laplacian Operator", cat: "edges", desc: "Second-order derivative edge detection" },
  { id: "morph_gradient", name: "Morphological Gradient", cat: "edges", desc: "Dilation minus Erosion outline" },

  // Threshold / OCR
  { id: "otsu", name: "Otsu Binarization", cat: "threshold", desc: "Automatic intra-class variance cutoff" },
  { id: "adaptive_gaussian", name: "Adaptive Gaussian", cat: "threshold", desc: "Local window Gaussian thresholding" },
  { id: "adaptive_mean", name: "Adaptive Mean", cat: "threshold", desc: "Neighborhood mean thresholding" },
  { id: "binary_threshold", name: "Binary Cutoff", cat: "threshold", desc: "Fixed threshold light/dark separation" },

  // Forensics
  { id: "ela", name: "Error Level Analysis", cat: "forensics", desc: "JPEG compression anomaly & tamper detection" },
  { id: "fft_spectrum", name: "2D Fourier Spectrum", cat: "forensics", desc: "Frequency domain GAN & lattice artifact check" },
  { id: "noise_residual", name: "Sensor Noise (PRNU)", cat: "forensics", desc: "High-pass noise residual analysis" },
  { id: "heatmap_jet", name: "Luminance Heatmap", cat: "forensics", desc: "Pseudo-color JET intensity gradient map" },

  // Channels
  { id: "channel_red", name: "Red Channel", cat: "channels", desc: "Isolated Red wavelength component" },
  { id: "channel_green", name: "Green Channel", cat: "channels", desc: "Isolated Green wavelength component" },
  { id: "channel_blue", name: "Blue Channel", cat: "channels", desc: "Isolated Blue wavelength component" },
  { id: "channel_saturation", name: "HSV Saturation", cat: "channels", desc: "Color saturation intensity heatmap" },
];

export default function VisionStudioPage({ t, setPage }) {
  const [imgFile, setImgFile] = useState(null);
  const [originalUrl, setOriginalUrl] = useState(null);
  const [processedUrl, setProcessedUrl] = useState(null);
  const [activeFilter, setActiveFilter] = useState("preset_ocr");
  const [activeCat, setActiveCat] = useState("all");
  const [processing, setProcessing] = useState(false);
  const [filterDesc, setFilterDesc] = useState("");
  const [metrics, setMetrics] = useState(null);
  const [viewMode, setViewMode] = useState("split"); // 'split', 'processed', 'original', 'suite'
  const [splitPos, setSplitPos] = useState(50);
  const [forensicSuite, setForensicSuite] = useState(null);
  const [loadingSuite, setLoadingSuite] = useState(false);

  // Dynamic parameters
  const [params, setParams] = useState({
    kernel_size: 5,
    sigma: 1.5,
    strength: 1.0,
    clip_limit: 2.5,
    threshold1: 50,
    threshold2: 150,
    threshold_val: 128,
    quality: 90,
    scale: 15,
    colormap: true,
  });

  const fileRef = useRef(null);
  useReveal(0.04);

  // Handle image upload
  const handleFile = (e) => {
    const f = e.target.files[0];
    if (f) {
      setImgFile(f);
      const url = URL.createObjectURL(f);
      setOriginalUrl(url);
      setProcessedUrl(null);
      setMetrics(null);
      setForensicSuite(null);
    }
  };

  // Run CV Filter on current image
  const runFilter = async (filterKey, overrideParams = null) => {
    const targetFilter = filterKey || activeFilter;
    if (!imgFile) return;

    setProcessing(true);
    try {
      const fd = new FormData();
      fd.append("file", imgFile);
      fd.append("filter_type", targetFilter);
      fd.append("params", JSON.stringify(overrideParams || params));

      const { data } = await axios.post(`${API}/cv/apply-filter`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      if (data.success) {
        setProcessedUrl(data.image_data);
        setMetrics(data.metrics);
        setFilterDesc(data.description);
        setActiveFilter(targetFilter);
      }
    } catch (err) {
      console.error("Filter error:", err);
      alert(err.response?.data?.detail || err.message || "Failed to process image with filter.");
    } finally {
      setProcessing(false);
    }
  };

  // Run Complete Forensic Suite
  const runForensicSuite = async () => {
    if (!imgFile) return;
    setLoadingSuite(true);
    try {
      const fd = new FormData();
      fd.append("file", imgFile);
      const { data } = await axios.post(`${API}/cv/forensic-suite`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (data.success) {
        setForensicSuite(data.data);
        setViewMode("suite");
      }
    } catch (err) {
      console.error("Forensic suite error:", err);
    } finally {
      setLoadingSuite(false);
    }
  };

  // Auto-run default preset when image is uploaded
  useEffect(() => {
    if (!imgFile) return;
    let cancelled = false;
    (async () => {
      setProcessing(true);
      try {
        const fd = new FormData();
        fd.append("file", imgFile);
        fd.append("filter_type", "preset_ocr");
        fd.append("params", JSON.stringify({}));
        const { data } = await axios.post(`${API}/cv/apply-filter`, fd, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        if (!cancelled && data.success) {
          setProcessedUrl(data.image_data);
          setMetrics(data.metrics);
          setFilterDesc(data.description);
          setActiveFilter("preset_ocr");
        }
      } catch (err) {
        if (!cancelled) console.error("Filter error:", err);
      } finally {
        if (!cancelled) setProcessing(false);
      }
    })();
    return () => { cancelled = true; };
  }, [imgFile]);

  // Download filtered image
  const handleDownloadImage = () => {
    if (!processedUrl) return;
    const a = document.createElement("a");
    a.href = processedUrl;
    a.download = `truthvision_${activeFilter}_${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // Transfer image to OCR Check
  const handleSendToOCR = () => {
    if (!processedUrl && !originalUrl) return;
    // Store in session storage for OCR page to consume
    sessionStorage.setItem("truthlens_preloaded_img", processedUrl || originalUrl);
    setPage("imagecheck");
  };

  // Transfer image to AI Detect
  const handleSendToAIDetect = () => {
    if (!originalUrl) return;
    sessionStorage.setItem("truthlens_preloaded_img", originalUrl);
    setPage("aidetect");
  };

  const filteredList = FILTERS.filter(
    (f) => activeCat === "all" || f.cat === activeCat
  );

  return (
    <div style={{ paddingTop: 84, minHeight: "100vh", position: "relative", zIndex: 1, paddingBottom: 60 }}>
      {/* ─── PAGE HEADER ─── */}
      <div style={{ padding: "40px 60px 20px", borderBottom: `1px solid ${t.line}` }}>
        <button
          onClick={() => setPage("landing")}
          data-mag
          style={{
            display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 14px",
            borderRadius: 8, border: `1px solid ${t.border}`, background: "transparent",
            color: t.muted, fontFamily: "'DM Mono',monospace", fontSize: 10,
            letterSpacing: ".08em", cursor: "pointer", transition: "all .25s", marginBottom: 16,
          }}
          onMouseEnter={(e) => { e.currentTarget.style.color = t.accent; e.currentTarget.style.borderColor = t.accent + "50"; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = t.muted; e.currentTarget.style.borderColor = t.border; }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="19 12 5 12" /><polyline points="12 19 5 12 12 5" /></svg>
          BACK TO HOME
        </button>

        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", flexWrap: "wrap", gap: 20 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
              <div style={{ width: 10, height: 10, borderRadius: "50%", background: t.accent, boxShadow: `0 0 12px ${t.accent}` }} />
              <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, letterSpacing: ".3em", color: t.accent, fontWeight: 700 }}>
                COMPUTER VISION STUDIO & FORENSICS LAB
              </span>
            </div>
            <h1 style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: "clamp(38px,6vw,68px)", letterSpacing: ".03em", color: t.text, lineHeight: 0.95 }}>
              TruthVision Image Processing
            </h1>
            <p style={{ fontFamily: "'Space Grotesk',sans-serif", color: t.muted, fontSize: 14, maxWidth: 680, marginTop: 6 }}>
              Apply OpenCV digital spatial filters, frequency Fourier spectrums (FFT), Error Level Analysis (ELA),
              adaptive OCR binarization, and noise residual diagnostics in real-time.
            </p>
          </div>

          {/* Quick upload trigger */}
          <div style={{ display: "flex", gap: 12 }}>
            <Btn
              t={t}
              sz="md"
              icon={<Ic.Img s={16} />}
              onClick={() => fileRef.current?.click()}
            >
              {imgFile ? "Change Image" : "Upload Image"}
            </Btn>
            {imgFile && (
              <Btn
                t={t}
                sz="md"
                variant="outline"
                icon={<Ic.Sliders s={16} />}
                onClick={runForensicSuite}
                disabled={loadingSuite}
              >
                {loadingSuite ? "Analyzing..." : "Full Forensic Suite"}
              </Btn>
            )}
            <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={handleFile} />
          </div>
        </div>

        {/* ─── QUICK PRESET CHIPS ─── */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, overflowX: "auto", marginTop: 24, paddingBottom: 6 }}>
          <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.faint, letterSpacing: ".15em", whiteSpace: "nowrap" }}>
            PRESETS:
          </span>
          {PRESETS.map((p) => {
            const active = activeFilter === p.filter && viewMode !== "suite";
            return (
              <button
                key={p.id}
                onClick={() => {
                  setViewMode("split");
                  runFilter(p.filter);
                }}
                disabled={!imgFile}
                style={{
                  padding: "6px 14px", borderRadius: 20,
                  background: active ? t.accent + "25" : t.card,
                  border: `1px solid ${active ? t.accent : t.line}`,
                  color: active ? t.accent : t.muted,
                  fontFamily: "'DM Mono',monospace", fontSize: 11,
                  fontWeight: active ? 700 : 500,
                  cursor: imgFile ? "pointer" : "not-allowed",
                  whiteSpace: "nowrap", transition: "all .2s ease",
                  opacity: imgFile ? 1 : 0.5,
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ─── MAIN WORKSPACE: TWO COLUMNS ─── */}
      <div style={{ display: "grid", gridTemplateColumns: "360px 1fr", minHeight: "calc(100vh - 280px)" }}>

        {/* ───── LEFT PANEL: FILTERS & CONTROLS ───── */}
        <div style={{ borderRight: `1px solid ${t.line}`, padding: "28px 24px", overflowY: "auto", background: t.card + "40" }}>
          
          {/* Category Tabs */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.faint, letterSpacing: ".2em", marginBottom: 10, fontWeight: 700 }}>
              FILTER CATEGORY
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {FILTER_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setActiveCat(c.id)}
                  style={{
                    padding: "4px 10px", borderRadius: 6,
                    background: activeCat === c.id ? t.accent : "transparent",
                    color: activeCat === c.id ? "#fff" : t.muted,
                    border: `1px solid ${activeCat === c.id ? t.accent : t.line}`,
                    fontFamily: "'DM Mono',monospace", fontSize: 10,
                    cursor: "pointer", transition: "all .2s",
                  }}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          {/* Filter Cards List */}
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.faint, letterSpacing: ".2em", marginBottom: 10, fontWeight: 700 }}>
              AVAILABLE TECHNIQUES ({filteredList.length})
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 340, overflowY: "auto", paddingRight: 4 }}>
              {filteredList.map((f) => {
                const isSelected = activeFilter === f.id && viewMode !== "suite";
                return (
                  <div
                    key={f.id}
                    onClick={() => {
                      if (!imgFile) return;
                      setViewMode("split");
                      runFilter(f.id);
                    }}
                    style={{
                      padding: "10px 14px", borderRadius: 10,
                      background: isSelected ? t.accent + "18" : t.card,
                      border: `1px solid ${isSelected ? t.accent : t.line}`,
                      cursor: imgFile ? "pointer" : "default",
                      transition: "all .2s ease",
                      opacity: imgFile ? 1 : 0.6,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 2 }}>
                      <span style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 13, fontWeight: 600, color: isSelected ? t.accent : t.text }}>
                        {f.name}
                      </span>
                      {isSelected && (
                        <span style={{ fontSize: 9, fontFamily: "'DM Mono',monospace", background: t.accent, color: "#fff", padding: "1px 6px", borderRadius: 4 }}>
                          ACTIVE
                        </span>
                      )}
                    </div>
                    <p style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 11, color: t.muted, margin: 0, lineHeight: 1.4 }}>
                      {f.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Dynamic Parameters Drawer */}
          {imgFile && (
            <div style={{ padding: "16px", borderRadius: 12, background: t.card, border: `1px solid ${t.line}`, marginBottom: 20 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
                <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.text, fontWeight: 700, letterSpacing: ".1em" }}>
                  ⚙ TUNING PARAMETERS
                </span>
                <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.accent }}>
                  {activeFilter.toUpperCase()}
                </span>
              </div>

              {/* Canny Edge Controls */}
              {activeFilter === "canny" && (
                <>
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: t.muted, marginBottom: 4 }}>
                      <span>Lower Threshold</span>
                      <span style={{ color: t.accent, fontWeight: 700 }}>{params.threshold1}</span>
                    </div>
                    <input
                      type="range" min="10" max="200" step="5"
                      value={params.threshold1}
                      onChange={(e) => setParams({ ...params, threshold1: Number(e.target.value) })}
                      style={{ width: "100%", accentColor: t.accent }}
                    />
                  </div>
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: t.muted, marginBottom: 4 }}>
                      <span>Upper Threshold</span>
                      <span style={{ color: t.accent, fontWeight: 700 }}>{params.threshold2}</span>
                    </div>
                    <input
                      type="range" min="50" max="350" step="5"
                      value={params.threshold2}
                      onChange={(e) => setParams({ ...params, threshold2: Number(e.target.value) })}
                      style={{ width: "100%", accentColor: t.accent }}
                    />
                  </div>
                </>
              )}

              {/* Sharpen Controls */}
              {activeFilter === "sharpen" && (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: t.muted, marginBottom: 4 }}>
                    <span>Sharpen Strength</span>
                    <span style={{ color: t.accent, fontWeight: 700 }}>{params.strength.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range" min="0.2" max="3.0" step="0.2"
                    value={params.strength}
                    onChange={(e) => setParams({ ...params, strength: Number(e.target.value) })}
                    style={{ width: "100%", accentColor: t.accent }}
                  />
                </div>
              )}

              {/* CLAHE Controls */}
              {activeFilter === "clahe" && (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: t.muted, marginBottom: 4 }}>
                    <span>Clip Limit (Contrast Cap)</span>
                    <span style={{ color: t.accent, fontWeight: 700 }}>{params.clip_limit}</span>
                  </div>
                  <input
                    type="range" min="1.0" max="6.0" step="0.5"
                    value={params.clip_limit}
                    onChange={(e) => setParams({ ...params, clip_limit: Number(e.target.value) })}
                    style={{ width: "100%", accentColor: t.accent }}
                  />
                </div>
              )}

              {/* Blur Controls */}
              {["gaussian_blur", "median_blur", "box_blur"].includes(activeFilter) && (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: t.muted, marginBottom: 4 }}>
                    <span>Kernel Radius</span>
                    <span style={{ color: t.accent, fontWeight: 700 }}>{params.kernel_size}x{params.kernel_size}</span>
                  </div>
                  <input
                    type="range" min="3" max="25" step="2"
                    value={params.kernel_size}
                    onChange={(e) => setParams({ ...params, kernel_size: Number(e.target.value) })}
                    style={{ width: "100%", accentColor: t.accent }}
                  />
                </div>
              )}

              {/* ELA Forensics Controls */}
              {activeFilter === "ela" && (
                <>
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: t.muted, marginBottom: 4 }}>
                      <span>JPEG Recompress Quality</span>
                      <span style={{ color: t.accent, fontWeight: 700 }}>{params.quality}%</span>
                    </div>
                    <input
                      type="range" min="60" max="98" step="2"
                      value={params.quality}
                      onChange={(e) => setParams({ ...params, quality: Number(e.target.value) })}
                      style={{ width: "100%", accentColor: t.accent }}
                    />
                  </div>
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: t.muted, marginBottom: 4 }}>
                      <span>Difference Scale Factor</span>
                      <span style={{ color: t.accent, fontWeight: 700 }}>{params.scale}x</span>
                    </div>
                    <input
                      type="range" min="5" max="30" step="1"
                      value={params.scale}
                      onChange={(e) => setParams({ ...params, scale: Number(e.target.value) })}
                      style={{ width: "100%", accentColor: t.accent }}
                    />
                  </div>
                </>
              )}

              {/* Threshold Controls */}
              {activeFilter === "binary_threshold" && (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: t.muted, marginBottom: 4 }}>
                    <span>Intensity Cutoff</span>
                    <span style={{ color: t.accent, fontWeight: 700 }}>{params.threshold_val} / 255</span>
                  </div>
                  <input
                    type="range" min="20" max="240" step="5"
                    value={params.threshold_val}
                    onChange={(e) => setParams({ ...params, threshold_val: Number(e.target.value) })}
                    style={{ width: "100%", accentColor: t.accent }}
                  />
                </div>
              )}

              <button
                onClick={() => runFilter(activeFilter)}
                disabled={processing}
                style={{
                  width: "100%", padding: "8px 14px", borderRadius: 8,
                  background: `linear-gradient(135deg, ${t.accent}, #7c3aed)`,
                  color: "#fff", border: "none", cursor: "pointer",
                  fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700,
                  marginTop: 6,
                }}
              >
                {processing ? "PROCESSING..." : "APPLY TUNING"}
              </button>
            </div>
          )}

          {/* Transfer to Verification Hub */}
          {imgFile && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.faint, letterSpacing: ".2em", marginBottom: 2 }}>
                CONTINUE VERIFICATION
              </div>
              <button
                onClick={handleSendToOCR}
                style={{
                  padding: "9px 14px", borderRadius: 8,
                  background: t.accent + "15", border: `1px solid ${t.accent}40`,
                  color: t.accent, cursor: "pointer",
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  fontFamily: "'Space Grotesk',sans-serif", fontSize: 12, fontWeight: 600,
                }}
              >
                <span>Extract Text with OCR Check</span>
                <Ic.Arr s={14} />
              </button>
              <button
                onClick={handleSendToAIDetect}
                style={{
                  padding: "9px 14px", borderRadius: 8,
                  background: t.card, border: `1px solid ${t.border}`,
                  color: t.text, cursor: "pointer",
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  fontFamily: "'Space Grotesk',sans-serif", fontSize: 12, fontWeight: 600,
                }}
              >
                <span>Run AI Image Forensics</span>
                <Ic.Eye s={14} />
              </button>
            </div>
          )}
        </div>

        {/* ───── RIGHT PANEL: INTERACTIVE CANVAS & TELEMETRY ───── */}
        <div style={{ padding: "28px 40px", display: "flex", flexDirection: "column", overflowY: "auto" }}>
          
          {/* Top Bar: View Modes & Download */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20, flexWrap: "wrap", gap: 14 }}>
            {/* View Mode Toggle */}
            <div style={{ display: "flex", gap: 6, background: t.card, padding: 4, borderRadius: 10, border: `1px solid ${t.line}` }}>
              {[
                { id: "split", label: "SPLIT COMPARISON" },
                { id: "processed", label: "FILTERED ONLY" },
                { id: "original", label: "ORIGINAL" },
                { id: "suite", label: "FORENSIC SUITE GRID" },
              ].map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    if (m.id === "suite" && !forensicSuite) {
                      runForensicSuite();
                    } else {
                      setViewMode(m.id);
                    }
                  }}
                  disabled={!imgFile}
                  style={{
                    padding: "6px 12px", borderRadius: 6,
                    background: viewMode === m.id ? t.accent : "transparent",
                    color: viewMode === m.id ? "#fff" : t.muted,
                    border: "none", cursor: imgFile ? "pointer" : "not-allowed",
                    fontFamily: "'DM Mono',monospace", fontSize: 10, fontWeight: 700,
                    transition: "all .2s ease",
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Download Actions */}
            {processedUrl && (
              <div style={{ display: "flex", gap: 10 }}>
                <button
                  onClick={handleDownloadImage}
                  style={{
                    display: "flex", alignItems: "center", gap: 6,
                    padding: "7px 14px", borderRadius: 8,
                    background: t.card, border: `1px solid ${t.border}`,
                    color: t.text, fontFamily: "'DM Mono',monospace", fontSize: 11,
                    cursor: "pointer",
                  }}
                >
                  <Ic.Download s={14} />
                  SAVE FILTERED
                </button>
              </div>
            )}
          </div>

          {/* ─── CANVAS PREVIEW AREA ─── */}
          {!originalUrl ? (
            /* Upload Placeholder */
            <div
              onClick={() => fileRef.current?.click()}
              style={{
                flex: 1, minHeight: 420, borderRadius: 16,
                border: `2px dashed ${t.border}`, background: t.card + "50",
                display: "flex", flexDirection: "column", alignItems: "center",
                justifyContent: "center", cursor: "pointer", transition: "all .3s ease",
                padding: 40, textAlign: "center",
              }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = t.accent + "80"; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = t.border; }}
            >
              <div style={{ width: 72, height: 72, borderRadius: 20, background: t.accent + "18", color: t.accent, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 18 }}>
                <Ic.Img s={36} />
              </div>
              <h3 style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 18, color: t.text, marginBottom: 8, fontWeight: 700 }}>
                Upload an image to start Computer Vision processing
              </h3>
              <p style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 13, color: t.muted, maxWidth: 440, lineHeight: 1.6 }}>
                Supports JPG, PNG, and WebP. You can test noise suppression, Canny boundaries,
                frequency spectrums, or OCR prep with full empirical telemetry.
              </p>
            </div>
          ) : viewMode === "suite" && forensicSuite ? (
            /* Forensic Suite 5-Grid Matrix */
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 20 }}>
              <div style={{ padding: "16px 20px", borderRadius: 12, background: t.accent + "10", border: `1px solid ${t.accent}30` }}>
                <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.accent, fontWeight: 700, letterSpacing: ".15em", marginBottom: 8 }}>
                  FORENSIC ALGORITHMIC FINDINGS:
                </div>
                {forensicSuite.findings?.map((f, i) => (
                  <div key={i} style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 13, color: t.text, marginBottom: 4, display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ color: t.accent }}>◆</span> {f}
                  </div>
                ))}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16 }}>
                {[
                  { title: "ERROR LEVEL ANALYSIS (ELA)", img: forensicSuite.artifacts.ela, desc: "Compression variance" },
                  { title: "2D FOURIER SPECTRUM (FFT)", img: forensicSuite.artifacts.fft_spectrum, desc: "Periodic lattice artifacts" },
                  { title: "HIGH-PASS NOISE RESIDUAL", img: forensicSuite.artifacts.noise_residual, desc: "Sensor PRNU signature" },
                  { title: "CANNY STRUCTURAL EDGES", img: forensicSuite.artifacts.canny_edges, desc: "Boundary continuity" },
                  { title: "LUMINANCE HEATMAP", img: forensicSuite.artifacts.luminance_heatmap, desc: "Lighting consistency" },
                  { title: "ORIGINAL IMAGE", img: originalUrl, desc: "Raw input" },
                ].map((item, idx) => (
                  <div key={idx} style={{ borderRadius: 12, overflow: "hidden", border: `1px solid ${t.line}`, background: t.card }}>
                    <div style={{ height: 190, overflow: "hidden", position: "relative" }}>
                      <img src={item.img} alt={item.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    </div>
                    <div style={{ padding: "10px 14px", borderTop: `1px solid ${t.line}` }}>
                      <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700, color: t.text }}>
                        {item.title}
                      </div>
                      <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 11, color: t.muted }}>
                        {item.desc}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : viewMode === "split" ? (
            /* Interactive Split Comparison Slider */
            <div style={{ flex: 1, minHeight: 460, position: "relative", borderRadius: 16, overflow: "hidden", border: `1px solid ${t.line}`, background: "#050508", display: "flex", alignItems: "center", justifyContent: "center" }}>
              {processing && (
                <div style={{ position: "absolute", inset: 0, zIndex: 10, background: "rgba(0,0,0,.6)", backdropFilter: "blur(6px)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                  <Scanner t={t} />
                  <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 12, color: t.accent, marginTop: 14, letterSpacing: ".15em" }}>
                    APPLYING {activeFilter.toUpperCase()}...
                  </span>
                </div>
              )}

              {/* Original Layer (Left) */}
              <img
                src={originalUrl}
                alt="Original"
                style={{
                  position: "absolute", top: 0, left: 0, width: "100%", height: "100%",
                  objectFit: "contain", pointerEvents: "none",
                }}
              />

              {/* Processed Layer with Clip Path (Right) */}
              {processedUrl && (
                <img
                  src={processedUrl}
                  alt="Processed"
                  style={{
                    position: "absolute", top: 0, left: 0, width: "100%", height: "100%",
                    objectFit: "contain",
                    clipPath: `polygon(${splitPos}% 0, 100% 0, 100% 100%, ${splitPos}% 100%)`,
                    pointerEvents: "none",
                  }}
                />
              )}

              {/* Split Line */}
              {processedUrl && (
                <div
                  style={{
                    position: "absolute", top: 0, bottom: 0, left: `${splitPos}%`,
                    width: 2, background: t.accent, boxShadow: `0 0 12px ${t.accent}`,
                    zIndex: 5, pointerEvents: "none",
                  }}
                >
                  <div
                    style={{
                      position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)",
                      width: 28, height: 28, borderRadius: "50%", background: t.accent,
                      border: "2px solid #fff", display: "flex", alignItems: "center", justifyContent: "center",
                      color: "#fff", fontSize: 10, fontWeight: 900,
                    }}
                  >
                    ↔
                  </div>
                </div>
              )}

              {/* Interactive Range Slider Invisible Overlay */}
              {processedUrl && (
                <input
                  type="range" min="0" max="100" value={splitPos}
                  onChange={(e) => setSplitPos(Number(e.target.value))}
                  style={{
                    position: "absolute", inset: 0, opacity: 0, cursor: "ew-resize",
                    zIndex: 8, width: "100%", height: "100%", margin: 0,
                  }}
                />
              )}

              {/* Badges */}
              <div style={{ position: "absolute", top: 16, left: 16, padding: "4px 10px", borderRadius: 6, background: "rgba(0,0,0,.7)", color: "#fff", fontFamily: "'DM Mono',monospace", fontSize: 10, border: "1px solid rgba(255,255,255,.15)" }}>
                ORIGINAL (LEFT)
              </div>
              <div style={{ position: "absolute", top: 16, right: 16, padding: "4px 10px", borderRadius: 6, background: "rgba(0,0,0,.7)", color: t.accent, fontFamily: "'DM Mono',monospace", fontSize: 10, border: `1px solid ${t.accent}40` }}>
                {activeFilter.toUpperCase()} (RIGHT)
              </div>
            </div>
          ) : (
            /* Single Image Preview Mode (Processed or Original) */
            <div style={{ flex: 1, minHeight: 460, position: "relative", borderRadius: 16, overflow: "hidden", border: `1px solid ${t.line}`, background: "#050508", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <img
                src={viewMode === "processed" && processedUrl ? processedUrl : originalUrl}
                alt="Preview"
                style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
              />
            </div>
          )}

          {/* Filter Description Card */}
          {filterDesc && (
            <div style={{ marginTop: 16, padding: "12px 18px", borderRadius: 10, background: t.card, border: `1px solid ${t.line}`, display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ color: t.accent }}><Ic.Sparkles s={18} /></div>
              <span style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 13, color: t.muted }}>
                <strong style={{ color: t.text }}>Active Filter: </strong> {filterDesc}
              </span>
            </div>
          )}

          {/* ─── REAL-TIME CV TELEMETRY METRICS ─── */}
          {metrics && (
            <div style={{ marginTop: 24, paddingTop: 20, borderTop: `1px solid ${t.line}` }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
                <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.accent, letterSpacing: ".2em", fontWeight: 700 }}>
                  CV QUANTITATIVE METRICS & TELEMETRY
                </span>
                <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.muted }}>
                  {metrics.dimensions} ({metrics.megapixels} MP)
                </span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
                {/* Sharpness */}
                <div style={{ padding: "14px 16px", borderRadius: 10, background: t.card, border: `1px solid ${t.line}` }}>
                  <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.faint, letterSpacing: ".1em" }}>LAPLACIAN SHARPNESS</div>
                  <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 26, color: t.accent, lineHeight: 1.2, marginTop: 4 }}>
                    {metrics.sharpness_score}
                  </div>
                  <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 11, color: t.muted }}>
                    {metrics.sharpness_rating}
                  </div>
                </div>

                {/* Noise Estimate */}
                <div style={{ padding: "14px 16px", borderRadius: 10, background: t.card, border: `1px solid ${t.line}` }}>
                  <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.faint, letterSpacing: ".1em" }}>SENSOR NOISE RESIDUAL</div>
                  <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 26, color: metrics.noise_estimate > 10 ? t.mid : t.hi, lineHeight: 1.2, marginTop: 4 }}>
                    {metrics.noise_estimate}
                  </div>
                  <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 11, color: t.muted }}>
                    {metrics.noise_rating}
                  </div>
                </div>

                {/* ELA Discrepancy */}
                <div style={{ padding: "14px 16px", borderRadius: 10, background: t.card, border: `1px solid ${t.line}` }}>
                  <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.faint, letterSpacing: ".1em" }}>ELA MAX DISCREPANCY</div>
                  <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 26, color: metrics.ela_max_diff > 80 ? t.lo : t.hi, lineHeight: 1.2, marginTop: 4 }}>
                    {metrics.ela_max_diff}
                  </div>
                  <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 11, color: t.muted }}>
                    Mean: {metrics.ela_mean_diff}
                  </div>
                </div>

                {/* Entropy */}
                <div style={{ padding: "14px 16px", borderRadius: 10, background: t.card, border: `1px solid ${t.line}` }}>
                  <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 10, color: t.faint, letterSpacing: ".1em" }}>SHANNON ENTROPY</div>
                  <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 26, color: t.text, lineHeight: 1.2, marginTop: 4 }}>
                    {metrics.entropy}
                  </div>
                  <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 11, color: t.muted }}>
                    Contrast: {metrics.contrast_score}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
