"""Pure-stdlib unit and regression tests for scripts/verify_ai_crawler_geo.py."""

from __future__ import annotations

import hashlib
import inspect
import itertools
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from scripts import verify_ai_crawler_geo as geo

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
SCRIPT_PATH = REPO_ROOT / "scripts" / "verify_ai_crawler_geo.py"
BUILT_DIST_DIR = REPO_ROOT / "new-website" / "dist"


def _make_filler_words(count: int) -> str:
    return " ".join(f"bitcoin{i}" for i in range(count))


def _create_valid_minimal_dist(
    root: Path,
    site_url: str = "https://example.org",
) -> None:
    site = site_url.rstrip("/")
    data_dir = root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    (root / "robots.txt").write_text(
        "User-agent: OAI-SearchBot\nAllow: /\n\n"
        "User-agent: PerplexityBot\nAllow: /\n\n"
        "User-agent: Claude-SearchBot\nAllow: /\n\n"
        "User-agent: Googlebot\nAllow: /\n\n"
        "User-agent: GPTBot\nAllow: /\n\n"
        "User-agent: ClaudeBot\nAllow: /\n\n"
        "User-agent: *\nAllow: /\n\n"
        f"Sitemap: {site}/sitemap.xml\n",
        encoding="utf-8",
    )

    json_bytes = (json.dumps({"rows": [{"id": "tx1", "sats": 5000000000}]}) + "\n").encode("utf-8")
    csv_bytes = b"id,sats\r\ntx1,5000000000\r\n"
    table_html = (
        "<!doctype html>\n<html lang=\"en\"><head>\n"
        "<meta charset=\"UTF-8\" />\n"
        f"<link rel=\"canonical\" href=\"{site}/data/bitcoin-historic-txs.html\" />\n"
        "<title>Dataset Table</title>\n</head><body><main>\n"
        f"<h1>Verified Dataset</h1><p>{_make_filler_words(95)}</p>\n"
        f"<a href=\"{site}/\">Home</a>\n"
        "<table><thead><tr><th>ID</th><th>TxID</th><th>Sats</th></tr></thead>"
        "<tbody><tr><td>tx1</td><td>abcd</td><td>5000000000</td></tr></tbody></table>\n"
        "</main></body></html>\n"
    )
    html_bytes = table_html.encode("utf-8")

    (data_dir / "bitcoin-historic-txs.json").write_bytes(json_bytes)
    (data_dir / "bitcoin-historic-txs.csv").write_bytes(csv_bytes)
    (data_dir / "bitcoin-historic-txs.html").write_bytes(html_bytes)

    licenses = [
        {
            "name": "CC-BY-4.0",
            "title": "Creative Commons Attribution 4.0 International",
            "path": "https://creativecommons.org/licenses/by/4.0/",
        }
    ]
    dp = {
        "$schema": "https://datapackage.org/profiles/2.0/datapackage.json",
        "profile": "data-package",
        "name": "sample-dataset",
        "licenses": licenses,
        "resources": [
            {
                "name": "tx-json",
                "path": "bitcoin-historic-txs.json",
                "bytes": len(json_bytes),
                "hash": f"sha256:{hashlib.sha256(json_bytes).hexdigest()}",
                "licenses": licenses,
            },
            {
                "name": "tx-csv",
                "profile": "tabular-data-resource",
                "path": "bitcoin-historic-txs.csv",
                "format": "csv",
                "bytes": len(csv_bytes),
                "hash": f"sha256:{hashlib.sha256(csv_bytes).hexdigest()}",
                "row_count": 1,
                "licenses": licenses,
                "schema": {
                    "fields": [
                        {"name": "id", "type": "string"},
                        {"name": "sats", "type": "integer"},
                    ]
                },
            },
            {
                "name": "tx-html",
                "path": "bitcoin-historic-txs.html",
                "bytes": len(html_bytes),
                "hash": f"sha256:{hashlib.sha256(html_bytes).hexdigest()}",
                "licenses": licenses,
            },
        ],
    }
    (data_dir / "datapackage.json").write_text(json.dumps(dp, indent=2) + "\n", encoding="utf-8")

    index_html = (
        "<!doctype html>\n<html lang=\"en\"><head>\n"
        "<meta charset=\"UTF-8\" />\n"
        f"<link rel=\"canonical\" href=\"{site}/\" />\n"
        "<title>Example Home</title>\n</head><body><div id=\"root\"><main>\n"
        f"<h1>Example Bitcoin Archive</h1><p>{_make_filler_words(95)}</p>\n"
        f"<a href=\"{site}/data/bitcoin-historic-txs.html\">Table</a>\n"
        "<table><thead><tr><th>ID</th><th>TxID</th><th>Sats</th></tr></thead>"
        "<tbody><tr><td>tx1</td><td>abcd</td><td>5000000000</td></tr></tbody></table>\n"
        "</main></div></body></html>\n"
    )
    (root / "index.html").write_text(index_html, encoding="utf-8")

    (root / "llms.txt").write_text(
        "# Example Site\n\n"
        f"- [Home]({site}/)\n"
        f"- [Table]({site}/data/bitcoin-historic-txs.html)\n"
        f"- [JSON]({site}/data/bitcoin-historic-txs.json)\n",
        encoding="utf-8",
    )

    (root / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"  <url><loc>{site}/</loc></url>\n"
        f"  <url><loc>{site}/data/bitcoin-historic-txs.html</loc></url>\n"
        "</urlset>\n",
        encoding="utf-8",
    )


