import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Generator, TypedDict

from langchain_core.prompts import ChatPromptTemplate
from langgraph.graph import END, StateGraph
from pydantic import BaseModel, Field

from grounding import check_staleness_and_conflicts, grounded, sanitize_evidence_text, verify_claim_support
from llm_config import get_llm
from observability import TelemetryTracker
from prompts import VERIFY_PROMPT
from rag_store import rag_store, score_source_credibility
from schemas import FactCheckResult
from search_client import search_rows


class DecomposedClaims(BaseModel):
    claims: list[str] = Field(
        default_factory=list,
        description="1 to 4 concise, atomic, self-contained factual claims extracted from the input.",
    )


class AgentState(TypedDict, total=False):
    raw_input: str
    claims: list[str]
    rag_hits: list[dict[str, Any]]
    claims_needing_web: list[str]
    evidence_by_claim: dict[str, list[dict[str, Any]]]
    source_scores: list[dict[str, Any]]
    contradictions: list[str]
    staleness_warnings: list[str]
    claim_results: list[dict[str, Any]]
    review_passed: bool
    review_retries: int
    final_result: dict[str, Any]
    agent_trace: list[dict[str, Any]]
    telemetry: dict[str, Any]


def _node_decompose_claims(state: AgentState) -> AgentState:
    t0 = time.perf_counter()
    raw = (state.get("raw_input") or "").strip()
    trace = list(state.get("agent_trace") or [])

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
    return {"claims": claims, "agent_trace": trace, "review_retries": 0}


def _node_hybrid_rag_retrieve(state: AgentState) -> AgentState:
    t0 = time.perf_counter()
    claims = list(dict.fromkeys(state.get("claims") or []))
    trace = list(state.get("agent_trace") or [])
    rag_hits: list[dict[str, Any]] = []
    evidence_by_claim: dict[str, list[dict[str, Any]]] = {}
    claims_needing_web: list[str] = []

    def retrieve_one(c: str):
        hits = rag_store.search(c, top_k=3, min_score=0.01)
        return c, hits

    with ThreadPoolExecutor(max_workers=4) as pool:
        for c, hits in pool.map(retrieve_one, claims):
            rows = []
            for h in hits:
                rag_hits.append({"query_claim": c, **h})
                rows.append({
                    "url": h["sourceUrl"],
                    "content": sanitize_evidence_text(h["excerpt"]),
                    "rrf_score": h.get("rrf_score", 0.0),
                    "similarity": h.get("similarity", 0.0),
                    "origin": "hybrid_rag",
                })
            evidence_by_claim[c] = rows
            diag = check_staleness_and_conflicts(c, rows)
            # Sufficiency check: need >= 1 high-similarity authoritative source AND no staleness/conflict
            sufficient = (
                any(
                    r.get("similarity", 0) >= 0.72 and score_source_credibility(r["url"])["score"] >= 80
                    for r in rows
                )
                and not diag["stale_warnings"]
                and not diag["conflicts"]
            )
            if not sufficient:
                claims_needing_web.append(c)

    trace.append({
        "agent": "Hybrid RAG (BGE + BM25 + RRF)",
        "status": "completed",
        "duration_ms": int((time.perf_counter() - t0) * 1000),
        "detail": f"{len(rag_hits)} chunk(s) retrieved; {len(claims_needing_web)} claim(s) routed to web",
    })
    return {
        "rag_hits": rag_hits,
        "evidence_by_claim": evidence_by_claim,
        "claims_needing_web": claims_needing_web,
        "agent_trace": trace,
    }


def _route_after_rag(state: AgentState) -> str:
    return "live_web_research" if state.get("claims_needing_web") else "judge_synthesize"


