import json
from datetime import datetime, timezone
from typing import Any

import numpy as np
from langchain_core.prompts import ChatPromptTemplate
from pydantic import BaseModel, Field

from embeddings import embed_texts
from grounding import sanitize_evidence_text
from llm_config import get_llm


class CoverageComparison(BaseModel):
    shared_facts: list[str] = Field(default_factory=list, description="Facts corroborated by multiple publishers.")
    discrepancies: list[str] = Field(default_factory=list, description="Differences in framing, figures, or emphasis across publishers.")
    unsupported_statements: list[str] = Field(default_factory=list, description="Claims appearing in only one source without corroborating detail.")
    ai_analysis_note: str = Field(default="AI synthesis comparing publisher reporting; verify primary sources.")


class DailyBriefing(BaseModel):
    headline: str = Field(default="Daily Intelligence Briefing")
    bullets: list[str] = Field(default_factory=list, description="3 to 5 concise bullets with [Publisher](url) citations.")
    ai_disclaimer: str = Field(default="AI-generated summary of publisher RSS reporting; not independent verification.")


class ExtractedArticleClaims(BaseModel):
    claims: list[str] = Field(default_factory=list, description="1 to 5 distinct verifiable factual claims from the article.")


def cluster_articles(articles: list[dict[str, Any]], threshold: float = 0.72) -> list[dict[str, Any]]:
    if not articles:
        return []
    texts = [f"{a.get('title', '')}. {a.get('summary', '')}" for a in articles]
    vecs = embed_texts(texts)
    sim_matrix = vecs @ vecs.T

    visited = set()
    clusters: list[dict[str, Any]] = []
    for i in range(len(articles)):
        if i in visited:
            continue
        group_idx = [i]
        visited.add(i)
        for j in range(i + 1, len(articles)):
            if j not in visited and float(sim_matrix[i, j]) >= threshold:
                group_idx.append(j)
                visited.add(j)
        members = [articles[k] for k in group_idx]
        publishers = sorted({m.get("publisher", "Unknown") for m in members})
        topics = sorted({m.get("topic", "General") for m in members})
        clusters.append({
            "cluster_id": f"clu_{i}",
            "lead_title": members[0].get("title", ""),
            "article_count": len(members),
            "publisher_count": len(publishers),
            "publishers": publishers,
            "topics": topics,
            "articles": members,
        })

    clusters.sort(key=lambda c: (c["publisher_count"], c["article_count"]), reverse=True)
    return clusters


def compute_trending(articles: list[dict[str, Any]], top_k: int = 8) -> list[dict[str, Any]]:
    clusters = cluster_articles(articles, threshold=0.70)
    now = datetime.now(timezone.utc).timestamp()
    ranked = []
    for c in clusters:
        ages_hrs = []
        for a in c["articles"]:
            try:
                ts = datetime.fromisoformat(str(a["published"]).replace("Z", "+00:00")).timestamp()
                ages_hrs.append(max(0.5, (now - ts) / 3600.0))
            except Exception:
                ages_hrs.append(12.0)
        recency = sum(1.0 / (1.0 + h / 6.0) for h in ages_hrs) / max(1, len(ages_hrs))
        score = round(c["article_count"] * (1.0 + 0.5 * c["publisher_count"]) * recency, 3)
        ranked.append({
            "topic": c["topics"][0] if c["topics"] else "World",
            "headline": c["lead_title"],
            "activity_score": score,
            "article_count": c["article_count"],
            "publisher_count": c["publisher_count"],
            "publishers": c["publishers"],
            "sample_url": c["articles"][0].get("url"),
        })
    ranked.sort(key=lambda x: x["activity_score"], reverse=True)
    return ranked[:top_k]


