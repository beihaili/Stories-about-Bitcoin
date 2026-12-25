#!/usr/bin/env python3
"""
构建 zh/ 目录：从 正文/ 复制章节，追加章节导航、进度同步和捐赠块，生成 SUMMARY.md。

正文/ 是唯一的 source of truth，zh/ 是构建产物（HonKit 用）。

用法:
    python3 scripts/build_zh.py           # 完整构建
    python3 scripts/build_zh.py --dry-run # 预览，不写文件
"""

import argparse
import html
import re
from pathlib import Path

REPO_ROOT = Path(__file__).parent.parent
CHAPTERS_DIR = REPO_ROOT / "正文"
ZH_DIR = REPO_ROOT / "zh"
TEMPLATE_DIR = Path(__file__).parent / "templates"
DONATION_BLOCK_FILE = TEMPLATE_DIR / "donation_block.html"

# SUMMARY.md 的分组结构（序言 + 7 个历史时期 + 特别篇，与 new-website/src/data/chapters.js 和 en/SUMMARY.md 完全一致）
PERIOD_CONFIG = [
    {
        "emoji": "🌟",
        "title": "序言",
        "range": (0, 0),
    },
    {
        "emoji": "🔮",
        "title": "创世纪篇 (1976-2009)",
        "range": (1, 3),
    },
    {
        "emoji": "👤",
        "title": "初出茅庐篇 (2009-2010)",
        "range": (4, 8),
    },
    {
        "emoji": "🌪️",
        "title": "风起云涌篇 (2011-2012)",
        "range": (9, 13),
    },
    {
        "emoji": "🌊",
        "title": "暗潮汹涌篇 (2013-2016)",
        "range": (14, 19),
    },
    {
        "emoji": "⚔️",
        "title": "内战与独立篇 (2017)",
        "range": (20, 22),
    },
    {
        "emoji": "🏛️",
        "title": "西装革命篇 (2018-2021)",
        "range": (23, 27),
    },
    {
        "emoji": "🚀",
        "title": "未来可期篇 (2021-2025)",
        "range": (28, 37),
    },
]

SPECIAL_CHAPTER_ID = 38


def load_donation_block() -> str:
    """加载捐赠块模板"""
    if DONATION_BLOCK_FILE.exists():
        return DONATION_BLOCK_FILE.read_text(encoding="utf-8")
    print(f"  Warning: {DONATION_BLOCK_FILE} not found, skipping donation block")
    return ""


def has_donation_block(content: str) -> bool:
    """检查内容是否已包含捐赠块"""
    return "latebrook396888@getalby.com" in content


def extract_short_title(src: Path) -> str:
    """
    从章节文件的 H1 标题中提取短标题。
    例如 "# 创世纪：预言与失败" → "预言与失败"
    例如 "# 《比特币那些事儿》序言：一束照进现实的理想之光" → "一束照进现实的理想之光"
    例如 "# 特别篇：查理·柯克的比特币之路" → "查理·柯克的比特币之路"
    如果没有中文冒号，返回完整标题（去掉 # 前缀）。
    """
    with src.open("r", encoding="utf-8") as f:
        for line in f:
            if line.startswith("# "):
                full_title = line[2:].strip()
                if "：" in full_title:
                    return full_title.rsplit("：", 1)[-1]
                return full_title
    return src.stem


_NAV_CTRL_RE = re.compile(r"[\x00-\x1f\x7f]")


def _validate_nav_filename(filename: str) -> str:
    if (
        not isinstance(filename, str)
        or not filename
        or filename[0] in ("/", "\\")
        or ":" in filename
        or "\\" in filename
        or (".." in filename and ".." in filename.split("/"))
        or _NAV_CTRL_RE.search(filename) is not None
    ):
        raise ValueError(f"Unsafe navigation filename: {filename!r}")
    return filename


_CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _sanitize_nav_title(title: str) -> str:
    cleaned = _CONTROL_CHAR_RE.sub("", title) if _CONTROL_CHAR_RE.search(title) is not None else title
    return html.escape(cleaned, quote=True)


def build_nav_block(
    prev_file: str | None,
    prev_title: str | None,
    next_file: str | None,
    next_title: str | None,
) -> str:
    """
    生成上一章/下一章导航 HTML 块。
    HonKit 输出 .html，所以链接指向 .html 文件。
    """
    if prev_file and prev_title:
        clean_prev = _validate_nav_filename(prev_file)
        prev_href_raw = f"{clean_prev[:-3]}.html" if clean_prev.endswith(".md") else clean_prev
        href = html.escape(prev_href_raw, quote=True)
        safe_prev_title = _sanitize_nav_title(prev_title)
        prev_link = f'  <a href="{href}">&larr; 上一章：{safe_prev_title}</a>'
    else:
        prev_link = "  <span></span>"

    if next_file and next_title:
        clean_next = _validate_nav_filename(next_file)
        next_href_raw = f"{clean_next[:-3]}.html" if clean_next.endswith(".md") else clean_next
        href = html.escape(next_href_raw, quote=True)
        safe_next_title = _sanitize_nav_title(next_title)
        next_link = f'  <a href="{href}">下一章：{safe_next_title} &rarr;</a>'
    else:
        next_link = "  <span></span>"

    return (
        '<div class="chapter-nav" style="display:flex; justify-content:space-between; '
        'flex-wrap:wrap; gap:0.75em; margin:2em 0; padding:1em 0; '
        'border-top:1px solid rgba(128,128,128,0.25);">\n'
        f"{prev_link}\n{next_link}\n</div>"
    )