def _node_live_web_research(state: AgentState) -> AgentState:
    t0 = time.perf_counter()
    claims_needed = state.get("claims_needing_web") or []
    rag_hits = state.get("rag_hits") or []
    evidence_by_claim = {k: list(v) for k, v in (state.get("evidence_by_claim") or {}).items()}
    trace = list(state.get("agent_trace") or [])

    def research(c: str):
        rows = search_rows(c)
        if not rows:
            hint = next((h["claim"] for h in rag_hits if h["query_claim"] == c), "")
            if hint and hint != c:
                rows = search_rows(f"{c[:230]} {hint}")
        return rows

    with ThreadPoolExecutor(max_workers=4) as pool:
        for c, rows in zip(claims_needed, pool.map(research, claims_needed)):
            existing_urls = {r["url"] for r in evidence_by_claim.get(c, [])}
            for row in rows:
                safe_content = sanitize_evidence_text(row["content"])
                if row["url"] not in existing_urls:
                    evidence_by_claim.setdefault(c, []).append({
                        "url": row["url"],
                        "content": safe_content,
                        "origin": "live_web",
                    })
                    existing_urls.add(row["url"])
                # Index raw source evidence (NOT unverified verdicts) into Hybrid RAG
                rag_store.add_evidence(c, row["url"], safe_content, persist_pg=True)

    trace.append({
        "agent": "Live Web Research Agent",
        "status": "completed",
        "duration_ms": int((time.perf_counter() - t0) * 1000),
        "detail": f"Researched {len(claims_needed)} claim(s) via live web search",
    })
    return {"evidence_by_claim": evidence_by_claim, "agent_trace": trace}


def _node_judge_synthesize(state: AgentState) -> AgentState:
    t0 = time.perf_counter()
    claims = state.get("claims") or []
    evidence_by_claim = state.get("evidence_by_claim") or {}
    trace = list(state.get("agent_trace") or [])
    tracker = TelemetryTracker("judge_synthesize")

    all_urls: list[str] = []
    contradictions: list[str] = []
    staleness_warnings: list[str] = []

    chain = None
    claim_results: list[dict[str, Any]] = []
    model_name = "openai/gpt-4o-mini" if os.getenv("OPENROUTER_API_KEY") else "llama-3.1-8b-instant"

    for c in claims:
        rows = evidence_by_claim.get(c, [])
        all_urls.extend(r["url"] for r in rows)
        tracker.record_retrieval([r.get("rrf_score", r.get("similarity", 0.0)) for r in rows if r.get("rrf_score") or r.get("similarity")])

        diag = check_staleness_and_conflicts(c, rows)
        contradictions.extend(diag["conflicts"])
        staleness_warnings.extend(diag["stale_warnings"])

        result = {}
        if rows:
            try:
                if chain is None:
                    prompt = ChatPromptTemplate.from_template(VERIFY_PROMPT)
                    chain = prompt | get_llm().with_structured_output(FactCheckResult)
                ev_json = json.dumps([{"url": r["url"], "content": r["content"]} for r in rows], ensure_ascii=False)
                res = chain.invoke({"claim": c, "evidence": ev_json})
                result = res.model_dump()
                tracker.record_llm_call(model_name, c + ev_json, result.get("explanation", ""))
            except Exception:
                result = {"verdict": "Unverified", "confidence": 0, "sources": [], "explanation": "LLM synthesis temporarily unavailable."}

        claim_results.append({"claim": c, **grounded(result, rows, claim=c)})

    unique_urls = list(dict.fromkeys(all_urls))[:10]
    source_scores = [score_source_credibility(u) for u in unique_urls]

    trace.append({
        "agent": "Judge & Synthesizer",
        "status": "completed",
        "duration_ms": int((time.perf_counter() - t0) * 1000),
        "detail": f"Evaluated {len(claim_results)} claim(s)",
    })
    return {
        "claim_results": claim_results,
        "source_scores": source_scores,
        "contradictions": list(dict.fromkeys(contradictions)),
        "staleness_warnings": list(dict.fromkeys(staleness_warnings)),
        "telemetry": tracker.summary(),
        "agent_trace": trace,
    }


