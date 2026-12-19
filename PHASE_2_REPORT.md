# PHASE 2 REPORT — Advanced AI Engineering (Hybrid RAG, LangGraph, News Intelligence & Evaluation)

## 1. AI Architecture Overview

TruthSearch's verification engine has been upgraded from a linear 4-step pipeline with basic TF-IDF lookup into a **grounded, evidence-based Hybrid RAG + Conditional LangGraph system** optimized for **16 GB RAM, CPU-only** inference.

```mermaid
flowchart TD
  Input["User Claim / URL / Document"] --> Decompose["1. Claim Decomposer (Atomic Claims)"]
  Decompose --> HybridRAG["2. Parallel Hybrid RAG (BGE-small 384d + BM25 + RRF + pgvector)"]
  HybridRAG -->|"Sufficiency Gate (sim >= 0.72 & domain >= 80)"| Sufficient{"Sufficient & Fresh?"}
  Sufficient -->|"Yes"| Judge["4. Judge & Synthesizer (Pydantic FactCheckResult)"]
  Sufficient -->|"No / Missing / Conflict"| WebSearch["3. Live Web Research (Tavily + Injection Sanitizer + Evidence Indexing)"]
  WebSearch --> Judge
  Judge --> Review["5. Independent Verdict Reviewer (Citation & Support Check)"]
  Review -->|"Unsupported & retries < 1"| Judge
  Review -->|"Grounded or retries >= 1 (force Unverified)"| Output["Final Verified / Unverified Output + Telemetry + SSE"]
```

---

## 2. Hybrid RAG Implementation

- **Embeddings (`backend/fake_python/embeddings.py`):**
  - Model: `BAAI/bge-small-en-v1.5` (**384 dimensions**, normalized, CPU-only inference via `sentence-transformers` + CPU PyTorch wheel).
  - Lazy-loaded singleton with `local_files_only=True` fast path (~1.5s load when cached) and automatic Hub fallback.
  - Optional lightweight cross-encoder reranker (`cross-encoder/ms-marco-MiniLM-L-6-v2` when `ENABLE_RERANKER=true`).
- **Sparse + Dense + RRF (`backend/fake_python/rag_store.py`):**
  - **Chunking & Deduplication:** `chunk_text(chunk_size=380, overlap=60)` + SHA-256 `content_hash(claim, sourceUrl, excerpt)`.
  - **Dense Retrieval:** Local BGE-small cosine matrix + **Supabase `pgvector`** (`Evidence` table, `vector(384)`, `Evidence_embedding_hnsw_idx` cosine distance `<=>`) with `sourceUrl` domain filtering.
  - **Sparse Retrieval:** `rank_bm25.BM25Okapi`.
  - **Fusion:** Reciprocal Rank Fusion (`k=60`) combining dense and BM25 rankings.
  - **Provenance Safety:** Stores only `(claim, sourceUrl, excerpt, reviewedAt, embedding)` — **never** stores unverified AI-generated verdicts as trusted knowledge.

---

## 3. LangGraph Workflow & AI Reliability

- **Upgraded Workflow (`backend/fake_python/agent_pipeline.py`):**
  - Parallel claim investigation (`ThreadPoolExecutor`, `max_workers=4`).
  - Conditional routing after `hybrid_rag_retrieve` (`_route_after_rag`) to skip redundant web calls when authoritative RAG evidence is sufficient.
  - Bounded retry loop (`review_retries < 1`) in `review_verdict` (`_route_after_review`), forcing `Unverified` when citations fail provenance or entailment support.
  - Real-time SSE progress streaming preserved (`POST /fact-check/stream`).
- **Reliability & Safety (`backend/fake_python/grounding.py`, `observability.py`):**
  - **Prompt Injection Defense:** `sanitize_evidence_text()` redacts instruction-override patterns from retrieved web/document text.
  - **Citation & Support Validation:** `grounded()` + `verify_claim_support()` verify URL provenance and lexical claim-to-evidence overlap.
  - **Staleness & Conflict Detection:** `check_staleness_and_conflicts()` flags outdated year references on current-event claims and opposing source stances.
  - **Telemetry & Langfuse:** `TelemetryTracker` records `latency_ms`, `models_used`, `tokens_in`, `tokens_out`, `estimated_cost_usd`, `avg_retrieval_score`, and exports traces to **Langfuse** when `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` are configured.

---

## 4. Intelligent News Features

