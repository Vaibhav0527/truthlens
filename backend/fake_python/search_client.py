import requests
from grounding import valid_source
from config import SEARCH_RESULTS_K
from dotenv import load_dotenv
from pathlib import Path
import os

load_dotenv(dotenv_path=Path(__file__).resolve().parent.parent / ".env", override=True)


def search_rows(query):
    key = os.getenv("TAVILY_API_KEY")
    if not key or not query.strip():
        return []
    try:
        response = requests.post("https://api.tavily.com/search",
            headers={"Authorization": f"Bearer {key}"},
            json={"query": query[:400], "max_results": SEARCH_RESULTS_K,
                  "search_depth": "advanced"}, timeout=(4, 12))
        response.raise_for_status()
        rows = response.json().get("results", [])
        return [{"url": r["url"], "content": r["content"].strip()[:850]}
                for r in rows if r.get("content") and r["content"].strip()
                and valid_source(r.get("url", ""))]
    except (requests.RequestException, ValueError, TypeError, AttributeError):
        return []


def get_evidence(query):
    return "\n".join(f"{r['content']} {r['url']}" for r in search_rows(query))