def _node_review_verdict(state: AgentState) -> AgentState:
    t0 = time.perf_counter()
    claim_results = list(state.get("claim_results") or [])
    evidence_by_claim = state.get("evidence_by_claim") or {}
    source_scores = state.get("source_scores") or []
    rag_hits = state.get("rag_hits") or []
    contradictions = state.get("contradictions") or []
    staleness_warnings = state.get("staleness_warnings") or []
    retries = int(state.get("review_retries") or 0)
    trace = list(state.get("agent_trace") or [])

    issues = 0
    failed_claims: list[str] = []
    reviewed: list[dict[str, Any]] = []
    for cr in claim_results:
        rows = evidence_by_claim.get(cr["claim"], [])
        if cr["verdict"] != "Unverified":
            sup = verify_claim_support(
                cr["claim"],
                cr.get("explanation", ""),
                cr.get("sources", []),
                rows,
                proposed_verdict=cr["verdict"],
            )
            if not sup["supported"]:
                issues += 1
                failed_claims.append(cr["claim"])
                if retries >= 1:
                    cr = {
                        "claim": cr["claim"],
                        "verdict": "Unverified",
                        "confidence": 0,
                        "sources": [],
                        "explanation": f"Reviewer marked Unverified: {sup['reason']}",
                    }
            elif staleness_warnings or contradictions:
                cr = {**cr, "confidence": min(75, int(cr.get("confidence", 50)))}
        reviewed.append(cr)

    if issues > 0 and retries < 1:
        trace.append({
            "agent": "Verdict Reviewer",
            "status": "retrying",
            "duration_ms": int((time.perf_counter() - t0) * 1000),
            "detail": f"Detected {issues} unsupported citation(s); routing to additional web research",
        })
        return {
            "review_passed": False,
            "review_retries": retries + 1,
            "claims_needing_web": failed_claims,
            "agent_trace": trace,
        }

    # Aggregate overall verdict
    if len(reviewed) == 1:
        overall = dict(reviewed[0])
        overall.pop("claim", None)
    else:
        verdicts = [cr["verdict"] for cr in reviewed]
        avg_conf = int(sum(cr["confidence"] for cr in reviewed) / max(1, len(reviewed)))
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
            f"[{i+1}] ({cr['verdict']}) {cr['explanation']}" for i, cr in enumerate(reviewed)
        )
        all_sources = list(dict.fromkeys(s for cr in reviewed for s in cr.get("sources", [])))[:8]
        overall = {
            "verdict": overall_verdict,
            "confidence": avg_conf,
            "explanation": combined_expl,
            "sources": all_sources,
        }

    trace.append({
        "agent": "Verdict Reviewer",
        "status": "completed",
        "duration_ms": int((time.perf_counter() - t0) * 1000),
        "detail": f"Final verdict: {overall['verdict']} ({overall['confidence']}%)",
    })

    enriched = {
        **overall,
        "claims_breakdown": reviewed,
        "source_scores": source_scores,
        "rag_hits": rag_hits,
        "contradictions": contradictions,
        "staleness_warnings": staleness_warnings,
        "telemetry": state.get("telemetry") or {},
        "agent_trace": trace,
    }
    return {"review_passed": True, "claim_results": reviewed, "final_result": enriched, "agent_trace": trace}


def _route_after_review(state: AgentState) -> str:
    return END if state.get("review_passed") else "live_web_research"


def _build_graph():
    g = StateGraph(AgentState)
    g.add_node("decompose_claims", _node_decompose_claims)
    g.add_node("hybrid_rag_retrieve", _node_hybrid_rag_retrieve)
    g.add_node("live_web_research", _node_live_web_research)
    g.add_node("judge_synthesize", _node_judge_synthesize)
    g.add_node("review_verdict", _node_review_verdict)

    g.set_entry_point("decompose_claims")
    g.add_edge("decompose_claims", "hybrid_rag_retrieve")
    g.add_conditional_edges(
        "hybrid_rag_retrieve",
        _route_after_rag,
        {"live_web_research": "live_web_research", "judge_synthesize": "judge_synthesize"},
    )
    g.add_edge("live_web_research", "judge_synthesize")
    g.add_edge("judge_synthesize", "review_verdict")
    g.add_conditional_edges(
        "review_verdict",
        _route_after_review,
        {END: END, "live_web_research": "live_web_research"},
    )
    return g.compile()


_agent_graph = _build_graph()


def run_multi_agent_fact_check(text: str) -> dict[str, Any]:
    out = _agent_graph.invoke({"raw_input": text, "agent_trace": []})
    return out["final_result"]


def stream_multi_agent_fact_check(text: str) -> Generator[str, None, None]:
    def sse(event: str, payload: Any) -> str:
        return f"event: {event}\ndata: {json.dumps(payload)}\n\n"

    yield sse("step", {"agent": "Pipeline", "status": "started", "detail": "Initializing Hybrid RAG + LangGraph..."})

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
