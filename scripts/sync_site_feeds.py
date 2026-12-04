#!/usr/bin/env python3
"""
从 new-website/src/data/chapters.js 自动同步生成:
  - new-website/public/feed.xml      (中文 RSS 2.0，附带 feed.xsl 可视化预览)
  - new-website/public/feed-en.xml   (英文 RSS 2.0，附带 feed.xsl 可视化预览)
  - new-website/public/sitemap.xml

避免手工维护导致 404 链接、章节数量过时、转义错误或裸 XML 难懂。
"""

from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import quote
from xml.sax.saxutils import escape

REPO_ROOT = Path(__file__).parent.parent
CHAPTERS_JS = REPO_ROOT / "new-website" / "src" / "data" / "chapters.js"
PUBLIC_DIR = REPO_ROOT / "new-website" / "public"
SITE_URL = "https://beihaili.github.io/Stories-about-Bitcoin"
LASTMOD = "2026-12-04"
LAST_BUILD_DATE = "Fri, 04 Dec 2026 00:00:00 GMT"


def _unescape_js_string(raw: str) -> str:
    return raw.replace("\\'", "'").replace('\\"', '"').replace("\\\\", "\\")


def _extract_lang_block(block: str, field: str) -> tuple[str, str]:
    pattern = rf"{field}:\s*\{{(.*?)\}}"
    m = re.search(pattern, block, re.DOTALL)
    if not m:
        raise ValueError(f"Missing field {field} in chapter block")
    inner = m.group(1)
    zh_m = re.search(r"zh:\s*'((?:\\'|[^'])*)'", inner)
    en_m = re.search(r"en:\s*'((?:\\'|[^'])*)'", inner)
    if not zh_m or not en_m:
        raise ValueError(f"Missing zh/en string in {field}: {inner}")
    return _unescape_js_string(zh_m.group(1)), _unescape_js_string(en_m.group(1))


def parse_chapters_js(path: Path = CHAPTERS_JS) -> list[dict]:
    text = path.read_text(encoding="utf-8")
    start = text.index("export const chapters = [")
    end = text.index("\n];", start)
    body = text[start:end]

    chunks = re.split(r"(?=\{\s*\n\s*id:\s*\d+,)", body)
    parsed = []
    for chunk in chunks:
        id_m = re.search(r"id:\s*(\d+),", chunk)
        if not id_m:
            continue
        title_zh, title_en = _extract_lang_block(chunk, "title")
        summary_zh, summary_en = _extract_lang_block(chunk, "summary")
        link_zh, link_en = _extract_lang_block(chunk, "link")
        parsed.append(
            {
                "id": int(id_m.group(1)),
                "title_zh": title_zh,
                "title_en": title_en,
                "summary_zh": summary_zh,
                "summary_en": summary_en,
                "link_zh": link_zh,
                "link_en": link_en,
            }
        )
    return parsed


def encode_url_path(path: str) -> str:
    return quote(path, safe="/._-")


