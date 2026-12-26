"""Bit-for-bit equivalence tests for sync_site_feeds & build_zh performance optimizations."""
from __future__ import annotations

import unicodedata
from pathlib import Path
from urllib.parse import quote
from xml.sax.saxutils import escape

import pytest

from scripts import build_zh, sync_site_feeds


def test_unsafe_url_char_regex_matches_all_1114112_unicode_codepoints() -> None:
    unsafe_re = sync_site_feeds._UNSAFE_URL_CHAR_RE
    for cp in range(0x110000):
        ch = chr(cp)
        expected = cp < 0x20 or cp == 0x7F or unicodedata.category(ch) in ("Cc", "Cf", "Zl", "Zp")
        actual = unsafe_re.search(ch) is not None
        assert actual is expected, f"Mismatch at U+{cp:04X}: actual={actual} expected={expected}"


def test_encode_url_path_matches_urllib_quote_across_ascii_and_utf8() -> None:
    # Check every safe printable ASCII character (excluding backslash, control chars)
    for cp in range(0x20, 0x7F):
        ch = chr(cp)
        if ch == "\\":
            continue
        sample = f"/zh/ch_{ch}_end.html"
        assert sync_site_feeds.encode_url_path(sample) == quote(sample, safe="/._-")

    for sample in (
        "/en/01_genesis_2009.html",
        "/zh/01_比特币创世纪~2009.html",
        "/zh/a b%20#?&=.html",
        "/zh/..not-traversal/file.html",
    ):
        assert sync_site_feeds.encode_url_path(sample) == quote(sample, safe="/._-")

    for bad in ("//evil.com/x", "no-leading-slash", "/zh/../etc/passwd", "/zh/a\\b", "/zh/a\u200bb"):
        with pytest.raises(ValueError):
            sync_site_feeds.encode_url_path(bad)


def test_sanitize_xml_and_extract_lang_block_fast_vs_fallback_parity() -> None:
    samples = [
        "纯中文普通标题 2026",
        "A & B < C > D",
        "bad\x00\x07\x0b\x1f\ufffe\uffff & <tag>",
        "",
    ]
    for s in samples:
        expected = escape(sync_site_feeds._XML_ILLEGAL_RE.sub("", s))
        assert sync_site_feeds._sanitize_xml_text(s) == expected

    # Fast path (zh then en) & fallback path (en then zh, extra keys, braces in strings, trailing escaped backslash)
    fast_block = r"""{
        id: 1,
        title: { zh: '包含 {花括号} 的\'标题\'\\', en: "English {braces} \"quoted\"" },
    }"""
    assert sync_site_feeds._extract_lang_block(fast_block, "title") == (
        "包含 {花括号} 的'标题'\\",
        'English {braces} "quoted"',
    )

    reversed_block = r"""{
        id: 2,
        title: { en: "Reversed order {en}", extra: 'ignored', zh: '反向顺序 {zh}' },
    }"""
    assert sync_site_feeds._extract_lang_block(reversed_block, "title") == (
        "反向顺序 {zh}",
        "Reversed order {en}",
    )


def test_build_zh_streaming_title_and_nav_parity(tmp_path: Path) -> None:
    md1 = tmp_path / "01_test.md"
    md1.write_text("# 创世纪篇：预言与失败\n\n" + ("正文段落\n" * 500), encoding="utf-8")
    assert build_zh.extract_short_title(md1) == "预言与失败"

    md2 = tmp_path / "02_no_colon.md"
    md2.write_text("前导空行\n# Plain Title\nbody", encoding="utf-8")
    assert build_zh.extract_short_title(md2) == "Plain Title"

    md3 = tmp_path / "03_no_h1.md"
    md3.write_text("没有一级标题\n", encoding="utf-8")
    assert build_zh.extract_short_title(md3) == "03_no_h1"

    nav = build_zh.build_nav_block("01_prev.md", "上章 <A & B>", "03_next.md", '下章 "C"')
    assert 'href="01_prev.html"' in nav
    assert 'href="03_next.html"' in nav
    assert "上章 &lt;A &amp; B&gt;" in nav
    assert "下章 &quot;C&quot;" in nav
