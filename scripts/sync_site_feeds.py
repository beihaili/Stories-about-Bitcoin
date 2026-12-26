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
import unicodedata
from pathlib import Path

REPO_ROOT = Path(__file__).parent.parent
CHAPTERS_JS = REPO_ROOT / "new-website" / "src" / "data" / "chapters.js"
PUBLIC_DIR = REPO_ROOT / "new-website" / "public"
SITE_URL = "https://beihaili.github.io/Stories-about-Bitcoin"
LASTMOD = "2026-12-04"
LAST_BUILD_DATE = "Fri, 04 Dec 2026 00:00:00 GMT"

_JS_UNESCAPE_RE = re.compile(r"\\(['\"\\])")
_XML_ILLEGAL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]")
_XML_NEEDS_WORK_RE = re.compile(r"[&<>\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]")
_XML_ESCAPE_MAP = {"&": "&amp;", "<": "&lt;", ">": "&gt;"}
_CHAPTER_START_RE = re.compile(r"\{\s*\n\s*id:\s*(\d+),")
_BRACE_OR_QUOTE_RE = re.compile(r"['\"{}]")
_SINGLE_QUOTE_BODY_RE = re.compile(r"([^'\\]*(?:\\.[^'\\]*)*)'")
_DOUBLE_QUOTE_BODY_RE = re.compile(r'([^"\\]*(?:\\.[^"\\]*)*)"')
_FAST_ZH_EN_RE = re.compile(
    r"\s*zh\s*:\s*(?:'([^'\\]*(?:\\.[^'\\]*)*)'|\"([^\"\\]*(?:\\.[^\"\\]*)*)\")\s*,\s*"
    r"en\s*:\s*(?:'([^'\\]*(?:\\.[^'\\]*)*)'|\"([^\"\\]*(?:\\.[^\"\\]*)*)\")\s*,?\s*\}"
)
_SAFE_ASCII_URL_RE = re.compile(r"^/[A-Za-z0-9/._~-]*\Z")
_URL_UNRESERVED_AND_SAFE = frozenset(
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/._~-"
)
_URL_QUOTE_BYTE = tuple(
    chr(b) if b in _URL_UNRESERVED_AND_SAFE else f"%{b:02X}" for b in range(256)
)
_FIELD_OPEN_RE_CACHE: dict[str, re.Pattern[str]] = {}
_KEY_STR_RE_CACHE: dict[str, re.Pattern[str]] = {}


def _build_unsafe_url_char_re() -> re.Pattern[str]:
    ranges: list[str] = []
    start: int | None = None
    prev = -2
    for cp in range(0x110000):
        if cp < 0x20 or cp == 0x7F or unicodedata.category(chr(cp)) in ("Cc", "Cf", "Zl", "Zp"):
            if start is None:
                start = cp
            elif cp != prev + 1:
                ranges.append(f"{re.escape(chr(start))}-{re.escape(chr(prev))}" if start != prev else re.escape(chr(start)))
                start = cp
            prev = cp
    if start is not None:
        ranges.append(f"{re.escape(chr(start))}-{re.escape(chr(prev))}" if start != prev else re.escape(chr(start)))
    return re.compile("[" + "".join(ranges) + "]")


_UNSAFE_URL_CHAR_RE = _build_unsafe_url_char_re()


def _unescape_js_string(raw: str) -> str:
    if "\\" not in raw:
        return raw
    return _JS_UNESCAPE_RE.sub(lambda m: m.group(1), raw)


def _xml_replace_match(m: re.Match[str]) -> str:
    return _XML_ESCAPE_MAP.get(m.group(0), "")


def _sanitize_xml_text(text: str) -> str:
    s = text if type(text) is str else str(text)
    if _XML_NEEDS_WORK_RE.search(s) is None:
        return s
    return _XML_NEEDS_WORK_RE.sub(_xml_replace_match, s)


def _extract_braced_object(block: str, start_brace: int) -> str:
    depth = 0
    pos = start_brace
    n = len(block)
    while pos < n:
        m = _BRACE_OR_QUOTE_RE.search(block, pos)
        if m is None:
            break
        ch = m.group(0)
        if ch == "'":
            # Fast memchr path when quote closes before any backslash
            end_q = block.find("'", m.end())
            if end_q != -1 and block.find("\\", m.end(), end_q) == -1:
                pos = end_q + 1
                continue
            qm = _SINGLE_QUOTE_BODY_RE.match(block, m.end())
            if qm is None:
                break
            pos = qm.end()
        elif ch == '"':
            end_q = block.find('"', m.end())
            if end_q != -1 and block.find("\\", m.end(), end_q) == -1:
                pos = end_q + 1
                continue
            qm = _DOUBLE_QUOTE_BODY_RE.match(block, m.end())
            if qm is None:
                break
            pos = qm.end()
        elif ch == "{":
            depth += 1
            pos = m.end()
        else:
            depth -= 1
            if depth == 0:
                return block[start_brace + 1 : m.start()]
            pos = m.end()
    raise ValueError("Unclosed object literal in chapter block")


def _extract_js_string_field(inner: str, key: str) -> str:
    pat = _KEY_STR_RE_CACHE.get(key)
    if pat is None:
        pat = re.compile(rf"\b{re.escape(key)}\s*:\s*(['\"])")
        _KEY_STR_RE_CACHE[key] = pat
    m = pat.search(inner)
    if not m:
        raise ValueError(f"Missing {key} string in {inner}")
    quote_ch = m.group(1)
    start = m.end()
    end_q = inner.find(quote_ch, start)
    if end_q != -1 and inner.find("\\", start, end_q) == -1:
        return inner[start:end_q]
    body_re = _SINGLE_QUOTE_BODY_RE if quote_ch == "'" else _DOUBLE_QUOTE_BODY_RE
    qm = body_re.match(inner, start)
    if qm is None:
        raise ValueError(f"Unterminated {key} string in {inner}")
    return _unescape_js_string(qm.group(1))


