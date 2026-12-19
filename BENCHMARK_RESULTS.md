# BENCHMARK RESULTS — TruthSearch (Phase 2.1)

## 1. Methodology & Dataset

- **Dataset:** **BEIR SciFact** (`test` split — `corpus.jsonl`, `queries.jsonl`, `qrels/test.tsv`)
- **Corpus Size:** `5,183` peer-reviewed biomedical abstracts
- **Queries Evaluated:** `300` natural scientific claims (with human-annotated gold relevance judgments and hard negatives)
- **Zero Leakage Guarantee:** No synthetic query IDs, no shared template IDs, and zero overlap with `SEED_EVIDENCE`
- **Hardware:** 16 GB RAM, CPU-only (no GPU)
- **Reproducibility:** `python backend/fake_python/eval/run_eval.py` (raw output saved to `backend/fake_python/eval/raw_results.json`)

---

## 2. Retrieval Benchmark (5,183 Abstracts × 300 Queries)

| Method | Recall@1 | Recall@5 | Recall@10 | MRR | nDCG@10 | p50 Latency | p95 Latency |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **TF-IDF (`TfidfVectorizer`)** | `0.4533` | `0.6733` | `0.7333` | `0.5437` | `0.5780` | `3.23 ms` | `3.74 ms` |
| **BM25 (`BM25Okapi`)** | `0.5233` | `0.7533` | `0.7967` | `0.6184` | `0.6523` | `23.52 ms` | `51.31 ms` |
| **Dense (`BAAI/bge-small-en-v1.5`, 384d)** | **`0.5900`** | `0.7833` | `0.8400` | `0.6725` | `0.7057` | `29.38 ms` | `34.00 ms` |
| **Hybrid RRF (Dense + BM25, `k=60`)** | `0.5867` | **`0.7900`** | **`0.8700`** | **`0.6786`** | **`0.7144`** | `53.38 ms` | `85.80 ms` |

### Key Observations
- **Hybrid RRF** outperforms all single-retriever baselines on **Recall@5** (`0.7900`), **Recall@10** (`0.8700`, +13.67 pts vs TF-IDF, +7.33 pts vs BM25, +3.00 pts vs Dense), **MRR** (`0.6786`), and **nDCG@10** (`0.7144`).
- **Dense (`BGE-small`)** slightly edges out Hybrid RRF on **Recall@1** (`0.5900` vs `0.5867`) because BM25 lexical matches occasionally promote a partial-keyword abstract into rank 1.
- **Latency Tradeoff:** Hybrid RRF runs in **`53.38 ms` p50 / `85.80 ms` p95** on CPU—fast enough for real-time fact-checking without GPU.

---

## 3. Offline NLI Citation Verification & Safety (200 Real SciFact Pairs)

Evaluated `cross-encoder/nli-deberta-v3-xsmall` on 100 gold claim-abstract pairs (`RELATED`) vs 100 cross-domain hard-negative pairs (`ABSTAIN`):

| Metric | Measured Result |
| :--- | :---: |
| **NLI Pairs Evaluated** | `200` |
| **Accuracy (`RELATED` vs `ABSTAIN`)** | `0.6000` |
| **Macro F1** | `0.5660` |
| **False Support Rate on Hard Negatives** | `0.1200` (88% of unrelated abstracts rejected) |
| **Abstention Rate on Gold Abstracts (700-char prefix)** | `0.6800` |
| **Avg NLI Latency / Pair (CPU)** | `118.11 ms` |
| **Prompt Injection Sanitization** | `true` (`[REDACTED_INSTRUCTION]`) |
| **OpenCV Forensics + C2PA Latency (256x256 PNG)** | `77.17 ms` |

### Honest Analysis of NLI Behavior
- Truncating full 250–350 word scientific abstracts to the first `700` characters causes `nli-deberta-v3-xsmall` to abstain (`neutral`) when the supporting sentence appears later in the abstract (`0.6800` gold abstention). In production, retrieving smaller `380`-character chunks via Hybrid RAG mitigates this by surfacing the exact relevant sentence rather than the abstract prefix.

---

## 4. End-to-End LLM vs Offline Evaluation Distinction

- **Offline Retrieval & NLI Metrics (above):** Measured locally on CPU using BEIR SciFact and `nli-deberta-v3-xsmall` with zero API cost.
- **End-to-End LLM Fact-Checking Accuracy:** Not run across 300+ live LLM calls to avoid incurring paid OpenRouter/Tavily API costs (and OpenRouter in-flight budget limits observed earlier).
