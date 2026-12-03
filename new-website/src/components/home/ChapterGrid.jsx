import { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FaSearch, FaTimes, FaTrophy, FaChevronDown, FaChevronUp, FaArrowRight, FaCheck } from 'react-icons/fa';
import ChapterCard from './ChapterCard';
import { chapters, periods, getChaptersByPeriod } from '../../data/chapters';
import { getChapterUrl, getChapterLabel } from '../../utils/site';

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const ChapterGrid = ({
  lang = 'zh',
  markAsRead,
  toggleRead,
  resetProgress,
  isRead,
  readCount = 0,
  nextChapter = null,
  unlockedIds = [],
  unlockedCount = 0,
  totalAchievements = 0,
  allAchievements = [],
  isPeriodComplete,
  isBookmarked,
  bookmarkCount = 0,
  toggleBookmark,
}) => {
  const [selectedPeriod, setSelectedPeriod] = useState('all');
  const [filter, setFilter] = useState('all'); // 'all' | 'bookmarked' | 'unread' | 'read'
  const [searchQuery, setSearchQuery] = useState('');
  const [showAchievements, setShowAchievements] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const searchInputRef = useRef(null);

  // Keyboard shortcut: press '/' outside inputs to focus chapter search
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === '/' && !isTypingTarget(e.target) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = searchInputRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (rect.top >= -200 && rect.bottom <= window.innerHeight + 200) {
          e.preventDefault();
          el.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Auto-cancel destructive reset confirmation after 6 seconds so it never lingers
  useEffect(() => {
    if (!confirmingReset) return;
    const timer = setTimeout(() => setConfirmingReset(false), 6000);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setConfirmingReset(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [confirmingReset]);

  const periodCounts = useMemo(() => {
    const map = {};
    for (const p of periods) {
      map[p.id] = getChaptersByPeriod(p.id).length;
    }
    return map;
  }, []);

  const filteredChapters = useMemo(() => {
    let result = selectedPeriod === 'all' ? chapters : getChaptersByPeriod(selectedPeriod);
    if (filter === 'bookmarked') {
      result = result.filter((ch) => isBookmarked?.(ch.id));
    } else if (filter === 'unread') {
      result = result.filter((ch) => !isRead?.(ch.id));
    } else if (filter === 'read') {
      result = result.filter((ch) => isRead?.(ch.id));
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      result = result.filter((ch) => {
        const numMatch = String(ch.id) === q || `第${ch.id}章` === q || `ch${ch.id}` === q;
        const titleZh = ch.title.zh.toLowerCase();
        const titleEn = ch.title.en.toLowerCase();
        const summaryZh = ch.summary.zh.toLowerCase();
        const summaryEn = ch.summary.en.toLowerCase();
        const year = (ch.year || '').toLowerCase();
        return (
          numMatch ||
          titleZh.includes(q) ||
          titleEn.includes(q) ||
          summaryZh.includes(q) ||
          summaryEn.includes(q) ||
          year.includes(q)
        );
      });
    }
    return result;
  }, [selectedPeriod, filter, searchQuery, isRead, isBookmarked]);

  const percentage = Math.round((readCount / chapters.length) * 100);
  const unreadCount = Math.max(chapters.length - readCount, 0);
  const hasActiveFilter = selectedPeriod !== 'all' || filter !== 'all' || searchQuery.trim() !== '';

  // Only surface secondary status filters when they have meaningful items right now
  const statusOptions = useMemo(() => {
    const opts = [];
    if (bookmarkCount > 0 || filter === 'bookmarked') {
      opts.push({
        id: 'bookmarked',
        label: lang === 'zh' ? `收藏 (${bookmarkCount})` : `Bookmarked (${bookmarkCount})`,
      });
    }
    if ((readCount > 0 && unreadCount > 0) || filter === 'unread') {
      opts.push({
        id: 'unread',
        label: lang === 'zh' ? `未读 (${unreadCount})` : `Unread (${unreadCount})`,
      });
    }
    if (readCount > 0 || filter === 'read') {
      opts.push({
        id: 'read',
        label: lang === 'zh' ? `已读 (${readCount})` : `Read (${readCount})`,
      });
    }
    if (opts.length > 0) {
      opts.unshift({
        id: 'all',
        label: lang === 'zh' ? '全部状态' : 'All Status',
      });
    }
    return opts;
  }, [bookmarkCount, readCount, unreadCount, filter, lang]);

  const clearAllFilters = () => {
    setSelectedPeriod('all');
    setFilter('all');
    setSearchQuery('');
  };

  const handlePeriodClick = (periodId) => {
    // Pressing the already-selected period again smoothly returns to All
    setSelectedPeriod((prev) => (prev === periodId ? 'all' : periodId));
  };

  const handleConfirmReset = () => {
    setConfirmingReset(false);
    setShowAchievements(false);
    if (filter === 'read' || filter === 'unread') {
      setFilter('all');
    }
    resetProgress?.();
  };

  const unlockedSet = useMemo(() => new Set(unlockedIds), [unlockedIds]);

  const nextChapterHref = nextChapter ? getChapterUrl(nextChapter, lang) : null;

  return (
    <section className="py-20 px-4 sm:px-6 bg-warm-gradient dark:bg-none dark:bg-gray-900">
      <div className="max-w-7xl mx-auto">
        {/* Section Title */}
        <motion.div
          className="text-center mb-12"
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
        >
          <h2 className="section-title">
            {lang === 'zh' ? '📚 章节目录' : '📚 Chapters'}
          </h2>
          <p className="text-lg sm:text-xl text-historical-antique dark:text-gray-300 max-w-2xl mx-auto">
            {lang === 'zh'
              ? '穿越1976-2025年，重访比特币诞生前后的关键历史时刻'
              : 'Travel from 1976 to 2025 to revisit key moments before and after Bitcoin\'s birth'
            }
          </p>
        </motion.div>

        {/* Reading Stats Panel — only appears once user has read at least 1 chapter */}
        {readCount > 0 && (
          <motion.div
            className="mb-10 bg-white/90 dark:bg-gray-800/90 rounded-2xl p-5 sm:p-6 border border-bitcoin-orange/30 shadow-md"
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
          >
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center items-center">
              <div>
                <div className="text-2xl font-bold text-bitcoin-orange">{readCount}/{chapters.length}</div>
                <div className="text-xs text-historical-antique dark:text-gray-400">
                  {lang === 'zh' ? `已读 ${readCount} 章` : `${readCount} Read`}
                </div>
              </div>
              <div>
                <div className="text-2xl font-bold text-bitcoin-orange">{percentage}%</div>
                <div className="text-xs text-historical-antique dark:text-gray-400">
                  {lang === 'zh' ? '全书进度' : 'Progress'}
                </div>
              </div>
              <div>
                {allAchievements.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setShowAchievements((prev) => !prev)}
                    aria-expanded={showAchievements}
                    className="group inline-flex flex-col items-center px-3 py-1 rounded-xl hover:bg-amber-50 dark:hover:bg-gray-700 transition-colors focus-ring"
                  >
                    <span className="text-2xl font-bold text-bitcoin-orange inline-flex items-center gap-1.5">
                      <span>{unlockedCount}/{totalAchievements}</span>
                      {showAchievements ? (
                        <FaChevronUp className="text-xs opacity-75" aria-hidden="true" />
                      ) : (
                        <FaChevronDown className="text-xs opacity-75" aria-hidden="true" />
                      )}
                    </span>
                    <span className="text-xs text-historical-antique dark:text-gray-400 group-hover:text-bitcoin-orange transition-colors">
                      {lang === 'zh' ? '成就徽章（点开查看）' : 'Achievements (view)'}
                    </span>
                  </button>
                ) : (
                  <>
                    <div className="text-2xl font-bold text-bitcoin-orange">{unlockedCount}/{totalAchievements}</div>
                    <div className="text-xs text-historical-antique dark:text-gray-400">{lang === 'zh' ? '成就解锁' : 'Achievements'}</div>
                  </>
                )}
              </div>
              <div>
                <div className="text-2xl font-bold text-bitcoin-orange">
                  {chapters.reduce((sum, ch) => (isRead?.(ch.id) ? sum + (ch.readingTime || 0) : sum), 0)}
                </div>
                <div className="text-xs text-historical-antique dark:text-gray-400">{lang === 'zh' ? '已读分钟' : 'Min Read'}</div>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="mt-4 h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <motion.div
                className="h-full bg-gradient-to-r from-bitcoin-orange to-bitcoin-gold rounded-full"
                initial={{ width: 0 }}
                animate={{ width: `${percentage}%` }}
                transition={{ duration: 0.6, ease: 'easeOut' }}
              />
            </div>

            {/* Smart Resume + Safe 2-step Reset Bar */}
            <div className="mt-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                {nextChapter && nextChapterHref ? (
                  <a
                    href={nextChapterHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => markAsRead?.(nextChapter.id)}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-bitcoin-orange hover:text-[#d97706] focus-ring rounded"
                  >
                    <span>
                      {lang === 'zh'
                        ? `继续下一章：${getChapterLabel(nextChapter, lang)} · ${nextChapter.title.zh}`
                        : `Continue next: ${getChapterLabel(nextChapter, lang)} · ${nextChapter.title.en}`}
                    </span>
                    <FaArrowRight className="text-xs" aria-hidden="true" />
                  </a>
                ) : (
                  <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                    {lang === 'zh' ? '🎉 恭喜读完全书 39 章！' : '🎉 You\'ve completed all 39 chapters!'}
                  </span>
                )}
              </div>

              {resetProgress && (
                <div className="flex items-center gap-2 text-xs">
                  {!confirmingReset ? (
                    <button
                      type="button"
                      onClick={() => setConfirmingReset(true)}
                      className="text-gray-500 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition-colors focus-ring rounded px-1.5 py-0.5"
                    >
                      {lang === 'zh' ? '重置阅读进度' : 'Reset progress'}
                    </button>
                  ) : (
                    <div role="alertdialog" aria-label={lang === 'zh' ? '确认重置阅读进度' : 'Confirm reset progress'} className="flex items-center gap-2 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 rounded-lg px-3 py-1.5">
                      <span className="text-red-700 dark:text-red-300 font-medium">
                        {lang === 'zh' ? '清空全部已读记录？' : 'Clear all reading progress?'}
                      </span>
                      <button
                        type="button"
                        onClick={handleConfirmReset}
                        className="px-2.5 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white font-semibold focus-ring"
                      >
                        {lang === 'zh' ? '确认清空' : 'Clear'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingReset(false)}
                        className="px-2 py-0.5 rounded bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 focus-ring"
                      >
                        {lang === 'zh' ? '取消' : 'Cancel'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Expandable Achievements Drawer */}
            <AnimatePresence>
              {showAchievements && allAchievements.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.25 }}
                  className="overflow-hidden"
                >
                  <div className="mt-5 pt-5 border-t border-gray-200 dark:border-gray-700">
                    <div className="flex items-center gap-2 mb-3 text-sm font-semibold text-historical-sepia dark:text-bitcoin-lightGold">
                      <FaTrophy className="text-bitcoin-orange" aria-hidden="true" />
                      <span>
                        {lang === 'zh'
                          ? `成就徽章墙（已解锁 ${unlockedCount}/${totalAchievements}）`
                          : `Achievement Badges (${unlockedCount}/${totalAchievements} unlocked)`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                      {allAchievements.map((badge) => {
                        const isUnlocked = unlockedSet.has(badge.id);
                        return (
                          <div
                            key={badge.id}
                            className={`rounded-xl p-3 border text-left transition-colors ${
                              isUnlocked
                                ? 'bg-amber-50/90 dark:bg-amber-950/30 border-bitcoin-orange/50'
                                : 'bg-gray-50 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700/80 opacity-65'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xl" aria-hidden="true">{badge.icon}</span>
                              {isUnlocked && (
                                <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  <FaCheck className="text-[9px]" aria-hidden="true" />
                                  {lang === 'zh' ? '已达成' : 'Earned'}
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-bold text-historical-sepia dark:text-gray-100">
                              {badge.name[lang]}
                            </p>
                            {badge.description && (
                              <p className="text-[11px] text-historical-antique dark:text-gray-400 mt-0.5 leading-snug">
                                {badge.description[lang]}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}

        {/* Instant Search Bar */}
        <div className="max-w-xl mx-auto mb-6">
          <div className="relative">
            <FaSearch
              className="absolute left-4 top-1/2 -translate-y-1/2 text-historical-antique/70 dark:text-gray-400 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearchQuery('');
                  e.currentTarget.blur();
                }
              }}
              placeholder={
                lang === 'zh'
                  ? '搜索章节标题、年份或关键词（如 Mt.Gox、闪电、2017）…'
                  : 'Search chapters, years, or topics (e.g. Mt.Gox, ETF, 2017)…'
              }
              aria-label={lang === 'zh' ? '搜索章节' : 'Search chapters'}
              className="w-full pl-11 pr-10 py-3 rounded-xl bg-white dark:bg-gray-800 text-historical-sepia dark:text-gray-100 placeholder:text-historical-antique/60 dark:placeholder:text-gray-500 border border-amber-900/15 dark:border-gray-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-bitcoin-orange"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={lang === 'zh' ? '清除搜索' : 'Clear search'}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 focus-ring"
              >
                <FaTimes className="text-sm" />
              </button>
            )}
          </div>
        </div>

        {/* Period Filter */}
        <motion.div
          className="flex flex-wrap justify-center gap-2 sm:gap-2.5 mb-5"
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
        >
          <button
            type="button"
            onClick={() => setSelectedPeriod('all')}
            aria-pressed={selectedPeriod === 'all'}
            className={`px-4 sm:px-5 py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 focus-ring ${
              selectedPeriod === 'all'
                ? 'bg-bitcoin-orange text-white shadow-md'
                : 'bg-white dark:bg-gray-800 text-historical-sepia dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-gray-700 shadow-sm border border-amber-900/10 dark:border-gray-700'
            }`}
          >
            {lang === 'zh' ? '全部' : 'All'}
            <span className="ml-1.5 text-xs opacity-80">{chapters.length}</span>
          </button>
          {periods.map((period) => {
            const active = selectedPeriod === period.id;
            return (
              <button
                key={period.id}
                type="button"
                onClick={() => handlePeriodClick(period.id)}
                aria-pressed={active}
                className={`px-4 sm:px-5 py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 focus-ring ${
                  active
                    ? 'bg-bitcoin-orange text-white shadow-md'
                    : 'bg-white dark:bg-gray-800 text-historical-sepia dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-gray-700 shadow-sm border border-amber-900/10 dark:border-gray-700'
                }`}
              >
                {period.name[lang]}
                {period.years && (
                  <span className="ml-1.5 text-xs opacity-75 hidden sm:inline">({period.years})</span>
                )}
                <span className="ml-1.5 text-xs opacity-75">{periodCounts[period.id]}</span>
                {isPeriodComplete?.(period.id) && (
                  <span className="ml-1 text-emerald-300" aria-label={lang === 'zh' ? '已读完' : 'Completed'}>
                    ✓
                  </span>
                )}
              </button>
            );
          })}
        </motion.div>

        {/* Contextual Status Filter — hidden when user has 0 bookmarks & 0 read chapters */}
        {statusOptions.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2 mb-8">
            {statusOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter((prev) => (prev === opt.id && opt.id !== 'all' ? 'all' : opt.id))}
                aria-pressed={filter === opt.id}
                className={`px-4 py-1.5 rounded-full text-sm font-medium transition-all focus-ring ${
                  filter === opt.id
                    ? 'bg-bitcoin-orange text-white shadow-sm'
                    : 'bg-white/80 dark:bg-gray-800 text-historical-sepia dark:text-gray-300 hover:bg-amber-50 dark:hover:bg-gray-700 border border-amber-900/10 dark:border-gray-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* Active Filter Summary Bar — appears only when filtering/searching */}
        {hasActiveFilter && (
          <div className="flex flex-wrap items-center justify-between gap-2 mb-6 px-4 py-2.5 rounded-xl bg-white/80 dark:bg-gray-800/80 border border-amber-900/10 dark:border-gray-700 text-sm">
            <span className="text-historical-sepia dark:text-gray-200">
              {lang === 'zh'
                ? `当前显示 ${filteredChapters.length} / ${chapters.length} 章`
                : `Showing ${filteredChapters.length} of ${chapters.length} chapters`}
              {selectedPeriod !== 'all' && ` · ${periods.find((p) => p.id === selectedPeriod)?.name[lang]}`}
            </span>
            <button
              type="button"
              onClick={clearAllFilters}
              className="text-bitcoin-orange hover:underline font-semibold focus-ring rounded"
            >
              {lang === 'zh' ? '恢复全部章节' : 'Reset filters'}
            </button>
          </div>
        )}

        {/* Chapters Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 mt-8">
          {filteredChapters.map((chapter, index) => (
            <ChapterCard
              key={chapter.id}
              chapter={chapter}
              lang={lang}
              index={index}
              markAsRead={markAsRead}
              toggleRead={toggleRead}
              isRead={isRead?.(chapter.id)}
              isBookmarked={isBookmarked?.(chapter.id)}
              toggleBookmark={toggleBookmark}
            />
          ))}
        </div>

        {/* Empty State with immediate recovery action */}
        {filteredChapters.length === 0 && (
          <div className="text-center py-14 px-4 bg-white/70 dark:bg-gray-800/70 rounded-2xl border border-amber-900/10 dark:border-gray-700 mt-4">
            <p className="text-lg font-medium text-historical-sepia dark:text-gray-200 mb-2">
              {searchQuery.trim()
                ? (lang === 'zh' ? `没有找到包含「${searchQuery.trim()}」的章节` : `No chapters match "${searchQuery.trim()}"`)
                : filter === 'bookmarked'
                  ? (lang === 'zh' ? '当前范围内还没有收藏的章节' : 'No bookmarked chapters in this view')
                  : filter === 'unread'
                    ? (lang === 'zh' ? '当前范围的章节已经全部读完！' : 'All chapters in this view are read!')
                    : (lang === 'zh' ? '当前范围还没有已读章节' : 'No read chapters in this view')
              }
            </p>
            <button
              type="button"
              onClick={clearAllFilters}
              className="mt-3 btn-primary text-sm px-5 py-2 focus-ring"
            >
              {lang === 'zh' ? '查看全部 39 章' : 'Show all 39 chapters'}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};

export default ChapterGrid;
