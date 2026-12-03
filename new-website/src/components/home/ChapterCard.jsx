import { useState, memo } from 'react';
import { motion } from 'framer-motion';
import { FaBookmark, FaRegBookmark, FaCheck } from 'react-icons/fa';
import { ShareButton } from '../common/ShareButtons';
import {
  getChapterUrl,
  getChapterImageSources,
  getChapterLabel,
} from '../../utils/site';

const ChapterCard = memo(({
  chapter,
  lang = 'zh',
  index,
  markAsRead,
  toggleRead,
  isRead = false,
  isBookmarked = false,
  toggleBookmark,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const chapterUrl = getChapterUrl(chapter, lang);
  const isAvailable = chapterUrl != null;
  const imageSources = getChapterImageSources(chapter);
  const showIllustration = imageSources && !imgFailed;
  const chapterLabel = getChapterLabel(chapter, lang);

  const handleOpenChapter = () => {
    if (!isAvailable) return;
    markAsRead?.(chapter.id);
  };

  const handleToggleRead = (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleRead?.(chapter.id);
  };

  const handleToggleBookmark = (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleBookmark?.(chapter.id);
  };

  return (
    <motion.article
      aria-label={`${lang === 'zh' ? '第' : 'Chapter '}${chapter.id}${lang === 'zh' ? '章：' : ': '}${chapter.title[lang]}`}
      className={`chapter-card group relative flex flex-col${!isAvailable ? ' opacity-75' : ''}`}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ delay: Math.min(index * 0.03, 0.2), duration: 0.35 }}
      whileHover={isAvailable ? { y: -4 } : undefined}
    >
      {/* Cover Header — isolated overflow-hidden so dropdown share menu above is NEVER clipped */}
      <div className="relative h-44 sm:h-48 rounded-t-xl overflow-hidden bg-gradient-to-br from-bitcoin-orange to-bitcoin-gold">
        {showIllustration ? (
          <picture>
            <source srcSet={imageSources.webp} type="image/webp" />
            <img
              src={imageSources.png}
              alt={chapter.title[lang]}
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          </picture>
        ) : (
          <div className="w-full h-full flex items-center justify-center" aria-hidden="true">
            <span className="text-7xl opacity-35 transition-transform duration-300 group-hover:scale-110">
              {chapter.icon}
            </span>
          </div>
        )}

        {/* Legibility scrim for metadata badges */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/50 to-transparent pointer-events-none"
        />

        {/* Top-left: Chapter number + Year */}
        <div className="absolute top-3 left-3 flex items-center gap-1.5 flex-wrap max-w-[calc(100%-6.5rem)] pointer-events-none">
          <span className="bg-black/65 backdrop-blur-sm text-white px-2.5 py-1 rounded-full text-xs font-semibold">
            {chapterLabel}
          </span>
          {chapter.year && (
            <span className="bg-white/90 dark:bg-gray-900/85 text-historical-sepia dark:text-gray-100 px-2.5 py-1 rounded-full text-xs font-semibold">
              {chapter.year}
            </span>
          )}
        </div>

        {/* Bottom-left: Reading time */}
        {chapter.readingTime && (
          <span className="absolute bottom-3 left-3 bg-black/60 backdrop-blur-sm text-white/95 px-2.5 py-0.5 rounded-full text-xs pointer-events-none">
            {chapter.readingTime} {lang === 'zh' ? '分钟' : 'min'}
          </span>
        )}
      </div>

      {/* Top-right Action Bar — sibling outside overflow-hidden so Share popover never clips or gets blocked */}
      <div
        className="absolute top-3 right-3 z-20 flex items-center gap-1.5"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {toggleBookmark && (
          <button
            type="button"
            onClick={handleToggleBookmark}
            aria-pressed={isBookmarked}
            aria-label={lang === 'zh' ? (isBookmarked ? '取消收藏' : '收藏') : (isBookmarked ? 'Remove bookmark' : 'Bookmark')}
            title={lang === 'zh' ? (isBookmarked ? '取消收藏' : '收藏本章') : (isBookmarked ? 'Remove bookmark' : 'Bookmark chapter')}
            className={`w-9 h-9 flex items-center justify-center rounded-full shadow-sm transition-all duration-200 focus-ring ${
              isBookmarked
                ? 'bg-bitcoin-orange text-white'
                : 'bg-white/90 dark:bg-gray-900/85 text-gray-700 dark:text-gray-200 hover:text-bitcoin-orange dark:hover:text-bitcoin-orange hover:bg-white dark:hover:bg-gray-900'
            }`}
          >
            {isBookmarked ? <FaBookmark className="text-xs" /> : <FaRegBookmark className="text-xs" />}
          </button>
        )}
        {isAvailable && (
          <ShareButton
            url={chapterUrl}
            title={chapter.title[lang]}
            lang={lang}
          />
        )}
      </div>

      {/* Body */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-historical-sepia dark:text-bitcoin-lightGold mb-2 line-clamp-2">
            {isAvailable ? (
              <a
                href={chapterUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleOpenChapter}
                className="text-inherit hover:text-bitcoin-orange dark:hover:text-bitcoin-gold transition-colors focus-ring rounded after:content-[''] after:absolute after:inset-0 after:z-10"
              >
                {chapter.title[lang]}
              </a>
            ) : (
              <span>{chapter.title[lang]}</span>
            )}
          </h3>

          <p className="text-historical-antique dark:text-gray-300 text-xs sm:text-sm leading-relaxed line-clamp-2 sm:line-clamp-3">
            {chapter.summary[lang]}
          </p>
        </div>

        {/* Footer Action Row */}
        <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-700/80 flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center font-semibold text-xs sm:text-sm ${
              isAvailable
                ? 'text-bitcoin-orange group-hover:translate-x-0.5 transition-transform'
                : 'text-gray-400 dark:text-gray-500'
            }`}
          >
            {isAvailable ? (
              <>
                <span>
                  {isRead
                    ? (lang === 'zh' ? '再读一遍' : 'Read Again')
                    : (lang === 'zh' ? '阅读本章' : 'Read Chapter')}
                </span>
                <svg className="w-3.5 h-3.5 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </>
            ) : (
              <span>{lang === 'zh' ? '翻译中' : 'Coming Soon'}</span>
            )}
          </span>

          {/* Reversible Read Status Toggle */}
          {toggleRead ? (
            <button
              type="button"
              onClick={handleToggleRead}
              aria-pressed={isRead}
              title={
                isRead
                  ? (lang === 'zh' ? '点击取消已读' : 'Click to mark unread')
                  : (lang === 'zh' ? '手动标记为已读' : 'Mark as read')
              }
              className={`relative z-20 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors focus-ring ${
                isRead
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-900/40 dark:hover:text-emerald-300'
              }`}
            >
              {isRead ? (
                <>
                  <FaCheck className="text-[10px]" aria-hidden="true" />
                  <span>{lang === 'zh' ? '已读' : 'Read'}</span>
                </>
              ) : (
                <span>{lang === 'zh' ? '标为已读' : 'Mark Read'}</span>
              )}
            </button>
          ) : (
            isRead && (
              <span className="inline-flex items-center gap-1 bg-emerald-600 text-white px-2.5 py-1 rounded-full text-xs font-semibold">
                <FaCheck className="text-[10px]" aria-hidden="true" />
                <span>{lang === 'zh' ? '已读' : 'Read'}</span>
              </span>
            )
          )}
        </div>
      </div>

      {/* Bottom accent bar */}
      <div
        aria-hidden="true"
        className={`h-1 rounded-b-xl transition-all duration-300 ${
          isRead
            ? 'bg-emerald-500'
            : 'bg-gradient-to-r from-bitcoin-orange via-bitcoin-gold to-bitcoin-darkGold'
        }`}
      />
    </motion.article>
  );
});

export default ChapterCard;
