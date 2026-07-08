"""Fetch public articles, checking each redirect before connecting."""
import ipaddress
import socket
from urllib.parse import urljoin, urlsplit

import urllib3


def fetch_article(url):
    for _ in range(4):
        parsed = urlsplit(url)
        host = parsed.hostname
        if (parsed.scheme not in {"http", "https"} or not host or parsed.username is not None
                or parsed.port not in (None, 80, 443) or "%" in host):
            raise ValueError("Invalid article address")
        host = host.encode("idna").decode("ascii")
        secure = parsed.scheme == "https"
        port = parsed.port or (443 if secure else 80)
        addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        ips = [ipaddress.ip_address(info[4][0]) for info in addresses]
        if not ips or any(not ip.is_global or ip.is_multicast for ip in ips):
            raise ValueError("Only public articles are supported")
        ip = str(ips[0])
        pool = (urllib3.HTTPSConnectionPool(ip, port, server_hostname=host, assert_hostname=host)
                if secure else urllib3.HTTPConnectionPool(ip, port))
        path = parsed.path or "/"
        if parsed.query:
            path += "?" + parsed.query
        with pool:
            with pool.request("GET", path, timeout=10, retries=False, redirect=False,
                              preload_content=False, headers={"Host": host,
                              "User-Agent": "TruthSearch/1.0", "Accept-Encoding": "identity"}) as resp:
                location = resp.get_redirect_location()
                if location:
                    url = urljoin(url, location)
                    continue
                if resp.status != 200 or "html" not in resp.headers.get("Content-Type", "").lower():
                    raise ValueError("Article unavailable")
                return resp.read(500000).decode("utf-8", errors="replace")
    raise ValueError("Too many redirects")
