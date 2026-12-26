import json
import re
import shutil
import subprocess
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

from scripts import build_zh, sync_site_feeds


class ChineseSummaryTests(unittest.TestCase):
    def test_summary_contains_all_39_chapters(self):
        chapters = build_zh.find_chapters()
        summary = build_zh.build_summary(chapters)
        summary_links = re.findall(r"^\* \[[^]]+\]\(([^)]+\.md)\)$", summary, re.MULTILINE)
        chapter_links = [link for link in summary_links if link != "INTRO.md"]

        self.assertEqual(len(chapters), 39)
        self.assertEqual(len(chapter_links), 39)
        self.assertEqual({path.name for _, _, path in chapters}, set(chapter_links))

    def test_chapter_27_belongs_to_suit_revolution_period(self):
        suit_period = next(p for p in build_zh.PERIOD_CONFIG if "西装革命" in p["title"])
        future_period = next(p for p in build_zh.PERIOD_CONFIG if "未来可期" in p["title"])
        self.assertEqual(suit_period["range"], (23, 27))
        self.assertEqual(future_period["range"], (28, 37))

    def test_progress_sync_script_included_in_built_chapter(self):
        chapters = build_zh.find_chapters()
        sample_src = chapters[0][2]
        built = build_zh.build_chapter_file(
            sample_src,
            build_zh.load_donation_block(),
            build_zh.build_nav_block(None, None, "01_x.md", "next"),
            chapter_id=0,
        )
        self.assertIn("localStorage.setItem('lastReadChapterId'", built)
        self.assertIn("var id=0;", built)

    def test_build_nav_block_escapes_html_and_only_rewrites_trailing_md(self):
        nav = build_zh.build_nav_block(
            '01_foo.md_bar.md',
            'Title <script>alert(1)</script> & "quote"',
            '02_next.md',
            'Next & <Safe>',
        )
        self.assertIn('href="01_foo.md_bar.html"', nav)
        self.assertNotIn("<script>", nav)
        self.assertIn("&lt;script&gt;", nav)
        self.assertIn("&quot;quote&quot;", nav)
        self.assertIn("Next &amp; &lt;Safe&gt;", nav)


