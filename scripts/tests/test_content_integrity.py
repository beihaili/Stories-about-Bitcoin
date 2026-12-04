import json
import re
import unittest
import xml.etree.ElementTree as ET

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
        self.assertEqual(len(urls), 39 * 2 + 3)

        self.assertEqual(feed_zh_text, sync_site_feeds.build_feed_xml(chapters, lang="zh"))
        self.assertEqual(feed_en_text, sync_site_feeds.build_feed_xml(chapters, lang="en"))
        self.assertEqual(sitemap_text, sync_site_feeds.build_sitemap_xml(chapters))


if __name__ == "__main__":
    unittest.main()
