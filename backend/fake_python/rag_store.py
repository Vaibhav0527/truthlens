import math
import re
from typing import Any
from urllib.parse import urlparse

import numpy as np



SEED_KNOWLEDGE = [
    {
        "claim": "The Great Wall of China is visible from space with the naked eye.",
        "verdict": "False",
        "confidence": 96,
        "explanation": "NASA astronauts and Apollo/ISS imagery confirm the Great Wall of China is not visible from space with the naked eye due to its narrow width and similar color to surrounding terrain.",
        "sources": ["https://www.nasa.gov/vision/space/workinginspace/great_wall.html"],
    },
    {
        "claim": "Python was named after the comedy group Monty Python.",
        "verdict": "True",
        "confidence": 98,
        "explanation": "Guido van Rossum named the Python programming language after the British comedy series Monty Python's Flying Circus, not the snake.",
        "sources": ["https://docs.python.org/3/faq/general.html"],
    },
    {
        "claim": "Drinking 8 glasses of water daily is medically proven mandatory.",
        "verdict": "Misleading",
        "confidence": 90,
        "explanation": "While hydration is essential, the '8x8' rule has no strict scientific mandate; total fluid needs vary by body size, climate, and activity, and include water from food.",
        "sources": ["https://www.nationalacademies.org/"],
    },
    {
        "claim": "Humans only use 10 percent of their brains.",
        "verdict": "False",
        "confidence": 98,
        "explanation": "Neuroimaging (fMRI, PET) demonstrates that virtually all regions of the human brain are active over the course of a day, even during simple tasks and sleep.",
        "sources": ["https://www.britannica.com/story/do-we-really-use-only-10-percent-of-our-brain"],
    },
    {
        "claim": "Mount Everest is the tallest mountain in the world.",
        "verdict": "Misleading",
        "confidence": 92,
        "explanation": "Mount Everest has the highest elevation above sea level (8,848.86 m), while Mauna Kea is taller from base to peak (~10,210 m) when measured from the ocean floor.",
        "sources": ["https://oceanservice.noaa.gov/facts/highestpoint.html"],
    },
    {
        "claim": "5G networks cause COVID-19.",
        "verdict": "False",
        "confidence": 99,
        "explanation": "The World Health Organization confirms viruses cannot travel on radio waves or mobile networks; COVID-19 is caused by the SARS-CoV-2 virus.",
        "sources": ["https://www.who.int/emergencies/diseases/novel-coronavirus-2019/advice-for-public/myth-busters"],
    },
]

HIGH_AUTHORITY_DOMAINS = {
    "nasa.gov", "who.int", "cdc.gov", "nih.gov", "nature.com", "science.org",
    "reuters.com", "apnews.com", "bbc.com", "bbc.co.uk", "snopes.com",
    "politifact.com", "factcheck.org", "altnews.in", "pib.gov.in", "noaa.gov",
    "docs.python.org", "nationalacademies.org",
}

ESTABLISHED_DOMAINS = {
    "wikipedia.org", "en.wikipedia.org", "britannica.com", "nytimes.com",
    "theguardian.com", "forbes.com", "bloomberg.com", "github.com",
    "arxiv.org", "ieee.org", "acm.org",
}


def _tokenize(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", (text or "").lower())


def score_source_credibility(url: str) -> dict[str, Any]:
    try:
        host = urlparse(url).hostname.lower().removeprefix("www.")
    except Exception:
        host = ""

    if not host:
        return {"url": url, "domain": "unknown", "tier": "General Web", "score": 55}

    if host.endswith(".gov") or host.endswith(".edu") or host.endswith(".gov.in") or host in HIGH_AUTHORITY_DOMAINS:
        return {"url": url, "domain": host, "tier": "High Authority", "score": 95}

    if host in ESTABLISHED_DOMAINS or any(host.endswith("." + d) for d in ESTABLISHED_DOMAINS):
        return {"url": url, "domain": host, "tier": "Established", "score": 82}

    return {"url": url, "domain": host, "tier": "General Web", "score": 62}


class HybridRAGStore:
    def __init__(self):
        # Only topic hints, never model-generated verdicts or historic citations.
        self.records = [{"claim": r["claim"]} for r in SEED_KNOWLEDGE]

    def search(self, query: str, top_k: int = 2, min_score: float = 0.38) -> list[dict[str, Any]]:
        q_tokens = _tokenize(query)
        if not q_tokens or not self.records:
            return []

        docs_tokens = [_tokenize(r.get("claim", "")) for r in self.records]
        vocab = sorted(set(q_tokens) | {t for dt in docs_tokens for t in dt})
        if not vocab:
            return []
        idx = {w: i for i, w in enumerate(vocab)}
        n_docs = len(docs_tokens) + 1

        idf = np.ones(len(vocab), dtype=np.float32)
        for w, i in idx.items():
            df = sum(1 for dt in docs_tokens if w in dt) + (1 if w in q_tokens else 0)
            idf[i] = math.log((n_docs + 1) / (df + 1)) + 1.0

        def vec(tokens: list[str]) -> np.ndarray:
            v = np.zeros(len(vocab), dtype=np.float32)
            for t in tokens:
                v[idx[t]] += 1.0
            v *= idf
            norm = np.linalg.norm(v)
            return v / norm if norm > 0 else v

        q_vec = vec(q_tokens)
        scored = []
        for r, dt in zip(self.records, docs_tokens):
            d_vec = vec(dt)
            sim = float(np.dot(q_vec, d_vec))
            if sim >= min_score:
                scored.append({**r, "similarity": round(sim, 3)})

        scored.sort(key=lambda x: x["similarity"], reverse=True)
        return scored[:top_k]


rag_store = HybridRAGStore()
