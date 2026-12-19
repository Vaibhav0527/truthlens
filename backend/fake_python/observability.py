import os
import time
from typing import Any

# Approximate public per-1M token pricing (USD) for telemetry estimation
MODEL_PRICING_PER_1M = {
    "openai/gpt-4o-mini": {"in": 0.15, "out": 0.60},
    "llama-3.1-8b-instant": {"in": 0.05, "out": 0.08},
}

_langfuse_client = None


def get_langfuse():
    global _langfuse_client
    if _langfuse_client is not None:
        return _langfuse_client
    pub = os.getenv("LANGFUSE_PUBLIC_KEY")
    sec = os.getenv("LANGFUSE_SECRET_KEY")
    if not pub or not sec:
        return None
    try:
        from langfuse import Langfuse
        _langfuse_client = Langfuse(
            public_key=pub,
            secret_key=sec,
            host=os.getenv("LANGFUSE_HOST", "https://cloud.langfuse.com"),
        )
        return _langfuse_client
    except Exception:
        return None


def estimate_tokens(text: str) -> int:
    return max(1, len(text or "") // 4)


class TelemetryTracker:
    def __init__(self, trace_name: str = "fact_check"):
        self.t0 = time.perf_counter()
        self.trace_name = trace_name
        self.models_used: list[str] = []
        self.tokens_in = 0
        self.tokens_out = 0
        self.retrieval_scores: list[float] = []
        self.langfuse = get_langfuse()
        self._lf_trace = None
        if self.langfuse:
            try:
                self._lf_trace = self.langfuse.trace(name=trace_name)
            except Exception:
                self._lf_trace = None

    def record_llm_call(self, model_name: str, prompt_text: str, output_text: str):
        if model_name not in self.models_used:
            self.models_used.append(model_name)
        self.tokens_in += estimate_tokens(prompt_text)
        self.tokens_out += estimate_tokens(output_text)

    def record_retrieval(self, scores: list[float]):
        self.retrieval_scores.extend(round(float(s), 4) for s in scores)

    def summary(self) -> dict[str, Any]:
        latency_ms = int((time.perf_counter() - self.t0) * 1000)
        primary_model = self.models_used[0] if self.models_used else "none"
        pricing = MODEL_PRICING_PER_1M.get(primary_model, {"in": 0.15, "out": 0.60})
        cost_usd = (self.tokens_in * pricing["in"] + self.tokens_out * pricing["out"]) / 1_000_000
        stats = {
            "latency_ms": latency_ms,
            "models_used": self.models_used,
            "tokens_in": self.tokens_in,
            "tokens_out": self.tokens_out,
            "estimated_cost_usd": round(cost_usd, 6),
            "avg_retrieval_score": round(sum(self.retrieval_scores) / len(self.retrieval_scores), 4)
            if self.retrieval_scores else 0.0,
            "langfuse_enabled": self._lf_trace is not None,
        }
        if self._lf_trace:
            try:
                self._lf_trace.update(output=stats)
            except Exception:
                pass
        return stats
