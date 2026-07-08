import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import Footer from "../components/Footer";
import { BACKEND, getAuthConfig } from "../utils/factcheckHelpers";

export default function DeveloperPage({ t, setPage }) {
  const { userData, authChecked } = useSelector((state) => state.user);
  const navigate = useNavigate();
  const [keys, setKeys] = useState([]);
  const [name, setName] = useState("");
  const [newRawKey, setNewRawKey] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchKeys = useCallback(async () => {
    if (!userData) return;
    try {
      const { data } = await axios.get(`${BACKEND}/api/keys`, getAuthConfig());
      setKeys(data.keys || []);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load API keys");
    }
  }, [userData]);

  useEffect(() => {
    fetchKeys();
  }, [fetchKeys]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNewRawKey(null);
    try {
      const { data } = await axios.post(
        `${BACKEND}/api/keys`,
        { name: name.trim() || "Production Key" },
        getAuthConfig()
      );
      setNewRawKey(data.rawKey);
      setName("");
      fetchKeys();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to generate key");
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async (id) => {
    try {
      await axios.delete(`${BACKEND}/api/keys/${id}`, getAuthConfig());
      setKeys((prev) => prev.filter((k) => k._id !== id));
    } catch (err) {
      setError(err.response?.data?.message || "Failed to revoke key");
    }
  };

  return (
    <div style={{ paddingTop: 108, minHeight: "100vh", position: "relative", zIndex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ maxWidth: 1040, width: "100%", margin: "0 auto", padding: "24px 28px 64px", flex: 1, boxSizing: "border-box" }}>
        <button
          onClick={() => setPage("landing")}
          style={{
            padding: "6px 14px", borderRadius: 8, border: `1px solid ${t.border}`,
            background: "transparent", color: t.muted, fontFamily: "'DM Mono',monospace",
            fontSize: 10, letterSpacing: ".08em", cursor: "pointer", marginBottom: 18,
          }}
        >
          ← BACK
        </button>

        <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 52, letterSpacing: ".03em", color: t.text, lineHeight: .95 }}>
          DEVELOPER API PORTAL
        </div>
        <p style={{ fontFamily: "'Space Grotesk',sans-serif", color: t.muted, fontSize: 15, marginTop: 8, marginBottom: 28 }}>
          Generate personal API keys to call TruthLens Multi-Agent Fact-Checking via <code style={{ color: t.accent }}>POST /api/v1/verify</code>
        </p>

        {!authChecked ? (
          <div style={{ color: t.muted, fontFamily: "'DM Mono',monospace" }}>CHECKING SESSION...</div>
        ) : !userData ? (
          <div style={{ padding: 48, textAlign: "center", borderRadius: 16, background: t.card, border: `1px solid ${t.border}` }}>
            <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 28, color: t.text, marginBottom: 8 }}>
              SIGN IN TO MANAGE API KEYS
            </div>
            <p style={{ fontFamily: "'Space Grotesk',sans-serif", color: t.muted, fontSize: 14, marginBottom: 20 }}>
              Authenticate to create rate-limited API keys and track quota usage.
            </p>
            <button
              onClick={() => navigate("/login")}
              style={{
                padding: "10px 22px", borderRadius: 10, background: t.accent, color: "#fff",
                border: "none", fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700, cursor: "pointer",
              }}
            >
              SIGN IN
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
            <form onSubmit={handleCreate} style={{ display: "flex", gap: 10, flexWrap: "wrap", background: t.card, border: `1px solid ${t.border}`, borderRadius: 16, padding: 20 }}>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Key label (e.g., Chrome Extension, Newsroom Bot)"
                style={{
                  flex: "1 1 260px", padding: "11px 14px", borderRadius: 10,
                  background: t.input, border: `1px solid ${t.border}`, color: t.text,
                  fontFamily: "'Space Grotesk',sans-serif", fontSize: 14, outline: "none",
                }}
              />
              <button
                type="submit"
                disabled={loading}
                style={{
                  padding: "11px 20px", borderRadius: 10, background: t.accent, color: "#fff",
                  border: "none", fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700,
                  letterSpacing: ".08em", cursor: "pointer",
                }}
              >
                {loading ? "GENERATING..." : "+ GENERATE API KEY"}
              </button>
            </form>

            {newRawKey && (
              <div style={{ padding: 18, borderRadius: 14, background: "rgba(16,185,129,.1)", border: "1px solid rgba(16,185,129,.35)" }}>
                <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: "#10b981", marginBottom: 6 }}>
                  SAVE THIS KEY NOW — IT WILL NOT BE SHOWN AGAIN:
                </div>
                <code style={{ fontFamily: "'DM Mono',monospace", fontSize: 13, color: t.text, wordBreak: "break-all" }}>
                  {newRawKey}
                </code>
              </div>
            )}

            {error && (
              <div style={{ padding: 14, borderRadius: 10, background: `${t.lo}15`, color: t.lo, fontSize: 14 }}>
                {error}
              </div>
            )}

            <div style={{ background: t.card, border: `1px solid ${t.border}`, borderRadius: 16, padding: 20 }}>
              <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.muted, letterSpacing: ".1em", marginBottom: 14 }}>
                ACTIVE KEYS ({keys.length} / 5)
              </div>
              {keys.length === 0 ? (
                <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 14, color: t.muted }}>
                  No API keys generated yet.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {keys.map((k) => (
                    <div key={k._id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, padding: 14, borderRadius: 12, background: t.input, border: `1px solid ${t.border}` }}>
                      <div>
                        <div style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 15, fontWeight: 700, color: t.text }}>{k.name}</div>
                        <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 12, color: t.accent }}>{k.keyPrefix}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                        <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.muted }}>
                          USAGE: {k.usageCount} / {k.dailyLimit}
                        </span>
                        <button
                          onClick={() => handleRevoke(k._id)}
                          style={{
                            padding: "6px 12px", borderRadius: 8, background: "transparent",
                            border: `1px solid ${t.lo}45`, color: t.lo,
                            fontFamily: "'DM Mono',monospace", fontSize: 10, cursor: "pointer",
                          }}
                        >
                          REVOKE
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ background: t.card, border: `1px solid ${t.border}`, borderRadius: 16, padding: 20 }}>
              <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: t.accent, letterSpacing: ".1em", marginBottom: 10 }}>
                QUICKSTART (CURL)
              </div>
              <pre style={{ margin: 0, overflowX: "auto", fontFamily: "'DM Mono',monospace", fontSize: 12, color: t.text, lineHeight: 1.6 }}>
{`curl -X POST ${BACKEND}/api/v1/verify \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_TL_LIVE_KEY" \\
  -d '{"claim": "Python was named after Monty Python."}'`}
              </pre>
            </div>
          </div>
        )}
      </div>
      <Footer />
    </div>
  );
}
