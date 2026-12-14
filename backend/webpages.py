"""Small, same-host public HTML import with address pinning."""

import http.client
import ipaddress
import socket
import ssl
from datetime import date
from hashlib import sha256
from urllib.parse import urldefrag, urljoin, urlsplit
from urllib.robotparser import RobotFileParser

from bs4 import BeautifulSoup

from .ingest import Document

AGENT = "RAGExplorer"
LIMIT = 2 * 1024 * 1024


def validate(url, host=None):
    parts = urlsplit(url)
    if (
        parts.scheme != "https"
        or not parts.hostname
        or parts.username is not None
        or parts.port not in (None, 443)
        or (host and parts.hostname != host)
    ):
        raise ValueError("Use a public HTTPS page on one host with no credentials.")
    return parts


def fetch(url, host):
    for _ in range(4):
        parts = validate(url, host)
        entries = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
        ips = [ipaddress.ip_address(row[4][0]) for row in entries]
        if not ips or any(
            not ip.is_global
            or ip.is_multicast
            or ip.is_unspecified
            or getattr(ip, "ipv4_mapped", None)
            for ip in ips
        ):
            raise ValueError("Only public web addresses are supported.")
        conn = http.client.HTTPSConnection(host, timeout=10)
        try:
            # Connect to the validated IP directly. Validate TLS for the original name.
            sock = socket.create_connection((str(ips[0]), 443), timeout=10)
            conn.sock = ssl.create_default_context().wrap_socket(
                sock, server_hostname=host
            )
            conn.request(
                "GET",
                parts._replace(netloc="", scheme="", fragment="").geturl() or "/",
                headers={"User-Agent": AGENT, "Accept-Encoding": "identity"},
            )
            response = conn.getresponse()
            if response.status in (301, 302, 303, 307, 308):
                url = urljoin(url, response.getheader("Location", ""))
                continue
            content = response.read(LIMIT + 1)
            if len(content) > LIMIT:
                raise ValueError("Page exceeds 2 MiB.")
            return response.status, response.headers.get_content_type(), content, url
        finally:
            conn.close()
    raise ValueError("Too many redirects.")


def crawl(url, limit, progress):
    host = validate(url).hostname
    queue = [urldefrag(url).url]
    docs = []
    seen = set()
    try:
        status, _, rules, _ = fetch(urljoin(url, "/robots.txt"), host)
        robot = RobotFileParser()
        if status in (401, 403, 429) or status >= 500:
            raise ValueError("The site prevents automatic imports.")
        robot.parse(
            rules.decode(errors="replace").splitlines() if status == 200 else []
        )
        while queue and len(docs) < limit and len(seen) < limit * 3:
            link = queue.pop(0)
            if link in seen or not robot.can_fetch(AGENT, link):
                continue
            seen.add(link)
            progress(
                5 + int(20 * len(docs) / limit), f"Reading web page {len(docs) + 1}"
            )
            status, kind, body, final = fetch(link, host)
            if (
                status != 200
                or kind != "text/html"
                or not robot.can_fetch(AGENT, final)
            ):
                continue
            tree = BeautifulSoup(body, "html.parser")
            for node in tree.select("script,style,nav,footer,aside,noscript,form"):
                node.decompose()
            main = tree.find("main") or tree.body or tree
            text = main.get_text(" ", strip=True)
            if text and all(d.name != final for d in docs):
                docs.append(
                    Document(
                        final,
                        [("Web page", text)],
                        sha256(text.encode()).hexdigest(),
                        date.today().isoformat(),
                    )
                )
            for tag in main.select("a[href]")[:100]:
                target = urldefrag(urljoin(final, tag["href"])).url
                if (
                    urlsplit(target).hostname == host
                    and target.startswith("https:")
                    and target not in seen
                    and target not in queue
                ):
                    queue.append(target)
    except (OSError, http.client.HTTPException, UnicodeError) as exc:
        raise ValueError(
            "The site could not be read. Check its URL or upload a local copy."
        ) from exc
    if not docs:
        raise ValueError(
            "No public HTML found. Check the address and site crawling rules."
        )
    return docs
