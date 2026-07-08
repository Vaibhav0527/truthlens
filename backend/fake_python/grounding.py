from urllib.parse import urlsplit


def valid_source(url):
    try:
        parts = urlsplit(url)
        return bool(parts.scheme in ("http", "https") and parts.hostname
                    and not parts.username and not any(c.isspace() for c in url))
    except ValueError:
        return False


def grounded(result, urls):
    """Check provenance only. URL membership does not prove entailment."""
    sources = list(dict.fromkeys(s for s in result.get("sources", []) if s in urls))
    if not sources or result.get("verdict") not in ("True", "False", "Misleading", "Unverified"):
        return dict(verdict="Unverified", confidence=0, sources=[],
                    explanation="Insufficient traceable evidence. Try again with a more specific claim.")
    return {**result, "sources": sources, "confidence": max(0, min(100, result["confidence"]))}
