import os
from threading import Lock
import numpy as np

EMBEDDING_MODEL_NAME = os.getenv("EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5")
RERANKER_MODEL_NAME = os.getenv("RERANKER_MODEL", "cross-encoder/ms-marco-MiniLM-L-6-v2")
NLI_MODEL_NAME = os.getenv("NLI_MODEL", "cross-encoder/nli-deberta-v3-xsmall")
EMBEDDING_DIM = 384

_embed_model = None
_reranker_model = None
_nli_model = None
_lock = Lock()


def get_embedding_model():
    global _embed_model
    if _embed_model is not None:
        return _embed_model
    with _lock:
        if _embed_model is None:
            from sentence_transformers import SentenceTransformer
            try:
                _embed_model = SentenceTransformer(EMBEDDING_MODEL_NAME, device="cpu", local_files_only=True)
            except Exception:
                _embed_model = SentenceTransformer(EMBEDDING_MODEL_NAME, device="cpu")
    return _embed_model


def get_reranker_model():
    global _reranker_model
    if os.getenv("ENABLE_RERANKER", "false").lower() != "true":
        return None
    if _reranker_model is not None:
        return _reranker_model
    with _lock:
        if _reranker_model is None:
            try:
                from sentence_transformers import CrossEncoder
                _reranker_model = CrossEncoder(RERANKER_MODEL_NAME, device="cpu")
            except Exception:
                _reranker_model = None
    return _reranker_model


def get_nli_model():
    global _nli_model
    if _nli_model is not None:
        return _nli_model
    with _lock:
        if _nli_model is None:
            from sentence_transformers import CrossEncoder
            try:
                _nli_model = CrossEncoder(NLI_MODEL_NAME, device="cpu", local_files_only=True)
            except Exception:
                _nli_model = CrossEncoder(NLI_MODEL_NAME, device="cpu")
    return _nli_model


def classify_nli_pairs(pairs: list[tuple[str, str]]) -> list[dict[str, float | str]]:
    """
    Runs NLI (premise, hypothesis) using cross-encoder/nli-deberta-v3-xsmall.
    Model label order: 0=contradiction, 1=entailment, 2=neutral.
    """
    if not pairs:
        return []
    model = get_nli_model()
    logits = np.asarray(model.predict(pairs, show_progress_bar=False), dtype=np.float32)
    if logits.ndim == 1:
        logits = logits.reshape(1, -1)
    exp = np.exp(logits - np.max(logits, axis=1, keepdims=True))
    probs = exp / np.sum(exp, axis=1, keepdims=True)
    labels = ("contradicting", "supporting", "insufficient")
    out = []
    for row in probs:
        idx = int(np.argmax(row))
        out.append({
            "label": labels[idx],
            "contradiction": round(float(row[0]), 4),
            "entailment": round(float(row[1]), 4),
            "neutral": round(float(row[2]), 4),
        })
    return out


def embed_texts(texts: list[str], batch_size: int = 32) -> np.ndarray:
    if not texts:
        return np.zeros((0, EMBEDDING_DIM), dtype=np.float32)
    model = get_embedding_model()
    vecs = model.encode(
        texts,
        batch_size=batch_size,
        normalize_embeddings=True,
        show_progress_bar=False,
    )
    return np.asarray(vecs, dtype=np.float32)


def embed_query(query: str) -> np.ndarray:
    # BGE-small recommended query prefix for retrieval
    prefixed = f"Represent this sentence for searching relevant passages: {query.strip()}"
    return embed_texts([prefixed], batch_size=1)[0]


def rerank_passages(query: str, passages: list[str]) -> list[float] | None:
    reranker = get_reranker_model()
    if reranker is None or not passages:
        return None
    try:
        pairs = [(query, p) for p in passages]
        scores = reranker.predict(pairs, show_progress_bar=False)
        return [float(s) for s in scores]
    except Exception:
        return None
