import { useState, useCallback, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FaQuoteLeft, FaChevronLeft, FaChevronRight, FaBookOpen } from 'react-icons/fa';
import { figures } from '../../data/figures';
import { getChapterById } from '../../data/chapters';
import { getChapterUrl, getChapterLabel } from '../../utils/site';

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const FiguresGallery = ({ lang = 'zh', onReadChapter }) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const touchStartX = useRef(null);

  const nextFigure = useCallback(() => {
    setCurrentIndex((prev) => (prev + 1) % figures.length);
  }, []);

  const prevFigure = useCallback(() => {
    setCurrentIndex((prev) => (prev - 1 + figures.length) % figures.length);
  }, []);

  const handleTouchStart = useCallback((e) => {
    touchStartX.current = e.touches[0].clientX;
  }, []);

  const handleTouchEnd = useCallback((e) => {
    if (touchStartX.current === null) return;
    const diff = touchStartX.current - e.changedTouches[0].clientX;
    touchStartX.current = null;
    if (Math.abs(diff) > 50) {
      if (diff > 0) nextFigure();
      else prevFigure();
    }
  }, [nextFigure, prevFigure]);

  // Keyboard navigation — only when gallery is visible AND user is not typing in an input
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (isTypingTarget(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;

      const gallery = document.getElementById('figures');
      if (!gallery) return;
      const rect = gallery.getBoundingClientRect();
      const isVisible = rect.top < window.innerHeight && rect.bottom > 0;
      if (!isVisible) return;

      if (e.key === 'ArrowLeft') {
        prevFigure();
      } else if (e.key === 'ArrowRight') {
        nextFigure();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [nextFigure, prevFigure]);

  const currentFigure = figures[currentIndex];
  const relatedChapters = (currentFigure.chapterIds || [])
    .map((id) => getChapterById(id))
    .filter(Boolean);

  return (
    <section
      className="py-20 px-4 sm:px-6 bg-gradient-to-br from-bitcoin-lightGold via-white to-historical-parchment dark:from-gray-900 dark:via-gray-800 dark:to-gray-900"
      aria-label={lang === 'zh' ? '关键人物展示' : 'Key Figures Gallery'}
    >
      <div className="max-w-6xl mx-auto">
        {/* Section Title */}
        <motion.div
          className="text-center mb-10"
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
        >
          <h2 className="section-title">
            {lang === 'zh' ? '👥 关键人物' : '👥 Key Figures'}
          </h2>
          <p className="text-lg sm:text-xl text-historical-antique dark:text-gray-300 max-w-2xl mx-auto">
            {lang === 'zh'
              ? '认识这场货币革命背后的先驱者和传奇人物'
              : 'Meet the pioneers and legends behind this monetary revolution'
            }
          </p>
        </motion.div>

        {/* Named Figure Selector Pills — self-explanatory, 1-click direct access */}
        <div
          className="flex flex-wrap justify-center gap-2 mb-8"
          role="tablist"
          aria-label={lang === 'zh' ? '人物选择' : 'Figure selection'}
        >
          {figures.map((figure, idx) => {
            const isSelected = idx === currentIndex;
            return (
              <button
                key={figure.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-label={figure.name[lang]}
                onClick={() => setCurrentIndex(idx)}
                className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-all duration-200 focus-ring ${
                  isSelected
                    ? 'bg-bitcoin-orange text-white shadow-md'
                    : 'bg-white/90 dark:bg-gray-800 text-historical-sepia dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-gray-700 border border-amber-900/15 dark:border-gray-700'
                }`}
              >
                <span className="mr-1.5" aria-hidden="true">{figure.icon || '👤'}</span>
                {figure.name[lang]}
              </button>
            );
          })}
        </div>

        {/* Gallery Card */}
        <div className="relative px-0 md:px-6" aria-live="polite" aria-atomic="true" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
          <AnimatePresence mode="wait">
            <motion.div
              key={currentIndex}
              initial={{ opacity: 0, x: 40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -40 }}
              transition={{ duration: 0.3 }}
              className="bg-white dark:bg-gray-800 rounded-2xl shadow-book overflow-hidden border border-amber-900/10 dark:border-gray-700"
            >
              <div className="grid md:grid-cols-2 gap-8 p-6 sm:p-8 md:p-10">
                {/* Left: Emblem, Basic Info & Quote */}
                <div className="text-center md:text-left">
                  <div
                    className="w-40 h-40 sm:w-48 sm:h-48 mx-auto md:mx-0 mb-6 rounded-full bg-gradient-to-br from-bitcoin-orange to-bitcoin-gold flex items-center justify-center text-7xl sm:text-8xl shadow-xl"
                    aria-hidden="true"
                  >
                    {currentFigure.icon || '👤'}
                  </div>

                  {/* Name */}
                  <h3 className="text-2xl sm:text-3xl font-bold text-historical-sepia dark:text-bitcoin-lightGold mb-1.5">
                    {currentFigure.name[lang]}
                  </h3>

                  {/* Role & Years */}
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 mb-5">
                    <p className="text-base sm:text-lg text-bitcoin-orange font-semibold">
                      {currentFigure.role[lang]}
                    </p>
                    <span className="text-historical-antique/50 dark:text-gray-500" aria-hidden="true">·</span>
                    <p className="text-sm sm:text-base text-historical-antique dark:text-gray-400">
                      {currentFigure.years}
                    </p>
                  </div>

                  {/* Quote */}
                  <div className="bg-historical-parchment dark:bg-gray-700/80 p-5 rounded-xl relative text-left">
                    <FaQuoteLeft className="text-bitcoin-orange opacity-30 text-2xl absolute top-4 left-4" aria-hidden="true" />
                    <p className="text-historical-sepia dark:text-gray-100 italic pt-6 leading-relaxed text-sm sm:text-base">
                      "{currentFigure.quote[lang]}"
                    </p>
                  </div>
                </div>

                {/* Right: Bio, Contributions & Related Chapters */}
                <div className="flex flex-col justify-between gap-6">
                  <div>
                    {/* Description */}
                    <div className="mb-6">
                      <h4 className="text-lg sm:text-xl font-bold text-historical-sepia dark:text-bitcoin-lightGold mb-2.5 flex items-center gap-2">
                        <span className="text-xl" aria-hidden="true">📜</span>
                        {lang === 'zh' ? '简介' : 'Biography'}
                      </h4>
                      <p className="text-historical-antique dark:text-gray-300 leading-relaxed">
                        {currentFigure.description[lang]}
                      </p>
                    </div>

                    {/* Contributions */}
                    <div>
                      <h4 className="text-lg sm:text-xl font-bold text-historical-sepia dark:text-bitcoin-lightGold mb-2.5 flex items-center gap-2">
                        <span className="text-xl" aria-hidden="true">🌟</span>
                        {lang === 'zh' ? '主要贡献' : 'Key Contributions'}
                      </h4>
                      <ul className="space-y-2">
                        {currentFigure.contributions[lang].map((contribution, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2.5 text-historical-antique dark:text-gray-300"
                          >
                            <span className="text-bitcoin-orange text-lg leading-snug flex-shrink-0" aria-hidden="true">•</span>
                            <span>{contribution}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Related Chapters — direct bridge into the story */}
                  {relatedChapters.length > 0 && (
                    <div className="pt-4 border-t border-gray-200 dark:border-gray-700">
                      <p className="text-xs font-semibold uppercase tracking-wider text-historical-antique dark:text-gray-400 mb-2.5">
                        {lang === 'zh' ? '相关章节' : 'Featured In'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {relatedChapters.map((chapter) => {
                          const href = getChapterUrl(chapter, lang);
                          if (!href) return null;
                          return (
                            <a
                              key={chapter.id}
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => onReadChapter?.(chapter.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium bg-amber-50 dark:bg-gray-700 text-historical-sepia dark:text-bitcoin-lightGold hover:bg-bitcoin-orange hover:text-white dark:hover:bg-bitcoin-orange dark:hover:text-white border border-amber-900/15 dark:border-gray-600 transition-colors focus-ring"
                            >
                              <FaBookOpen className="text-xs" aria-hidden="true" />
                              <span>{getChapterLabel(chapter, lang)}：{chapter.title[lang]}</span>
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </AnimatePresence>

          {/* Navigation Controls */}
          <div className="flex items-center justify-between md:justify-center gap-4 mt-6">
            <button
              type="button"
              onClick={prevFigure}
              aria-label={lang === 'zh' ? '上一位人物' : 'Previous figure'}
              className="md:absolute md:left-0 md:top-1/2 md:-translate-y-1/2 bg-white dark:bg-gray-700 hover:bg-bitcoin-orange text-historical-sepia dark:text-gray-200 hover:text-white rounded-full p-3.5 shadow-lg border border-amber-900/10 dark:border-gray-600 transition-all duration-200 z-10 focus-ring"
            >
              <FaChevronLeft className="text-base" />
            </button>

            <p className="text-sm font-medium text-historical-antique dark:text-gray-400">
              {currentIndex + 1} / {figures.length}
            </p>

            <button
              type="button"
              onClick={nextFigure}
              aria-label={lang === 'zh' ? '下一位人物' : 'Next figure'}
              className="md:absolute md:right-0 md:top-1/2 md:-translate-y-1/2 bg-white dark:bg-gray-700 hover:bg-bitcoin-orange text-historical-sepia dark:text-gray-200 hover:text-white rounded-full p-3.5 shadow-lg border border-amber-900/10 dark:border-gray-600 transition-all duration-200 z-10 focus-ring"
            >
              <FaChevronRight className="text-base" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};

export default FiguresGallery;