class AiCrawlerGeoVerifierTests(unittest.TestCase):
    def test_rfc9309_longest_match_and_allow_precedence(self) -> None:
        parsed = geo.parse_robots_txt(
            "User-agent: *\n"
            "Disallow: /\n"
            "Allow: /public/\n"
            "Disallow: /public/secret/\n"
            "Allow: /public/secret/open$\n\n"
            "User-agent: OAI-SearchBot\n"
            "Disallow: /private\n"
            "Allow: /private\n"
        )
        # Wildcard rules
        self.assertFalse(geo.evaluate_robots_policy(parsed, "Googlebot", "/")[0])
        self.assertTrue(geo.evaluate_robots_policy(parsed, "Googlebot", "/public/index.html")[0])
        self.assertFalse(geo.evaluate_robots_policy(parsed, "Googlebot", "/public/secret/x")[0])
        self.assertTrue(geo.evaluate_robots_policy(parsed, "Googlebot", "/public/secret/open")[0])
        self.assertFalse(geo.evaluate_robots_policy(parsed, "Googlebot", "/public/secret/open/more")[0])

        # Specific group overrides wildcard & Allow beats equal-length Disallow
        allowed, explicit, _ = geo.evaluate_robots_policy(parsed, "OAI-SearchBot", "/private")
        self.assertTrue(allowed)
        self.assertTrue(explicit)
        self.assertTrue(geo.evaluate_robots_policy(parsed, "OAI-SearchBot", "/")[0])

        # RFC 9309 blank-line group boundary (Astra W3-56):
        # blank line terminates Foo's group so Bar's Disallow: / does NOT apply to Foo
        blank_sep = geo.parse_robots_txt(
            "User-agent: Foo\n\n"
            "User-agent: Bar\n"
            "Disallow: /\n\n"
            "User-agent: *\n"
            "Disallow: /\n"
        )
        foo_allowed, foo_explicit, _ = geo.evaluate_robots_policy(blank_sep, "Foo", "/")
        bar_allowed, bar_explicit, _ = geo.evaluate_robots_policy(blank_sep, "Bar", "/")
        self.assertTrue(foo_allowed)
        self.assertTrue(foo_explicit)
        self.assertFalse(bar_allowed)
        self.assertTrue(bar_explicit)

    def test_rfc9309_utf8_octet_length_and_product_token_prefix_matching(self) -> None:
        # Astra W3-62 P1-A: UTF-8 octet length (not Unicode codepoint length) decides longest match.
        # "/中" is 1+3=4 UTF-8 bytes (2 chars), "/abc" is 4 UTF-8 bytes (4 chars);
        # "/中文" is 1+6=7 UTF-8 bytes (3 chars) vs "/abcde" (6 bytes), and
        # on path "/中/a", "/中" (4 bytes, 2 chars) MUST beat "/中" prefix "/" (1 byte) AND
        # "/中" (4 bytes) vs "/*" (2 bytes); specifically test "/中" (4 bytes, 2 chars) vs
        # "/*a" (3 bytes, 3 chars) on path "/中a": char len would pick "/*a" (3 > 2),
        # UTF-8 octet len picks "/中" (4 > 3)!
        utf8_parsed = geo.parse_robots_txt(
            "User-agent: *\n"
            "Allow: /*a\n"
            "Disallow: /中\n"
        )
        allowed, _, reason = geo.evaluate_robots_policy(utf8_parsed, "Googlebot", "/中a")
        self.assertFalse(allowed, msg=f"Expected /中 (4 UTF-8 bytes) to beat /*a (3 bytes), got {reason}")
        self.assertEqual(reason, "disallow: /中")

        # Tie on UTF-8 byte length (4 == 4): Allow beats Disallow
        utf8_tie = geo.parse_robots_txt(
            "User-agent: *\n"
            "Disallow: /中\n"
            "Allow: /*ab\n"
        )
        allowed_tie, _, reason_tie = geo.evaluate_robots_policy(utf8_tie, "Googlebot", "/中ab")
        self.assertTrue(allowed_tie, msg=f"Expected 4-byte Allow /*ab to tie-break over 4-byte /中, got {reason_tie}")

        # Astra W3-62 P1-B: Product-token matching (GPTBot/2.0 -> User-agent: GPTBot, not *)
        token_parsed = geo.parse_robots_txt(
            "User-agent: GPTBot\n"
            "Disallow: /secret\n\n"
            "User-agent: Googlebot\n"
            "Disallow: /g-blocked\n\n"
            "User-agent: Googlebot-News\n"
            "Allow: /g-blocked\n\n"
            "User-agent: *\n"
            "Allow: /\n"
        )
        gpt_ver_allowed, gpt_ver_explicit, _ = geo.evaluate_robots_policy(token_parsed, "GPTBot/2.0", "/secret")
        self.assertFalse(gpt_ver_allowed)
        self.assertTrue(gpt_ver_explicit)

        gpt_comment_allowed, gpt_comment_explicit, _ = geo.evaluate_robots_policy(
            token_parsed, "GPTBot/2.0 (+https://openai.com/gptbot)", "/secret"
        )
        self.assertFalse(gpt_comment_allowed)
        self.assertTrue(gpt_comment_explicit)

        # Delimited sub-product token falls back to Googlebot if no exact group, while exact Googlebot-News wins
        img_allowed, img_explicit, _ = geo.evaluate_robots_policy(token_parsed, "Googlebot-Image/1.0", "/g-blocked")
        self.assertFalse(img_allowed)
        self.assertTrue(img_explicit)

        news_allowed, news_explicit, _ = geo.evaluate_robots_policy(token_parsed, "Googlebot-News/1.0", "/g-blocked")
        self.assertTrue(news_allowed)
        self.assertTrue(news_explicit)

        # Unrelated suffix without delimiter must NOT match GPTBot
        other_allowed, other_explicit, _ = geo.evaluate_robots_policy(token_parsed, "GPTBotEvil/1.0", "/secret")
        self.assertTrue(other_allowed)
        self.assertFalse(other_explicit)

    def test_synthetic_valid_dist_passes_all_7_checks(self) -> None:
        with tempfile.TemporaryDirectory(prefix="geo-ok-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist, site_url="https://example.org")
            results = geo.verify_dist(dist, expected_site_url="https://example.org", repo_root=None)
            self.assertEqual(len(results), 7)
            for r in results:
                self.assertTrue(r.passed, msg=f"{r.check_id} failed: {r.errors}")

    def test_check1_detects_disallowed_bot_and_missing_explicit_bot(self) -> None:
        with tempfile.TemporaryDirectory(prefix="geo-robots-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist)
            (dist / "robots.txt").write_text(
                "User-agent: OAI-SearchBot\nDisallow: /\n\n"
                "User-agent: *\nAllow: /\n\n"
                "Sitemap: https://example.org/sitemap.xml\n",
                encoding="utf-8",
            )
            results = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}
            self.assertFalse(results["1_robots_txt"].passed)
            joined = "\n".join(results["1_robots_txt"].errors)
            self.assertIn("OAI-SearchBot", joined)
            self.assertIn("PerplexityBot", joined)

            # Disallowing datapackage.json must also fail Check 1
            _create_valid_minimal_dist(dist)
            robots_txt = (dist / "robots.txt").read_text("utf-8")
            (dist / "robots.txt").write_text(
                robots_txt.replace(
                    "User-agent: GPTBot\nAllow: /",
                    "User-agent: GPTBot\nAllow: /\nDisallow: /data/datapackage.json",
                ),
                encoding="utf-8",
            )
            r1_dp = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["1_robots_txt"]
            self.assertFalse(r1_dp.passed)
            self.assertIn("datapackage.json", "\n".join(r1_dp.errors))

    def test_check2_detects_blank_spa_shell_and_missing_sibling_table(self) -> None:
        with tempfile.TemporaryDirectory(prefix="geo-spa-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist)
            # Replace index.html with empty React SPA mount shell
            (dist / "index.html").write_text(
                "<!doctype html><html><head>"
                '<link rel="canonical" href="https://example.org/" />'
                "</head><body><div id=\"root\"></div></body></html>",
                encoding="utf-8",
            )
            # Remove <table> from sibling data page
            (dist / "data" / "bitcoin-historic-txs.html").write_text(
                "<!doctype html><html><head>"
                '<link rel="canonical" href="https://example.org/data/bitcoin-historic-txs.html" />'
                f"</head><body><main><p>{_make_filler_words(95)}</p></main></body></html>",
                encoding="utf-8",
            )
            results = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}
            self.assertFalse(results["2_first_byte_html_and_tables"].passed)
            joined = "\n".join(results["2_first_byte_html_and_tables"].errors)
            self.assertIn("0 visible first-byte words", joined)
            self.assertIn("#root", joined)
            self.assertIn("<table><thead><th>", joined)

            # Void elements (<img>/<br>) inside an empty #root must NOT leak outside words into #root
            _create_valid_minimal_dist(dist)
            (dist / "index.html").write_text(
                "<!doctype html><html><head>"
                '<link rel="canonical" href="https://example.org/" />'
                "</head><body>"
                '<div id="root"><img src="logo.png"><br></div>'
                f'<main><p>{_make_filler_words(95)}</p>'
                '<a href="https://example.org/data/bitcoin-historic-txs.html">T</a></main>'
                "</body></html>",
                encoding="utf-8",
            )
            r2_void = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["2_first_byte_html_and_tables"]
            self.assertFalse(r2_void.passed)
            self.assertEqual(r2_void.details["pages"]["index.html"]["spa_roots"]["root"], 0)
            self.assertIn("#root", "\n".join(r2_void.errors))

            # Astra W3-74 #1: Malformed explicit closing tags for void elements (</img>, </br>, etc.)
            # inside #root must NOT decrement spa_root_stack depth or hide subsequent content.
            _create_valid_minimal_dist(dist)
            (dist / "index.html").write_text(
                "<!doctype html><html><head>"
                '<link rel="canonical" href="https://example.org/" />'
                "</head><body>"
                '<div id="root"><img src="logo.png"></img><br></br>'
                "<section><hr></hr><input></input>"
                f"<p>{_make_filler_words(95)}</p></section>"
                '<a href="https://example.org/data/bitcoin-historic-txs.html">T</a>'
                "<table><thead><tr><th>ID</th><th>TxID</th><th>Sats</th></tr></thead>"
                "<tbody><tr><td>tx1</td><td>abcd</td><td>5000000000</td></tr></tbody></table>"
                "</div></body></html>",
                encoding="utf-8",
            )
            r2_void_close = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["2_first_byte_html_and_tables"]
            self.assertTrue(r2_void_close.passed, msg=f"Void closing tags broke #root tracking: {r2_void_close.errors}")
            self.assertGreaterEqual(r2_void_close.details["pages"]["index.html"]["spa_roots"]["root"], 95)

            # Negative control: empty #root with malformed </img></br> followed by outside <main> must still fail
            _create_valid_minimal_dist(dist)
            (dist / "index.html").write_text(
                "<!doctype html><html><head>"
                '<link rel="canonical" href="https://example.org/" />'
                "</head><body>"
                '<div id="root"><img src="logo.png"></img><br></br></div>'
                f'<main><p>{_make_filler_words(95)}</p>'
                '<a href="https://example.org/data/bitcoin-historic-txs.html">T</a></main>'
                "</body></html>",
                encoding="utf-8",
            )
            r2_void_empty = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["2_first_byte_html_and_tables"]
            self.assertFalse(r2_void_empty.passed)
            self.assertEqual(r2_void_empty.details["pages"]["index.html"]["spa_roots"]["root"], 0)

    def test_check3_detects_canonical_over_64kb_preview_host_github_io_and_collapsed_routes(self) -> None:
        with tempfile.TemporaryDirectory(prefix="geo-canon-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist, site_url="https://example.org")

            # Push canonical past 64 KB
            padding = "<!-- " + ("x" * 66_000) + " -->\n"
            (dist / "index.html").write_text(
                f"<!doctype html><html><head>{padding}"
                '<link rel="canonical" href="https://example.org/" />'
                f"</head><body><main><p>{_make_filler_words(90)}</p></main></body></html>",
                encoding="utf-8",
            )
            r3 = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["3_canonical_links"]
            self.assertFalse(r3.passed)
            self.assertIn("64 KB", "\n".join(r3.errors))

            # Preview *.pages.dev host & collapsed canonical & *.github.io under custom domain
            for bad_href, expected_msg in (
                ("https://preview.pages.dev/", "*.pages.dev"),
                ("https://user.github.io/site/", "*.github.io"),
            ):
                _create_valid_minimal_dist(dist, site_url="https://example.org")
                (dist / "index.html").write_text(
                    "<!doctype html><html><head>"
                    f'<link rel="canonical" href="{bad_href}" />'
                    f"</head><body><main><p>{_make_filler_words(90)}</p></main></body></html>",
                    encoding="utf-8",
                )
                r3 = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["3_canonical_links"]
                self.assertFalse(r3.passed)
                self.assertIn(expected_msg, "\n".join(r3.errors))

            # Collapsed canonical (data page pointing to /)
            _create_valid_minimal_dist(dist, site_url="https://example.org")
            dp_html = (dist / "data" / "bitcoin-historic-txs.html").read_text("utf-8")
            (dist / "data" / "bitcoin-historic-txs.html").write_text(
                dp_html.replace("https://example.org/data/bitcoin-historic-txs.html", "https://example.org/"),
                encoding="utf-8",
            )
            r3 = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["3_canonical_links"]
            self.assertFalse(r3.passed)
            self.assertIn("Collapsed canonical", "\n".join(r3.errors))

            # Canonical placed in <body> instead of <head> must fail Check 3
            _create_valid_minimal_dist(dist, site_url="https://example.org")
            (dist / "index.html").write_text(
                "<!doctype html><html><head><title>Bad Canonical Placement</title></head>"
                "<body><div id=\"root\"><main>"
                '<link rel="canonical" href="https://example.org/" />'
                f"<p>{_make_filler_words(95)}</p></main></div></body></html>",
                encoding="utf-8",
            )
            r3_body = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["3_canonical_links"]
            self.assertFalse(r3_body.passed)
            self.assertIn("<head>", "\n".join(r3_body.errors))

    def test_check4_detects_noindex_meta_and_headers(self) -> None:
        with tempfile.TemporaryDirectory(prefix="geo-noindex-") as tmp:
            dist = Path(tmp)
            # 1. HTML <meta name="robots" content="noindex"> alone (without _headers) must fail Check 4
            _create_valid_minimal_dist(dist)
            idx = (dist / "index.html").read_text("utf-8")
            (dist / "index.html").write_text(
                idx.replace("<title>", '<meta name="robots" content="noindex, follow" /><title>'),
                encoding="utf-8",
            )
            r4_meta = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["4_zero_noindex"]
            self.assertFalse(r4_meta.passed)
            joined_meta = "\n".join(r4_meta.errors)
            self.assertIn("index.html", joined_meta)
            self.assertIn("noindex", joined_meta)

            # 2. Bot-specific meta (e.g. googlebot-news) alone must also fail Check 4
            _create_valid_minimal_dist(dist)
            idx = (dist / "index.html").read_text("utf-8")
            (dist / "index.html").write_text(
                idx.replace("<title>", '<meta name="googlebot-news" content="noindex" /><title>'),
                encoding="utf-8",
            )
            r4_bot = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["4_zero_noindex"]
            self.assertFalse(r4_bot.passed)
            self.assertIn("googlebot-news", "\n".join(r4_bot.errors))

            # 3. _headers X-Robots-Tag: noindex alone (with clean HTML) must fail Check 4
            _create_valid_minimal_dist(dist)
            (dist / "_headers").write_text("/*\n  X-Robots-Tag: noindex\n", encoding="utf-8")
            r4_hdr = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["4_zero_noindex"]
            self.assertFalse(r4_hdr.passed)
            joined_hdr = "\n".join(r4_hdr.errors)
            self.assertIn("_headers", joined_hdr)
            self.assertIn("noindex", joined_hdr)

    def test_check5_detects_html_shell_oversized_and_broken_links_in_llms_txt(self) -> None:
        with tempfile.TemporaryDirectory(prefix="geo-llms-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist)
            (dist / "llms.txt").write_text("<!doctype html><html><body>SPA</body></html>", encoding="utf-8")
            r5 = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["5_llms_txt"]
            self.assertFalse(r5.passed)
            self.assertIn("HTML markup", "\n".join(r5.errors))

            (dist / "llms.txt").write_text(
                "# Huge\n" + ("a" * 103_000) + "\n- [Missing](https://example.org/missing.html)\n",
                encoding="utf-8",
            )
            r5 = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["5_llms_txt"]
            self.assertFalse(r5.passed)
            joined = "\n".join(r5.errors)
            self.assertIn("100 KB", joined)
            self.assertIn("broken internal link", joined)

    def test_check6_detects_html_in_json_and_datapackage_license_conflict_or_hash_drift(self) -> None:
        with tempfile.TemporaryDirectory(prefix="geo-data-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist)
            dp_path = dist / "data" / "datapackage.json"
            dp = json.loads(dp_path.read_text("utf-8"))
            dp["license"] = "CC-BY-4.0"
            dp["resources"][0]["bytes"] = 999999
            dp_path.write_text(json.dumps(dp), encoding="utf-8")
            (dist / "data" / "bitcoin-historic-txs.csv").write_text("<!doctype html><html></html>", encoding="utf-8")

            r6 = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["6_json_csv_datapackage"]
            self.assertFalse(r6.passed)
            joined = "\n".join(r6.errors)
            self.assertIn("redundant singular 'license'", joined)
            self.assertIn("bytes=999999", joined)
            self.assertIn("HTML shell", joined)

    def test_check6_detects_soft200_html_fragments_and_csv_header_or_rowcount_mismatch(self) -> None:
        with tempfile.TemporaryDirectory(prefix="geo-csv-hardening-") as tmp:
            dist = Path(tmp)
            # 1. Soft-200 HTML fragments & comment/XML-prefixed HTML served as CSV (even with CRLF & 2+ lines)
            for label, payload in (
                ("head-fragment", b"<head><title>404 Not Found</title></head>\r\n<body>404</body>\r\n"),
                ("body-fragment", b"<body><h1>404 Not Found</h1></body>\r\n<p>Missing</p>\r\n"),
                ("div-spa-fragment", b'<div id="root"></div>\r\n<script src="/app.js"></script>\r\n'),
                ("comment-prefixed-html", b"<!-- CDN Soft-200 -->\r\n<!doctype html><html><body>404</body></html>\r\n"),
                ("xml-prefixed-xhtml", b'<?xml version="1.0"?>\r\n<!DOCTYPE html><html><body>404</body></html>\r\n'),
            ):
                _create_valid_minimal_dist(dist)
                csv_path = dist / "data" / "bitcoin-historic-txs.csv"
                csv_path.write_bytes(payload)
                # Also update datapackage digest so only HTML-shell detection can catch it cleanly
                dp_path = dist / "data" / "datapackage.json"
                dp = json.loads(dp_path.read_text("utf-8"))
                for res in dp["resources"]:
                    if res["path"] == "bitcoin-historic-txs.csv":
                        res["bytes"] = len(payload)
                        res["hash"] = f"sha256:{hashlib.sha256(payload).hexdigest()}"
                dp_path.write_text(json.dumps(dp), encoding="utf-8")

                r6 = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["6_json_csv_datapackage"]
                self.assertFalse(r6.passed, msg=f"Soft-200 CSV payload {label} was not rejected")
                self.assertIn("HTML shell", "\n".join(r6.errors), msg=f"Expected HTML shell error for {label}: {r6.errors}")

            # 2. CSV header mismatch vs datapackage.json schema.fields (with matching bytes/hash)
            _create_valid_minimal_dist(dist)
            bad_header_csv = b"wrong_id,wrong_sats\r\ntx1,5000000000\r\n"
            (dist / "data" / "bitcoin-historic-txs.csv").write_bytes(bad_header_csv)
            dp_path = dist / "data" / "datapackage.json"
            dp = json.loads(dp_path.read_text("utf-8"))
            for res in dp["resources"]:
                if res["path"] == "bitcoin-historic-txs.csv":
                    res["bytes"] = len(bad_header_csv)
                    res["hash"] = f"sha256:{hashlib.sha256(bad_header_csv).hexdigest()}"
            dp_path.write_text(json.dumps(dp), encoding="utf-8")
            r6_hdr = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["6_json_csv_datapackage"]
            self.assertFalse(r6_hdr.passed)
            self.assertIn("CSV header mismatch", "\n".join(r6_hdr.errors))

            # 3. CSV row_count mismatch vs datapackage.json
            _create_valid_minimal_dist(dist)
            dp_path = dist / "data" / "datapackage.json"
            dp = json.loads(dp_path.read_text("utf-8"))
            for res in dp["resources"]:
                if res["path"] == "bitcoin-historic-txs.csv":
                    res["row_count"] = 99
            dp_path.write_text(json.dumps(dp), encoding="utf-8")
            r6_rc = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["6_json_csv_datapackage"]
            self.assertFalse(r6_rc.passed)
            self.assertIn("row_count=99", "\n".join(r6_rc.errors))

            # 4. LF-only CSV header line (even when EOF ends with CRLF)
            _create_valid_minimal_dist(dist)
            lf_hdr_csv = b"id,sats\ntx1,5000000000\r\n"
            (dist / "data" / "bitcoin-historic-txs.csv").write_bytes(lf_hdr_csv)
            dp_path = dist / "data" / "datapackage.json"
            dp = json.loads(dp_path.read_text("utf-8"))
            for res in dp["resources"]:
                if res["path"] == "bitcoin-historic-txs.csv":
                    res["bytes"] = len(lf_hdr_csv)
                    res["hash"] = f"sha256:{hashlib.sha256(lf_hdr_csv).hexdigest()}"
            dp_path.write_text(json.dumps(dp), encoding="utf-8")
            r6_lf = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["6_json_csv_datapackage"]
            self.assertFalse(r6_lf.passed)
            self.assertIn("CRLF", "\n".join(r6_lf.errors))

            # 5. Astra W3-74 #3: Mid-file bare LF (even when BOTH first line and EOF end with CRLF)
            _create_valid_minimal_dist(dist)
            mid_lf_csv = b"id,sats\r\ntx1,5000000000\ntx2,6000000000\r\n"
            (dist / "data" / "bitcoin-historic-txs.csv").write_bytes(mid_lf_csv)
            dp_path = dist / "data" / "datapackage.json"
            dp = json.loads(dp_path.read_text("utf-8"))
            for res in dp["resources"]:
                if res["path"] == "bitcoin-historic-txs.csv":
                    res["bytes"] = len(mid_lf_csv)
                    res["hash"] = f"sha256:{hashlib.sha256(mid_lf_csv).hexdigest()}"
                    res["row_count"] = 2
            dp_path.write_text(json.dumps(dp), encoding="utf-8")
            r6_mid_lf = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["6_json_csv_datapackage"]
            self.assertFalse(r6_mid_lf.passed)
            self.assertIn("CRLF", "\n".join(r6_mid_lf.errors))

            # Mid-file bare CR must also fail CRLF check
            _create_valid_minimal_dist(dist)
            mid_cr_csv = b"id,sats\r\ntx1,5000000000\rtx2,6000000000\r\n"
            (dist / "data" / "bitcoin-historic-txs.csv").write_bytes(mid_cr_csv)
            dp_path = dist / "data" / "datapackage.json"
            dp = json.loads(dp_path.read_text("utf-8"))
            for res in dp["resources"]:
                if res["path"] == "bitcoin-historic-txs.csv":
                    res["bytes"] = len(mid_cr_csv)
                    res["hash"] = f"sha256:{hashlib.sha256(mid_cr_csv).hexdigest()}"
                    res["row_count"] = 2
            dp_path.write_text(json.dumps(dp), encoding="utf-8")
            r6_mid_cr = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["6_json_csv_datapackage"]
            self.assertFalse(r6_mid_cr.passed)
            self.assertIn("CRLF", "\n".join(r6_mid_cr.errors))

    def test_astra_w3_74_is_html_shell_no_4096_truncation_and_expanded_fragments(self) -> None:
        # 4096+ byte whitespace and comment padding before HTML must still be detected as HTML shell
        self.assertTrue(geo._is_html_shell(b" " * 4096 + b"<html><body>404</body></html>"))
        self.assertTrue(geo._is_html_shell(b"\n\t " * 2048 + b"<!doctype html><html></html>"))
        self.assertTrue(geo._is_html_shell(b"<!-- " + b"x" * 5000 + b" -->\n<a href=\"/\">home</a>"))
        # Negative control: valid XML with >4096-byte comment must NOT false-trigger HTML shell
        self.assertFalse(geo._is_html_shell(b'<?xml version="1.0"?>\n<!-- ' + b"x" * 5000 + b' -->\n<urlset></urlset>'))

        for fragment in (
            b'<a href="/">Home</a>',
            b'<svg><circle r="5"/></svg>',
            b"<span>404</span>",
            b"<ul><li>Missing</li></ul>",
            b"<li>Item</li>",
            b"<ol><li>One</li></ol>",
            b"<nav><a href='/'>Nav</a></nav>",
            b"<!-- unclosed html comment",
        ):
            self.assertTrue(geo._is_html_shell(fragment), msg=f"Failed to detect HTML fragment: {fragment!r}")

        for non_html in (
            b'{"ok": true}\n',
            b"id,sats\r\ntx1,5000000000\r\n",
            b"# Heading\n\n- [Home](https://example.org/)\n",
            b'<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>',
        ):
            self.assertFalse(geo._is_html_shell(non_html), msg=f"False positive HTML shell on: {non_html!r}")

        # End-to-end Check 6 & Check 1 rejection on 4096-space padded HTML and <svg> fragment
        with tempfile.TemporaryDirectory(prefix="geo-w374-shell-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist)
            padded_html = b" " * 4096 + b"<html><body>Soft 200</body></html>"
            (dist / "data" / "bitcoin-historic-txs.json").write_bytes(padded_html)
            svg_csv = b"<svg></svg>\r\nnot-csv\r\n"
            (dist / "data" / "bitcoin-historic-txs.csv").write_bytes(svg_csv)
            dp_path = dist / "data" / "datapackage.json"
            dp = json.loads(dp_path.read_text("utf-8"))
            for res in dp["resources"]:
                if res["path"] == "bitcoin-historic-txs.json":
                    res["bytes"] = len(padded_html)
                    res["hash"] = f"sha256:{hashlib.sha256(padded_html).hexdigest()}"
                elif res["path"] == "bitcoin-historic-txs.csv":
                    res["bytes"] = len(svg_csv)
                    res["hash"] = f"sha256:{hashlib.sha256(svg_csv).hexdigest()}"
            dp_path.write_text(json.dumps(dp), encoding="utf-8")
            r6 = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["6_json_csv_datapackage"]
            self.assertFalse(r6.passed)
            joined = "\n".join(r6.errors)
            self.assertIn("bitcoin-historic-txs.json: contains HTML shell", joined)
            self.assertIn("bitcoin-historic-txs.csv: contains HTML shell", joined)

    def test_astra_w3_74_tabular_resource_schema_order_checked_regardless_of_suffix(self) -> None:
        with tempfile.TemporaryDirectory(prefix="geo-w374-tabular-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist)
            # Non-.csv suffix (.txt) declared as tabular-data-resource with swapped column order
            swapped_txt = b"sats,id\r\n5000000000,tx1\r\n"
            (dist / "data" / "bitcoin-historic-txs.txt").write_bytes(swapped_txt)
            dp_path = dist / "data" / "datapackage.json"
            dp = json.loads(dp_path.read_text("utf-8"))
            for res in dp["resources"]:
                if res["name"] == "tx-csv":
                    res["path"] = "bitcoin-historic-txs.txt"
                    res["bytes"] = len(swapped_txt)
                    res["hash"] = f"sha256:{hashlib.sha256(swapped_txt).hexdigest()}"
            dp_path.write_text(json.dumps(dp), encoding="utf-8")

            r6_swapped = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["6_json_csv_datapackage"]
            self.assertFalse(r6_swapped.passed)
            self.assertIn("CSV header mismatch", "\n".join(r6_swapped.errors))

            # Non-.csv suffix (.dat) with format='csv' only (no profile) and mixed bare \n must also fail
            bad_crlf_dat = b"id,sats\r\ntx1,5000000000\ntx2,6000000000\r\n"
            (dist / "data" / "bitcoin-historic-txs.dat").write_bytes(bad_crlf_dat)
            for res in dp["resources"]:
                if res["name"] == "tx-csv":
                    res.pop("profile", None)
                    res["path"] = "bitcoin-historic-txs.dat"
                    res["format"] = "csv"
                    res["row_count"] = 2
                    res["bytes"] = len(bad_crlf_dat)
                    res["hash"] = f"sha256:{hashlib.sha256(bad_crlf_dat).hexdigest()}"
            dp_path.write_text(json.dumps(dp), encoding="utf-8")
            r6_dat = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["6_json_csv_datapackage"]
            self.assertFalse(r6_dat.passed)
            self.assertIn("CRLF", "\n".join(r6_dat.errors))

            # Positive control: non-.csv suffix with valid CRLF and matching schema order passes
            valid_txt = b"id,sats\r\ntx1,5000000000\r\n"
            (dist / "data" / "bitcoin-historic-txs.txt").write_bytes(valid_txt)
            for res in dp["resources"]:
                if res["name"] == "tx-csv":
                    res["profile"] = "tabular-data-resource"
                    res["path"] = "bitcoin-historic-txs.txt"
                    res["row_count"] = 1
                    res["bytes"] = len(valid_txt)
                    res["hash"] = f"sha256:{hashlib.sha256(valid_txt).hexdigest()}"
            dp_path.write_text(json.dumps(dp), encoding="utf-8")
            r6_ok = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["6_json_csv_datapackage"]
            self.assertTrue(r6_ok.passed, msg=f"Valid non-.csv tabular resource failed: {r6_ok.errors}")

    def test_check7_detects_unlinked_sitemap_url_and_spa_catchall_redirect(self) -> None:
        with tempfile.TemporaryDirectory(prefix="geo-sm-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist)
            # Remove link from index.html to data/bitcoin-historic-txs.html
            idx = (dist / "index.html").read_text("utf-8")
            (dist / "index.html").write_text(
                idx.replace('<a href="https://example.org/data/bitcoin-historic-txs.html">Table</a>', ""),
                encoding="utf-8",
            )
            (dist / "_redirects").write_text("/* /index.html 200\n", encoding="utf-8")
            r7 = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["7_sitemap_and_links"]
            self.assertFalse(r7.passed)
            joined = "\n".join(r7.errors)
            self.assertIn("NOT linked via <a href>", joined)
            self.assertIn("soft-200", joined)

            # Astra W3-56: sitemap.xml must reject non-HTML .json/.csv targets even when linked in HTML
            _create_valid_minimal_dist(dist)
            idx = (dist / "index.html").read_text("utf-8")
            (dist / "index.html").write_text(
                idx.replace(
                    "Table</a>",
                    'Table</a> <a href="https://example.org/data/bitcoin-historic-txs.json">JSON</a> '
                    '<a href="https://example.org/data/bitcoin-historic-txs.csv">CSV</a>',
                ),
                encoding="utf-8",
            )
            sm = (dist / "sitemap.xml").read_text("utf-8")
            (dist / "sitemap.xml").write_text(
                sm.replace(
                    "</urlset>",
                    "  <url><loc>https://example.org/data/bitcoin-historic-txs.json</loc></url>\n"
                    "  <url><loc>https://example.org/data/bitcoin-historic-txs.csv</loc></url>\n"
                    "</urlset>",
                ),
                encoding="utf-8",
            )
            r7_non_html = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["7_sitemap_and_links"]
            self.assertFalse(r7_non_html.passed)
            joined_non_html = "\n".join(r7_non_html.errors)
            self.assertIn("bitcoin-historic-txs.json", joined_non_html)
            self.assertIn("bitcoin-historic-txs.csv", joined_non_html)
            self.assertIn("HTML page with a valid canonical", joined_non_html)

            # Empty <url></url> without <loc> must fail Check 7
            _create_valid_minimal_dist(dist)
            sm = (dist / "sitemap.xml").read_text("utf-8")
            (dist / "sitemap.xml").write_text(
                sm.replace("</urlset>", "  <url></url>\n</urlset>"),
                encoding="utf-8",
            )
            r7_empty = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["7_sitemap_and_links"]
            self.assertFalse(r7_empty.passed)
            self.assertIn("empty <loc>", "\n".join(r7_empty.errors))

            # Query string on HonKit route in sitemap.xml must fail Check 7
            _create_valid_minimal_dist(dist, site_url=geo.DEFAULT_SITE_URL)
            sm = (dist / "sitemap.xml").read_text("utf-8")
            (dist / "sitemap.xml").write_text(
                sm.replace(
                    "</urlset>",
                    f"  <url><loc>{geo.DEFAULT_SITE_URL}/zh/?lang=zh</loc></url>\n</urlset>",
                ),
                encoding="utf-8",
            )
            r7_q = {r.check_id: r for r in geo.verify_dist(dist, geo.DEFAULT_SITE_URL, repo_root=REPO_ROOT)}["7_sitemap_and_links"]
            self.assertFalse(r7_q.passed)
            self.assertIn("query or fragment", "\n".join(r7_q.errors))

    def test_public_and_index_sources_pass_all_7_checks(self) -> None:
        """Runs even in pre-build CI before new-website/dist exists."""
        public_dir = REPO_ROOT / "new-website" / "public"
        index_src = REPO_ROOT / "new-website" / "index.html"
        with tempfile.TemporaryDirectory(prefix="geo-public-src-") as tmp:
            stage = Path(tmp)
            for item in public_dir.rglob("*"):
                rel = item.relative_to(public_dir)
                dest = stage / rel
                if item.is_dir():
                    dest.mkdir(parents=True, exist_ok=True)
                else:
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(item.read_bytes())
            (stage / "index.html").write_bytes(index_src.read_bytes())
            results = geo.verify_dist(stage, repo_root=REPO_ROOT)
            self.assertEqual(len(results), 7)
            for r in results:
                self.assertTrue(r.passed, msg=f"{r.check_id}: {r.errors}")

    def test_real_built_dist_passes_all_7_checks_via_cli(self) -> None:
        if not BUILT_DIST_DIR.is_dir():
            self.skipTest("new-website/dist has not been built yet")
        res = subprocess.run(
            [sys.executable, str(SCRIPT_PATH), "--dist-dir", str(BUILT_DIST_DIR), "--json"],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(res.returncode, 0, msg=res.stdout + "\n" + res.stderr)
        report = json.loads(res.stdout)
        self.assertTrue(report["passed"])
        self.assertEqual(len(report["checks"]), 7)
        for chk in report["checks"]:
            self.assertTrue(chk["passed"], msg=f"{chk['check_id']}: {chk['errors']}")

    def test_astra_w3_86_a1_bounded_size_cap_fail_closed(self) -> None:
        self.assertEqual(geo.MAX_DATASET_BYTES, 16 * 1024 * 1024)

        # Direct oversized payloads (>16 MiB) fail closed in _is_html_shell without decoding
        oversized_comment = b"<!--" + b"x" * (geo.MAX_DATASET_BYTES + 1)
        self.assertTrue(geo._is_html_shell(oversized_comment))
        oversized_json = b'{"ok":true}' + b" " * (geo.MAX_DATASET_BYTES + 1)
        self.assertTrue(geo._is_html_shell(oversized_json))

        # Exact boundary with custom max_bytes: == limit allowed for non-HTML, limit + 1 fails closed
        self.assertFalse(geo._is_html_shell(b'{"a":1}' + b" " * (1024 - 7), max_bytes=1024))
        self.assertTrue(geo._is_html_shell(b'{"a":1}' + b" " * (1025 - 7), max_bytes=1024))

        # Direct _parse_and_validate_csv rejects oversized payloads before decoding
        errs: list[str] = []
        oversized_csv = b"id,sats\r\n" + b"a" * 2048 + b",1\r\n"
        self.assertIsNone(geo._parse_and_validate_csv(oversized_csv, "big.csv", errs, max_bytes=1024))
        self.assertEqual(len(errs), 1)
        self.assertIn("exceeds max dataset limit", errs[0])

        # End-to-end verify_dist rejects oversized CSV/JSON/robots/sitemap without OOM or crash
        with tempfile.TemporaryDirectory(prefix="geo-w386-a1-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist)
            big_csv = b"id,sats\r\n" + (b"tx1,5000000000\r\n" * 200)  # > 2048 B
            (dist / "data" / "bitcoin-historic-txs.csv").write_bytes(big_csv)
            big_robots = (dist / "robots.txt").read_bytes() + (b"\n# " + b"r" * 3000)
            (dist / "robots.txt").write_bytes(big_robots)
            big_sitemap = (dist / "sitemap.xml").read_bytes() + (b"<!-- " + b"s" * 3000 + b" -->\n")
            (dist / "sitemap.xml").write_bytes(big_sitemap)

            with mock.patch.object(geo, "MAX_DATASET_BYTES", 2048):
                results = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}

            self.assertFalse(results["1_robots_txt"].passed)
            self.assertIn("exceeds max dataset limit", "\n".join(results["1_robots_txt"].errors))
            self.assertFalse(results["6_json_csv_datapackage"].passed)
            self.assertIn("exceeds max dataset limit", "\n".join(results["6_json_csv_datapackage"].errors))
            self.assertFalse(results["7_sitemap_and_links"].passed)
            self.assertIn("exceeds max dataset limit", "\n".join(results["7_sitemap_and_links"].errors))

    def test_astra_w3_86_a2_csv_error_returns_failing_check_result(self) -> None:
        # Exact Astra W3-86 A-2 PoC: oversized CSV field (>131072 B default csv.field_size_limit)
        poc_raw = b"header\r\n" + b"A" * 200_000 + b"\r\n"
        errs: list[str] = []
        self.assertIsNone(geo._parse_and_validate_csv(poc_raw, "x.csv", errs))
        self.assertTrue(errs)
        self.assertIn("CSV parse error", "\n".join(errs))

        # Malformed RFC 4180 quoting also caught cleanly as csv.Error
        for label, bad_csv in (
            ("unclosed-quote", b'id,sats\r\n"unclosed,1\r\n'),
            ("unescaped-inner-quote", b'id,sats\r\n"a"b,1\r\n'),
        ):
            q_errs: list[str] = []
            self.assertIsNone(
                geo._parse_and_validate_csv(bad_csv, f"{label}.csv", q_errs),
                msg=f"Malformed CSV {label} was not rejected",
            )
            self.assertIn("CSV parse error", "\n".join(q_errs))

        # End-to-end verify_dist returns CheckResult(passed=False) instead of crashing
        with tempfile.TemporaryDirectory(prefix="geo-w386-a2-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist)
            oversized_field_csv = b"id,sats\r\n" + b"A" * 200_000 + b",5000000000\r\n"
            (dist / "data" / "bitcoin-historic-txs.csv").write_bytes(oversized_field_csv)
            dp_path = dist / "data" / "datapackage.json"
            dp = json.loads(dp_path.read_text("utf-8"))
            for res in dp["resources"]:
                if res["path"] == "bitcoin-historic-txs.csv":
                    res["bytes"] = len(oversized_field_csv)
                    res["hash"] = f"sha256:{hashlib.sha256(oversized_field_csv).hexdigest()}"
            dp_path.write_text(json.dumps(dp), encoding="utf-8")

            results = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}
            r6 = results["6_json_csv_datapackage"]
            self.assertFalse(r6.passed)
            self.assertIn("CSV parse error", "\n".join(r6.errors))

    def test_astra_w3_86_a4_low_memory_strict_crlf_scanner(self) -> None:
        # Exhaustive equivalence vs reference semantics across all token strings up to length 4
        tokens = (b"a", b"\r", b"\n", b"\r\n")
        for length in range(0, 5):
            for combo in itertools.product(tokens, repeat=length):
                raw = b"".join(combo)
                stripped = raw.replace(b"\r\n", b"")
                expected = raw.endswith(b"\r\n") and (b"\n" not in stripped) and (b"\r" not in stripped)
                self.assertEqual(
                    geo._has_strict_crlf_line_endings(raw),
                    expected,
                    msg=f"CRLF mismatch on {raw!r}",
                )

        # Explicit mid-file bare \n and \r rejections via _parse_and_validate_csv
        for label, bad_csv in (
            ("mid-bare-lf", b"id,sats\r\ntx1,1\ntx2,2\r\n"),
            ("mid-bare-cr", b"id,sats\r\ntx1,1\rtx2,2\r\n"),
            ("double-cr-lf", b"id,sats\r\r\ntx1,1\r\n"),
            ("cr-double-lf", b"id,sats\r\n\ntx1,1\r\n"),
            ("missing-eof-crlf", b"id,sats\r\ntx1,1"),
        ):
            errs: list[str] = []
            geo._parse_and_validate_csv(bad_csv, f"{label}.csv", errs)
            self.assertIn("CRLF", "\n".join(errs), msg=f"Failed to flag CRLF for {label}: {errs}")

        # Guard against regression back to full-file byte copy or list(csv.reader(...))
        src = inspect.getsource(geo._parse_and_validate_csv)
        self.assertNotIn("raw_bytes.replace(", src)
        self.assertNotIn("list(csv.reader(", src)


if __name__ == "__main__":
    unittest.main()
