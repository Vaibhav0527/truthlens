import logging
import os
import urllib.request
import json
from celery_app import celery_app
from agent_pipeline import run_multi_agent_fact_check
from article import fetch_article, extract_html_article
from news import daily_news

log = logging.getLogger("truthsearch.tasks")


@celery_app.task(bind=True, max_retries=2, default_retry_delay=3, name="tasks.fact_check")
def fact_check_task(self, claim: str):
    try:
        return run_multi_agent_fact_check(claim)
    except Exception as exc:
        raise self.retry(exc=exc, countdown=min(30, 3 * (2 ** self.request.retries)))


@celery_app.task(bind=True, max_retries=2, default_retry_delay=3, name="tasks.check_url")
def check_url_task(self, url: str):
    try:
        html = fetch_article(url)
        title, text = extract_html_article(html)
        if len(text) < 40:
            raise ValueError("Could not extract readable article text from URL.")
        result = run_multi_agent_fact_check(f"Article Title: {title}\n\n{text[:3200]}")
        return {"url": url, "title": title, "excerpt": text[:450], "result": result}
    except Exception as exc:
        raise self.retry(exc=exc, countdown=min(30, 3 * (2 ** self.request.retries)))


@celery_app.task(bind=True, max_retries=1, default_retry_delay=10, name="tasks.ingest_news")
def ingest_news_task(self):
    feed = daily_news(force=True)
    count = len(feed.get("articles", []))
    delayed = feed.get("delayed", [])
    log.info("scheduled_news_ingested count=%s delayed=%s", count, delayed)

    node_url = os.getenv("NODE_API_URL", "http://127.0.0.1:4000")
    try:
        req = urllib.request.Request(f"{node_url}/api/news?limit=1", method="GET")
        with urllib.request.urlopen(req, timeout=10):
            pass
    except Exception as exc:
        log.warning("news_sync_notify_skipped error=%s", exc)

    return {"articles": count, "delayed": delayed}
