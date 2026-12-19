import os
import time
import unittest
import cv2
import numpy as np
from fastapi.testclient import TestClient
import api as fastapi_app
import cv_processor as cvp
from content_credentials import inspect_content_credentials
from article import extract_html_article, fetch_article
from job_manager import get_job, submit_job
from news import FEEDS, parse_feed
from rag_store import rag_store, score_source_credibility


class Phase1PythonTests(unittest.TestCase):
    def test_ssrf_blocks_private_urls(self):
        for bad in ("http://127.0.0.1/secret", "http://localhost:4000", "ftp://example.com/a"):
            with self.assertRaises(ValueError):
                fetch_article(bad)

    def test_extract_html_article_strips_scripts(self):
        html = "<html><head><title>Test News</title></head><body><script>alert(1)</script><p>Real content here.</p></body></html>"
        title, text = extract_html_article(html)
        self.assertEqual(title, "Test News")
        self.assertIn("Real content here.", text)
        self.assertNotIn("alert(1)", text)

    def test_news_feed_covers_six_categories(self):
        topics = {f[0] for f in FEEDS}
        self.assertEqual(topics, {"India", "World", "Technology", "Business", "Science", "Sports"})

    def test_parse_feed_filters_non_https_and_wrong_domain(self):
        rss = b"""<rss><channel>
          <item><title>Valid</title><link>https://www.bbc.com/news/1</link><pubDate>Mon, 20 Dec 2026 01:00:00 GMT</pubDate><description>Desc</description></item>
          <item><title>BadDomain</title><link>https://evil.example.com/1</link><pubDate>Mon, 20 Dec 2026 01:00:00 GMT</pubDate></item>
          <item><title>HttpOnly</title><link>http://www.bbc.com/news/2</link><pubDate>Mon, 20 Dec 2026 01:00:00 GMT</pubDate></item>
        </channel></rss>"""
        rows = parse_feed(rss, ("World", "BBC News", "bbc.com", "https://feeds.bbci.co.uk/news/world/rss.xml"))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["title"], "Valid")

    def test_job_manager_user_scoped_dedup_and_ownership(self):
        j1 = submit_job("fact_check", "Unique test claim 123", lambda: {"verdict": "True"}, user_id="user-a")
        j2 = submit_job("fact_check", "unique test claim 123", lambda: {"verdict": "True"}, user_id="user-a")
        j3 = submit_job("fact_check", "unique test claim 123", lambda: {"verdict": "True"}, user_id="user-b")
        self.assertEqual(j1["job_id"], j2["job_id"])
        self.assertTrue(j2["deduplicated"])
        self.assertNotEqual(j1["job_id"], j3["job_id"])
        self.assertIsNone(get_job(j1["job_id"], user_id="user-b"))
        for _ in range(20):
            cur = get_job(j1["job_id"], user_id="user-a")
            if cur and cur["status"] == "completed":
                break
            time.sleep(0.05)
        self.assertEqual(get_job(j1["job_id"], user_id="user-a")["status"], "completed")

    def test_internal_job_endpoint_auth(self):
        client = TestClient(fastapi_app.app)
        prev = os.environ.get("INTERNAL_SERVICE_TOKEN")
        os.environ["INTERNAL_SERVICE_TOKEN"] = "secret-svc-token"
        try:
            r_unauth = client.post("/jobs/fact-check", json={"claim": "test"})
            self.assertEqual(r_unauth.status_code, 401)
            r_auth = client.post(
                "/jobs/fact-check",
                json={"claim": "Python was named after Monty Python."},
                headers={"x-service-token": "secret-svc-token", "x-user-id": "user-test"},
            )
            self.assertEqual(r_auth.status_code, 202)
        finally:
            if prev is None:
                os.environ.pop("INTERNAL_SERVICE_TOKEN", None)
            else:
                os.environ["INTERNAL_SERVICE_TOKEN"] = prev

    def test_ai_image_forensics_and_content_credentials_regression(self):
        img = np.zeros((128, 128, 3), dtype=np.uint8)
        cv2.rectangle(img, (20, 20), (108, 108), (180, 120, 255), -1)
        ok, buf = cv2.imencode(".png", img)
        self.assertTrue(ok)
        raw_bytes = buf.tobytes()

        metrics = cvp.compute_image_metrics(img)
        self.assertIn("sharpness_score", metrics)
        self.assertIn("noise_estimate", metrics)
        self.assertIn("ela_mean_diff", metrics)

        suite = cvp.run_full_forensic_suite(img)
        self.assertIn("artifacts", suite)
        self.assertIn("ela", suite["artifacts"])
        self.assertIn("canny_edges", suite["artifacts"])
        self.assertIn("luminance_heatmap", suite["artifacts"])

        creds = inspect_content_credentials(raw_bytes)
        self.assertIsInstance(creds, dict)
        self.assertIn("detected", creds)
        self.assertFalse(creds["detected"])

    def test_rag_and_credibility(self):
        hits = rag_store.search("Python was named after Monty Python")
        self.assertGreaterEqual(len(hits), 1)
        self.assertEqual(score_source_credibility("https://www.nasa.gov/test")["tier"], "High Authority")


if __name__ == "__main__":
    unittest.main()
