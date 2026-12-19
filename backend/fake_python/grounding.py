import re
from datetime import datetime, timezone
from urllib.parse import urlsplit

from embeddings import classify_nli_pairs

INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions",
    r"disregard\s+(all\s+)?(previous|prior)\s+instructions",
    r"you\s+are\s+now\s+(a|an)\s+",
    r"<\|im_start\|>|<\|im_end\|>|<\|system\|>",
    r"(?i)^\s*(system|assistant|developer)\s*:\s*",
    r"override\s+(verdict|confidence|system)",
]

NEGATION_MARKERS = {"not", "never", "false", "myth", "hoax", "debunked", "incorrect", "no evidence", "refuted", "cannot"}
AFFIRM_MARKERS = {"confirmed", "proven", "verified", "true", "accurate", "demonstrates", "shows that"}


def valid_source(url: str) -> bool:
    try:
        parts = urlsplit(url)
        return bool(
            parts.scheme in ("http", "https")
            and parts.hostname
            and not parts.username
            and not any(c.isspace() for c in url)
        )
    except ValueError:
        return False


def sanitize_evidence_text(text: str) -> str:
    cleaned = text or ""
    for pat in INJECTION_PATTERNS:
        cleaned = re.sub(pat, "[REDACTED_INSTRUCTION]", cleaned, flags=re.IGNORECASE | re.MULTILINE)
    return cleaned.strip()


def _content_tokens(text: str) -> set[str]:
    stop = {"the", "and", "for", "that", "with", "this", "from", "are", "was", "were", "have", "has", "not"}
    return {t for t in re.findall(r"[a-z0-9]{3,}", (text or "").lower()) if t not in stop}


def check_staleness_and_conflicts(claim: str, evidence_rows: list[dict]) -> dict:
    current_year = datetime.now(timezone.utc).year
    stale_warnings: list[str] = []
    conflicts: list[str] = []

    affirm_urls: list[str] = []
    negate_urls: list[str] = []

    for row in evidence_rows:
        content = (row.get("content") or row.get("excerpt") or "").lower()
        url = row.get("url") or row.get("sourceUrl") or ""

        years = [int(y) for y in re.findall(r"\b(19\d{2}|20\d{2})\b", content)]
        if years and max(years) <= current_year - 3 and any(
            w in claim.lower() for w in ("today", "current", "currently", "now", "latest", "2025", "2026")
        ):
            stale_warnings.append(f"Source {url} only references older year(s): {sorted(set(years))[-2:]}")

        has_neg = any(m in content for m in NEGATION_MARKERS)
        has_aff = any(m in content for m in AFFIRM_MARKERS)
        if has_neg and not has_aff:
            negate_urls.append(url)
        elif has_aff and not has_neg:
            affirm_urls.append(url)

    if affirm_urls and negate_urls:
        conflicts.append(
            f"Conflicting signals across sources: supporting ({affirm_urls[0]}) vs refuting ({negate_urls[0]})"
        )

    return {"stale_warnings": stale_warnings[:3], "conflicts": conflicts[:2]}


def verify_claim_support(
    claim: str,
    explanation: str,
    cited_urls: list[str],
    evidence_rows: list[dict],
    proposed_verdict: str = "",
) -> dict:
    by_url: dict[str, list[str]] = {}
    for r in evidence_rows:
        u = r.get("url") or r.get("sourceUrl")
        if u:
            by_url.setdefault(u, []).append(r.get("content") or r.get("excerpt") or "")

    valid_cited = [u for u in cited_urls if u in by_url]
    if not valid_cited:
        return {"supported": False, "nli_label": "insufficient", "reason": "No cited URLs match retrieved evidence."}

    passages = [txt for u in valid_cited for txt in by_url[u] if txt.strip()]
    if not passages:
        return {"supported": False, "nli_label": "insufficient", "reason": "Cited evidence passages are empty."}

    pairs = [(p[:600], claim[:300]) for p in passages[:6]]
    nli_preds = classify_nli_pairs(pairs)

    supporting = [p for p in nli_preds if p["label"] == "supporting"]
    contradicting = [p for p in nli_preds if p["label"] == "contradicting"]

    if contradicting and not supporting:
        overall_nli = "contradicting"
    elif supporting and not contradicting:
        overall_nli = "supporting"
    elif supporting and contradicting:
        overall_nli = "conflicting"
    else:
        overall_nli = "insufficient"

    v = (proposed_verdict or "").strip()
    if v == "True" and overall_nli != "supporting":
        return {
            "supported": False,
            "nli_label": overall_nli,
            "reason": f"Proposed verdict 'True' is not entailed by cited evidence (NLI={overall_nli}).",
        }
    if v == "False" and overall_nli not in ("contradicting", "conflicting"):
        return {
            "supported": False,
            "nli_label": overall_nli,
            "reason": f"Proposed verdict 'False' lacks contradicting evidence (NLI={overall_nli}).",
        }
    if overall_nli == "insufficient" and v in ("True", "False", "Misleading"):
        return {
            "supported": False,
            "nli_label": "insufficient",
            "reason": "Cited evidence is neutral/insufficient to entail or refute the claim.",
        }

    return {
        "supported": True,
        "nli_label": overall_nli,
        "valid_sources": valid_cited,
        "nli_details": nli_preds,
    }


def grounded(result: dict, evidence_rows: list[dict] | set[str], claim: str = "") -> dict:
    if isinstance(evidence_rows, set):
        urls = evidence_rows
        rows_list = [{"url": u, "content": ""} for u in urls]
    else:
        rows_list = evidence_rows
        urls = {r.get("url") or r.get("sourceUrl") for r in rows_list if r.get("url") or r.get("sourceUrl")}

    sources = list(dict.fromkeys(s for s in result.get("sources", []) if s in urls))
    verdict = result.get("verdict")
    if not sources or verdict not in ("True", "False", "Misleading", "Unverified"):
        return {
            "verdict": "Unverified",
            "confidence": 0,
            "sources": [],
            "explanation": "Insufficient traceable evidence to verify this claim.",
        }

    if claim and verdict != "Unverified" and not isinstance(evidence_rows, set):
        support = verify_claim_support(
            claim,
            result.get("explanation", ""),
            sources,
            rows_list,
            proposed_verdict=verdict,
        )
        if not support["supported"]:
            return {
                "verdict": "Unverified",
                "confidence": 0,
                "sources": sources,
                "explanation": f"Marked Unverified by NLI citation verification: {support['reason']}",
            }

    return {
        **result,
        "sources": sources,
        "confidence": max(0, min(100, int(result.get("confidence", 50)))),
    }
