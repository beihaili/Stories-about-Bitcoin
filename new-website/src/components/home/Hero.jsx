import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { FaBook, FaGithub, FaDownload, FaArrowRight } from 'react-icons/fa';
import ParticleBackground from './ParticleBackground';
import TypewriterQuotes from './TypewriterQuotes';
import { chapters } from '../../data/chapters';
import {
  GITHUB_REPO_URL,
  EBOOK_RELEASE_URL,
  getBookUrl,
  getChapterUrl,
  getChapterLabel,
} from '../../utils/site';

const Hero = ({ lang = 'zh', nextChapter = null, readCount = 0, onResumeRead }) => {
  const [hasScrolled, setHasScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setHasScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const content = {
    zh: {
      title: '比特币那些事儿',
      subtitle: '以网文笔法讲比特币的故事',
      description: '用轻松有趣的方式，带你走过从 1976 年哈耶克预言到 2025 年十万美元的比特币传奇历史',
      cta: '开始阅读',
      continueCta: '继续阅读',
      readAgainCta: '重温全书',
      github: 'GitHub',
      download: '下载电子书',
      completedHint: `🎉 已读完全书 ${chapters.length} 章`,
      resumePrefix: `已读 ${readCount}/${chapters.length} 章 · 下一章：`,
      scrollHint: '向下浏览历史时间线',
    },
    en: {
      title: 'Stories about Bitcoin',
      subtitle: 'Bitcoin Stories in Literary Style',
      description: 'An engaging journey through Bitcoin\'s history — from Hayek\'s 1976 prophecy to the $100K breakthrough in 2025',
      cta: 'Start Reading',
      continueCta: 'Continue Reading',
      readAgainCta: 'Read Again',
      github: 'GitHub',
      download: 'Download Ebook',
      completedHint: `🎉 Completed all ${chapters.length} chapters`,
      resumePrefix: `${readCount}/${chapters.length} read · Next: `,
      scrollHint: 'Scroll to timeline',
    }
  };

  const t = content[lang];
  const isAllRead = readCount >= chapters.length && !nextChapter;
  const primaryHref = nextChapter
    ? (getChapterUrl(nextChapter, lang) || getBookUrl(lang))
    : getBookUrl(lang);
  const primaryLabel = nextChapter
    ? t.continueCta
    : isAllRead
      ? t.readAgainCta
      : t.cta;

  const scrollToTimeline = () => {
    const el = document.getElementById('timeline');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <section
      aria-labelledby="hero-title"
      className="relative min-h-screen flex items-center justify-center overflow-hidden pt-24 pb-20 sm:pt-28 sm:pb-24 bg-gradient-to-br from-historical-parchment via-bitcoin-lightGold to-historical-parchment dark:from-gray-900 dark:via-gray-800 dark:to-gray-900"
    >
      {/* Particle Background - Bitcoin Network Nodes */}
      <ParticleBackground />

      {/* Background pattern */}
      <div className="absolute inset-0 bg-book-pattern opacity-30" aria-hidden="true" style={{ zIndex: 2 }} />

      {/* Soft ambient glows */}
      <motion.div
        aria-hidden="true"
        className="absolute top-20 left-20 w-64 h-64 bg-bitcoin-gold opacity-10 rounded-full blur-3xl"
        animate={{ scale: [1, 1.15, 1], x: [0, 30, 0], y: [0, 20, 0] }}
        transition={{ duration: 24, repeat: Infinity }}
      />
      <motion.div
        aria-hidden="true"
        className="absolute bottom-20 right-20 w-96 h-96 bg-bitcoin-orange opacity-10 rounded-full blur-3xl"
        animate={{ scale: [1, 1.2, 1], x: [0, -30, 0], y: [0, -20, 0] }}
        transition={{ duration: 28, repeat: Infinity }}
      />

      {/* Content */}
      <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 text-center">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7 }}
        >
          {/* Calm Emblem */}
          <div className="inline-flex items-center justify-center w-16 h-16 sm:w-20 sm:h-20 mb-4 sm:mb-6 rounded-2xl bg-bitcoin-orange/15 dark:bg-bitcoin-orange/20 border border-bitcoin-orange/30 shadow-md" aria-hidden="true">
            <FaBook className="text-3xl sm:text-4xl text-bitcoin-orange" />
          </div>

          {/* Title */}
          <h1 id="hero-title" className="text-4xl sm:text-6xl md:text-7xl lg:text-8xl font-bold text-historical-sepia dark:text-bitcoin-lightGold mb-2 sm:mb-4 tracking-tight">
            {t.title}
          </h1>

          {/* Subtitle */}
          <p className="text-lg sm:text-2xl md:text-3xl text-bitcoin-darkGold dark:text-bitcoin-gold font-semibold mb-4 sm:mb-6">
            {t.subtitle}
          </p>

          {/* Description */}
          <p className="text-base sm:text-lg md:text-xl text-historical-antique dark:text-gray-300 max-w-3xl mx-auto mb-6 sm:mb-8 leading-relaxed px-2">
            {t.description}
          </p>

          {/* Typewriter Quotes */}
          <div className="mb-8 sm:mb-10">
            <TypewriterQuotes key={lang} lang={lang} />
          </div>

          {/* Stats */}
          <motion.div
            className="flex justify-center gap-6 sm:gap-10 mb-8 sm:mb-10 flex-wrap"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.35 }}
          >
            <div className="text-center min-w-[60px]">
              <div className="text-2xl sm:text-4xl font-bold text-bitcoin-orange">39</div>
              <div className="text-xs sm:text-sm text-historical-antique dark:text-gray-400">{lang === 'zh' ? '章节' : 'Chapters'}</div>
            </div>
            <div className="text-center min-w-[80px]">
              <div className="text-xl sm:text-4xl font-bold text-bitcoin-orange">1976-2025</div>
              <div className="text-xs sm:text-sm text-historical-antique dark:text-gray-400">{lang === 'zh' ? '跨越49年' : '49 Years'}</div>
            </div>
            <div className="text-center min-w-[60px]">
              <div className="text-2xl sm:text-4xl font-bold text-bitcoin-orange">9</div>
              <div className="text-xs sm:text-sm text-historical-antique dark:text-gray-400">{lang === 'zh' ? '历史时期' : 'Periods'}</div>
            </div>
          </motion.div>

          {/* CTA Buttons */}
          <motion.div
            className="flex flex-col sm:flex-row justify-center gap-3 sm:gap-5 flex-wrap px-4"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 }}
          >
            <a
              href={primaryHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => nextChapter && onResumeRead?.(nextChapter.id)}
              className="btn-primary text-base sm:text-lg px-6 sm:px-8 py-3 sm:py-4 flex items-center justify-center gap-2 sm:gap-3 hover:text-white focus-ring"
            >
              <FaBook aria-hidden="true" />
              <span>{primaryLabel}</span>
              {nextChapter && <FaArrowRight className="text-sm" aria-hidden="true" />}
            </a>
            <a
              href={EBOOK_RELEASE_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="PDF / EPUB"
              className="bg-white hover:bg-amber-50 dark:bg-gray-800 dark:hover:bg-gray-700 text-historical-sepia dark:text-bitcoin-lightGold hover:text-historical-sepia dark:hover:text-bitcoin-lightGold font-semibold py-3 sm:py-4 px-6 sm:px-8 rounded-lg shadow-lg transition-all duration-200 border-2 border-bitcoin-orange flex items-center justify-center gap-2 sm:gap-3 focus-ring"
            >
              <FaDownload aria-hidden="true" />
              <span>{t.download}</span>
              <span className="text-xs font-normal opacity-75">PDF/EPUB</span>
            </a>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-gray-800 hover:bg-gray-700 text-white hover:text-white font-semibold py-3 sm:py-4 px-6 sm:px-8 rounded-lg shadow-lg transition-all duration-200 flex items-center justify-center gap-2 sm:gap-3 focus-ring"
            >
              <FaGithub aria-hidden="true" />
              <span>{t.github}</span>
            </a>
          </motion.div>

          {/* Smart Resume Context Line — only appears when reader has progress */}
          {nextChapter && (
            <p className="mt-4 text-sm text-historical-antique dark:text-gray-300">
              {t.resumePrefix}
              <span className="font-semibold text-historical-sepia dark:text-bitcoin-lightGold">
                {getChapterLabel(nextChapter, lang)} · {nextChapter.title[lang]}
              </span>
            </p>
          )}
          {isAllRead && (
            <p className="mt-4 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              {t.completedHint}
            </p>
          )}
        </motion.div>
      </div>

      {/* Scroll indicator — pinned safely to section bottom, hidden on compact viewports & after scrolling */}
      {!hasScrolled && (
        <motion.button
          type="button"
          onClick={scrollToTimeline}
          aria-label={t.scrollHint}
          className="hidden lg:flex absolute bottom-6 left-1/2 -translate-x-1/2 z-10 flex-col items-center gap-1 text-bitcoin-orange/80 hover:text-bitcoin-orange focus-ring rounded-full p-1"
          animate={{ y: [0, 6, 0] }}
          transition={{ duration: 2.2, repeat: Infinity }}
        >
          <div className="w-6 h-9 border-2 border-current rounded-full flex justify-center">
            <motion.div
              className="w-1.5 h-1.5 bg-current rounded-full mt-2"
              animate={{ y: [0, 12, 0] }}
              transition={{ duration: 2.2, repeat: Infinity }}
            />
          </div>
        </motion.button>
      )}
    </section>
  );
};

export default Hero;