def build_progress_sync_script(chapter_id: int) -> str:
    """生成轻量脚本：读者在 HonKit 翻阅章节时自动同步已读进度到主页 localStorage。"""
    if not isinstance(chapter_id, int) or isinstance(chapter_id, bool) or chapter_id < 0:
        raise ValueError(f"chapter_id must be a non-negative int, got {chapter_id!r}")
    return (
        "<script>(function(){try{"
        f"var id={chapter_id};"
        "var k='readChapters';var raw=localStorage.getItem(k);"
        "var arr=raw?JSON.parse(raw):[];if(!Array.isArray(arr))arr=[];"
        "if(arr.indexOf(id)===-1){arr.push(id);localStorage.setItem(k,JSON.stringify(arr));}"
        "localStorage.setItem('lastReadChapterId',String(id));"
        "}catch(e){}})();</script>"
    )


def find_chapters() -> list[tuple[int | None, str, Path]]:
    """
    扫描 正文/ 下的 md 文件，返回 (章节号, 标题, 路径) 列表。
    章节号为 None 表示特别篇等非编号章节。
    """
    chapters = []
    for f in sorted(CHAPTERS_DIR.glob("*.md")):
        if "历史版本" in str(f) or f.name == "README.md":
            continue
        m = re.match(r"(\d+)_(.*?)\.md", f.name)
        if m:
            num = int(m.group(1))
            title = m.group(2)
            chapters.append((num, title, f))
        elif f.name.startswith("特别篇"):
            title = f.stem
            chapters.append((None, title, f))
    return chapters


def build_chapter_file(
    src: Path,
    donation_block: str,
    nav_block: str,
    chapter_id: int | None = None,
) -> str:
    """读取章节源文件，追加章节导航、捐赠块与阅读进度同步脚本"""
    content = src.read_text(encoding="utf-8")
    if not has_donation_block(content):
        parts = [content.rstrip(), nav_block, donation_block]
        if chapter_id is not None:
            parts.append(build_progress_sync_script(chapter_id))
        content = "\n\n".join(p for p in parts if p)
    return content


def build_summary(chapters: list[tuple[int | None, str, Path]]) -> str:
    """生成 SUMMARY.md"""
    lines = ["# 比特币那些事儿", "", "* [关于这本书](INTRO.md)", ""]

    numbered = {num: (title, f) for num, title, f in chapters if num is not None}
    specials = [(title, f) for num, title, f in chapters if num is None]

    for period in PERIOD_CONFIG:
        lo, hi = period["range"]
        lines.append("---")
        lines.append("")
        lines.append(f"## {period['emoji']} {period['title']}")

        for n in range(lo, hi + 1):
            if n in numbered:
                title, f = numbered[n]
                lines.append(f"* [{title}]({f.name})")

        lines.append("")

    if specials:
        lines.append("---")
        lines.append("")
        lines.append("## 📖 特别篇")
        for title, f in specials:
            lines.append(f"* [{title}]({f.name})")

    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description="从 正文/ 构建 zh/ 目录")
    parser.add_argument("--dry-run", action="store_true", help="预览，不写文件")
    args = parser.parse_args()

    chapters = find_chapters()
    print(f"Found {len(chapters)} chapters in 正文/")

    donation_block = load_donation_block()

    if not args.dry_run:
        for f in ZH_DIR.glob("*.md"):
            if f.name in ("INTRO.md", "README.md"):
                continue
            f.unlink()
            print(f"  Cleaned: zh/{f.name}")

    short_titles = {src.name: extract_short_title(src) for _, _, src in chapters}

    count = 0
    for i, (num, title, src) in enumerate(chapters):
        prev_file = chapters[i - 1][2].name if i > 0 else None
        prev_title = short_titles.get(prev_file) if prev_file else None
        next_file = chapters[i + 1][2].name if i < len(chapters) - 1 else None
        next_title = short_titles.get(next_file) if next_file else None

        nav_block = build_nav_block(prev_file, prev_title, next_file, next_title)
        chapter_id = num if num is not None else SPECIAL_CHAPTER_ID

        dest = ZH_DIR / src.name
        content = build_chapter_file(src, donation_block, nav_block, chapter_id=chapter_id)

        if args.dry_run:
            print(f"  [DRY RUN] Would write: zh/{src.name} ({len(content)} chars)")
        else:
            dest.write_text(content, encoding="utf-8")
            print(f"  Built: zh/{src.name}")
        count += 1

    summary = build_summary(chapters)
    summary_path = ZH_DIR / "SUMMARY.md"
    if args.dry_run:
        print(f"  [DRY RUN] Would write: zh/SUMMARY.md ({len(summary)} chars)")
    else:
        summary_path.write_text(summary, encoding="utf-8")
        print("  Built: zh/SUMMARY.md")

    print(f"\nDone: {count} chapters + SUMMARY.md")


if __name__ == "__main__":
    main()
