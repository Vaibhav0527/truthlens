import json
import time
from typing import Any, Generator, TypedDict

from langchain_core.prompts import ChatPromptTemplate
from langgraph.graph import END, StateGraph
from pydantic import BaseModel, Field

from llm_config import get_llm
from prompts import VERIFY_PROMPT
from rag_store import rag_store, score_source_credibility
from schemas import FactCheckResult
from search_client import search_rows
from grounding import grounded
from concurrent.futures import ThreadPoolExecutor


class DecomposedClaims(BaseModel):
    claims: list[str] = Field(
        default_factory=list,
        description="1 to 4 concise, atomic, self-contained factual claims extracted from the input.",
    )


class AgentState(TypedDict, total=False):
    raw_input: str
    claims: list[str]
    rag_hits: list[dict[str, Any]]
    evidence_by_claim: dict[str, list[dict]]
    source_scores: list[dict[str, Any]]
    claim_results: list[dict[str, Any]]
    final_result: dict[str, Any]
    agent_trace: list[dict[str, Any]]


def _node_decompose_claims(state: AgentState) -> AgentState:
    t0 = time.perf_counter()
    raw = (state.get("raw_input") or "").strip()
    trace = list(state.get("agent_trace") or [])

    # Fast path for short single-sentence claims
    if len(raw) < 160 and raw.count(".") <= 1 and "\n" not in raw:
        claims = [raw]
    else:
        try:
            llm = get_llm().with_structured_output(DecomposedClaims)
            prompt = ChatPromptTemplate.from_template(
                "Extract 1 to 4 distinct, atomic, verifiable factual claims from the text below. "
                "Ignore opinions or filler.\n\nTEXT:\n{text}"
            )
            res = (prompt | llm).invoke({"text": raw[:3500]})
            claims = [c.strip() for c in (res.claims or []) if c and len(c.strip()) > 8][:4]
            if not claims:
                claims = [raw[:400]]
        except Exception:
            claims = [raw[:400]]

    trace.append({
        "agent": "Claim Decomposer",
        "status": "completed",
        "duration_ms": int((time.perf_counter() - t0) * 1000),
        "detail": f"Extracted {len(claims)} atomic claim(s)",
    })
    return {"claims": claims, "agent_trace": trace}


def _node_rag_lookup(state: AgentState) -> AgentState:
    t0 = time.perf_counter()
    claims = state.get("claims") or []
    trace = list(state.get("agent_trace") or [])
    rag_hits: list[dict[str, Any]] = []

    for c in claims:
        hits = rag_store.search(c, top_k=2, min_score=0.40)
        for h in hits:
            rag_hits.append({"query_claim": c, **h})

    trace.append({
        "agent": "Related claim lookup",
        "status": "completed",
        "duration_ms": int((time.perf_counter() - t0) * 1000),
        "detail": f"Found {len(rag_hits)} knowledge-base match(es)",
    })
    return {"rag_hits": rag_hits, "agent_trace": trace}


def _node_web_evidence(state: AgentState) -> AgentState:
    t0 = time.perf_counter()
    claims = list(dict.fromkeys(state.get("claims") or []))
    rag_hits = state.get("rag_hits") or []
    trace = list(state.get("agent_trace") or [])

    evidence_by_claim: dict[str, list[dict]] = {}
    all_urls: list[str] = []

    def research(c):
        rows = search_rows(c)
        if not rows:
            hint = next((h["claim"] for h in rag_hits if h["query_claim"] == c), "")
            if hint and hint != c:
                rows = search_rows(f"{c[:230]} fact check {hint}")
        return rows

    with ThreadPoolExecutor(max_workers=4) as pool:
        for c, rows in zip(claims, pool.map(research, claims)):
            all_urls.extend(row["url"] for row in rows)
            evidence_by_claim[c] = rows

    unique_urls = list(dict.fromkeys(all_urls))[:10]
    source_scores = [score_source_credibility(u) for u in unique_urls]

    trace.append({
        "agent": "Web & Credibility Agent",
        "status": "completed",
        "duration_ms": int((time.perf_counter() - t0) * 1000),
        "detail": f"Scored {len(source_scores)} source(s) from live search",
    })
    return {
        "evidence_by_claim": evidence_by_claim,
        "source_scores": source_scores,
        "agent_trace": trace,
    }


