import hashlib
import logging
import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import numpy as np
from dotenv import load_dotenv
from rank_bm25 import BM25Okapi

from embeddings import embed_query, embed_texts, rerank_passages

load_dotenv(dotenv_path=Path(__file__).resolve().parent.parent / ".env", override=True)
logger = logging.getLogger("truthsearch.rag")

SEED_EVIDENCE = [
    {
        "claim": "The Great Wall of China is visible from space with the naked eye.",
        "sourceUrl": "https://www.nasa.gov/vision/space/workinginspace/great_wall.html",
        "excerpt": "NASA astronauts and ISS imagery confirm the Great Wall of China is not visible from space with the naked eye due to its narrow width and similar color to surrounding terrain.",
    },
    {
        "claim": "Python was named after the comedy group Monty Python.",
        "sourceUrl": "https://docs.python.org/3/faq/general.html",
        "excerpt": "Guido van Rossum named the Python programming language after the British comedy series Monty Python's Flying Circus, not the snake.",
    },
    {
        "claim": "Drinking 8 glasses of water daily is medically proven mandatory.",
        "sourceUrl": "https://www.nationalacademies.org/",
        "excerpt": "While hydration is essential, the 8x8 rule has no strict scientific mandate; total fluid needs vary by body size, climate, and activity, and include water from food.",
    },
    {
        "claim": "Humans only use 10 percent of their brains.",
        "sourceUrl": "https://www.britannica.com/story/do-we-really-use-only-10-percent-of-our-brain",
        "excerpt": "Neuroimaging (fMRI, PET) demonstrates that virtually all regions of the human brain are active over the course of a day, even during simple tasks and sleep.",
    },
    {
        "claim": "Mount Everest is the tallest mountain in the world.",
        "sourceUrl": "https://oceanservice.noaa.gov/facts/highestpoint.html",
        "excerpt": "Mount Everest has the highest elevation above sea level (8,848.86 m), while Mauna Kea is taller from base to peak (~10,210 m) when measured from the ocean floor.",
    },
    {
        "claim": "5G networks cause COVID-19.",
        "sourceUrl": "https://www.who.int/emergencies/diseases/novel-coronavirus-2019/advice-for-public/myth-busters",
        "excerpt": "The World Health Organization confirms viruses cannot travel on radio waves or mobile networks; COVID-19 is caused by the SARS-CoV-2 virus.",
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


def content_hash(claim: str, source_url: str, excerpt: str) -> str:
    norm = f"{claim.strip().lower()}|{source_url.strip()}|{excerpt.strip().lower()}"
    return hashlib.sha256(norm.encode("utf-8")).hexdigest()


def chunk_text(text: str, chunk_size: int = 380, overlap: int = 60) -> list[str]:
    clean = " ".join((text or "").split())
    if not clean:
        return []
    if len(clean) <= chunk_size:
        return [clean]
    chunks = []
    start = 0
    step = max(1, chunk_size - overlap)
    while start < len(clean):
        chunks.append(clean[start:start + chunk_size])
        if start + chunk_size >= len(clean):
            break
        start += step
    return chunks


def score_source_credibility(url: str) -> dict[str, Any]:
    try:
        host = (urlparse(url).hostname or "").lower().removeprefix("www.")
    except Exception:
        host = ""

    if not host:
        return {"url": url, "domain": "unknown", "tier": "General Web", "score": 55}

    if host.endswith(".gov") or host.endswith(".edu") or host.endswith(".gov.in") or host in HIGH_AUTHORITY_DOMAINS:
        return {"url": url, "domain": host, "tier": "High Authority", "score": 95}

    if host in ESTABLISHED_DOMAINS or any(host.endswith("." + d) for d in ESTABLISHED_DOMAINS):
        return {"url": url, "domain": host, "tier": "Established", "score": 82}

    return {"url": url, "domain": host, "tier": "General Web", "score": 62}


def rrf_fuse(dense_ids: list[str], sparse_ids: list[str], k: int = 60) -> dict[str, float]:
    scores: dict[str, float] = {}
    for rank, doc_id in enumerate(dense_ids):
        scores[doc_id] = scores.get(doc_id, 0.0) + 1.0 / (k + rank + 1)
    for rank, doc_id in enumerate(sparse_ids):
        scores[doc_id] = scores.get(doc_id, 0.0) + 1.0 / (k + rank + 1)
    return scores


class HybridRAGStore:
    def __init__(self, load_pg: bool = True):
        self.records: list[dict[str, Any]] = []
        self._hashes: set[str] = set()
        self._dense_matrix: np.ndarray | None = None
        self._bm25: BM25Okapi | None = None
        self._seed()
        if load_pg:
            self._load_from_pg()

    def _pg_dsn(self) -> str | None:
        dsn = os.getenv("DIRECT_URL") or os.getenv("DATABASE_URL")
        return dsn.split("?")[0] if dsn else None

    def _seed(self):
        now_iso = datetime.now(timezone.utc).isoformat()
        for item in SEED_EVIDENCE:
            h = content_hash("", item["sourceUrl"], item["excerpt"])
            if h not in self._hashes:
                self._hashes.add(h)
                self.records.append({
                    "id": h[:16],
                    "claim": item["claim"],
                    "sourceUrl": item["sourceUrl"],
                    "chunkIndex": 0,
                    "contentHash": h,
                    "excerpt": item["excerpt"],
                    "publishedAt": None,
                    "retrievedAt": now_iso,
                    "reviewedAt": now_iso,
                })

    def _load_from_pg(self, limit: int = 1000):
        dsn = self._pg_dsn()
        if not dsn:
            return
        try:
            import psycopg
            with psycopg.connect(dsn, connect_timeout=4, prepare_threshold=None) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        '''
                        SELECT id, claim, "sourceUrl", "chunkIndex", "contentHash", excerpt, "publishedAt", "retrievedAt", "reviewedAt"
                        FROM "Evidence"
                        ORDER BY "retrievedAt" DESC
                        LIMIT %s
                        ''',
                        (limit,),
                    )
                    for r in cur.fetchall():
                        h = r[4]
                        if h in self._hashes:
                            continue
                        self._hashes.add(h)
                        self.records.append({
                            "id": r[0],
                            "claim": r[1],
                            "sourceUrl": r[2],
                            "chunkIndex": r[3],
                            "contentHash": h,
                            "excerpt": r[5],
                            "publishedAt": r[6].isoformat() if r[6] else None,
                            "retrievedAt": r[7].isoformat() if r[7] else None,
                            "reviewedAt": r[8].isoformat() if r[8] else None,
                        })
        except Exception as exc:
            logger.warning("pg_evidence_hydration_skipped error=%s", exc)

    def _ensure_indexes(self):
        if not self.records:
            return
        if self._bm25 is None:
            corpus = [_tokenize(f"{r['claim']} {r['excerpt']}") for r in self.records]
            self._bm25 = BM25Okapi(corpus)
        if self._dense_matrix is None:
            texts = [f"{r['claim']} — {r['excerpt']}" for r in self.records]
            self._dense_matrix = embed_texts(texts)

    def add_evidence(
        self,
        claim: str,
        source_url: str,
        excerpt: str,
        published_at: datetime | None = None,
        persist_pg: bool = True,
    ) -> int:
        if not claim or not source_url or not excerpt:
            return 0
        chunks = chunk_text(excerpt)
        if not chunks:
            return 0

        existing_chunks_for_url = sum(1 for r in self.records if r["sourceUrl"] == source_url.strip())
        now = datetime.now(timezone.utc)
        new_rows: list[dict[str, Any]] = []

        for offset, chunk in enumerate(chunks):
            h = content_hash("", source_url, chunk)
            if h in self._hashes:
                continue
            self._hashes.add(h)
            rec = {
                "id": str(uuid.uuid4()),
                "claim": claim.strip()[:500],
                "sourceUrl": source_url.strip(),
                "chunkIndex": existing_chunks_for_url + offset,
                "contentHash": h,
                "excerpt": chunk,
                "publishedAt": published_at.isoformat() if published_at else None,
                "retrievedAt": now.isoformat(),
                "reviewedAt": now.isoformat(),
            }
            self.records.append(rec)
            new_rows.append(rec)

        if new_rows:
            self._bm25 = None
            self._dense_matrix = None
            if persist_pg:
                self._persist_to_pg(new_rows, published_at, now)
        return len(new_rows)

    def _persist_to_pg(self, rows: list[dict[str, Any]], published_at: datetime | None, retrieved_at: datetime):
        dsn = self._pg_dsn()
        if not dsn or not rows:
            return
        try:
            import psycopg
            vecs = embed_texts([f"{r['claim']} — {r['excerpt']}" for r in rows])
            with psycopg.connect(dsn, connect_timeout=4, prepare_threshold=None) as conn:
                with conn.cursor() as cur:
                    for row, vec in zip(rows, vecs):
                        vec_literal = "[" + ",".join(f"{x:.6f}" for x in vec.tolist()) + "]"
                        cur.execute(
                            '''
                            INSERT INTO "Evidence"
                              (id, claim, "sourceUrl", "chunkIndex", "contentHash", excerpt, "publishedAt", "retrievedAt", "reviewedAt", embedding)
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s::vector)
                            ON CONFLICT ("contentHash") DO NOTHING
                            ''',
                            (
                                row["id"],
                                row["claim"],
                                row["sourceUrl"],
                                row["chunkIndex"],
                                row["contentHash"],
                                row["excerpt"],
                                published_at,
                                retrieved_at,
                                retrieved_at,
                                vec_literal,
                            ),
                        )
                conn.commit()
        except Exception as exc:
            logger.error("pg_evidence_persist_failed error=%s", exc)

    def _pgvector_search(self, q_vec: np.ndarray, top_k: int = 8, domain_filter: str | None = None) -> list[dict[str, Any]]:
        dsn = self._pg_dsn()
        if not dsn:
            return []
        try:
            import psycopg
            vec_literal = "[" + ",".join(f"{x:.6f}" for x in q_vec.tolist()) + "]"
            sql = '''
                SELECT id, claim, "sourceUrl", "chunkIndex", "contentHash", excerpt, "publishedAt", "retrievedAt",
                       1 - (embedding <=> %s::vector) AS cosine_sim
                FROM "Evidence"
                WHERE embedding IS NOT NULL
            '''
            params: list[Any] = [vec_literal]
            if domain_filter:
                sql += ' AND "sourceUrl" ILIKE %s'
                params.append(f"%{domain_filter}%")
            sql += " ORDER BY embedding <=> %s::vector LIMIT %s"
            params.extend([vec_literal, top_k])

            with psycopg.connect(dsn, connect_timeout=4, prepare_threshold=None) as conn:
                with conn.cursor() as cur:
                    cur.execute(sql, params)
                    rows = cur.fetchall()
            return [
                {
                    "id": r[4] or r[0],  # Use contentHash when available so dense & sparse share identity
                    "claim": r[1],
                    "sourceUrl": r[2],
                    "chunkIndex": r[3],
                    "contentHash": r[4],
                    "excerpt": r[5],
                    "publishedAt": r[6].isoformat() if r[6] else None,
                    "retrievedAt": r[7].isoformat() if r[7] else None,
                    "dense_score": float(r[8] or 0.0),
                }
                for r in rows
            ]
        except Exception as exc:
            logger.error("pgvector_search_failed error=%s", exc)
            return []

    def search(
        self,
        query: str,
        top_k: int = 4,
        min_score: float = 0.01,
        domain_filter: str | None = None,
        use_pgvector: bool = True,
    ) -> list[dict[str, Any]]:
        if not query or not query.strip():
            return []

        self._ensure_indexes()
        q_vec = embed_query(query)

        doc_map: dict[str, dict[str, Any]] = {}
        dense_scores: dict[str, float] = {}

        if self._dense_matrix is not None and len(self.records) == len(self._dense_matrix):
            sims = self._dense_matrix @ q_vec
            for rec, sim in zip(self.records, sims):
                if domain_filter and domain_filter.lower() not in rec["sourceUrl"].lower():
                    continue
                key = rec["contentHash"]
                doc_map[key] = rec
                dense_scores[key] = float(sim)

        if use_pgvector:
            for pg_row in self._pgvector_search(q_vec, top_k=top_k * 2, domain_filter=domain_filter):
                key = pg_row.get("contentHash") or pg_row["id"]
                doc_map.setdefault(key, pg_row)
                dense_scores[key] = max(dense_scores.get(key, 0.0), pg_row["dense_score"])

        dense_ranked = [k for k, _ in sorted(dense_scores.items(), key=lambda x: x[1], reverse=True)][:top_k * 3]

        sparse_scores: dict[str, float] = {}
        if self._bm25 is not None:
            q_toks = _tokenize(query)
            bm_raw = self._bm25.get_scores(q_toks)
            for rec, sc in zip(self.records, bm_raw):
                if domain_filter and domain_filter.lower() not in rec["sourceUrl"].lower():
                    continue
                if sc > 0:
                    key = rec["contentHash"]
                    doc_map.setdefault(key, rec)
                    sparse_scores[key] = float(sc)

        sparse_ranked = [k for k, _ in sorted(sparse_scores.items(), key=lambda x: x[1], reverse=True)][:top_k * 3]

        fused = rrf_fuse(dense_ranked, sparse_ranked, k=60)
        candidates = []
        for did, rrf_score in sorted(fused.items(), key=lambda x: x[1], reverse=True)[:top_k * 2]:
            d_sim = dense_scores.get(did, 0.0)
            if rrf_score < min_score and d_sim < 0.45:
                continue
            rec = doc_map[did]
            candidates.append({
                **rec,
                "similarity": round(d_sim, 3),
                "bm25_score": round(sparse_scores.get(did, 0.0), 3),
                "rrf_score": round(rrf_score, 4),
            })

        if len(candidates) > 1:
            rerank_scores = rerank_passages(query, [c["excerpt"] for c in candidates])
            if rerank_scores is not None:
                for c, rs in zip(candidates, rerank_scores):
                    c["rerank_score"] = round(rs, 4)
                candidates.sort(key=lambda x: x["rerank_score"], reverse=True)

        return candidates[:top_k]

    def find_similar_claims(self, query: str, top_k: int = 3, min_sim: float = 0.55) -> list[dict[str, Any]]:
        hits = self.search(query, top_k=top_k, min_score=0.0, use_pgvector=True)
        return [h for h in hits if h.get("similarity", 0) >= min_sim]


rag_store = HybridRAGStore()
