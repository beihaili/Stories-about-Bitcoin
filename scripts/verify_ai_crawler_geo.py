#!/usr/bin/env python3
"""
Dec-2026 AI-Crawler GEO Pre-Deploy Verifier (Grok W3-33 7 Offline Checks).

Audits a built static site directory (default: new-website/dist/) against the
7 offline pre-deploy crawlability & citation-readiness invariants:

  1. robots.txt RFC 9309 longest-match allow for OAI-SearchBot, PerplexityBot,
     Claude-SearchBot, Googlebot, GPTBot (plus explicit GPTBot/ClaudeBot policy
     recording and canonical Sitemap directive).
  2. First-byte raw HTML visible words >= 80 (no blank SPA mount shells) AND a
     sibling raw HTML page with <table><thead><th> beside public JSON/CSV data.
  3. Exact 1 <link rel="canonical"> inside the first 64 KB (65,536 bytes) of
     every content HTML file, single canonical HTTPS host, zero *.pages.dev
     (and zero *.github.io when a custom domain is configured), zero collapsed
     canonicals across routes.
  4. Zero noindex directives on production HTML (<meta name="...robots...">) or
     static header configs (_headers / vercel.json).
  5. Valid /llms.txt (< 100 KB UTF-8 Markdown starting with "# ", non-HTML, all
     internal links valid and matching canonical URLs).
  6. Valid non-HTML JSON, RFC 4180 CSV, and Frictionless datapackage.json
     (consistent `licenses` array without conflicting singular `license`, exact
     on-disk byte lengths and SHA-256 digests).
  7. Valid sitemap.xml (XML urlset, canonical URLs, includes citation table),
     100% in-HTML <a href> coverage of sitemap URLs, zero broken internal HTML
     links, and zero catch-all SPA soft-200 rewrites that suppress real 404s.

Usage:
  python3 scripts/verify_ai_crawler_geo.py
  python3 scripts/verify_ai_crawler_geo.py --dist-dir new-website/dist --json
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import re
import sys
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urljoin, urlsplit

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts import sync_site_feeds

DEFAULT_DIST_DIR = REPO_ROOT / "new-website" / "dist"
DEFAULT_SITE_URL = sync_site_feeds.SITE_URL.rstrip("/")

CANONICAL_MAX_BYTE_OFFSET = 65_536
MIN_VISIBLE_WORDS = 80
MAX_LLMS_TXT_BYTES = 102_400
MAX_DATASET_BYTES = 16 * 1024 * 1024  # 16 MiB fail-closed dataset file cap

REQUIRED_ALLOWED_BOTS = (
    "OAI-SearchBot",
    "PerplexityBot",
    "Claude-SearchBot",
    "Googlebot",
    "GPTBot",
    "*",
)
EXPLICIT_POLICY_BOTS = (
    "OAI-SearchBot",
    "PerplexityBot",
    "Claude-SearchBot",
    "Googlebot",
    "GPTBot",
    "ClaudeBot",
)

_GOOGLE_VERIFICATION_FILE_RE = re.compile(r"^google[0-9a-f]{16}\.html\Z")
_LATIN_WORD_RE = re.compile(r"[A-Za-z0-9]+(?:['’.-][A-Za-z0-9]+)*")
_CJK_CHAR_RE = re.compile(r"[\u4e00-\u9fff]")
_NOINDEX_RE = re.compile(r"\bnoindex\b", re.IGNORECASE)
_HTML_FRAGMENT_PREFIX_RE = re.compile(
    r"^(?:<!doctype\b|<!--|<(?:html|head|body|title|meta|script|style|div|main|section|article|header|footer|nav|center|h[1-6]|p|pre|noscript|link|table|form|iframe|a|span|ul|li|ol|svg)\b)",
    re.IGNORECASE,
)
_ASCII_WS_BYTES = frozenset((0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x1C, 0x1D, 0x1E, 0x1F, 0x20))
_WORD_CHAR_RE = re.compile(r"\w")
_URL_EXTRACT_RE = re.compile(r"https?://[^\s<>()\[\]\"'`]+")
_SKIP_TEXT_TAGS = frozenset({"script", "style", "template", "svg", "noscript"})
_SPA_ROOT_IDS = frozenset({"root", "app", "__next", "__nuxt"})
_HTML_VOID_TAGS = frozenset(
    {
        "area",
        "base",
        "br",
        "col",
        "embed",
        "hr",
        "img",
        "input",
        "link",
        "meta",
        "param",
        "source",
        "track",
        "wbr",
    }
)
_PRODUCT_TOKEN_SPLIT_RE = re.compile(r"[/\s(]")


@dataclass
class CheckResult:
    check_id: str
    title: str
    passed: bool
    errors: list[str] = field(default_factory=list)
    details: dict[str, Any] = field(default_factory=dict)


@dataclass
class ParsedRobotsRule:
    directive: str  # "allow" | "disallow"
    pattern: str


@dataclass
class ParsedRobotsTxt:
    groups: list[tuple[list[str], list[ParsedRobotsRule]]]
    sitemaps: list[str]


def parse_robots_txt(text: str) -> ParsedRobotsTxt:
    """Parse robots.txt into RFC 9309 rule groups and Sitemap directives."""
    if text.startswith("\ufeff"):
        text = text[1:]

    groups: list[tuple[list[str], list[ParsedRobotsRule]]] = []
    sitemaps: list[str] = []
    current_agents: list[str] = []
    current_rules: list[ParsedRobotsRule] = []
    seen_rule_in_group = False

    def flush_group() -> None:
        nonlocal current_agents, current_rules, seen_rule_in_group
        if current_agents:
            groups.append((current_agents, current_rules))
        current_agents = []
        current_rules = []
        seen_rule_in_group = False

    for raw_line in text.splitlines():
        if not raw_line.strip():
            # RFC 9309: a blank line terminates the preceding User-agent group
            flush_group()
            continue
        line = raw_line.split("#", 1)[0].strip()
        if not line or ":" not in line:
            continue
        field_name, value = line.split(":", 1)
        key = field_name.strip().lower()
        val = value.strip()
        if key == "user-agent":
            if seen_rule_in_group:
                flush_group()
            if val:
                current_agents.append(val.lower())
        elif key in ("allow", "disallow"):
            if current_agents:
                seen_rule_in_group = True
                current_rules.append(ParsedRobotsRule(directive=key, pattern=val))
        elif key == "sitemap":
            if val:
                sitemaps.append(val)

    flush_group()
    return ParsedRobotsTxt(groups=groups, sitemaps=sitemaps)


def _robots_pattern_matches(pattern: str, path: str) -> bool:
    """RFC 9309 §2.2.2 path prefix matching with '*' wildcard and '$' end anchor."""
    if pattern == "":
        return False
    anchored_end = pattern.endswith("$")
    core = pattern[:-1] if anchored_end else pattern
    regex_parts = [re.escape(part) for part in core.split("*")]
    regex = "^" + ".*".join(regex_parts) + (r"\Z" if anchored_end else "")
    return re.match(regex, path) is not None


def _extract_robots_product_token(user_agent: str) -> str:
    """Extract normalized lowercase RFC 9309 product token (e.g. 'GPTBot/2.0' -> 'gptbot')."""
    ua = user_agent.strip().lower()
    if not ua or ua == "*":
        return ua
    return _PRODUCT_TOKEN_SPLIT_RE.split(ua, maxsplit=1)[0]


def evaluate_robots_policy(
    parsed: ParsedRobotsTxt, user_agent: str, path: str
) -> tuple[bool, bool, str]:
    """Evaluate RFC 9309 longest-match rule for (user_agent, path).

    Supports RFC 9309 product-token matching (e.g., 'GPTBot/2.0' matches
    'User-agent: GPTBot' and 'Googlebot-News' matches 'Googlebot' unless a more
    specific 'Googlebot-News' group exists) and UTF-8 octet-length longest-match
    rule precedence (§2.2.2).

    Returns (allowed, matched_explicit_group, reason).
    """
    ua_lower = user_agent.strip().lower()
    ua_token = _extract_robots_product_token(ua_lower)
    wildcard_rules: list[ParsedRobotsRule] = []
    has_wildcard_group = False

    best_agent_match_len = -1
    specific_rules: list[ParsedRobotsRule] = []
    has_specific_group = False

    for agents, rules in parsed.groups:
        if "*" in agents:
            has_wildcard_group = True
            wildcard_rules.extend(rules)
        if ua_lower == "*":
            continue

        group_best_len = -1
        for agent in agents:
            if agent == "*":
                continue
            matched = False
            if agent == ua_lower or agent == ua_token:
                matched = True
            elif ua_token.startswith(agent + "-") or ua_token.startswith(agent + "_"):
                matched = True
            if matched:
                agent_octets = len(agent.encode("utf-8"))
                if agent_octets > group_best_len:
                    group_best_len = agent_octets

        if group_best_len >= 0:
            has_specific_group = True
            if group_best_len > best_agent_match_len:
                best_agent_match_len = group_best_len
                specific_rules = list(rules)
            elif group_best_len == best_agent_match_len:
                specific_rules.extend(rules)

    if ua_lower == "*":
        active_rules = wildcard_rules
        matched_explicit = has_wildcard_group
    elif has_specific_group:
        active_rules = specific_rules
        matched_explicit = True
    else:
        active_rules = wildcard_rules
        matched_explicit = False

    best_len = -1
    best_directive = "allow"
    best_pattern = ""
    for rule in active_rules:
        if not rule.pattern:
            # Empty Disallow means no restriction under RFC 9309
            continue
        if _robots_pattern_matches(rule.pattern, path):
            # RFC 9309 §2.2.2: specificity is measured in UTF-8 octets
            plen = len(rule.pattern.encode("utf-8"))
            if plen > best_len or (plen == best_len and rule.directive == "allow"):
                best_len = plen
                best_directive = rule.directive
                best_pattern = rule.pattern

    allowed = best_directive != "disallow"
    if best_len < 0:
        reason = "default-allow (no matching disallow)"
    else:
        reason = f"{best_directive}: {best_pattern}"
    return allowed, matched_explicit, reason


class _HtmlGeoInspector(HTMLParser):
    """Pure-stdlib HTML inspector collecting visible text, tables, canonicals, meta robots, and links."""

    def __init__(self, raw_text: str) -> None:
        super().__init__(convert_charrefs=True)
        self._raw_text = raw_text
        self._lines = raw_text.splitlines(keepends=True)
        self._line_byte_offsets = self._compute_line_byte_offsets(self._lines)

        self.in_head = False
        self.in_body = False
        self.skip_depth = 0
        self.visible_chunks: list[str] = []

        self.spa_root_stack: list[tuple[str, int]] = []
        self.spa_root_ids_seen: list[str] = []
        self.spa_root_text_chunks: dict[str, list[str]] = {}

        self.canonicals: list[dict[str, Any]] = []
        self.noindex_metas: list[dict[str, str]] = []
        self.links: list[str] = []

        self._in_table = 0
        self._in_thead = 0
        self._in_tbody = 0
        self._in_th = 0
        self._th_buf: list[str] = []
        self.table_count = 0
        self.thead_count = 0
        self.th_headers: list[str] = []
        self.tbody_row_count = 0
        self.tbody_td_count = 0

    @staticmethod
    def _compute_line_byte_offsets(lines: list[str]) -> list[int]:
        offsets = [0]
        total = 0
        for line in lines:
            total += len(line.encode("utf-8"))
            offsets.append(total)
        return offsets

    def _current_byte_offset(self) -> int:
        lineno, col = self.getpos()
        line_idx = max(0, lineno - 1)
        base = self._line_byte_offsets[line_idx] if line_idx < len(self._line_byte_offsets) else 0
        line_str = self._lines[line_idx] if line_idx < len(self._lines) else ""
        return base + len(line_str[:col].encode("utf-8"))

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v if v is not None else "") for k, v in attrs}

        if t == "head":
            self.in_head = True
        elif t == "body":
            self.in_head = False
            self.in_body = True
        elif t in _SKIP_TEXT_TAGS:
            self.skip_depth += 1

        if self.in_body:
            elem_id = attr_map.get("id", "").strip()
            if elem_id in _SPA_ROOT_IDS:
                self.spa_root_ids_seen.append(elem_id)
                self.spa_root_text_chunks.setdefault(elem_id, [])
                if t not in _HTML_VOID_TAGS:
                    self.spa_root_stack.append((elem_id, 1))
            elif self.spa_root_stack and t not in _HTML_VOID_TAGS:
                rid, depth = self.spa_root_stack[-1]
                self.spa_root_stack[-1] = (rid, depth + 1)

        if t == "link":
            rel_tokens = {tok.lower() for tok in attr_map.get("rel", "").split()}
            if "canonical" in rel_tokens:
                start_byte = self._current_byte_offset()
                raw_tag = self.get_starttag_text() or ""
                end_byte = start_byte + len(raw_tag.encode("utf-8"))
                self.canonicals.append(
                    {
                        "href": attr_map.get("href", "").strip(),
                        "start_byte": start_byte,
                        "end_byte": end_byte,
                        "in_head": self.in_head,
                    }
                )
        elif t == "meta":
            name = attr_map.get("name", "").strip().lower()
            content = attr_map.get("content", "").strip()
            if (name == "robots" or "bot" in name) and _NOINDEX_RE.search(content):
                self.noindex_metas.append({"name": name, "content": content})
        elif t == "a" and self.skip_depth == 0:
            href = attr_map.get("href", "").strip()
            if href:
                self.links.append(href)
        elif t == "table" and self.skip_depth == 0:
            self._in_table += 1
            self.table_count += 1
        elif t == "thead" and self._in_table > 0 and self.skip_depth == 0:
            self._in_thead += 1
            self.thead_count += 1
        elif t == "tbody" and self._in_table > 0 and self.skip_depth == 0:
            self._in_tbody += 1
        elif t == "th" and self._in_thead > 0 and self.skip_depth == 0:
            self._in_th += 1
            self._th_buf = []
        elif t == "tr" and self._in_tbody > 0 and self.skip_depth == 0:
            self.tbody_row_count += 1
        elif t == "td" and self._in_tbody > 0 and self.skip_depth == 0:
            self.tbody_td_count += 1

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v if v is not None else "") for k, v in attrs}
        if self.in_body:
            elem_id = attr_map.get("id", "").strip()
            if elem_id in _SPA_ROOT_IDS:
                self.spa_root_ids_seen.append(elem_id)
                self.spa_root_text_chunks.setdefault(elem_id, [])
        if t == "link":
            rel_tokens = {tok.lower() for tok in attr_map.get("rel", "").split()}
            if "canonical" in rel_tokens:
                start_byte = self._current_byte_offset()
                raw_tag = self.get_starttag_text() or ""
                end_byte = start_byte + len(raw_tag.encode("utf-8"))
                self.canonicals.append(
                    {
                        "href": attr_map.get("href", "").strip(),
                        "start_byte": start_byte,
                        "end_byte": end_byte,
                        "in_head": self.in_head,
                    }
                )
        elif t == "meta":
            name = attr_map.get("name", "").strip().lower()
            content = attr_map.get("content", "").strip()
            if (name == "robots" or "bot" in name) and _NOINDEX_RE.search(content):
                self.noindex_metas.append({"name": name, "content": content})

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in _HTML_VOID_TAGS:
            return
        if t == "head":
            self.in_head = False
        elif t == "body":
            self.in_body = False
        elif t in _SKIP_TEXT_TAGS and self.skip_depth > 0:
            self.skip_depth -= 1

        if self.spa_root_stack:
            rid, depth = self.spa_root_stack[-1]
            if depth <= 1:
                self.spa_root_stack.pop()
            else:
                self.spa_root_stack[-1] = (rid, depth - 1)

        if t == "th" and self._in_th > 0:
            self._in_th -= 1
            header_text = " ".join("".join(self._th_buf).split())
            if header_text:
                self.th_headers.append(header_text)
            self._th_buf = []
        elif t == "thead" and self._in_thead > 0:
            self._in_thead -= 1
        elif t == "tbody" and self._in_tbody > 0:
            self._in_tbody -= 1
        elif t == "table" and self._in_table > 0:
            self._in_table -= 1

    def handle_data(self, data: str) -> None:
        if self.in_body and self.skip_depth == 0:
            self.visible_chunks.append(data)
            if self.spa_root_stack:
                rid, _ = self.spa_root_stack[-1]
                self.spa_root_text_chunks[rid].append(data)
        if self._in_th > 0 and self.skip_depth == 0:
            self._th_buf.append(data)

    def visible_word_counts(self) -> tuple[int, int]:
        text = " ".join(self.visible_chunks)
        latin = len(_LATIN_WORD_RE.findall(text))
        cjk = len(_CJK_CHAR_RE.findall(text))
        return latin, latin + cjk

    def spa_root_word_count(self, root_id: str) -> int:
        text = " ".join(self.spa_root_text_chunks.get(root_id, []))
        return len(_LATIN_WORD_RE.findall(text)) + len(_CJK_CHAR_RE.findall(text))


def _is_google_verification_file(path: Path, raw_text: str) -> bool:
    return (
        _GOOGLE_VERIFICATION_FILE_RE.match(path.name) is not None
        and raw_text.strip().startswith("google-site-verification:")
    )


def _expected_canonical_for_html(rel_path: Path, expected_site_url: str) -> str:
    posix = rel_path.as_posix()
    base = expected_site_url.rstrip("/")
    if posix == "index.html":
        return f"{base}/"
    if posix.endswith("/index.html"):
        return f"{base}/{posix[:-len('index.html')]}"
    return f"{base}/{posix}"


def _build_honkit_chapter_source_index(repo_root: Path | None) -> dict[str, Path]:
    """Map deployed /zh/<slug>.html and /en/<slug>.html paths to markdown sources."""
    if repo_root is None:
        return {}
    mapping: dict[str, Path] = {}
    zh_intro = repo_root / "zh" / "INTRO.md"
    en_intro = repo_root / "en" / "INTRO.md"
    if zh_intro.is_file():
        mapping["zh/"] = zh_intro
    if en_intro.is_file():
        mapping["en/"] = en_intro

    for src_dir, web_prefix in ((repo_root / "正文", "zh/"), (repo_root / "en", "en/")):
        if src_dir.is_dir():
            for md in src_dir.glob("*.md"):
                mapping[f"{web_prefix}{md.stem}.html"] = md
    return mapping


def _resolve_same_site_url(
    url: str,
    expected_site_url: str,
    dist_dir: Path,
    honkit_sources: dict[str, Path],
) -> tuple[bool, Path | None, str]:
    """Resolve an internal URL under expected_site_url to dist_dir (or HonKit markdown source)."""
    parsed = urlsplit(url)
    expected = urlsplit(expected_site_url.rstrip("/") + "/")
    if parsed.scheme != expected.scheme or parsed.netloc != expected.netloc:
        return False, None, f"host mismatch ({parsed.scheme}://{parsed.netloc})"

    base_path = expected.path  # e.g. "/Stories-about-Bitcoin/" or "/"
    req_path = parsed.path or "/"
    if not req_path.startswith(base_path):
        # Allow exact match without trailing slash only if base_path != "/"
        if req_path + "/" == base_path:
            rel_decoded = ""
        else:
            return False, None, f"path {req_path!r} outside site base {base_path!r}"
    else:
        rel_decoded = unquote(req_path[len(base_path) :])

    if ".." in rel_decoded.split("/") or "\\" in rel_decoded:
        return False, None, f"unsafe path traversal in {url!r}"

    if rel_decoded == "" or rel_decoded.endswith("/"):
        candidate = dist_dir / rel_decoded / "index.html"
        if candidate.is_file():
            return True, candidate, "dist"
        if rel_decoded in honkit_sources:
            return True, None, f"honkit-source:{honkit_sources[rel_decoded].name}"
        return False, None, f"missing index for {req_path!r}"

    candidate = dist_dir / rel_decoded
    if candidate.is_file():
        return True, candidate, "dist"
    index_candidate = dist_dir / rel_decoded / "index.html"
    if index_candidate.is_file():
        return True, index_candidate, "dist"
    if rel_decoded in honkit_sources:
        return True, None, f"honkit-source:{honkit_sources[rel_decoded].name}"
    return False, None, f"missing file {rel_decoded!r}"


def _read_bounded_bytes(
    path: Path,
    max_bytes: int | None = None,
) -> tuple[bytes | None, int]:
    """Read up to max_bytes from path; return (None, size) without full allocation if oversized."""
    limit = MAX_DATASET_BYTES if max_bytes is None else max_bytes
    st_size = path.stat().st_size
    if st_size > limit:
        return None, st_size
    with path.open("rb") as fh:
        data = fh.read(limit + 1)
    if len(data) > limit:
        return None, len(data)
    return data, len(data)


def _skip_ws_bom_and_invalid_utf8(data: bytes, pos: int, *, skip_bom: bool) -> int:
    """Advance past UTF-8 whitespace, optional BOMs, and invalid UTF-8 bytes in O(1) extra memory."""
    n = len(data)
    while pos < n:
        b = data[pos]
        if b < 0x80:
            if b in _ASCII_WS_BYTES:
                pos += 1
                continue
            break
        if 0xC2 <= b <= 0xDF and pos + 2 <= n:
            seq_len = 2
        elif 0xE0 <= b <= 0xEF and pos + 3 <= n:
            seq_len = 3
        elif 0xF0 <= b <= 0xF4 and pos + 4 <= n:
            seq_len = 4
        else:
            pos += 1
            continue
        try:
            ch = data[pos : pos + seq_len].decode("utf-8")
        except UnicodeDecodeError:
            pos += 1
            continue
        if ch.isspace() or (skip_bom and ch == "\ufeff"):
            pos += seq_len
            continue
        break
    return pos


def _is_html_shell(raw_bytes: bytes, *, max_bytes: int | None = None) -> bool:
    """Detect full HTML documents, comment-prefixed HTML, or soft-200 HTML fragments.

    Fails closed (returns True) before decoding if raw_bytes exceeds max_bytes,
    and scans prefixes in O(1) extra memory without decoding the full payload.
    """
    limit = MAX_DATASET_BYTES if max_bytes is None else max_bytes
    if len(raw_bytes) > limit:
        return True

    n = len(raw_bytes)
    pos = _skip_ws_bom_and_invalid_utf8(raw_bytes, 0, skip_bom=True)

    if pos + 5 <= n and raw_bytes[pos : pos + 5].lower() == b"<?xml":
        after = pos + 5
        has_boundary = after == n
        if not has_boundary:
            next_ch = raw_bytes[after : after + 4].decode("utf-8", errors="ignore")[:1]
            has_boundary = not next_ch or _WORD_CHAR_RE.match(next_ch) is None
        if has_boundary:
            q = raw_bytes.find(b"?", after)
            if q != -1 and q + 1 < n and raw_bytes[q + 1] == 0x3E:
                pos = _skip_ws_bom_and_invalid_utf8(raw_bytes, q + 2, skip_bom=False)

    while pos < n and raw_bytes.startswith(b"<!--", pos):
        end = raw_bytes.find(b"-->", pos + 4)
        if end == -1:
            return True
        pos = _skip_ws_bom_and_invalid_utf8(raw_bytes, end + 3, skip_bom=False)

    tail = raw_bytes[pos : pos + 64].decode("utf-8", errors="ignore")
    return _HTML_FRAGMENT_PREFIX_RE.match(tail) is not None


def _check_robots(dist_dir: Path, expected_site_url: str) -> CheckResult:
    errors: list[str] = []
    robots_path = dist_dir / "robots.txt"
    if not robots_path.is_file():
        return CheckResult("1_robots_txt", "robots.txt RFC 9309 allow", False, [f"Missing {robots_path}"])

    raw_bytes, robots_size = _read_bounded_bytes(robots_path)
    if raw_bytes is None:
        return CheckResult(
            "1_robots_txt",
            "robots.txt RFC 9309 allow",
            False,
            [f"robots.txt size {robots_size} bytes exceeds max dataset limit ({MAX_DATASET_BYTES} bytes)"],
        )
    if _is_html_shell(raw_bytes):
        return CheckResult(
            "1_robots_txt",
            "robots.txt RFC 9309 allow",
            False,
            ["robots.txt contains an HTML document instead of plain text"],
        )

    try:
        robots_text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError as exc:
        return CheckResult(
            "1_robots_txt",
            "robots.txt RFC 9309 allow",
            False,
            [f"robots.txt invalid UTF-8: {exc}"],
        )

    parsed = parse_robots_txt(robots_text)
    base_path = urlsplit(expected_site_url.rstrip("/") + "/").path
    test_paths = [
        "/",
        base_path,
        f"{base_path}data/bitcoin-historic-txs.html",
        f"{base_path}data/bitcoin-historic-txs.json",
        f"{base_path}data/bitcoin-historic-txs.csv",
        f"{base_path}data/datapackage.json",
        f"{base_path}llms.txt",
    ]

    bot_summary: dict[str, dict[str, Any]] = {}
    for bot in REQUIRED_ALLOWED_BOTS:
        bot_allowed_all = True
        matched_explicit = False
        reasons: dict[str, str] = {}
        for p in test_paths:
            allowed, explicit, reason = evaluate_robots_policy(parsed, bot, p)
            matched_explicit = matched_explicit or explicit
            reasons[p] = reason
            if not allowed:
                bot_allowed_all = False
                errors.append(f"robots.txt disallows {bot} on {p!r} ({reason})")
        bot_summary[bot] = {
            "allowed": bot_allowed_all,
            "explicit_group": matched_explicit,
            "root_rule": reasons["/"],
        }

    for bot in EXPLICIT_POLICY_BOTS:
        allowed, explicit, reason = evaluate_robots_policy(parsed, bot, base_path)
        bot_summary.setdefault(
            bot,
            {"allowed": allowed, "explicit_group": explicit, "root_rule": reason},
        )
        if not explicit:
            errors.append(
                f"robots.txt has no explicit User-agent group for {bot} "
                f"(currently relying implicitly on wildcard *; declare explicit Allow/Disallow)"
            )

    expected_sitemap = f"{expected_site_url.rstrip('/')}/sitemap.xml"
    if expected_sitemap not in parsed.sitemaps:
        errors.append(
            f"robots.txt Sitemap directive missing canonical {expected_sitemap!r} "
            f"(found: {parsed.sitemaps!r})"
        )

    return CheckResult(
        check_id="1_robots_txt",
        title="robots.txt RFC 9309 allow",
        passed=len(errors) == 0,
        errors=errors,
        details={"bots": bot_summary, "sitemaps": parsed.sitemaps},
    )


def _inspect_html_files(
    dist_dir: Path,
) -> tuple[dict[Path, tuple[bytes, str, _HtmlGeoInspector]], list[str]]:
    content_html: dict[Path, tuple[bytes, str, _HtmlGeoInspector]] = {}
    skipped_verification: list[str] = []

    for html_path in sorted(dist_dir.rglob("*.html")):
        raw_bytes = html_path.read_bytes()
        text = raw_bytes.decode("utf-8")
        if _is_google_verification_file(html_path, text):
            skipped_verification.append(html_path.relative_to(dist_dir).as_posix())
            continue
        inspector = _HtmlGeoInspector(text)
        inspector.feed(text)
        inspector.close()
        content_html[html_path] = (raw_bytes, text, inspector)

    return content_html, skipped_verification


def _check_first_byte_html_and_tables(
    dist_dir: Path,
    content_html: dict[Path, tuple[bytes, str, _HtmlGeoInspector]],
    skipped_verification: list[str],
) -> CheckResult:
    errors: list[str] = []
    page_metrics: dict[str, dict[str, Any]] = {}

    if not content_html:
        errors.append(f"No content HTML files found in {dist_dir}")

    for html_path, (_, _, insp) in content_html.items():
        rel = html_path.relative_to(dist_dir).as_posix()
        latin_words, total_words = insp.visible_word_counts()
        spa_roots = {rid: insp.spa_root_word_count(rid) for rid in insp.spa_root_ids_seen}
        has_semantic_table = (
            insp.table_count >= 1
            and insp.thead_count >= 1
            and len(insp.th_headers) >= 3
            and insp.tbody_row_count >= 1
            and insp.tbody_td_count >= 1
        )
        page_metrics[rel] = {
            "latin_words": latin_words,
            "total_visible_words": total_words,
            "spa_roots": spa_roots,
            "has_semantic_table": has_semantic_table,
            "table_headers": insp.th_headers,
            "tbody_rows": insp.tbody_row_count,
        }
        if total_words < MIN_VISIBLE_WORDS:
            errors.append(
                f"{rel}: only {total_words} visible first-byte words (< {MIN_VISIBLE_WORDS} minimum)"
            )
        for rid, rwords in spa_roots.items():
            if rwords < MIN_VISIBLE_WORDS:
                errors.append(
                    f"{rel}: SPA mount node #{rid} has only {rwords} first-byte visible words "
                    f"(empty/thin SPA shell invisible to non-JS AI crawlers)"
                )

    # Every public JSON/CSV under data/ must have a sibling raw HTML page with <table><thead><th>
    data_files = [
        p
        for p in sorted(dist_dir.rglob("*"))
        if p.is_file()
        and p.suffix.lower() in (".json", ".csv")
        and p.relative_to(dist_dir).as_posix() != "manifest.json"
    ]
    checked_data_dirs: set[Path] = set()
    for df in data_files:
        checked_data_dirs.add(df.parent)

    sibling_tables: dict[str, list[str]] = {}
    for ddir in sorted(checked_data_dirs):
        sibling_htmls = [
            p
            for p in content_html
            if p.parent == ddir
        ]
        qualifying = []
        for sh in sibling_htmls:
            _, _, insp = content_html[sh]
            if (
                insp.table_count >= 1
                and insp.thead_count >= 1
                and len(insp.th_headers) >= 3
                and insp.tbody_row_count >= 1
            ):
                qualifying.append(sh.relative_to(dist_dir).as_posix())
        rel_dir = ddir.relative_to(dist_dir).as_posix()
        sibling_tables[rel_dir] = qualifying
        if not qualifying:
            errors.append(
                f"Public dataset directory {rel_dir!r} contains JSON/CSV files without a sibling "
                "raw HTML page containing <table><thead><th> and non-empty <tbody> rows"
            )

    return CheckResult(
        check_id="2_first_byte_html_and_tables",
        title="First-byte visible words >= 80 & raw HTML <table><thead><th>",
        passed=len(errors) == 0,
        errors=errors,
        details={
            "pages": page_metrics,
            "sibling_dataset_tables": sibling_tables,
            "skipped_verification_files": skipped_verification,
        },
    )


def _check_canonicals(
    dist_dir: Path,
    content_html: dict[Path, tuple[bytes, str, _HtmlGeoInspector]],
    expected_site_url: str,
    disallow_github_io: bool,
) -> tuple[CheckResult, dict[Path, str]]:
    errors: list[str] = []
    seen_canonicals: dict[str, str] = {}
    canonical_by_file: dict[Path, str] = {}
    expected_parsed = urlsplit(expected_site_url.rstrip("/") + "/")
    expected_host = expected_parsed.netloc.lower()
    enforce_no_github_io = disallow_github_io or not expected_host.endswith(".github.io")

    records: dict[str, dict[str, Any]] = {}
    for html_path, (_, _, insp) in content_html.items():
        rel = html_path.relative_to(dist_dir)
        rel_str = rel.as_posix()
        expected_href = _expected_canonical_for_html(rel, expected_site_url)
        found = insp.canonicals

        if len(found) != 1:
            errors.append(
                f"{rel_str}: expected exactly 1 <link rel=\"canonical\">, found {len(found)}"
            )
            records[rel_str] = {"count": len(found), "expected": expected_href}
            continue

        entry = found[0]
        href = entry["href"]
        end_byte = entry["end_byte"]
        in_head = bool(entry.get("in_head", False))
        records[rel_str] = {
            "href": href,
            "expected": expected_href,
            "end_byte": end_byte,
            "in_head": in_head,
        }

        if not in_head:
            errors.append(
                f"{rel_str}: <link rel=\"canonical\"> must appear inside <head>...</head>"
            )

        if end_byte > CANONICAL_MAX_BYTE_OFFSET:
            errors.append(
                f"{rel_str}: <link rel=\"canonical\"> ends at byte {end_byte} "
                f"(exceeds 64 KB / {CANONICAL_MAX_BYTE_OFFSET}-byte limit)"
            )

        if not href.startswith("https://") or any(ch.isspace() for ch in href):
            errors.append(f"{rel_str}: canonical href must be clean https:// URL, got {href!r}")
            continue

        parsed_href = urlsplit(href)
        host = parsed_href.netloc.lower()
        if host == "pages.dev" or host.endswith(".pages.dev"):
            errors.append(f"{rel_str}: canonical uses disallowed preview host *.pages.dev ({href!r})")
        if enforce_no_github_io and (host == "github.io" or host.endswith(".github.io")):
            errors.append(
                f"{rel_str}: canonical uses disallowed *.github.io host while custom domain "
                f"{expected_host!r} is configured ({href!r})"
            )
        if host != expected_host:
            errors.append(
                f"{rel_str}: canonical host {host!r} does not match expected public host {expected_host!r}"
            )
        if href != expected_href:
            errors.append(
                f"{rel_str}: canonical {href!r} does not match expected route canonical {expected_href!r}"
            )

        if href in seen_canonicals:
            errors.append(
                f"Collapsed canonical {href!r} shared by {seen_canonicals[href]!r} and {rel_str!r}"
            )
        else:
            seen_canonicals[href] = rel_str
            canonical_by_file[html_path] = href

    return (
        CheckResult(
            check_id="3_canonical_links",
            title="Exact 1 <link rel=\"canonical\"> in first 64 KB (unique, single host)",
            passed=len(errors) == 0,
            errors=errors,
            details={
                "expected_site_url": expected_site_url,
                "custom_domain_enforced": enforce_no_github_io,
                "pages": records,
            },
        ),
        canonical_by_file,
    )


def _check_zero_noindex(
    dist_dir: Path,
    content_html: dict[Path, tuple[bytes, str, _HtmlGeoInspector]],
    repo_root: Path | None,
) -> CheckResult:
    errors: list[str] = []

    for html_path, (_, _, insp) in content_html.items():
        rel = html_path.relative_to(dist_dir).as_posix()
        for meta in insp.noindex_metas:
            errors.append(
                f"{rel}: contains production noindex meta (<meta name={meta['name']!r} content={meta['content']!r}>)"
            )

    headers_path = dist_dir / "_headers"
    if headers_path.is_file():
        for lineno, line in enumerate(headers_path.read_text("utf-8").splitlines(), start=1):
            if "x-robots-tag" in line.lower() and _NOINDEX_RE.search(line):
                errors.append(f"_headers:{lineno}: sets production X-Robots-Tag noindex ({line.strip()!r})")

    if repo_root is not None:
        vercel_path = repo_root / "new-website" / "vercel.json"
        if vercel_path.is_file():
            try:
                vercel_cfg = json.loads(vercel_path.read_text("utf-8"))
                for rule in vercel_cfg.get("headers", []):
                    for hdr in rule.get("headers", []):
                        if (
                            str(hdr.get("key", "")).lower() == "x-robots-tag"
                            and _NOINDEX_RE.search(str(hdr.get("value", "")))
                        ):
                            errors.append(
                                f"new-website/vercel.json sets X-Robots-Tag noindex on {rule.get('source')!r}"
                            )
            except (json.JSONDecodeError, TypeError) as exc:
                errors.append(f"Failed to parse new-website/vercel.json: {exc}")

    return CheckResult(
        check_id="4_zero_noindex",
        title="Zero noindex on production HTML & header configs",
        passed=len(errors) == 0,
        errors=errors,
        details={"checked_html_files": len(content_html)},
    )


def _strip_url_trailing_punct(url: str) -> str:
    return url.rstrip(".,;:")


def _check_llms_txt(
    dist_dir: Path,
    expected_site_url: str,
    canonical_by_file: dict[Path, str],
    honkit_sources: dict[str, Path],
    require_llms_txt: bool,
) -> CheckResult:
    errors: list[str] = []
    llms_path = dist_dir / "llms.txt"
    if not llms_path.is_file():
        if require_llms_txt:
            return CheckResult("5_llms_txt", "Valid /llms.txt < 100 KB Markdown", False, [f"Missing {llms_path}"])
        return CheckResult(
            "5_llms_txt",
            "Valid /llms.txt < 100 KB Markdown",
            True,
            [],
            {"present": False},
        )

    raw_bytes, size_bytes = _read_bounded_bytes(llms_path)
    if raw_bytes is None:
        return CheckResult(
            "5_llms_txt",
            "Valid /llms.txt < 100 KB Markdown",
            False,
            [f"llms.txt size {size_bytes} bytes exceeds max dataset limit ({MAX_DATASET_BYTES} bytes)"],
        )
    if size_bytes == 0:
        errors.append("llms.txt is empty")
    if size_bytes >= MAX_LLMS_TXT_BYTES:
        errors.append(f"llms.txt size {size_bytes} bytes >= {MAX_LLMS_TXT_BYTES} bytes (100 KB limit)")
    if _is_html_shell(raw_bytes):
        errors.append("llms.txt starts with HTML markup instead of Markdown")

    try:
        text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError as exc:
        return CheckResult("5_llms_txt", "Valid /llms.txt < 100 KB Markdown", False, [f"llms.txt invalid UTF-8: {exc}"])

    clean_text = text[1:] if text.startswith("\ufeff") else text
    if not clean_text.startswith("# "):
        errors.append("llms.txt must start with Markdown H1 ('# ')")

    urls = [_strip_url_trailing_punct(u) for u in _URL_EXTRACT_RE.findall(clean_text)]
    expected_prefix = expected_site_url.rstrip("/")
    internal_checked = 0
    for url in urls:
        parsed = urlsplit(url)
        if parsed.scheme != "https":
            errors.append(f"llms.txt contains non-HTTPS URL: {url!r}")
            continue
        host = parsed.netloc.lower()
        if host == "pages.dev" or host.endswith(".pages.dev"):
            errors.append(f"llms.txt contains preview *.pages.dev URL: {url!r}")
            continue
        if url == expected_prefix or url.startswith(expected_prefix + "/") or url.startswith(expected_prefix + "#") or url.startswith(expected_prefix + "?"):
            internal_checked += 1
            ok, target_file, info = _resolve_same_site_url(url, expected_site_url, dist_dir, honkit_sources)
            if not ok:
                errors.append(f"llms.txt broken internal link {url!r}: {info}")
            elif target_file is not None and target_file in canonical_by_file:
                url_no_frag_query = url.split("#", 1)[0].split("?", 1)[0]
                if url_no_frag_query != canonical_by_file[target_file]:
                    errors.append(
                        f"llms.txt link {url!r} does not match canonical {canonical_by_file[target_file]!r}"
                    )

    return CheckResult(
        check_id="5_llms_txt",
        title="Valid /llms.txt < 100 KB Markdown",
        passed=len(errors) == 0,
        errors=errors,
        details={
            "present": True,
            "bytes": size_bytes,
            "total_urls": len(urls),
            "internal_urls_verified": internal_checked,
        },
    )


def _has_strict_crlf_line_endings(raw_bytes: bytes) -> bool:
    """Verify strict RFC 4180 CRLF line endings in O(1) extra memory (no byte copies)."""
    if not raw_bytes.endswith(b"\r\n"):
        return False
    n = len(raw_bytes)
    pos = 0
    while True:
        cr = raw_bytes.find(b"\r", pos)
        if cr == -1:
            break
        if cr + 1 >= n or raw_bytes[cr + 1] != 0x0A:
            return False
        pos = cr + 2
    pos = 0
    while True:
        lf = raw_bytes.find(b"\n", pos)
        if lf == -1:
            break
        if lf == 0 or raw_bytes[lf - 1] != 0x0D:
            return False
        pos = lf + 1
    return True


def _parse_and_validate_csv(
    raw_bytes: bytes,
    rel: str,
    errors: list[str],
    *,
    max_bytes: int | None = None,
) -> tuple[list[str], int] | None:
    limit = MAX_DATASET_BYTES if max_bytes is None else max_bytes
    if len(raw_bytes) > limit:
        errors.append(
            f"{rel}: payload size {len(raw_bytes)} bytes exceeds max dataset limit ({limit} bytes)"
        )
        return None
    if _is_html_shell(raw_bytes, max_bytes=limit):
        errors.append(f"{rel}: contains HTML shell instead of .csv data")
        return None

    header: list[str] | None = None
    width = 0
    data_row_count = 0
    row_width_errors = 0
    try:
        with io.TextIOWrapper(io.BytesIO(raw_bytes), encoding="utf-8", newline="") as stream:
            reader = csv.reader(stream, strict=True)
            for idx, row in enumerate(reader, start=1):
                if idx == 1:
                    header = row
                    width = len(header)
                    continue
                data_row_count += 1
                if width > 0 and len(row) != width:
                    if row_width_errors < 20:
                        errors.append(f"{rel}: CSV row {idx} has {len(row)} cols, expected {width}")
                    elif row_width_errors == 20:
                        errors.append(f"{rel}: additional CSV column-width mismatches truncated")
                    row_width_errors += 1
    except UnicodeDecodeError as exc:
        errors.append(f"{rel}: invalid UTF-8 ({exc})")
        return None
    except csv.Error as exc:
        if not _has_strict_crlf_line_endings(raw_bytes):
            errors.append(f"{rel}: CSV does not use RFC 4180 CRLF line endings")
        errors.append(f"{rel}: CSV parse error ({exc})")
        return None

    if not _has_strict_crlf_line_endings(raw_bytes):
        errors.append(f"{rel}: CSV does not use RFC 4180 CRLF line endings")

    if not header or data_row_count < 1:
        errors.append(f"{rel}: CSV must have a header row and >= 1 data row")
        return None

    return (header, data_row_count)


def _check_json_csv_and_datapackage(dist_dir: Path) -> CheckResult:
    errors: list[str] = []
    json_checked: list[str] = []
    csv_checked: list[str] = []
    csv_parsed_by_path: dict[Path, tuple[list[str], int]] = {}
    csv_attempted: set[Path] = set()

    for fpath in sorted(dist_dir.rglob("*")):
        if not fpath.is_file():
            continue
        suffix = fpath.suffix.lower()
        if suffix not in (".json", ".csv"):
            continue
        rel = fpath.relative_to(dist_dir).as_posix()
        raw_bytes, file_size = _read_bounded_bytes(fpath)
        if raw_bytes is None:
            errors.append(
                f"{rel}: file size {file_size} bytes exceeds max dataset limit ({MAX_DATASET_BYTES} bytes)"
            )
            if suffix == ".csv":
                csv_attempted.add(fpath.resolve())
                csv_checked.append(rel)
            else:
                json_checked.append(rel)
            continue

        if suffix == ".csv":
            resolved = fpath.resolve()
            csv_attempted.add(resolved)
            parsed_csv = _parse_and_validate_csv(raw_bytes, rel, errors)
            if parsed_csv is not None:
                csv_parsed_by_path[resolved] = parsed_csv
            csv_checked.append(rel)
            continue

        if _is_html_shell(raw_bytes):
            errors.append(f"{rel}: contains HTML shell instead of {suffix} data")
            continue
        try:
            text = raw_bytes.decode("utf-8")
        except UnicodeDecodeError as exc:
            errors.append(f"{rel}: invalid UTF-8 ({exc})")
            continue

        try:
            parsed = json.loads(text)
        except json.JSONDecodeError as exc:
            errors.append(f"{rel}: invalid JSON ({exc})")
            continue
        if not isinstance(parsed, (dict, list)) or not parsed:
            errors.append(f"{rel}: JSON payload is empty")
        json_checked.append(rel)

    dp_path = dist_dir / "data" / "datapackage.json"
    dp_resources_verified = 0
    if not dp_path.is_file():
        errors.append(f"Missing Frictionless datapackage.json at {dp_path}")
    else:
        dp_bytes, dp_size = _read_bounded_bytes(dp_path)
        if dp_bytes is None:
            errors.append(
                f"data/datapackage.json: file size {dp_size} bytes exceeds max dataset limit ({MAX_DATASET_BYTES} bytes)"
            )
            dp = None
        else:
            try:
                dp = json.loads(dp_bytes.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                errors.append(f"data/datapackage.json: invalid JSON ({exc})")
                dp = None

        if isinstance(dp, dict):
            if "license" in dp:
                errors.append(
                    "data/datapackage.json: redundant singular 'license' key conflicts with Frictionless 'licenses' array"
                )
            licenses = dp.get("licenses")
            if not isinstance(licenses, list) or not licenses or not all(
                isinstance(item, dict) and item.get("name") and item.get("path") for item in licenses
            ):
                errors.append("data/datapackage.json: missing valid Frictionless 'licenses' array")

            resources = dp.get("resources")
            if not isinstance(resources, list) or not resources:
                errors.append("data/datapackage.json: missing non-empty 'resources' list")
            else:
                for res in resources:
                    rname = res.get("name", "<unnamed>")
                    if "license" in res:
                        errors.append(
                            f"data/datapackage.json resource {rname!r}: redundant singular 'license' key; use 'licenses'"
                        )
                    rpath_str = res.get("path")
                    if (
                        not isinstance(rpath_str, str)
                        or not rpath_str
                        or rpath_str in (".", "..")
                        or "/" in rpath_str
                        or "\\" in rpath_str
                    ):
                        errors.append(f"data/datapackage.json resource {rname!r}: unsafe/missing path {rpath_str!r}")
                        continue
                    target = dp_path.parent / rpath_str
                    if not target.is_file():
                        errors.append(f"data/datapackage.json resource {rname!r}: missing file {target}")
                        continue
                    disk_bytes, disk_size = _read_bounded_bytes(target)
                    if disk_bytes is None:
                        errors.append(
                            f"data/datapackage.json resource {rname!r}: file size {disk_size} bytes exceeds max dataset limit ({MAX_DATASET_BYTES} bytes)"
                        )
                        continue
                    disk_sha = hashlib.sha256(disk_bytes).hexdigest()
                    if res.get("bytes") != len(disk_bytes):
                        errors.append(
                            f"data/datapackage.json resource {rname!r}: bytes={res.get('bytes')} != disk {len(disk_bytes)}"
                        )
                    if res.get("hash") != f"sha256:{disk_sha}":
                        errors.append(
                            f"data/datapackage.json resource {rname!r}: hash={res.get('hash')} != sha256:{disk_sha}"
                        )
                    fmt = str(res.get("format", "")).strip().lower()
                    mediatype = str(res.get("mediatype", "")).strip().lower()
                    is_csv_res = (
                        target.suffix.lower() == ".csv"
                        or fmt == "csv"
                        or mediatype == "text/csv"
                        or res.get("profile") == "tabular-data-resource"
                    )
                    if is_csv_res:
                        schema = res.get("schema")
                        fields = schema.get("fields") if isinstance(schema, dict) else None
                        if not isinstance(fields, list) or not fields or not all(
                            isinstance(f, dict) and isinstance(f.get("name"), str) and f["name"]
                            for f in fields
                        ):
                            errors.append(
                                f"data/datapackage.json resource {rname!r}: CSV resource missing valid schema.fields"
                            )
                        else:
                            expected_headers = [f["name"] for f in fields]
                            resolved_target = target.resolve()
                            if resolved_target not in csv_attempted:
                                csv_attempted.add(resolved_target)
                                rel_target = target.relative_to(dist_dir).as_posix()
                                parsed_csv = _parse_and_validate_csv(disk_bytes, rel_target, errors)
                                if parsed_csv is not None:
                                    csv_parsed_by_path[resolved_target] = parsed_csv
                                if rel_target not in csv_checked:
                                    csv_checked.append(rel_target)
                            parsed_csv = csv_parsed_by_path.get(resolved_target)
                            if parsed_csv is not None:
                                actual_headers, actual_row_count = parsed_csv
                                if actual_headers != expected_headers:
                                    errors.append(
                                        f"data/datapackage.json resource {rname!r}: CSV header mismatch "
                                        f"(csv={actual_headers!r} != datapackage schema={expected_headers!r})"
                                    )
                                if (
                                    "row_count" in res
                                    and (
                                        isinstance(res["row_count"], bool)
                                        or not isinstance(res["row_count"], int)
                                        or res["row_count"] != actual_row_count
                                    )
                                ):
                                    errors.append(
                                        f"data/datapackage.json resource {rname!r}: row_count={res['row_count']!r} "
                                        f"!= CSV data rows {actual_row_count}"
                                    )
                    dp_resources_verified += 1

    return CheckResult(
        check_id="6_json_csv_datapackage",
        title="Valid non-HTML JSON, CSV & Frictionless datapackage.json",
        passed=len(errors) == 0,
        errors=errors,
        details={
            "json_files": json_checked,
            "csv_files": csv_checked,
            "datapackage_resources_verified": dp_resources_verified,
        },
    )


def _check_sitemap_and_html_links(
    dist_dir: Path,
    content_html: dict[Path, tuple[bytes, str, _HtmlGeoInspector]],
    canonical_by_file: dict[Path, str],
    expected_site_url: str,
    honkit_sources: dict[str, Path],
    repo_root: Path | None,
) -> CheckResult:
    errors: list[str] = []
    sitemap_path = dist_dir / "sitemap.xml"
    if not sitemap_path.is_file():
        return CheckResult("7_sitemap_and_links", "Valid sitemap.xml & in-HTML links", False, [f"Missing {sitemap_path}"])

    raw_bytes, sitemap_size = _read_bounded_bytes(sitemap_path)
    if raw_bytes is None:
        return CheckResult(
            "7_sitemap_and_links",
            "Valid sitemap.xml & in-HTML links",
            False,
            [f"sitemap.xml size {sitemap_size} bytes exceeds max dataset limit ({MAX_DATASET_BYTES} bytes)"],
        )
    if _is_html_shell(raw_bytes):
        return CheckResult(
            "7_sitemap_and_links",
            "Valid sitemap.xml & in-HTML links",
            False,
            ["sitemap.xml contains HTML instead of XML"],
        )

    try:
        root = ET.fromstring(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, ET.ParseError) as exc:
        return CheckResult(
            "7_sitemap_and_links",
            "Valid sitemap.xml & in-HTML links",
            False,
            [f"sitemap.xml invalid XML: {exc}"],
        )

    sm_ns = "http://www.sitemaps.org/schemas/sitemap/0.9"
    if root.tag != f"{{{sm_ns}}}urlset":
        errors.append(f"sitemap.xml root tag is {root.tag!r}, expected {{{sm_ns}}}urlset")

    sitemap_locs: list[str] = []
    seen_locs: set[str] = set()
    for url_el in root.findall(f"{{{sm_ns}}}url"):
        loc_el = url_el.find(f"{{{sm_ns}}}loc")
        loc = (loc_el.text or "").strip() if loc_el is not None else ""
        if not loc:
            errors.append("sitemap.xml contains empty <loc>")
            continue
        if loc in seen_locs:
            errors.append(f"sitemap.xml contains duplicate <loc>: {loc!r}")
        seen_locs.add(loc)
        sitemap_locs.append(loc)

        parsed = urlsplit(loc)
        if parsed.scheme != "https":
            errors.append(f"sitemap.xml non-HTTPS <loc>: {loc!r}")
        if parsed.netloc.lower().endswith(".pages.dev") or parsed.netloc.lower() == "pages.dev":
            errors.append(f"sitemap.xml contains preview *.pages.dev <loc>: {loc!r}")

        ok, target_file, info = _resolve_same_site_url(loc, expected_site_url, dist_dir, honkit_sources)
        if not ok:
            errors.append(f"sitemap.xml <loc> {loc!r} does not resolve: {info}")
        elif target_file is not None:
            rel_target = target_file.relative_to(dist_dir).as_posix()
            if target_file.suffix.lower() != ".html" or target_file not in canonical_by_file:
                errors.append(
                    f"sitemap.xml <loc> {loc!r} resolves to {rel_target!r} (must be an HTML page with a valid canonical, not JSON/CSV/non-HTML)"
                )
            elif loc != canonical_by_file[target_file]:
                errors.append(
                    f"sitemap.xml <loc> {loc!r} != canonical {canonical_by_file[target_file]!r}"
                )
        else:
            req_path = parsed.path or "/"
            if parsed.query or parsed.fragment:
                errors.append(
                    f"sitemap.xml <loc> {loc!r} contains non-canonical query or fragment"
                )
            elif not (req_path.endswith("/") or req_path.lower().endswith(".html")):
                errors.append(
                    f"sitemap.xml <loc> {loc!r} is not an HTML route (must end with '/' or '.html')"
                )

    if not sitemap_locs:
        errors.append("sitemap.xml contains zero <loc> entries")

    # Every content HTML file's canonical URL in dist/ must be included in sitemap.xml
    for html_path, canon in canonical_by_file.items():
        if canon not in seen_locs:
            rel = html_path.relative_to(dist_dir).as_posix()
            errors.append(f"sitemap.xml is missing canonical URL {canon!r} for built page {rel!r}")

    # Collect all raw initial-HTML <a href> targets and check internal link resolution + sitemap coverage
    expected_prefix = expected_site_url.rstrip("/")
    all_raw_html_hrefs: set[str] = set()
    internal_links_checked = 0

    for html_path, (_, _, insp) in content_html.items():
        rel = html_path.relative_to(dist_dir).as_posix()
        page_base = canonical_by_file.get(
            html_path, _expected_canonical_for_html(html_path.relative_to(dist_dir), expected_site_url)
        )
        for href in insp.links:
            if href.startswith(("#", "mailto:", "tel:")):
                continue
            if href.lower().startswith(("javascript:", "data:", "vbscript:")):
                errors.append(f"{rel}: unsafe <a href={href!r}>")
                continue
            resolved = urljoin(page_base, href)
            resolved_clean = resolved.split("#", 1)[0].split("?", 1)[0]
            all_raw_html_hrefs.add(resolved_clean)

            if resolved_clean == expected_prefix or resolved_clean.startswith(expected_prefix + "/"):
                internal_links_checked += 1
                ok, _, info = _resolve_same_site_url(resolved_clean, expected_site_url, dist_dir, honkit_sources)
                if not ok:
                    errors.append(f"{rel}: broken internal <a href={href!r}> -> {resolved_clean!r} ({info})")

    missing_from_html = [loc for loc in sitemap_locs if loc not in all_raw_html_hrefs]
    if missing_from_html:
        sample = ", ".join(missing_from_html[:5])
        more = f" (+{len(missing_from_html) - 5} more)" if len(missing_from_html) > 5 else ""
        errors.append(
            f"{len(missing_from_html)}/{len(sitemap_locs)} sitemap.xml URLs are NOT linked via "
            f"<a href> in initial raw HTML: {sample}{more}"
        )

    # Verify zero soft-200 SPA catch-all rewrites that would turn missing paths into 200 index.html
    redirects_path = dist_dir / "_redirects"
    if redirects_path.is_file():
        for lineno, line in enumerate(redirects_path.read_text("utf-8").splitlines(), start=1):
            parts = line.split("#", 1)[0].split()
            if len(parts) >= 3 and parts[0] in ("/*", "/(.*)") and "index.html" in parts[1] and parts[2] == "200":
                errors.append(f"_redirects:{lineno}: catch-all SPA soft-200 rewrite masks real 404s ({line.strip()!r})")

    if repo_root is not None:
        vercel_path = repo_root / "new-website" / "vercel.json"
        if vercel_path.is_file():
            try:
                vercel_cfg = json.loads(vercel_path.read_text("utf-8"))
                for rw in vercel_cfg.get("rewrites", []):
                    src = str(rw.get("source", ""))
                    dst = str(rw.get("destination", ""))
                    if ("(.*)" in src or src in ("/*", "/:path*")) and "index.html" in dst:
                        errors.append(
                            f"new-website/vercel.json catch-all rewrite {src!r} -> {dst!r} masks real 404s"
                        )
            except (json.JSONDecodeError, TypeError) as exc:
                errors.append(f"Failed to parse new-website/vercel.json: {exc}")

    return CheckResult(
        check_id="7_sitemap_and_links",
        title="Valid sitemap.xml, in-HTML <a> coverage & real-404 safety",
        passed=len(errors) == 0,
        errors=errors,
        details={
            "sitemap_url_count": len(sitemap_locs),
            "sitemap_urls_linked_in_raw_html": len(sitemap_locs) - len(missing_from_html),
            "internal_html_links_verified": internal_links_checked,
        },
    )


def verify_dist(
    dist_dir: Path = DEFAULT_DIST_DIR,
    expected_site_url: str = DEFAULT_SITE_URL,
    repo_root: Path | None = REPO_ROOT,
    disallow_github_io: bool = False,
    require_llms_txt: bool = True,
) -> list[CheckResult]:
    """Run all 7 offline Dec-2026 AI-crawler GEO checks against a built dist directory."""
    if not dist_dir.is_dir():
        return [
            CheckResult(
                "0_dist_exists",
                "Built dist directory exists",
                False,
                [f"Build output directory does not exist: {dist_dir}"],
            )
        ]

    # Auto-detect CNAME custom domain if present
    cname_path = dist_dir / "CNAME"
    if cname_path.is_file() and not disallow_github_io:
        cname_host = cname_path.read_text("utf-8").strip().splitlines()[0].strip()
        if cname_host and not cname_host.lower().endswith(".github.io"):
            disallow_github_io = True

    honkit_sources = _build_honkit_chapter_source_index(repo_root)
    content_html, skipped_verification = _inspect_html_files(dist_dir)

    r1 = _check_robots(dist_dir, expected_site_url)
    r2 = _check_first_byte_html_and_tables(dist_dir, content_html, skipped_verification)
    r3, canonical_by_file = _check_canonicals(dist_dir, content_html, expected_site_url, disallow_github_io)
    r4 = _check_zero_noindex(dist_dir, content_html, repo_root)
    r5 = _check_llms_txt(dist_dir, expected_site_url, canonical_by_file, honkit_sources, require_llms_txt)
    r6 = _check_json_csv_and_datapackage(dist_dir)
    r7 = _check_sitemap_and_html_links(
        dist_dir, content_html, canonical_by_file, expected_site_url, honkit_sources, repo_root
    )
    return [r1, r2, r3, r4, r5, r6, r7]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dist-dir",
        type=Path,
        default=DEFAULT_DIST_DIR,
        help="Built static site directory to audit (default: new-website/dist).",
    )
    parser.add_argument(
        "--expected-site-url",
        default=DEFAULT_SITE_URL,
        help=f"Expected canonical HTTPS site base URL (default: {DEFAULT_SITE_URL}).",
    )
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=REPO_ROOT,
        help="Repository root for verifying HonKit chapter sources and vercel.json (pass '' to disable).",
    )
    parser.add_argument(
        "--disallow-github-io",
        action="store_true",
        help="Strictly reject *.github.io canonicals (automatic when expected site URL is a custom domain or CNAME exists).",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit machine-readable JSON audit report.",
    )
    args = parser.parse_args(argv)

    repo_root = args.repo_root if str(args.repo_root) else None
    results = verify_dist(
        dist_dir=args.dist_dir,
        expected_site_url=args.expected_site_url,
        repo_root=repo_root,
        disallow_github_io=args.disallow_github_io,
    )
    all_passed = all(r.passed for r in results)

    if args.json:
        payload = {
            "passed": all_passed,
            "dist_dir": str(args.dist_dir),
            "expected_site_url": args.expected_site_url,
            "checks": [
                {
                    "check_id": r.check_id,
                    "title": r.title,
                    "passed": r.passed,
                    "errors": r.errors,
                    "details": r.details,
                }
                for r in results
            ],
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        for r in results:
            status = "PASS" if r.passed else "FAIL"
            print(f"[{status}] {r.check_id}: {r.title}")
            for err in r.errors:
                print(f"  - {err}")
        passed_count = sum(1 for r in results if r.passed)
        print(
            f"\nGEO PRE-DEPLOY AUDIT: {passed_count}/{len(results)} checks passed "
            f"({'OK' if all_passed else 'FAILED'})"
        )

    return 0 if all_passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