def recommend_articles(
    articles: list[dict[str, Any]],
    preferred_topics: list[str] | None = None,
    history_texts: list[str] | None = None,
    top_k: int = 15,
) -> list[dict[str, Any]]:
    if not articles:
        return []
    pref_set = {t.lower() for t in (preferred_topics or [])}
    art_texts = [f"{a.get('title', '')}. {a.get('summary', '')}" for a in articles]
    art_vecs = embed_texts(art_texts)

    profile_vec = None
    if history_texts:
        hist_vecs = embed_texts(history_texts[:20])
        mean_vec = np.mean(hist_vecs, axis=0)
        norm = np.linalg.norm(mean_vec)
        if norm > 0:
            profile_vec = mean_vec / norm

    scored = []
    for a, vec in zip(articles, art_vecs):
        sim = float(np.dot(vec, profile_vec)) if profile_vec is not None else 0.0
        topic_boost = 0.25 if str(a.get("topic", "")).lower() in pref_set else 0.0
        scored.append({**a, "relevance_score": round(sim + topic_boost, 4)})

    scored.sort(key=lambda x: x["relevance_score"], reverse=True)
    return scored[:top_k]


def compare_coverage(articles: list[dict[str, Any]]) -> dict[str, Any]:
    if len(articles) < 2:
        return {
            "shared_facts": [articles[0].get("summary", "")] if articles else [],
            "discrepancies": [],
            "unsupported_statements": [],
            "publisher_reporting": articles,
            "ai_analysis_note": "Need at least 2 publisher articles to compare coverage.",
        }

    sanitized = [
        {
            "publisher": a.get("publisher", "Unknown"),
            "url": a.get("url", ""),
            "title": sanitize_evidence_text(a.get("title", "")),
            "summary": sanitize_evidence_text(a.get("summary", "")),
        }
        for a in articles[:6]
    ]
    try:
        llm = get_llm().with_structured_output(CoverageComparison)
        prompt = ChatPromptTemplate.from_template(
            "Compare how these publishers report on the same event. "
            "Separate corroborated shared facts, discrepancies, and single-source unsupported statements.\n\nARTICLES:\n{articles}"
        )
        res = (prompt | llm).invoke({"articles": json.dumps(sanitized, ensure_ascii=False)})
        return {**res.model_dump(), "publisher_reporting": sanitized}
    except Exception:
        return {
            "shared_facts": [a["title"] for a in sanitized[:2]],
            "discrepancies": ["Automated LLM comparison unavailable; inspect publisher summaries directly."],
            "unsupported_statements": [],
            "publisher_reporting": sanitized,
            "ai_analysis_note": "Fallback lexical grouping; AI comparison model unavailable.",
        }


def generate_daily_briefing(articles: list[dict[str, Any]]) -> dict[str, Any]:
    top = articles[:8]
    if not top:
        return {"headline": "Daily Briefing", "bullets": [], "sources": [], "ai_disclaimer": "No articles available."}
    sanitized = [
        {"publisher": a.get("publisher", ""), "topic": a.get("topic", ""), "title": sanitize_evidence_text(a.get("title", "")), "url": a.get("url", "")}
        for a in top
    ]
    valid_urls = {a["url"] for a in sanitized if a["url"]}
    try:
        llm = get_llm().with_structured_output(DailyBriefing)
        prompt = ChatPromptTemplate.from_template(
            "Write a concise daily news briefing from the publisher items below. "
            "Every bullet MUST cite its source as [Publisher](url) using ONLY the provided URLs.\n\nITEMS:\n{items}"
        )
        res = (prompt | llm).invoke({"items": json.dumps(sanitized, ensure_ascii=False)})
        data = res.model_dump()
        data["sources"] = sorted(valid_urls)
        return data
    except Exception:
        return {
            "headline": "Daily Publisher Headlines",
            "bullets": [f"[{a['publisher']}]({a['url']}): {a['title']}" for a in sanitized[:5]],
            "sources": sorted(valid_urls),
            "ai_disclaimer": "Direct publisher summary list (LLM briefing unavailable).",
        }


def extract_article_claims(title: str, text: str) -> list[str]:
    clean = sanitize_evidence_text(f"{title}. {text}")[:3000]
    try:
        llm = get_llm().with_structured_output(ExtractedArticleClaims)
        prompt = ChatPromptTemplate.from_template(
            "Extract 1 to 5 distinct, atomic, verifiable factual claims from this news article.\n\nTEXT:\n{text}"
        )
        res = (prompt | llm).invoke({"text": clean})
        return [c.strip() for c in (res.claims or []) if c.strip()][:5]
    except Exception:
        return [title.strip()] if title.strip() else []
