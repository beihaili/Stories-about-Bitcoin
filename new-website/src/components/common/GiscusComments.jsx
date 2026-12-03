import { useEffect, useRef } from 'react';

const GiscusComments = ({ lang = 'zh', theme = 'light' }) => {
  const containerRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const giscusTheme = theme === 'dark' ? 'dark' : 'light';
    const giscusLang = lang === 'zh' ? 'zh-CN' : 'en';

    // If Giscus iframe is already active, update theme/lang via postMessage
    // so switching dark mode or language never wipes an in-progress comment draft.
    const iframe = container.querySelector('iframe.giscus-frame');
    if (iframe?.contentWindow) {
      iframe.contentWindow.postMessage(
        { giscus: { setConfig: { theme: giscusTheme, lang: giscusLang } } },
        'https://giscus.app'
      );
      return;
    }

    // Remove existing placeholder/script before mounting fresh Giscus script
    const existingGiscus = container.querySelector('.giscus');
    if (existingGiscus) existingGiscus.remove();
    const existingScriptTag = container.querySelector('script');
    if (existingScriptTag) existingScriptTag.remove();

    const script = document.createElement('script');
    script.src = 'https://giscus.app/client.js';
    script.setAttribute('data-repo', 'beihaili/Stories-about-Bitcoin');
    script.setAttribute('data-repo-id', 'R_kgDOPnWv-w');
    script.setAttribute('data-category', 'Announcements');
    script.setAttribute('data-category-id', 'DIC_kwDOPnWv-84C2Btd');
    script.setAttribute('data-mapping', 'pathname');
    script.setAttribute('data-strict', '1');
    script.setAttribute('data-reactions-enabled', '1');
    script.setAttribute('data-emit-metadata', '0');
    script.setAttribute('data-input-position', 'top');
    script.setAttribute('data-theme', giscusTheme);
    script.setAttribute('data-lang', giscusLang);
    script.setAttribute('data-loading', 'lazy');
    script.setAttribute('crossorigin', 'anonymous');
    script.async = true;

    container.appendChild(script);
  }, [lang, theme]);

  const content = {
    zh: {
      title: '读者讨论区',
      subtitle: '基于 GitHub Discussions，登录 GitHub 即可参与讨论',
      fallbackLink: '在 GitHub Discussions 直接查看 →',
    },
    en: {
      title: 'Reader Discussions',
      subtitle: 'Powered by GitHub Discussions. Sign in with GitHub to comment.',
      fallbackLink: 'Open GitHub Discussions directly →',
    }
  };

  const t = content[lang];

  return (
    <section className="relative z-0 isolate bg-historical-parchment dark:bg-gray-900 py-16 sm:py-20 border-t border-amber-900/10 dark:border-gray-800">
      <div className="max-w-4xl mx-auto px-4 sm:px-6">
        <div className="text-center mb-8">
          <h2 className="text-3xl sm:text-4xl font-bold text-historical-sepia dark:text-bitcoin-lightGold mb-3">
            {t.title}
          </h2>
          <p className="text-historical-antique dark:text-gray-300">
            {t.subtitle}
          </p>
          <a
            href="https://github.com/beihaili/Stories-about-Bitcoin/discussions"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block mt-2 text-xs sm:text-sm font-medium text-bitcoin-orange hover:underline focus-ring rounded"
          >
            {t.fallbackLink}
          </a>
        </div>
        <div ref={containerRef} className="giscus-container relative z-0 overflow-hidden" />
      </div>
    </section>
  );
};

export default GiscusComments;
