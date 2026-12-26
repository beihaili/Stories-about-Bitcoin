<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:atom="http://www.w3.org/2005/Atom">
  <xsl:output method="html" version="1.0" encoding="UTF-8" indent="yes"/>

  <xsl:template match="/">
    <xsl:variable name="isEn" select="starts-with(/rss/channel/language, 'en')"/>
    <xsl:variable name="feedUrl" select="/rss/channel/atom:link/@href"/>
    <xsl:variable name="siteUrl" select="/rss/channel/link"/>
    <html lang="zh-CN">
      <xsl:attribute name="lang">
        <xsl:choose>
          <xsl:when test="$isEn">en</xsl:when>
          <xsl:otherwise>zh-CN</xsl:otherwise>
        </xsl:choose>
      </xsl:attribute>
      <head>
        <meta charset="UTF-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
        <title>
          <xsl:value-of select="/rss/channel/title"/>
          <xsl:text> · RSS</xsl:text>
        </title>
        <link rel="icon" type="image/svg+xml" href="favicon.svg"/>
        <style><![CDATA[
          :root {
            color-scheme: light dark;
            --bg-start: #F4ECD8;
            --bg-end: #FFF8DC;
            --surface: #ffffff;
            --surface-muted: #fdf7ea;
            --border: rgba(112, 66, 20, 0.16);
            --text: #2c1810;
            --heading: #704214;
            --muted: #6e5a42;
            --accent: #F7931A;
            --accent-hover: #d97706;
            --success: #059669;
          }

          @media (prefers-color-scheme: dark) {
            :root {
              --bg-start: #111827;
              --bg-end: #111827;
              --surface: #1f2937;
              --surface-muted: #161f2e;
              --border: rgba(255, 255, 255, 0.12);
              --text: #e5e7eb;
              --heading: #FFF8DC;
              --muted: #9ca3af;
              --accent: #F7931A;
              --accent-hover: #fb923c;
              --success: #10b981;
            }
          }

          * {
            box-sizing: border-box;
          }

          body {
            margin: 0;
            min-height: 100vh;
            font-family: Georgia, Cambria, -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", serif;
            line-height: 1.65;
            background: linear-gradient(135deg, var(--bg-start) 0%, var(--bg-end) 100%);
            color: var(--text);
            padding: 2rem 1rem 4rem;
          }

          .container {
            max-width: 820px;
            margin: 0 auto;
          }

          .top-bar {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 0.75rem;
            margin-bottom: 1.5rem;
          }

          .nav-link {
            display: inline-flex;
            align-items: center;
            gap: 0.4rem;
            color: var(--heading);
            text-decoration: none;
            font-weight: 600;
            font-size: 0.92rem;
            padding: 0.45rem 0.9rem;
            border-radius: 999px;
            background: var(--surface);
            border: 1px solid var(--border);
            transition: border-color 0.2s, color 0.2s;
          }

          .nav-link:hover {
            border-color: var(--accent);
            color: var(--accent);
          }

          .lang-switch {
            display: inline-flex;
            gap: 0.25rem;
            padding: 0.25rem;
            border-radius: 999px;
            background: var(--surface);
            border: 1px solid var(--border);
          }

          .lang-switch a {
            text-decoration: none;
            font-size: 0.85rem;
            font-weight: 600;
            padding: 0.3rem 0.8rem;
            border-radius: 999px;
            color: var(--muted);
            transition: background-color 0.2s, color 0.2s;
          }

          .lang-switch a.active {
            background: var(--accent);
            color: #ffffff;
          }

          .hero-card {
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 16px;
            padding: 1.75rem;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.08);
            margin-bottom: 1.75rem;
          }

          .badge {
            display: inline-flex;
            align-items: center;
            gap: 0.4rem;
            font-size: 0.78rem;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            color: var(--accent);
            background: rgba(247, 147, 26, 0.12);
            padding: 0.25rem 0.7rem;
            border-radius: 999px;
            margin-bottom: 0.75rem;
          }

          h1 {
            margin: 0 0 0.5rem;
            font-size: 1.85rem;
            color: var(--heading);
            line-height: 1.3;
          }

          .subtitle {
            margin: 0 0 1.25rem;
            color: var(--muted);
            font-size: 0.98rem;
          }

          .subscribe-box {
            background: var(--surface-muted);
            border: 1px solid var(--border);
            border-radius: 12px;
            padding: 1rem 1.15rem;
          }

          .subscribe-tip {
            margin: 0 0 0.75rem;
            font-size: 0.9rem;
            color: var(--text);
          }

          .url-row {
            display: flex;
            flex-wrap: wrap;
            gap: 0.6rem;
            align-items: stretch;
          }

          .url-input {
            flex: 1 1 260px;
            min-width: 0;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 0.85rem;
            padding: 0.6rem 0.85rem;
            border-radius: 8px;
            border: 1px solid var(--border);
            background: var(--surface);
            color: var(--text);
          }

          .copy-btn {
            cursor: pointer;
            border: none;
            border-radius: 8px;
            padding: 0.6rem 1.15rem;
            font-size: 0.9rem;
            font-weight: 600;
            background: var(--accent);
            color: #ffffff;
            transition: background-color 0.2s, transform 0.1s;
            white-space: nowrap;
          }

          .copy-btn:hover {
            background: var(--accent-hover);
          }

          .copy-btn:active {
            transform: scale(0.98);
          }

          .copy-btn.copied {
            background: var(--success);
          }

          .list-header {
            display: flex;
            align-items: baseline;
            justify-content: space-between;
            margin: 0 0 0.85rem;
            padding: 0 0.25rem;
          }

          .list-header h2 {
            margin: 0;
            font-size: 1.2rem;
            color: var(--heading);
          }

          .count-pill {
            font-size: 0.85rem;
            color: var(--muted);
          }

          .chapter-list {
            list-style: none;
            margin: 0;
            padding: 0;
            display: grid;
            gap: 0.75rem;
          }

          .chapter-item a {
            display: block;
            text-decoration: none;
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 12px;
            padding: 1rem 1.2rem;
            transition: border-color 0.2s, transform 0.15s, box-shadow 0.2s;
          }

          .chapter-item a:hover {
            border-color: var(--accent);
            transform: translateY(-2px);
            box-shadow: 0 8px 20px rgba(0, 0, 0, 0.08);
          }

          .item-title {
            margin: 0 0 0.3rem;
            font-size: 1.04rem;
            font-weight: 700;
            color: var(--heading);
            display: flex;
            align-items: baseline;
            justify-content: space-between;
            gap: 0.75rem;
          }

          .item-arrow {
            color: var(--accent);
            font-size: 0.9rem;
            flex-shrink: 0;
          }

          .item-desc {
            margin: 0;
            font-size: 0.9rem;
            color: var(--muted);
          }

          @media (max-width: 600px) {
            body {
              padding: 1.25rem 0.85rem 3rem;
            }
            .hero-card {
              padding: 1.25rem;
            }
            h1 {
              font-size: 1.5rem;
            }
            .copy-btn {
              width: 100%;
            }
          }
        ]]></style>
      </head>
      <body>
        <div class="container">
          <div class="top-bar">
            <a class="nav-link">
              <xsl:attribute name="href">
                <xsl:choose>
                  <xsl:when test="$isEn">./?lang=en</xsl:when>
                  <xsl:otherwise>./?lang=zh</xsl:otherwise>
                </xsl:choose>
              </xsl:attribute>
              <xsl:choose>
                <xsl:when test="$isEn">← Back to Home</xsl:when>
                <xsl:otherwise>← 返回主页</xsl:otherwise>
              </xsl:choose>
            </a>
            <div class="lang-switch" role="group">
              <a>
                <xsl:attribute name="href">feed.xml</xsl:attribute>
                <xsl:if test="not($isEn)">
                  <xsl:attribute name="class">active</xsl:attribute>
                </xsl:if>
                <xsl:text>中文 RSS</xsl:text>
              </a>
              <a>
                <xsl:attribute name="href">feed-en.xml</xsl:attribute>
                <xsl:if test="$isEn">
                  <xsl:attribute name="class">active</xsl:attribute>
                </xsl:if>
                <xsl:text>English RSS</xsl:text>
              </a>
            </div>
          </div>

          <header class="hero-card">
            <div class="badge">RSS 2.0 Feed</div>
            <h1><xsl:value-of select="/rss/channel/title"/></h1>
            <p class="subtitle"><xsl:value-of select="/rss/channel/description"/></p>

            <div class="subscribe-box">
              <p class="subscribe-tip">
                <xsl:choose>
                  <xsl:when test="$isEn">
                    This is a standard RSS feed. Copy the address below and paste it into any RSS reader (such as Follow, Reeder, Feedly, or NetNewsWire) to subscribe — or click any chapter below to read right away.
                  </xsl:when>
                  <xsl:otherwise>
                    这是一个标准 RSS 订阅源。点击下方按钮复制地址，粘贴到任意 RSS 阅读器（如 Follow、Reeder、Feedly、NetNewsWire）即可订阅；也可以直接点击下方任意章节开始阅读。
                  </xsl:otherwise>
                </xsl:choose>
              </p>
              <div class="url-row">
                <input id="feed-url" class="url-input" type="text" readonly="readonly" aria-label="RSS URL">
                  <xsl:attribute name="value">
                    <xsl:value-of select="$feedUrl"/>
                  </xsl:attribute>
                </input>
                <button id="copy-feed-btn" class="copy-btn" type="button">
                  <xsl:attribute name="data-copied">
                    <xsl:choose>
                      <xsl:when test="$isEn">Copied ✓</xsl:when>
                      <xsl:otherwise>已复制 ✓</xsl:otherwise>
                    </xsl:choose>
                  </xsl:attribute>
                  <xsl:attribute name="data-default">
                    <xsl:choose>
                      <xsl:when test="$isEn">Copy Feed URL</xsl:when>
                      <xsl:otherwise>复制订阅地址</xsl:otherwise>
                    </xsl:choose>
                  </xsl:attribute>
                  <xsl:choose>
                    <xsl:when test="$isEn">Copy Feed URL</xsl:when>
                    <xsl:otherwise>复制订阅地址</xsl:otherwise>
                  </xsl:choose>
                </button>
              </div>
            </div>
          </header>

          <main>
            <div class="list-header">
              <h2>
                <xsl:choose>
                  <xsl:when test="$isEn">Chapters in This Feed</xsl:when>
                  <xsl:otherwise>订阅源包含的全部章节</xsl:otherwise>
                </xsl:choose>
              </h2>
              <span class="count-pill">
                <xsl:value-of select="count(/rss/channel/item)"/>
                <xsl:choose>
                  <xsl:when test="$isEn"> chapters</xsl:when>
                  <xsl:otherwise> 章</xsl:otherwise>
                </xsl:choose>
              </span>
            </div>

            <ul class="chapter-list">
              <xsl:for-each select="/rss/channel/item">
                <xsl:variable name="itemLink" select="string(link)"/>
                <li class="chapter-item">
                  <a target="_blank" rel="noopener noreferrer">
                    <xsl:if test="((starts-with($itemLink, 'https://') and string-length($itemLink) &gt; 8) or (starts-with($itemLink, 'http://') and string-length($itemLink) &gt; 7)) and not(contains($itemLink, '@')) and not(contains($itemLink, '\')) and not(contains($itemLink, ' ')) and not(contains($itemLink, '&#9;')) and not(contains($itemLink, '&#10;')) and not(contains($itemLink, '&#13;'))">
                      <xsl:attribute name="href">
                        <xsl:value-of select="$itemLink"/>
                      </xsl:attribute>
                    </xsl:if>
                    <div class="item-title">
                      <span><xsl:value-of select="title"/></span>
                      <span class="item-arrow" aria-hidden="true">→</span>
                    </div>
                    <p class="item-desc"><xsl:value-of select="description"/></p>
                  </a>
                </li>
              </xsl:for-each>
            </ul>
          </main>
        </div>

        <script type="text/javascript"><![CDATA[
          (function () {
            var btn = document.getElementById('copy-feed-btn');
            var input = document.getElementById('feed-url');
            if (!btn) return;
            if (!input) return;

            var timer = null;
            function showCopied() {
              btn.textContent = btn.getAttribute('data-copied') || 'Copied';
              btn.classList.add('copied');
              clearTimeout(timer);
              timer = setTimeout(function () {
                btn.textContent = btn.getAttribute('data-default') || 'Copy';
                btn.classList.remove('copied');
              }, 2000);
            }

            function fallbackCopy() {
              var ok = false;
              try {
                input.select();
                ok = document.execCommand('copy');
              } catch (e) {
                ok = false;
              }
              if (ok) showCopied();
            }

            btn.addEventListener('click', function () {
              var text = input.value;
              if (navigator.clipboard) {
                if (navigator.clipboard.writeText) {
                  navigator.clipboard.writeText(text).then(showCopied, fallbackCopy);
                  return;
                }
              }
              fallbackCopy();
            });

            input.addEventListener('click', function () {
              input.select();
            });
          })();
        ]]></script>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
