"""Read a fixed list of publisher feeds. No user-supplied fetch targets."""
from http.client import HTTPException
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html import unescape
from threading import Lock
from urllib.parse import urlsplit
from xml.etree import ElementTree

FEEDS = [
    ("India", "The Hindu", "thehindu.com", "https://www.thehindu.com/news/national/feeder/default.rss"),
    ("Sports", "BBC Sport", "bbc.com", "https://feeds.bbci.co.uk/sport/rss.xml"),
    *[(topic, "BBC News", "bbc.com", f"https://feeds.bbci.co.uk/news/{slug}/rss.xml")
      for topic, slug in [("World", "world"), ("Technology", "technology"),
                          ("Business", "business"), ("Science", "science_and_environment")]],
]
_cache = {}
_lock = Lock()
_next_refresh = 0


def clean(value):
    return " ".join(re.sub("<[^>]*>", " ", unescape(value or "")).split())


def parse_feed(data, feed):
    topic, publisher, domain, _ = feed
    stories = []
    for item in ElementTree.fromstring(data).findall("./channel/item"):
        title = clean(item.findtext("title"))
        url = (item.findtext("link") or "").strip()
        try:
            parts = urlsplit(url)
            host = parts.hostname or ""
            date = parsedate_to_datetime(item.findtext("pubDate") or "")
            if date.tzinfo is None:
                date = date.replace(tzinfo=timezone.utc)
            if parts.scheme != "https" or not title:
                continue
            if not any(host == d or host.endswith("." + d) for d in
                       ([domain, "bbc.co.uk"] if domain == "bbc.com" else [domain])):
                continue
        except (ValueError, TypeError, OverflowError):
            continue
        stories.append(dict(title=title[:250], url=url, topic=topic, publisher=publisher,
                            summary=clean(item.findtext("description"))[:500],
                            published=date.astimezone(timezone.utc).isoformat()))
    return sorted(stories, key=lambda x: x["published"], reverse=True)[:15]


def fetch(feed):
    try:
        request = urllib.request.Request(feed[3], headers={"User-Agent": "TruthSearch/1.0"})
        with urllib.request.urlopen(request, timeout=6) as response:
            return parse_feed(response.read(1500000), feed)
    except (OSError, ValueError, HTTPException, ElementTree.ParseError):
        return []


def daily_news(force: bool = False):
    global _next_refresh
    with _lock:
        now = time.time()
        if force or now >= _next_refresh:
            with ThreadPoolExecutor(max_workers=len(FEEDS)) as pool:
                for feed, rows in zip(FEEDS, pool.map(fetch, FEEDS)):
                    if rows:
                        _cache[feed[0]] = (now, rows)
            _next_refresh = now + (900 if _cache else 60)
        stories = {}
        delayed = []
        for topic, *_ in FEEDS:
            stamp, rows = _cache.get(topic, (0, []))
            if now - stamp >= 900:
                delayed.append(topic)
            if now - stamp < 86400:
                for row in rows:
                    age = now - datetime.fromisoformat(row["published"]).timestamp()
                    if -300 <= age <= 172800:
                        stories.setdefault(row["url"], row)
        return {"articles": sorted(stories.values(), key=lambda x: x["published"], reverse=True),
                "delayed": delayed, "updated": max((t for t, _ in _cache.values()), default=0)}