class WebsiteMetadataTests(unittest.TestCase):
    def test_public_metadata_uses_current_book_scope(self):
        expected_by_file = {
            "new-website/src/components/home/Hero.jsx": ("39", "9", "1976-2025"),
            "new-website/src/App.jsx": ("39", "1976-2025"),
            "new-website/index.html": ("39", "9", "1976-2025"),
            "new-website/public/manifest.json": ("39", "9", "1976-2025"),
            "new-website/public/og-image.svg": ("39", "9", "1976-2025"),
            "new-website/README.md": ("39", "9", "1976-2025"),
            "zh/INTRO.md": ("39", "9", "1976–2025"),
            "en/INTRO.md": ("39", "9", "1976–2025"),
        }

        for relative_path, expected_values in expected_by_file.items():
            with self.subTest(path=relative_path):
                content = (build_zh.REPO_ROOT / relative_path).read_text(encoding="utf-8")
                for expected in expected_values:
                    self.assertIn(expected, content)

    def test_honkit_book_configs_report_39_chapters(self):
        for rel in ("zh/book.json", "en/book.json"):
            with self.subTest(path=rel):
                data = json.loads((build_zh.REPO_ROOT / rel).read_text(encoding="utf-8"))
                self.assertEqual(data["variables"]["chapters"], 39)
                self.assertEqual(data["styles"]["website"], "styles/website.css")

    def test_feed_and_sitemap_match_chapters_js(self):
        chapters = sync_site_feeds.parse_chapters_js()
        self.assertEqual(len(chapters), 39)

        feed_zh_text = (sync_site_feeds.PUBLIC_DIR / "feed.xml").read_text(encoding="utf-8")
        feed_en_text = (sync_site_feeds.PUBLIC_DIR / "feed-en.xml").read_text(encoding="utf-8")
        feed_xsl_text = (sync_site_feeds.PUBLIC_DIR / "feed.xsl").read_text(encoding="utf-8")
        sitemap_text = (sync_site_feeds.PUBLIC_DIR / "sitemap.xml").read_text(encoding="utf-8")

        # Valid XML/XSL & human-readable stylesheet attached to both RSS feeds
        feed_zh_root = ET.fromstring(feed_zh_text)
        feed_en_root = ET.fromstring(feed_en_text)
        ET.fromstring(feed_xsl_text)
        sitemap_root = ET.fromstring(sitemap_text)

        self.assertIn('<?xml-stylesheet type="text/xsl" href="feed.xsl"?>', feed_zh_text)
        self.assertIn('<?xml-stylesheet type="text/xsl" href="feed.xsl"?>', feed_en_text)

        self.assertEqual(len(feed_zh_root.findall("./channel/item")), 39)
        self.assertEqual(len(feed_en_root.findall("./channel/item")), 39)
        self.assertNotIn("\\.", feed_zh_text)
        self.assertNotIn("Satoshi\\", feed_en_text)

        zh_links = [el.text for el in feed_zh_root.findall("./channel/item/link")]
        en_links = [el.text for el in feed_en_root.findall("./channel/item/link")]
        self.assertTrue(all("/zh/" in url for url in zh_links))
        self.assertTrue(all("/en/" in url for url in en_links))

        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        urls = [el.text for el in sitemap_root.findall("sm:url/sm:loc", ns)]
        self.assertEqual(len(urls), 39 * 2 + 4)
        self.assertIn(f"{sync_site_feeds.SITE_URL}/data/bitcoin-historic-txs.html", urls)

        self.assertEqual(feed_zh_text, sync_site_feeds.build_feed_xml(chapters, lang="zh"))
        self.assertEqual(feed_en_text, sync_site_feeds.build_feed_xml(chapters, lang="en"))
        self.assertEqual(sitemap_text, sync_site_feeds.build_sitemap_xml(chapters))

    def test_all_markdown_and_chapter_images_exist_and_deploy_symlinks_both_editions(self):
        root = build_zh.REPO_ROOT
        for folder in ("正文", "en"):
            for md in sorted((root / folder).glob("*.md")):
                text = md.read_text(encoding="utf-8")
                for match in re.finditer(r"!\[[^\]]*\]\(([^)]+)\)", text):
                    ref = match.group(1).strip()
                    if ref.startswith(("http://", "https://")):
                        continue
                    # Both zh/ and en/ symlink img/ -> ../img during HonKit build
                    resolved = (root / ref) if ref.startswith("img/") else (md.parent / ref)
                    self.assertTrue(
                        resolved.exists(),
                        f"Missing local image {ref} referenced in {folder}/{md.name}",
                    )

        chapters_js = (root / "new-website" / "src" / "data" / "chapters.js").read_text(
            encoding="utf-8"
        )
        for img_match in re.finditer(r"image:\s*'([^']+)'", chapters_js):
            fname = Path(img_match.group(1)).name
            stem = Path(fname).stem
            self.assertTrue((root / "img" / fname).exists(), f"Missing img/{fname}")
            self.assertTrue((root / "img_800px" / f"{stem}.png").exists(), f"Missing img_800px/{stem}.png")
            self.assertTrue((root / "img_webp" / f"{stem}.webp").exists(), f"Missing img_webp/{stem}.webp")

        deploy_yml = (root / ".github" / "workflows" / "deploy.yml").read_text(encoding="utf-8")
        self.assertIn("ln -sfn ../img zh/img", deploy_yml)
        self.assertIn("ln -sfn ../img en/img", deploy_yml)

    def test_feed_xsl_transforms_and_blocks_unsafe_link_schemes(self):
        xsltproc = shutil.which("xsltproc")
        if not xsltproc:
            self.skipTest("xsltproc not installed")

        xsl_path = sync_site_feeds.PUBLIC_DIR / "feed.xsl"
        for feed_name in ("feed.xml", "feed-en.xml"):
            res = subprocess.run(
                [xsltproc, str(xsl_path), str(sync_site_feeds.PUBLIC_DIR / feed_name)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(res.returncode, 0, f"xsltproc failed on {feed_name}: {res.stderr}")
            self.assertIn("<ul class=\"chapter-list\">", res.stdout)

        evil_rss = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'
            "<title>T</title><link>https://example.com/</link><description>D</description>"
            "<language>en</language>"
            "<item><title>JS</title><link>javascript:alert(1)</link><description>Bad</description></item>"
            "<item><title>DATA</title><link>data:text/html,&lt;script&gt;alert(2)&lt;/script&gt;</link><description>Bad</description></item>"
            "<item><title>VBS</title><link>vbscript:msgbox(3)</link><description>Bad</description></item>"
            "<item><title>PROTO_REL</title><link>//evil.example/x</link><description>Bad</description></item>"
            "<item><title>CRED</title><link>https://user:pass@evil.example/x</link><description>Bad</description></item>"
            "<item><title>EMPTY_HTTPS</title><link>https://</link><description>Bad</description></item>"
            "<item><title>CRLF_HTTPS</title><link>https://evil.example/a&#10;b</link><description>Bad</description></item>"
            "<item><title>OK</title><link>https://bhbtc.xyz/story</link><description>Good</description></item>"
            "</channel></rss>"
        )
        res = subprocess.run(
            [xsltproc, str(xsl_path), "-"],
            input=evil_rss,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertNotIn("javascript:alert(1)", res.stdout)
        self.assertNotIn("data:text/html", res.stdout)
        self.assertNotIn("vbscript:msgbox(3)", res.stdout)
        self.assertNotIn("//evil.example/x", res.stdout)
        self.assertNotIn("user:pass@evil.example", res.stdout)
        self.assertNotIn('href="https://"', res.stdout)
        self.assertNotIn("evil.example/a", res.stdout)
        self.assertIn('href="https://bhbtc.xyz/story"', res.stdout)


if __name__ == "__main__":
    unittest.main()