def _extract_lang_block(block: str, field: str) -> tuple[str, str]:
    pat = _FIELD_OPEN_RE_CACHE.get(field)
    if pat is None:
        pat = re.compile(rf"\b{re.escape(field)}\s*:\s*\{{")
        _FIELD_OPEN_RE_CACHE[field] = pat
    m = pat.search(block)
    if not m:
        raise ValueError(f"Missing field {field} in chapter block")
    fm = _FAST_ZH_EN_RE.match(block, m.end())
    if fm is not None:
        raw_zh = fm.group(1) if fm.group(1) is not None else fm.group(2)
        raw_en = fm.group(3) if fm.group(3) is not None else fm.group(4)
        return _unescape_js_string(raw_zh), _unescape_js_string(raw_en)
    inner = _extract_braced_object(block, m.end() - 1)
    return _extract_js_string_field(inner, "zh"), _extract_js_string_field(inner, "en")


def parse_chapters_js(path: Path = CHAPTERS_JS) -> list[dict]:
    text = path.read_text(encoding="utf-8")
    start = text.index("export const chapters = [")
    end = text.index("\n];", start)
    body = text[start:end]

    matches = list(_CHAPTER_START_RE.finditer(body))
    parsed = []
    num_matches = len(matches)
    for idx, m in enumerate(matches):
        chunk_start = m.start()
        chunk_end = matches[idx + 1].start() if idx + 1 < num_matches else len(body)
        chunk = body[chunk_start:chunk_end]
        title_zh, title_en = _extract_lang_block(chunk, "title")
        summary_zh, summary_en = _extract_lang_block(chunk, "summary")
        link_zh, link_en = _extract_lang_block(chunk, "link")
        parsed.append(
            {
                "id": int(m.group(1)),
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
    if not isinstance(path, str) or not path.startswith("/") or path.startswith("//"):
        raise ValueError(f"Unsafe relative URL path: {path!r}")
    if "\\" in path or (".." in path and ".." in path.split("/")):
        raise ValueError(f"Unsafe traversal or backslash in URL path: {path!r}")
    if _SAFE_ASCII_URL_RE.match(path) is not None:
        return path
    if _UNSAFE_URL_CHAR_RE.search(path) is not None:
        raise ValueError(f"Control or invisible char in URL path: {path!r}")
    return "".join(map(_URL_QUOTE_BYTE.__getitem__, path.encode("utf-8")))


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
        f"    <title>{_sanitize_xml_text(channel_title)}</title>",
        f"    <link>{_sanitize_xml_text(channel_link)}</link>",
        f"    <description>{_sanitize_xml_text(channel_desc)}</description>",
        f"    <language>{channel_lang}</language>",
        f"    <lastBuildDate>{LAST_BUILD_DATE}</lastBuildDate>",
        f'    <atom:link href="{_sanitize_xml_text(f"{SITE_URL}/{feed_filename}")}" rel="self" type="application/rss+xml"/>',
    ]

    site_prefix = _sanitize_xml_text(SITE_URL)
    link_key = "link_en" if is_en else "link_zh"
    title_key = "title_en" if is_en else "title_zh"
    summary_key = "summary_en" if is_en else "summary_zh"
    append = lines.append

    for ch in chapters:
        full_url = f"{site_prefix}{encode_url_path(ch[link_key])}"
        title = _sanitize_xml_text(ch[title_key])
        desc = _sanitize_xml_text(ch[summary_key])
        append(
            f"\n    <item>\n"
            f"      <title>{title}</title>\n"
            f"      <link>{full_url}</link>\n"
            f"      <description>{desc}</description>\n"
            f'      <guid isPermaLink="true">{full_url}</guid>\n'
            f"    </item>"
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
        "  <!-- Primary-Source Historic Transactions Citation Table -->",
        "  <url>",
        f"    <loc>{SITE_URL}/data/bitcoin-historic-txs.html</loc>",
        "    <lastmod>2026-12-26</lastmod>",
        "    <changefreq>monthly</changefreq>",
        "    <priority>0.8</priority>",
        "  </url>",
        "",
        "  <!-- Chinese Chapters -->",
    ]

    site_prefix = _sanitize_xml_text(SITE_URL)
    append = lines.append
    for ch in chapters:
        url = f"{site_prefix}{encode_url_path(ch['link_zh'])}"
        append(
            f"  <url>\n"
            f"    <loc>{url}</loc>\n"
            f"    <changefreq>monthly</changefreq>\n"
            f"    <priority>0.7</priority>\n"
            f"  </url>"
        )

    lines.extend(["", "  <!-- English Chapters -->"])
    for ch in chapters:
        url = f"{site_prefix}{encode_url_path(ch['link_en'])}"
        append(
            f"  <url>\n"
            f"    <loc>{url}</loc>\n"
            f"    <changefreq>monthly</changefreq>\n"
            f"    <priority>0.7</priority>\n"
            f"  </url>"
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
        f"feed-en.xml ({len(chapters)} en items), and sitemap.xml ({len(chapters) * 2 + 4} URLs)"
    )


if __name__ == "__main__":
    main()
