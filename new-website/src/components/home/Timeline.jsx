import { useState, useMemo } from 'react';
import { motion } from 'framer-motion';
import { FaArrowRight, FaChevronDown, FaChevronUp } from 'react-icons/fa';
import { timelineEvents, categories } from '../../data/timeline';
import { getChapterById } from '../../data/chapters';
import { getChapterUrl, getChapterLabel } from '../../utils/site';

const Timeline = ({ lang = 'zh', onReadChapter }) => {
  const [showAll, setShowAll] = useState(false);

  const criticalEvents = useMemo(
    () => timelineEvents.filter((event) => event.importance === 'critical'),
    []
  );

  const visibleEvents = showAll ? timelineEvents : criticalEvents;

  const content = {
    zh: {
      title: '⏳ 历史时间轴',
      subtitle: '从哈耶克的预言到比特币的崛起，见证货币革命的每一个里程碑',
      listLabel: '历史事件列表',
      keyTab: `关键转折点 (${criticalEvents.length})`,
      allTab: `全部节点 (${timelineEvents.length})`,
      expandBtn: `展开全部 ${timelineEvents.length} 个历史节点`,
      collapseBtn: `收起为 ${criticalEvents.length} 个关键转折点`,
      readChapter: '阅读相关章节',
      criticalBadge: '关键转折',
    },
    en: {
      title: '⏳ Historical Timeline',
      subtitle: 'From Hayek\'s prophecy to Bitcoin\'s rise, witness every milestone of the monetary revolution',
      listLabel: 'Historical events list',
      keyTab: `Key Turning Points (${criticalEvents.length})`,
      allTab: `All Events (${timelineEvents.length})`,
      expandBtn: `Show all ${timelineEvents.length} milestones`,
      collapseBtn: `Show ${criticalEvents.length} key turning points`,
      readChapter: 'Read chapter',
      criticalBadge: 'Turning Point',
    },
  };

  const t = content[lang];

  return (
    <section className="py-20 px-4 sm:px-6 bg-gradient-to-br from-historical-sepia via-[#5e3a18] to-[#3f260f] dark:from-gray-900 dark:via-[#1e1710] dark:to-gray-900 text-white relative overflow-hidden">
      {/* Background pattern */}
      <div className="absolute inset-0 bg-book-pattern opacity-10" aria-hidden="true" />

      <div className="max-w-6xl mx-auto relative z-10">
        {/* Section Title */}
        <motion.div
          className="text-center mb-12"
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
        >
          <h2 className="text-4xl md:text-5xl font-bold mb-4 text-bitcoin-lightGold">
            {t.title}
          </h2>
          <p className="text-lg sm:text-xl text-historical-parchment/90 max-w-2xl mx-auto mb-8">
            {t.subtitle}
          </p>

          {/* Clear reversible view switcher */}
          <div
            role="group"
            aria-label={lang === 'zh' ? '时间轴显示范围' : 'Timeline scope'}
            className="inline-flex items-center gap-1 p-1 rounded-full bg-black/35 border border-bitcoin-gold/30"
          >
            <button
              type="button"
              onClick={() => setShowAll(false)}
              aria-pressed={!showAll}
              className={`px-4 py-2 rounded-full text-sm font-semibold transition-all focus-ring ${
                !showAll
                  ? 'bg-bitcoin-orange text-white shadow'
                  : 'text-historical-parchment/85 hover:text-white'
              }`}
            >
              {t.keyTab}
            </button>
            <button
              type="button"
              onClick={() => setShowAll(true)}
              aria-pressed={showAll}
              className={`px-4 py-2 rounded-full text-sm font-semibold transition-all focus-ring ${
                showAll
                  ? 'bg-bitcoin-orange text-white shadow'
                  : 'text-historical-parchment/85 hover:text-white'
              }`}
            >
              {t.allTab}
            </button>
          </div>
        </motion.div>

        {/* Timeline */}
        <div className="relative" role="list" aria-label={t.listLabel}>
          {/* Center line */}
          <div className="absolute left-1/2 transform -translate-x-1/2 w-1 h-full bg-gradient-to-b from-bitcoin-gold via-bitcoin-orange to-bitcoin-darkGold opacity-30 hidden md:block" aria-hidden="true" />
          {/* Mobile left line */}
          <div className="absolute left-4 w-1 h-full bg-gradient-to-b from-bitcoin-gold via-bitcoin-orange to-bitcoin-darkGold opacity-30 md:hidden" aria-hidden="true" />

          {/* Events */}
          {visibleEvents.map((event, index) => {
            const isLeft = index % 2 === 0;
            const chapter = event.chapterId != null ? getChapterById(event.chapterId) : null;
            const chapterHref = chapter ? getChapterUrl(chapter, lang) : null;

            return (
              <motion.div
                key={`${event.date}-${event.title.en}`}
                role="listitem"
                className={`relative mb-8 md:mb-10 flex items-center ${
                  isLeft ? 'md:justify-start' : 'md:justify-end'
                } justify-start`}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: Math.min(index * 0.04, 0.25) }}
              >
                {/* Content */}
                <div
                  className={`w-[calc(100%-2.5rem)] ml-10 md:ml-0 md:w-5/12 ${
                    isLeft ? 'md:text-right md:pr-10' : 'md:text-left md:pl-10'
                  } text-left`}
                >
                  <div className="bg-black/55 backdrop-blur-sm p-4 md:p-5 rounded-xl shadow-xl border border-bitcoin-gold/35 hover:border-bitcoin-gold/80 transition-all duration-200">
                    {/* Date + Category */}
                    <div className={`flex items-center gap-2 flex-wrap mb-2 ${isLeft ? 'md:justify-end' : 'md:justify-start'}`}>
                      <span className="text-bitcoin-gold font-bold text-base md:text-lg">
                        {event.date}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-white/15 text-white border border-white/20">
                        {categories[event.category]?.[lang]}
                      </span>
                      {showAll && event.importance === 'critical' && (
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-bitcoin-orange/90 text-white">
                          {t.criticalBadge}
                        </span>
                      )}
                    </div>

                    {/* Title */}
                    <h3 className="text-lg md:text-xl font-bold mb-1.5 text-white">
                      {event.title[lang]}
                    </h3>

                    {/* Description */}
                    <p className="text-sm text-white/85 leading-relaxed">
                      {event.description[lang]}
                    </p>

                    {/* Direct jump to corresponding chapter */}
                    {chapter && chapterHref && (
                      <div className={`mt-3 flex ${isLeft ? 'md:justify-end' : 'md:justify-start'}`}>
                        <a
                          href={chapterHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => onReadChapter?.(chapter.id)}
                          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-bitcoin-gold hover:text-white transition-colors focus-ring rounded"
                        >
                          <span>{t.readChapter} · {getChapterLabel(chapter, lang)}</span>
                          <FaArrowRight className="text-[11px]" aria-hidden="true" />
                        </a>
                      </div>
                    )}
                  </div>
                </div>

                {/* Timeline dot */}
                <div
                  aria-hidden="true"
                  className="absolute left-4 md:left-1/2 transform -translate-x-1/2"
                >
                  <div
                    className={`rounded-full shadow-lg border-2 border-white/60 ${
                      event.importance === 'critical'
                        ? 'w-4 h-4 md:w-5 md:h-5 bg-bitcoin-orange'
                        : event.importance === 'high'
                        ? 'w-3.5 h-3.5 md:w-4 md:h-4 bg-bitcoin-gold'
                        : 'w-3 h-3 bg-bitcoin-darkGold'
                    }`}
                  />
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Bottom Expand / Collapse Action */}
        <div className="mt-10 text-center">
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            aria-expanded={showAll}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-full font-semibold text-sm bg-white/15 hover:bg-bitcoin-orange text-white border border-white/25 hover:border-bitcoin-orange transition-all focus-ring"
          >
            {showAll ? (
              <>
                <FaChevronUp className="text-xs" aria-hidden="true" />
                <span>{t.collapseBtn}</span>
              </>
            ) : (
              <>
                <FaChevronDown className="text-xs" aria-hidden="true" />
                <span>{t.expandBtn}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
};

export default Timeline;