def _node_judge_synthesize(state: AgentState) -> AgentState:
    t0 = time.perf_counter()
    claims = state.get("claims") or []
    evidence_by_claim = state.get("evidence_by_claim") or {}
    source_scores = state.get("source_scores") or []
    rag_hits = state.get("rag_hits") or []
    trace = list(state.get("agent_trace") or [])

    chain = None
    claim_results = []
    for c in claims:
        rows = evidence_by_claim.get(c, [])
        result = {}
        if rows:
            if chain is None:
                prompt = ChatPromptTemplate.from_template(VERIFY_PROMPT)
                chain = prompt | get_llm().with_structured_output(FactCheckResult)
            res = chain.invoke({"claim": c, "evidence": json.dumps(rows, ensure_ascii=False)})
            result = res.model_dump()
        claim_results.append({"claim": c, **grounded(result, {r["url"] for r in rows})})

    # Aggregate overall verdict
    if len(claim_results) == 1:
        overall = dict(claim_results[0])
        overall.pop("claim", None)
    else:
        verdicts = [cr["verdict"] for cr in claim_results]
        avg_conf = int(sum(cr["confidence"] for cr in claim_results) / max(1, len(claim_results)))
        if "Unverified" in verdicts:
            overall_verdict = "Unverified"
        elif all(v == "True" for v in verdicts):
            overall_verdict = "True"
        elif any(v == "False" for v in verdicts) and not all(v == "False" for v in verdicts):
            overall_verdict = "Misleading"
        elif all(v == "False" for v in verdicts):
            overall_verdict = "False"
        elif any(v == "Misleading" for v in verdicts):
            overall_verdict = "Misleading"
        else:
            overall_verdict = "Unverified"

        combined_expl = " ".join(
            f"[{i+1}] ({cr['verdict']}) {cr['explanation']}" for i, cr in enumerate(claim_results)
        )
        all_sources = list(dict.fromkeys(s for cr in claim_results for s in cr.get("sources", [])))[:8]
        overall = {
            "verdict": overall_verdict,
            "confidence": avg_conf,
            "explanation": combined_expl,
            "sources": all_sources,
        }

    trace.append({
        "agent": "Judge & Synthesizer",
        "status": "completed",
        "duration_ms": int((time.perf_counter() - t0) * 1000),
        "detail": f"Verdict: {overall['verdict']} ({overall['confidence']}%)",
    })

    enriched = {
        **overall,
        "claims_breakdown": claim_results,
        "source_scores": source_scores,
        "rag_hits": rag_hits,
        "agent_trace": trace,
    }
    return {"claim_results": claim_results, "final_result": enriched, "agent_trace": trace}


def _build_graph():
    g = StateGraph(AgentState)
    g.add_node("decompose_claims", _node_decompose_claims)
    g.add_node("rag_lookup", _node_rag_lookup)
    g.add_node("web_evidence", _node_web_evidence)
    g.add_node("judge_synthesize", _node_judge_synthesize)

    g.set_entry_point("decompose_claims")
    g.add_edge("decompose_claims", "rag_lookup")
    g.add_edge("rag_lookup", "web_evidence")
    g.add_edge("web_evidence", "judge_synthesize")
    g.add_edge("judge_synthesize", END)
    return g.compile()


_agent_graph = _build_graph()


def run_multi_agent_fact_check(text: str) -> dict[str, Any]:
    out = _agent_graph.invoke({"raw_input": text, "agent_trace": []})
    return out["final_result"]


def stream_multi_agent_fact_check(text: str) -> Generator[str, None, None]:
    def sse(event: str, payload: Any) -> str:
        return f"event: {event}\ndata: {json.dumps(payload)}\n\n"

    yield sse("step", {"agent": "Pipeline", "status": "started", "detail": "Initializing Multi-Agent RAG graph..."})

    for update in _agent_graph.stream({"raw_input": text, "agent_trace": []}, stream_mode="updates"):
        for delta in update.values():
            step = dict(delta["agent_trace"][-1])
            if "claims" in delta:
                step["claims"] = delta["claims"]
            if "rag_hits" in delta:
                step["rag_count"] = len(delta["rag_hits"])
            if "source_scores" in delta:
                step["source_scores"] = delta["source_scores"]
            yield sse("step", step)
            if "final_result" in delta:
                yield sse("final", delta["final_result"])
