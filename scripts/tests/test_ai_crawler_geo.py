"""Pure-stdlib unit and regression tests for scripts/verify_ai_crawler_geo.py."""

from __future__ import annotations

import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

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
                "path": "bitcoin-historic-txs.csv",
                "bytes": len(csv_bytes),
                "hash": f"sha256:{hashlib.sha256(csv_bytes).hexdigest()}",
                "licenses": licenses,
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

    def test_check4_detects_noindex_meta_and_headers(self) -> None:
        with tempfile.TemporaryDirectory(prefix="geo-noindex-") as tmp:
            dist = Path(tmp)
            _create_valid_minimal_dist(dist)
            idx = (dist / "index.html").read_text("utf-8")
            (dist / "index.html").write_text(
                idx.replace("<title>", '<meta name="robots" content="noindex, follow" /><title>'),
                encoding="utf-8",
            )
            (dist / "_headers").write_text("/*\n  X-Robots-Tag: noindex\n", encoding="utf-8")
            r4 = {r.check_id: r for r in geo.verify_dist(dist, "https://example.org", repo_root=None)}["4_zero_noindex"]
            self.assertFalse(r4.passed)
            joined = "\n".join(r4.errors)
            self.assertIn("noindex", joined)
            self.assertIn("_headers", joined)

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


if __name__ == "__main__":
    unittest.main()
