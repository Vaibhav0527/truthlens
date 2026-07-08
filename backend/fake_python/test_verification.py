import json
import unittest
from unittest.mock import patch
from email.utils import formatdate
from time import time

import news
from article import fetch_article
from langchain_core.runnables import RunnableLambda
from schemas import FactCheckResult
import agent_pipeline as pipeline
from grounding import grounded
from rag_store import rag_store


class Checks(unittest.TestCase):
    def test_citation_filter(self):
        verdict = dict(verdict="True", confidence=112, sources=["a", "a", "b"])
        self.assertEqual(grounded(verdict, {"a"})["sources"], ["a"])
        self.assertEqual(grounded(verdict, {"a"})["confidence"], 100)
        self.assertEqual(grounded(verdict, {"c"})["verdict"], "Unverified")

    @patch.object(pipeline, "search_rows", return_value=[])
    def test_exact_match_still_searches(self, search):
        claim = rag_store.records[0]["claim"]
        result = pipeline.run_multi_agent_fact_check(claim)
        search.assert_called_once_with(claim)
        self.assertEqual(result["verdict"], "Unverified")
        self.assertNotIn("verdict", result["rag_hits"][0])

    @patch.object(pipeline, "search_rows", return_value=[])
    def test_stream(self, search):
        events = list(pipeline.stream_multi_agent_fact_check("A short claim"))
        self.assertTrue(events[-1].startswith("event: final"))
        self.assertEqual(json.loads(events[-1].split("data: ")[1])["sources"], [])

    def test_publisher_links(self):
        item = f"""<item><title>Story</title><link>https://www.bbc.com/news/example</link>
          <description>&lt;b&gt;Test&lt;/b&gt;</description><pubDate>{formatdate(time())}</pubDate></item>"""
        xml = "<rss><channel>" + item + item.replace("bbc.com", "bbc.com.invalid") + "</channel></rss>"
        rows = news.parse_feed(xml.encode(), news.FEEDS[1])
        self.assertEqual([r["summary"] for r in rows], ["Test"])

    @patch.object(news, "_cache", {})
    @patch.object(news, "_next_refresh", 0)
    @patch.object(news, "fetch")
    def test_feed_outage_and_expiry(self, fetch):
        now = time()
        fetch.return_value = [dict(url="https://bbc.com/example",
            published=news.datetime.fromtimestamp(now, news.timezone.utc).isoformat())]
        with patch.object(news.time, "time", return_value=now) as clock:
            self.assertEqual(len(news.daily_news()["articles"]), 1)
            news.daily_news()
            self.assertEqual(fetch.call_count, len(news.FEEDS))
            fetch.return_value = []
            clock.return_value += 901
            self.assertTrue(news.daily_news()["delayed"])
            self.assertTrue(news.daily_news()["articles"])
            clock.return_value += 86400
            self.assertFalse(news.daily_news()["articles"])

    def test_private_article_blocked(self):
        with self.assertRaises(ValueError):
            fetch_article("http://127.0.0.1/private")

    @patch.object(pipeline, "get_llm")
    @patch.object(pipeline, "search_rows")
    def test_grounded_pipeline(self, search, llm):
        url = "https://example.org/article"
        search.return_value = [{"url": url, "content": "A test article."}]
        llm.return_value.with_structured_output.return_value = RunnableLambda(
            lambda _: FactCheckResult(verdict="True", confidence=81, sources=[url, "https://other.org"]))
        result = pipeline.run_multi_agent_fact_check("A short test claim")
        self.assertEqual(result["sources"], [url])
        self.assertEqual(result["verdict"], "True")

    @patch.object(news, "_cache", {})
    @patch.object(news, "_next_refresh", 0)
    @patch.object(news, "fetch", return_value=[])
    def test_news_endpoint_offline(self, fetch):
        from fastapi.testclient import TestClient
        from api import app
        response = TestClient(app).get("/news")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["articles"], [])
        self.assertIn("World", response.json()["delayed"])

    def test_metadata_alone_cannot_certify_image(self):
        import api
        import cv2
        import numpy as np
        from fastapi.testclient import TestClient
        image = cv2.imencode(".png", np.zeros((256, 256, 3), dtype=np.uint8))[1].tobytes()
        metadata = dict(detected=True, is_ai=True, generator_tool="Unverified tag")
        with patch.object(api, "openai_client", None), patch.object(
                api, "inspect_content_credentials", return_value=metadata), patch.object(
                api.cvp, "detect_ai_with_cv_filters", return_value={
                    "cv_forensics": {"metrics": {}}, "confidence_percentage": 42}) as detector:
            response = TestClient(api.app).post("/detect-ai-image",
                files={"file": ("sample.png", image, "image/png")})
            detector.assert_called_once()
            self.assertEqual(response.json()["confidence_percentage"], 42)
