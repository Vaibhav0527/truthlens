import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import { backendUrl, serverUrl } from "../src/config";
import "./news.css";

const topics = ["Latest", "India", "World", "Technology", "Business", "Science", "Sports", "Saved", "History"];
const PREF_TOPICS = ["India", "World", "Technology", "Business", "Science", "Sports"];
const date = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function authHeaders() {
  const token = localStorage.getItem("token");
  return { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) };
}

async function bookmarks(method, url, signal) {
  const response = await fetch(backendUrl + "/api/news/bookmarks", {
    method, signal, credentials: "include",
    headers: authHeaders(),
    body: url ? JSON.stringify({ url }) : undefined,
  });
  if (!response.ok) throw Error("Bookmark request failed");
  if (method === "GET") return (await response.json()).articles;
}

export default function NewsPage({ t }) {
  const { userData, authChecked } = useSelector((state) => state.user);
  const account = userData?._id;
  return <Reader key={account || "guest"} t={t} account={account} authChecked={authChecked} />;
}

function Reader({ t, account, authChecked }) {
  const [topic, setTopic] = useState("Latest");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(Boolean(account));
  const [syncError, setSyncError] = useState("");
  const [history, setHistory] = useState([]);
  const [preferredTopics, setPreferredTopics] = useState([]);
  const [saved, setSaved] = useState(() => {
    if (account) return [];
    try {
      const rows = JSON.parse(localStorage.getItem("truth.news") || "[]");
      return rows.filter((x) => typeof x?.title === "string" && /^https:\/\//.test(x.url) && Number.isFinite(Date.parse(x.published)));
    } catch { return []; }
  });

  useEffect(() => {
    const controller = new AbortController();
    if (account) {
      bookmarks("GET", null, controller.signal).then((rows) => {
        if (!controller.signal.aborted) { setSaved(rows); setSyncError(""); setBusy(false); }
      }).catch(() => {
        if (!controller.signal.aborted) { setSyncError("Could not load your saved articles."); setBusy(false); }
      });

      fetch(backendUrl + "/api/news/history", { signal: controller.signal, credentials: "include", headers: authHeaders() })
        .then((r) => (r.ok ? r.json() : { articles: [] }))
        .then((d) => { if (!controller.signal.aborted) setHistory(d.articles || []); })
        .catch(() => {});

      fetch(backendUrl + "/api/news/preferences", { signal: controller.signal, credentials: "include", headers: authHeaders() })
        .then((r) => (r.ok ? r.json() : { preferredTopics: [] }))
        .then((d) => { if (!controller.signal.aborted) setPreferredTopics(d.preferredTopics || []); })
        .catch(() => {});
    }

    async function load() {
      try {
        const params = new URLSearchParams({ page: String(page), limit: "24" });
        if (!["Latest", "Saved", "History"].includes(topic)) params.set("topic", topic);
        if (query.trim()) params.set("q", query.trim());

        let response;
        try {
          response = await fetch(`${backendUrl}/api/news?${params.toString()}`, { signal: controller.signal });
          if (!response.ok) throw Error();
        } catch {
          response = await fetch(serverUrl + "/news", { signal: controller.signal });
        }
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!Array.isArray(data.articles)) throw Error();
        setFeed(data);
        setError(data.articles.length ? "" : "No recent stories available. Try again later.");
      } catch {
        if (!controller.signal.aborted) setError("News could not be refreshed. Check your connection and retry.");
      }
    }
    load();
    const timer = setInterval(load, 900000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [refresh, account, topic, query, page]);

  async function bookmark(article, active) {
    const next = active ? saved.filter((x) => x.url !== article.url) : [article, ...saved];
    try {
      setBusy(true);
      if (account) await bookmarks(active ? "DELETE" : "PUT", article.url);
      else localStorage.setItem("truth.news", JSON.stringify(next));
      setSyncError("");
      setSaved(next);
    } catch { setSyncError("Could not update this bookmark. Please retry."); }
    finally { setBusy(false); }
  }

  function recordRead(article) {
    if (!account) return;
    setHistory((prev) => [article, ...prev.filter((x) => x.url !== article.url)].slice(0, 50));
    fetch(backendUrl + "/api/news/history", {
      method: "POST",
      credentials: "include",
      headers: authHeaders(),
      body: JSON.stringify({ url: article.url }),
    }).catch(() => {});
  }

  async function togglePreference(topicName) {
    if (!account) return;
    const next = preferredTopics.includes(topicName)
      ? preferredTopics.filter((x) => x !== topicName)
      : [...preferredTopics, topicName];
    setPreferredTopics(next);
    fetch(backendUrl + "/api/news/preferences", {
      method: "PUT",
      credentials: "include",
      headers: authHeaders(),
      body: JSON.stringify({ preferredTopics: next }),
    }).catch(() => {});
  }

  const baseRows = topic === "Saved" ? saved : topic === "History" ? history : feed?.articles || [];
  const rows = baseRows.filter((a) =>
    (["Latest", "Saved", "History"].includes(topic) || a.topic === topic) &&
    [a.title, a.publisher, a.summary].join(" ").toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <main className="daily" style={{ "--ink": t.text, "--rule": t.bStrong, "--mark": t.accent }}>
      <header>
        <div><small>TRUTHSEARCH / BRIEFING</small><h1>Daily news</h1></div>
        <input type="search" aria-label="Search news" placeholder="Search headlines or publishers" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
      </header>
      <p>Publisher summaries &middot; Not independently verified
        {feed?.updated > 0 && " / Last fetched " + date.format(feed.updated * 1000)}</p>
      <nav aria-label="News topics">{topics.map((x) =>
        <button key={x} aria-pressed={x === topic} onClick={() => { setTopic(x); setPage(1); }}>
          {x}{x === "Saved" && " (" + saved.length + ")"}{x === "History" && account ? " (" + history.length + ")" : ""}
        </button>)}</nav>
      {account && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 14, fontSize: 12 }}>
          <span style={{ opacity: 0.7 }}>Preferences:</span>
          {PREF_TOPICS.map((pt) => {
            const on = preferredTopics.includes(pt);
            return (
              <button
                key={pt}
                type="button"
                aria-pressed={on}
                onClick={() => togglePreference(pt)}
                style={{
                  padding: "3px 10px", borderRadius: 12, cursor: "pointer",
                  border: `1px solid ${on ? t.accent : t.bStrong}`,
                  background: on ? `${t.accent}22` : "transparent",
                  color: on ? t.accent : t.text, fontSize: 11,
                }}
              >
                {on ? "✓ " : "+ "}{pt}
              </button>
            );
          })}
        </div>
      )}
      {syncError && <p role="alert">{syncError} <button onClick={() => setRefresh((n) => n + 1)}>Retry</button></p>}
      {topic === "Saved" && <p>{account ? "Saved to your account" : "Guest bookmarks stay on this device."}</p>}
      {topic === "History" && <p>{account ? "Synced reading history across devices." : "Sign in to sync your reading history."}</p>}
      {error && <p role="alert">{error} <button onClick={() => setRefresh((n) => n + 1)}>Retry</button></p>}
      {topic !== "Saved" && topic !== "History" && feed?.delayed?.length > 0 && <p>Delayed or unavailable feeds: {feed.delayed.join(", ")}</p>}
      {!rows.length && !error && <p role="status">{topic === "Saved" && !saved.length ? "Save stories to read later." : topic === "History" ? "No reading history yet." : !feed ? "Loading headlines..." : "No matching stories."}</p>}
      <section>{rows.map((a) => {
        const active = saved.some((x) => x.url === a.url);
        return <article key={a.url}>
          <small>{a.topic} / {a.publisher} &middot; <time dateTime={a.published}>{date.format(new Date(a.published))}</time></small>
          <h2><a href={a.url} target="_blank" rel="noopener noreferrer" onClick={() => recordRead(a)}>{a.title}</a></h2>
          {a.summary && a.summary !== a.title && <p>{a.summary}</p>}
          <footer>
            <a href={a.url} target="_blank" rel="noopener noreferrer" onClick={() => recordRead(a)}>Read original &#8599;</a>
            <Link to="/factcheck" state={{ story: a }} onClick={() => { recordRead(a); window.scrollTo(0, 0); }}>Fact-check article</Link>
            <button disabled={busy || !authChecked} aria-pressed={active} onClick={() => bookmark(a, active)}>{active ? "Unsave" : "Save"}</button>
          </footer>
        </article>;
      })}</section>
      {!["Saved", "History"].includes(topic) && feed?.pagination?.pages > 1 && (
        <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 24 }}>
          <button disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Prev</button>
          <span>Page {feed.pagination.page} / {feed.pagination.pages}</span>
          <button disabled={page >= feed.pagination.pages} onClick={() => setPage((p) => Math.min(feed.pagination.pages, p + 1))}>Next</button>
        </div>
      )}
    </main>
  );
}