def build_feed_xml(chapters: list[dict], lang: str = "zh") -> str:
    is_en = lang == "en"
    feed_filename = "feed-en.xml" if is_en else "feed.xml"
    channel_title = (
        "Stories about Bitcoin" if is_en else "比特币那些事儿"
    )
    channel_link = f"{SITE_URL}/?lang=en" if is_en else f"{SITE_URL}/"
    channel_desc = (
        "An open-source bilingual ebook telling Bitcoin's 1976–2025 history across 39 chapters and 9 periods in literary narrative style."
        if is_en
        else "用《明朝那些事儿》风格讲述 1976–2025 年比特币历史的开源双语电子书，全书 39 章、跨越 9 个时期。"
    )
    channel_lang = "en" if is_en else "zh-CN"

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<?xml-stylesheet type="text/xsl" href="feed.xsl"?>',
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
        "  <channel>",
        f"    <title>{escape(channel_title)}</title>",
        f"    <link>{escape(channel_link)}</link>",
        f"    <description>{escape(channel_desc)}</description>",
        f"    <language>{channel_lang}</language>",
        f"    <lastBuildDate>{LAST_BUILD_DATE}</lastBuildDate>",
        f'    <atom:link href="{SITE_URL}/{feed_filename}" rel="self" type="application/rss+xml"/>',
    ]

    for ch in chapters:
        link_path = ch["link_en"] if is_en else ch["link_zh"]
        full_url = f"{SITE_URL}{encode_url_path(link_path)}"
        title = escape(ch["title_en"] if is_en else ch["title_zh"])
        desc = escape(ch["summary_en"] if is_en else ch["summary_zh"])
        lines.extend(
            [
                "",
                "    <item>",
                f"      <title>{title}</title>",
                f"      <link>{full_url}</link>",
                f"      <description>{desc}</description>",
                f'      <guid isPermaLink="true">{full_url}</guid>',
                "    </item>",
            ]
        )

    lines.extend(["", "  </channel>", "</rss>", ""])
    return "\n".join(lines)


def build_sitemap_xml(chapters: list[dict]) -> str:
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
        '        xmlns:xhtml="http://www.w3.org/1999/xhtml">',
        "",
        "  <!-- Homepage -->",
        "  <url>",
        f"    <loc>{SITE_URL}/</loc>",
        f"    <lastmod>{LASTMOD}</lastmod>",
        "    <changefreq>weekly</changefreq>",
        "    <priority>1.0</priority>",
        f'    <xhtml:link rel="alternate" hreflang="zh" href="{SITE_URL}/?lang=zh"/>',
        f'    <xhtml:link rel="alternate" hreflang="en" href="{SITE_URL}/?lang=en"/>',
        "  </url>",
        "",
        "  <!-- Book Indexes -->",
        "  <url>",
        f"    <loc>{SITE_URL}/zh/</loc>",
        f"    <lastmod>{LASTMOD}</lastmod>",
        "    <changefreq>weekly</changefreq>",
        "    <priority>0.9</priority>",
        "  </url>",
        "  <url>",
        f"    <loc>{SITE_URL}/en/</loc>",
        f"    <lastmod>{LASTMOD}</lastmod>",
        "    <changefreq>weekly</changefreq>",
        "    <priority>0.9</priority>",
        "  </url>",
        "",
        "  <!-- Chinese Chapters -->",
    ]

    for ch in chapters:
        url = f"{SITE_URL}{encode_url_path(ch['link_zh'])}"
        lines.extend(
            [
                "  <url>",
                f"    <loc>{url}</loc>",
                "    <changefreq>monthly</changefreq>",
                "    <priority>0.7</priority>",
                "  </url>",
            ]
        )

    lines.extend(["", "  <!-- English Chapters -->"])
    for ch in chapters:
        url = f"{SITE_URL}{encode_url_path(ch['link_en'])}"
        lines.extend(
            [
                "  <url>",
                f"    <loc>{url}</loc>",
                "    <changefreq>monthly</changefreq>",
                "    <priority>0.7</priority>",
                "  </url>",
            ]
        )

    lines.extend(["", "</urlset>", ""])
    return "\n".join(lines)


def main():
    chapters = parse_chapters_js()
    feed_zh = build_feed_xml(chapters, lang="zh")
    feed_en = build_feed_xml(chapters, lang="en")
    sitemap_xml = build_sitemap_xml(chapters)

    (PUBLIC_DIR / "feed.xml").write_text(feed_zh, encoding="utf-8")
    (PUBLIC_DIR / "feed-en.xml").write_text(feed_en, encoding="utf-8")
    (PUBLIC_DIR / "sitemap.xml").write_text(sitemap_xml, encoding="utf-8")
    print(
        f"Synced feed.xml ({len(chapters)} zh items), "
        f"feed-en.xml ({len(chapters)} en items), and sitemap.xml ({len(chapters) * 2 + 3} URLs)"
    )


if __name__ == "__main__":
    main()
