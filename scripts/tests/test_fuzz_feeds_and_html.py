"""2,500-case deterministic fuzz suite for RSS/XML/sitemap feed serializer, feed.xsl & build_zh HTML nav."""
from __future__ import annotations

import random
import shutil
import subprocess
import xml.etree.ElementTree as ET

import pytest

from scripts import build_zh, sync_site_feeds


def test_fuzz_rss_sitemap_and_js_unescape_2000() -> None:
    rng = random.Random(2026122599)

    # Targeted regression 1: single-pass JS string unescaping must not corrupt escaped backslash before quote
    assert sync_site_feeds._unescape_js_string(r"foo\\\'bar") == r"foo\'bar"
    assert sync_site_feeds._unescape_js_string(r"a\\\\b") == r"a\\b"

    # Targeted regression 2: _extract_lang_block must handle braces inside strings and escaped trailing backslash
    block = r"""{
        id: 99,
        title: { zh: '包含 {花括号} 的标题\\', en: "English {braces} & 'quotes'" },
        summary: { zh: '摘要 } 测试', en: 'Summary } test' },
        link: { zh: '/zh/99_test.html', en: '/en/99_test.html' },
    }"""
    zh_t, en_t = sync_site_feeds._extract_lang_block(block, "title")
    assert zh_t == "包含 {花括号} 的标题\\"
    assert en_t == "English {braces} & 'quotes'"
    zh_s, en_s = sync_site_feeds._extract_lang_block(block, "summary")
    assert zh_s == "摘要 } 测试"
    assert en_s == "Summary } test"

    # Targeted regression 3: XML 1.0 illegal control chars, noncharacters, CDATA ]]> & XSS payloads
    toxic_chapters = [
        {
            "id": 1,
            "title_zh": "标题\x00\x01\x07\x08\x0b\x0c\x0e\x1f\ufffe\uffff<script>alert(1)</script>]]>",
            "title_en": "Title\x00\x0b\x1f & <img onerror=alert(1)> ]]>",
            "summary_zh": "摘要\x02\x1b&<>\"'中文",
            "summary_en": "Desc\x03\x08]]>&<>\"'",
            "link_zh": "/zh/01_safe.html",
            "link_en": "/en/01_safe.html",
        }
    ]
    for lang in ("zh", "en"):
        xml_txt = sync_site_feeds.build_feed_xml(toxic_chapters, lang=lang)
        root = ET.fromstring(xml_txt)
        items = root.findall("./channel/item")
        assert len(items) == 1
        assert "<script>" not in xml_txt
    sm_txt = sync_site_feeds.build_sitemap_xml(toxic_chapters)
    ET.fromstring(sm_txt)

    # Targeted regression 4: unsafe link_path (missing leading '/', protocol-relative '//', traversal '..', javascript:)
    for bad_link in ("javascript:alert(1)", "//evil.example/x", "/zh/../../etc/passwd", "relative/no-slash.html", "/zh/a\x00b.html"):
        with pytest.raises(ValueError):
            sync_site_feeds.encode_url_path(bad_link)

    xml_toxins = ["\x00", "\x01", "\x07", "\x08", "\x0b", "\x0c", "\x0e", "\x1f", "\ufffe", "\uffff", "<script>", "]]>", "&", '"', "'", "\n", "\t"]
    for i in range(2000):
        t_zh = f"第{i}章 " + "".join(rng.choice(xml_toxins) for _ in range(rng.randint(1, 8)))
        t_en = f"Ch {i} " + "".join(rng.choice(xml_toxins) for _ in range(rng.randint(1, 8)))
        s_zh = "内容 " + "".join(rng.choice(xml_toxins) for _ in range(rng.randint(1, 8)))
        s_en = "Summary " + "".join(rng.choice(xml_toxins) for _ in range(rng.randint(1, 8)))
        ch = [
            {
                "id": i,
                "title_zh": t_zh,
                "title_en": t_en,
                "summary_zh": s_zh,
                "summary_en": s_en,
                "link_zh": f"/zh/{i:02d}_标题_{i}.html",
                "link_en": f"/en/{i:02d}_chapter_{i}.html",
            }
        ]
        lang = "en" if (i % 2) else "zh"
        feed = sync_site_feeds.build_feed_xml(ch, lang=lang)
        root = ET.fromstring(feed)
        assert len(root.findall("./channel/item")) == 1
        assert "<script>" not in feed
        if i % 4 == 0:
            sm = sync_site_feeds.build_sitemap_xml(ch)
            ET.fromstring(sm)


def test_fuzz_build_zh_nav_and_feed_xsl_500() -> None:
    rng = random.Random(2026122600)

    # build_progress_sync_script rejects non-int / bool / negative chapter_id
    for bad_id in (True, False, -1, 1.5, "0;alert(1)//", None):
        with pytest.raises(ValueError):
            build_zh.build_progress_sync_script(bad_id)  # type: ignore[arg-type]

    # build_nav_block rejects javascript:/data:////.. in hrefs
    for bad_href in ("javascript:alert(1)", "data:text/html,<script>", "//evil.example/a.md", "../secret.md", "foo\\bar.md", "a\nb.md"):
        with pytest.raises(ValueError):
            build_zh.build_nav_block(bad_href, "Prev", None, None)
        with pytest.raises(ValueError):
            build_zh.build_nav_block(None, None, bad_href, "Next")

    payloads = [
        '<script>alert(1)</script>',
        '" onclick="alert(1)',
        "' onmouseover='alert(1)",
        "a & b < c > d",
        "章节标题\x00\x1f",
    ]
    for i in range(500):
        t1 = rng.choice(payloads) + f"_{i}"
        t2 = rng.choice(payloads) + f"_{i}"
        nav = build_zh.build_nav_block(f"{i:02d}_prev.md", t1, f"{i+1:02d}_next.md", t2)
        assert "<script>" not in nav
        assert '" onclick=' not in nav
        assert "' onmouseover=" not in nav
        assert "\x00" not in nav and "\x1f" not in nav
        assert 'href="' in nav

    # Verify feed.xsl blocks backslash authority confusion too
    xsltproc = shutil.which("xsltproc")
    if xsltproc:
        xsl_path = sync_site_feeds.PUBLIC_DIR / "feed.xsl"
        evil_rss = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'
            "<title>T</title><link>https://example.com/</link><description>D</description>"
            "<language>en</language>"
            "<item><title>BSLASH</title><link>https://evil.example\\foo</link><description>Bad</description></item>"
            "<item><title>OK</title><link>https://bhbtc.xyz/story</link><description>Good</description></item>"
            "</channel></rss>"
        )
        res = subprocess.run([xsltproc, str(xsl_path), "-"], input=evil_rss, capture_output=True, text=True, check=False)
        assert res.returncode == 0, res.stderr
        assert "evil.example\\foo" not in res.stdout
        assert 'href="https://bhbtc.xyz/story"' in res.stdout