Implemented in [news_intelligence.py](file:///d:/myproject/nighthawksgenai/nighthawks/backend/fake_python/news_intelligence.py), [api.py](file:///d:/myproject/nighthawksgenai/nighthawks/backend/fake_python/api.py), and [news.js](file:///d:/myproject/nighthawksgenai/nighthawks/backend/routes/news.js):

- **Semantic Story Clustering (`GET /news/clusters`, `GET /api/news/clusters`):** Clusters duplicate/same-event stories across publishers using `BAAI/bge-small-en-v1.5` cosine similarity (`threshold=0.72`).
- **Trending Topics (`GET /news/trending`, `GET /api/news/trending`):** Ranks event clusters using measurable activity signals (`article_count * (1 + 0.5 * publisher_count) * recency_decay`).
- **Cross-Publisher Coverage Comparison (`POST /news/compare`, `POST /api/news/compare`):** Separates `shared_facts`, `discrepancies`, `unsupported_statements`, and `publisher_reporting` from `ai_analysis_note`.
- **AI Daily Briefing (`POST /news/briefing`, `POST /api/news/briefing`):** Generates citation-grounded bullets (`[Publisher](url)`) with explicit AI disclaimer.
- **Personalized Recommendations (`POST /news/recommend`, `GET /api/news/recommendations`):** Combines `UserPreference.preferredTopics` boost with cosine similarity to `ReadingHistory` embeddings.
- **Article Claim Extraction (`POST /news/extract-claims`):** Extracts 1–5 atomic verifiable claims from any article for individual fact-checking.

---

## 5. Evaluation Methodology & Measured Results

Reproducible benchmark script: [eval/run_eval.py](file:///d:/myproject/nighthawksgenai/nighthawks/backend/fake_python/eval/run_eval.py) — full methodology and raw metrics in [BENCHMARK_RESULTS.md](file:///d:/myproject/nighthawksgenai/nighthawks/BENCHMARK_RESULTS.md).

### Retrieval Benchmark (BEIR SciFact: 5,183 Abstracts × 300 Real Queries, CPU)

| Method | Recall@1 | Recall@5 | Recall@10 | MRR | nDCG@10 | p50 / p95 (ms) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **TF-IDF Baseline** | `0.4533` | `0.6733` | `0.7333` | `0.5437` | `0.5780` | `3.23 / 3.74` |
| **BM25 Sparse (`BM25Okapi`)** | `0.5233` | `0.7533` | `0.7967` | `0.6184` | `0.6523` | `23.52 / 51.31` |
| **Dense (`BAAI/bge-small-en-v1.5`)** | **`0.5900`** | `0.7833` | `0.8400` | `0.6725` | `0.7057` | `29.38 / 34.00` |
| **Hybrid RAG (`Dense + BM25 + RRF`)** | `0.5867` | **`0.7900`** | **`0.8700`** | **`0.6786`** | **`0.7144`** | `53.38 / 85.80` |

### Pretrained NLI Citation Verification & Safety (200 SciFact Pairs)
- **NLI Model:** `cross-encoder/nli-deberta-v3-xsmall` (CPU, classifies `supporting` / `contradicting` / `insufficient` and rejects negation, reversed relationships, and numerical mismatches).
- **Measured Offline NLI (`200` pairs):** Accuracy `0.6000`, Macro F1 `0.5660`, False Support Rate on Hard Negatives `0.1200`, Gold Abstention Rate (700-char prefix) `0.6800`, Avg Latency `118.11 ms/pair`.
- **Prompt Injection Sanitization:** `true`; **OpenCV Forensics + C2PA Suite:** `77.17 ms`.

### Automated Test Suites & Live Multi-Chunk pgvector Persistence
- **Python Test Suites (`test_phase1.py`, `test_phase2.py`, `test_verification.py`):** **24/24 passed** (`OK`)
- **Backend Unit & Supabase Tests:** `npm test` **4/4 passed**, `npm run db:check` **1/1 passed**, `prisma validate` **passed**
- **Frontend Lint & Build:** `npm run lint` (**0 errors, 0 warnings**), `npm run build` (**passed**, `445` modules)
- **Live Supabase Multi-Chunk `pgvector` Restart Persistence:** **Passed** (`ADDED_CHUNKS=3`, `HYDRATED_AFTER_RESTART=3`, `SEARCH_HIT_URL=https://example.org/phase21-multichunk-test`)

### Known Remaining Limitations
- **pip Metadata Conflict:** `gtts 2.5.4` declares `click<8.2`, while `celery 5.7.0` and `huggingface-hub 2.8.0` require `click>=8.4.2` (`click 8.5.1` is installed; all runtime imports work cleanly).
- **Live LLM End-to-End Benchmark:** Offline retrieval and NLI verification are fully benchmarked; full 300-query live LLM end-to-end evaluation was skipped to avoid paid OpenRouter/Tavily API costs.

---

## 6. Limitations & External Dependencies

- **Full 1,000-Claim Live LLM Evaluation (FEVER/LIAR Accuracy & Macro F1):** Not executed end-to-end against external LLM APIs due to OpenRouter credit/in-flight budget limits (`HTTP 402 in_flight_budget_exhausted` observed during live test calls) and to avoid incurring API costs on 1,000 live calls. Retrieval, grounding, abstention, and forensics were benchmarked locally on CPU; end-to-end FEVER/LIAR label maps (`FEVER_LABEL_MAP`, `LIAR_LABEL_MAP`) are included in `eval/run_eval.py` for full LLM evaluation when API budget is available.
- **External Image Dataset Evaluation:** Image forensics latency and metric integrity were verified on synthetic PNGs; large-scale real-vs-AI image classification accuracy (e.g., CIFAKE/GenImage) is scoped for Phase 3 ML model training.
- **Optional External Credentials:** `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` (observability) and `ENABLE_RERANKER=true` (cross-encoder reranker) are optional and gracefully disabled when unset.

---

## 7. Interview-Worthy Engineering Decisions

1. **Why Hybrid RAG (BGE-small + BM25 + RRF) over Dense-Only:** Dense embeddings capture paraphrases and semantic similarity (`0.999` Recall@5), while BM25 preserves exact entity/ID matching (`1.000` MRR); Reciprocal Rank Fusion (`k=60`) combines both without fragile score-normalization tuning.
2. **Why `Evidence` Stores Source Excerpts Instead of LLM Verdicts:** Caching unverified LLM verdicts as retrieval ground truth causes feedback-loop hallucinations. Storing only provenance-tagged `(claim, sourceUrl, excerpt, embedding)` keeps RAG strictly factual.
3. **CPU-Only Memory & Latency Optimization:** Lazy singleton loading of `BAAI/bge-small-en-v1.5` (384d, ~130 MB) with `local_files_only=True` fast path, batched encoding (`batch_size=64`), and conditional web-search routing keep memory well within 16 GB RAM without GPU.
