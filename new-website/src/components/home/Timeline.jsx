import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  FaArrowRight,
  FaChevronDown,
  FaChevronUp,
  FaCube,
  FaCopy,
  FaCheck,
  FaExternalLinkAlt,
  FaCode,
  FaMicroscope,
  FaKeyboard,
  FaUndo,
} from 'react-icons/fa';
import {
  timelineEvents,
  timelineEras,
  categories,
  getArtifactEvents,
} from '../../data/timeline';
import { getChapterById } from '../../data/chapters';
import { copyToClipboard, getChapterUrl, getChapterLabel } from '../../utils/site';
import {
  decodeCoinbaseHex,
  decodeHexToAscii,
  formatBlockHeight,
  formatHashShort,
  isSafeExplorerUrl,
} from '../../utils/onChainArtifact';

const CATEGORY_ORDER = [
  'milestone',
  'technology',
  'theory',
  'community',
  'business',
  'price',
  'economic',
  'regulation',
  'crisis',
  'institutional',
];

const ArtifactInspector = ({
  artifact,
  lang,
  isLeft,
  expanded,
  onToggle,
}) => {
  const [showRawHex, setShowRawHex] = useState(false);
  const [copiedKey, setCopiedKey] = useState(null);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => clearTimeout(copyTimerRef.current);
  }, []);

  const primaryHash = artifact.txid || artifact.blockHash;
  const primaryLabel = artifact.txid
    ? (lang === 'zh' ? '交易哈希 (TxID)' : 'Transaction ID (TxID)')
    : (lang === 'zh' ? '区块哈希 (Block Hash)' : 'Block Hash');
  const showSecondaryBlockHash = Boolean(
    artifact.txid && artifact.blockHash && artifact.blockHash !== artifact.txid
  );
  const blockHashLabel = lang === 'zh' ? '区块哈希 (Block Hash)' : 'Block Hash';

  const decodedLive = useMemo(
    () => (artifact.rawHex ? decodeHexToAscii(artifact.rawHex) : ''),
    [artifact.rawHex]
  );

  const coinbaseMeta = useMemo(
    () => (artifact.rawHex && artifact.kind === 'coinbase' ? decodeCoinbaseHex(artifact.rawHex) : null),
    [artifact.rawHex, artifact.kind]
  );

  const hasVerifiedBip34 =
    coinbaseMeta?.ok &&
    coinbaseMeta.bip34Height !== null &&
    coinbaseMeta.bip34Height === artifact.blockHeight;

  const safeExplorerUrl = isSafeExplorerUrl(artifact.explorerUrl) ? artifact.explorerUrl : null;

  const handleCopy = useCallback(async (text, key) => {
    const ok = await copyToClipboard(text);
    if (!ok) return;
    setCopiedKey(key);
    clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2000);
  }, []);

  const labels = lang === 'zh'
    ? {
        badge: `链上文物 · 区块 ${formatBlockHeight(artifact.blockHeight)}`,
        hide: '收起链上证据',
        inspect: '检验链上原件',
        copy: '复制',
        copied: '已复制',
        decodedTab: 'UTF-8 / ASCII 解码',
        hexTab: '原始 Hex 字节',
        decodedPrefix: '解码',
        blockLabel: '区块',
        coinbaseLabel: artifact.kind === 'coinbase' ? 'Coinbase 铭文' : 'OP_RETURN 铭文',
        bip34Verified: `BIP34 高度校验 ${formatBlockHeight(artifact.blockHeight)} ✓`,
        verifyLink: '在 mempool.space 验证',
      }
    : {
        badge: `On-Chain Artifact · Block ${formatBlockHeight(artifact.blockHeight)}`,
        hide: 'Hide proof',
        inspect: 'Inspect artifact',
        copy: 'Copy',
        copied: 'Copied',
        decodedTab: 'Decoded UTF-8 / ASCII',
        hexTab: 'Raw Hex Bytes',
        decodedPrefix: 'Decoded',
        blockLabel: 'Block',
        coinbaseLabel: artifact.kind === 'coinbase' ? 'Coinbase Inscription' : 'OP_RETURN Inscription',
        bip34Verified: `BIP34 Height ${formatBlockHeight(artifact.blockHeight)} ✓`,
        verifyLink: 'Verify on mempool.space',
      };

  return (
    <div className="mt-3 pt-3 border-t border-bitcoin-gold/20 text-left">
      <div className={`flex items-center gap-2 flex-wrap ${isLeft ? 'md:justify-end' : 'md:justify-start'}`}>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-bitcoin-orange/15 hover:bg-bitcoin-orange/30 text-bitcoin-lightGold border border-bitcoin-gold/40 transition-colors focus-ring text-left"
        >
          <FaCube className="text-[11px] text-bitcoin-orange shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">{labels.badge}</span>
          <span className="text-[10px] opacity-80 whitespace-nowrap">
            {expanded ? `· ${labels.hide}` : `· ${labels.inspect}`}
          </span>
        </button>
      </div>

      {expanded && (
        <div
          data-testid={`artifact-panel-${artifact.blockHeight}`}
          className="mt-2.5 p-3 rounded-lg bg-black/55 border border-bitcoin-gold/30 text-left space-y-2.5"
        >
          {/* Historical Fact */}
          <p className="text-xs text-historical-parchment/90 leading-relaxed">
            {artifact.fact[lang]}
          </p>

          {/* Primary Hash / TxID */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] uppercase tracking-wider text-bitcoin-gold/90 font-semibold">
                {primaryLabel}
              </span>
              <button
                type="button"
                onClick={() => handleCopy(primaryHash, 'hash')}
                aria-label={`${labels.copy} ${primaryLabel}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-white/10 hover:bg-white/20 text-white transition-colors focus-ring"
              >
                {copiedKey === 'hash' ? (
                  <>
                    <FaCheck className="text-[10px] text-emerald-400" aria-hidden="true" />
                    <span>{labels.copied}</span>
                  </>
                ) : (
                  <>
                    <FaCopy className="text-[10px]" aria-hidden="true" />
                    <span>{labels.copy}</span>
                  </>
                )}
              </button>
            </div>
            <code
              title={primaryHash}
              className="block font-mono text-[11px] text-amber-100/95 bg-black/50 px-2.5 py-1.5 rounded border border-white/10 break-all select-all"
            >
              <span className="hidden sm:inline">{primaryHash}</span>
              <span className="sm:hidden">{formatHashShort(primaryHash)}</span>
            </code>
          </div>

          {/* Secondary Block Hash when both TxID and Block Hash exist */}
          {showSecondaryBlockHash && (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] uppercase tracking-wider text-bitcoin-gold/90 font-semibold">
                  {blockHashLabel}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(artifact.blockHash, 'blockHash')}
                  aria-label={`${labels.copy} ${blockHashLabel}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-white/10 hover:bg-white/20 text-white transition-colors focus-ring"
                >
                  {copiedKey === 'blockHash' ? (
                    <>
                      <FaCheck className="text-[10px] text-emerald-400" aria-hidden="true" />
                      <span>{labels.copied}</span>
                    </>
                  ) : (
                    <>
                      <FaCopy className="text-[10px]" aria-hidden="true" />
                      <span>{labels.copy}</span>
                    </>
                  )}
                </button>
              </div>
              <code
                title={artifact.blockHash}
                className="block font-mono text-[11px] text-amber-100/85 bg-black/50 px-2.5 py-1.5 rounded border border-white/10 break-all select-all"
              >
                <span className="hidden sm:inline">{artifact.blockHash}</span>
                <span className="sm:hidden">{formatHashShort(artifact.blockHash)}</span>
              </code>
            </div>
          )}

          {/* Interactive Hex <-> Decoded ASCII Toggle */}
          {artifact.rawHex && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 text-[11px] uppercase tracking-wider text-bitcoin-gold/90 font-semibold">
                  <FaCode className="text-[11px]" aria-hidden="true" />
                  <span>{labels.coinbaseLabel}</span>
                </span>
                <div className="inline-flex rounded bg-white/10 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setShowRawHex(false)}
                    aria-pressed={!showRawHex}
                    className={`px-2 py-0.5 rounded transition-colors ${
                      !showRawHex
                        ? 'bg-bitcoin-orange text-white font-semibold'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    {labels.decodedTab}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRawHex(true)}
                    aria-pressed={showRawHex}
                    className={`px-2 py-0.5 rounded transition-colors ${
                      showRawHex
                        ? 'bg-bitcoin-orange text-white font-semibold'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    {labels.hexTab}
                  </button>
                </div>
              </div>

              {showRawHex ? (
                <code
                  data-testid={`artifact-raw-hex-${artifact.blockHeight}`}
                  className="block font-mono text-[11px] text-amber-200/90 bg-black/60 px-2.5 py-2 rounded border border-bitcoin-gold/25 break-all select-all leading-relaxed"
                >
                  {artifact.rawHex}
                </code>
              ) : (
                <div
                  data-testid={`artifact-decoded-${artifact.blockHeight}`}
                  className="bg-black/60 px-2.5 py-2 rounded border border-bitcoin-gold/25 space-y-1"
                >
                  <p className="font-mono text-xs text-bitcoin-lightGold leading-relaxed">
                    &ldquo;{artifact.decodedMessage}&rdquo;
                  </p>
                  <p className="font-mono text-[10px] text-white/55 break-all">
                    {labels.decodedPrefix}: {decodedLive}
                  </p>
                  {hasVerifiedBip34 && (
                    <p className="font-mono text-[10px] text-emerald-300/90">
                      {labels.bip34Verified}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Explorer Link */}
          <div className="pt-0.5 flex items-center justify-between gap-2 flex-wrap">
            <span className="font-mono text-[11px] text-white/60">
              {labels.blockLabel} {formatBlockHeight(artifact.blockHeight)}
            </span>
            {safeExplorerUrl && (
              <a
                href={safeExplorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-bitcoin-lightGold hover:text-white transition-colors focus-ring rounded"
              >
                <span>{labels.verifyLink}</span>
                <FaExternalLinkAlt className="text-[10px]" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const Timeline = ({ lang: rawLang = 'zh', setLang, onReadChapter, onInspectInLab }) => {
  const lang = rawLang === 'en' ? 'en' : 'zh';
  const [viewMode, setViewMode] = useState('key');
  const [selectedEra, setSelectedEra] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [expandedArtifacts, setExpandedArtifacts] = useState({});
  const cardRefs = useRef([]);

  const criticalEvents = useMemo(
    () => timelineEvents.filter((event) => event.importance === 'critical'),
    []
  );

  const artifactEvents = useMemo(() => getArtifactEvents(), []);

  const hasDimensionFilter = selectedEra !== 'all' || selectedCategory !== 'all';

  // Base pool respects explicit artifact view, or expands to full timeline whenever era/category is actively filtered
  const filterPool = useMemo(() => {
    if (viewMode === 'artifacts') return artifactEvents;
    if (viewMode === 'all' || hasDimensionFilter) return timelineEvents;
    return criticalEvents;
  }, [viewMode, hasDimensionFilter, artifactEvents, criticalEvents]);

  const eraCounts = useMemo(() => {
    const base = viewMode === 'artifacts' ? artifactEvents : timelineEvents;
    const map = {};
    for (const era of timelineEras) {
      map[era.id] = base.filter(
        (ev) => ev.era === era.id && (selectedCategory === 'all' || ev.category === selectedCategory)
      ).length;
    }
    return map;
  }, [viewMode, artifactEvents, selectedCategory]);

  const categoryCounts = useMemo(() => {
    const base = viewMode === 'artifacts' ? artifactEvents : timelineEvents;
    const map = {};
    for (const catId of CATEGORY_ORDER) {
      map[catId] = base.filter(
        (ev) => ev.category === catId && (selectedEra === 'all' || ev.era === selectedEra)
      ).length;
    }
    return map;
  }, [viewMode, artifactEvents, selectedEra]);

  const visibleEvents = useMemo(() => {
    return filterPool.filter((event) => {
      if (selectedEra !== 'all' && event.era !== selectedEra) return false;
      if (selectedCategory !== 'all' && event.category !== selectedCategory) return false;
      return true;
    });
  }, [filterPool, selectedEra, selectedCategory]);

  const showAll = viewMode === 'all' && !hasDimensionFilter;

  const isArtifactExpanded = useCallback(
    (blockHeight) => {
      if (blockHeight in expandedArtifacts) {
        return expandedArtifacts[blockHeight];
      }
      return viewMode === 'artifacts';
    },
    [expandedArtifacts, viewMode]
  );

  const toggleArtifactExpanded = useCallback(
    (blockHeight) => {
      setExpandedArtifacts((prev) => {
        const current = blockHeight in prev ? prev[blockHeight] : viewMode === 'artifacts';
        return { ...prev, [blockHeight]: !current };
      });
    },
    [viewMode]
  );

  const handleViewModeChange = (nextMode) => {
    setViewMode(nextMode);
    setExpandedArtifacts({});
    if (nextMode === 'key') {
      setSelectedEra('all');
      setSelectedCategory('all');
    }
  };

  const resetFilters = () => {
    setSelectedEra('all');
    setSelectedCategory('all');
  };

  const handleInspectLab = useCallback(
    (labArtifactId) => {
      if (!labArtifactId) return;
      if (onInspectInLab) {
        onInspectInLab(labArtifactId);
        return;
      }
      const el = document.getElementById('artifact-lab');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    },
    [onInspectInLab]
  );

  const handleCardKeyDown = useCallback(
    (e, index, event) => {
      if (e.target !== e.currentTarget) return;
      const count = visibleEvents.length;
      if (count === 0) return;

      let nextIdx = null;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'j') {
        nextIdx = (index + 1) % count;
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'k') {
        nextIdx = (index - 1 + count) % count;
      } else if (e.key === 'Home') {
        nextIdx = 0;
      } else if (e.key === 'End') {
        nextIdx = count - 1;
      } else if ((e.key === 'Enter' || e.key === ' ') && event.artifact) {
        e.preventDefault();
        toggleArtifactExpanded(event.artifact.blockHeight);
        return;
      } else if ((e.key === 'l' || e.key === 'L') && event.labArtifactId) {
        e.preventDefault();
        handleInspectLab(event.labArtifactId);
        return;
      }

      if (nextIdx !== null) {
        e.preventDefault();
        const target = cardRefs.current[nextIdx];
        if (target) {
          target.focus();
          if (typeof target.scrollIntoView === 'function') {
            target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }
      }
    },
    [visibleEvents.length, toggleArtifactExpanded, handleInspectLab]
  );

  const content = {
    zh: {
      title: '⏳ 历史时间轴',
      subtitle: '从哈耶克的预言到比特币的崛起，见证货币革命的每一个里程碑',
      listLabel: '历史事件列表',
      scopeLabel: '时间轴显示范围',
      eraLabel: '按历史时期筛选',
      categoryLabel: '按事件分类筛选',
      langLabel: '时间轴语言切换',
      allEras: '全部时期',
      allCategories: '全部分类',
      keyTab: `关键转折点 (${criticalEvents.length})`,
      artifactsTab: `链上文物 (${artifactEvents.length})`,
      allTab: `全部节点 (${timelineEvents.length})`,
      expandBtn: `展开全部 ${timelineEvents.length} 个历史节点`,
      collapseBtn: `收起为 ${criticalEvents.length} 个关键转折点`,
      readChapter: '阅读相关章节',
      inspectLab: '字节实验室解剖',
      criticalBadge: '关键转折',
      resetFilters: '重置筛选',
      emptyTitle: '当前时期与分类组合下暂无历史节点',
      showingPrefix: `已筛选出 ${visibleEvents.length} 个历史节点`,
      kbdHint: '键盘导航：↑ / ↓ 切换节点 · Home / End 跳转首尾 · Enter 展开链上证据',
    },
    en: {
      title: '⏳ Historical Timeline',
      subtitle: 'From Hayek\'s prophecy to Bitcoin\'s rise, witness every milestone of the monetary revolution',
      listLabel: 'Historical events list',
      scopeLabel: 'Timeline scope',
      eraLabel: 'Filter by historical era',
      categoryLabel: 'Filter by event category',
      langLabel: 'Timeline language toggle',
      allEras: 'All Eras',
      allCategories: 'All Categories',
      keyTab: `Key Turning Points (${criticalEvents.length})`,
      artifactsTab: `On-Chain Artifacts (${artifactEvents.length})`,
      allTab: `All Events (${timelineEvents.length})`,
      expandBtn: `Show all ${timelineEvents.length} milestones`,
      collapseBtn: `Show ${criticalEvents.length} key turning points`,
      readChapter: 'Read chapter',
      inspectLab: 'Decode in Byte Lab',
      criticalBadge: 'Turning Point',
      resetFilters: 'Reset filters',
      emptyTitle: 'No historical milestones match this era and category combination',
      showingPrefix: `Showing ${visibleEvents.length} matching milestone${visibleEvents.length === 1 ? '' : 's'}`,
      kbdHint: 'Keyboard: ↑ / ↓ navigate milestones · Home / End jump · Enter toggle proof',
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
          className="text-center mb-10"
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
        >
          <div className="flex flex-col items-center gap-3 mb-4">
            <h2 className="text-4xl md:text-5xl font-bold text-bitcoin-lightGold">
              {t.title}
            </h2>
            {setLang && (
              <div
                role="group"
                aria-label={t.langLabel}
                className="inline-flex items-center gap-1 p-0.5 rounded-full bg-black/35 border border-bitcoin-gold/30 text-xs"
              >
                <button
                  type="button"
                  onClick={() => setLang('zh')}
                  aria-pressed={lang === 'zh'}
                  className={`px-3 py-1 rounded-full font-semibold transition-colors focus-ring ${
                    lang === 'zh'
                      ? 'bg-bitcoin-orange text-white shadow'
                      : 'text-historical-parchment/80 hover:text-white'
                  }`}
                >
                  中文
                </button>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  aria-pressed={lang === 'en'}
                  className={`px-3 py-1 rounded-full font-semibold transition-colors focus-ring ${
                    lang === 'en'
                      ? 'bg-bitcoin-orange text-white shadow'
                      : 'text-historical-parchment/80 hover:text-white'
                  }`}
                >
                  English
                </button>
              </div>
            )}
          </div>

          <p className="text-lg sm:text-xl text-historical-parchment/90 max-w-2xl mx-auto mb-7">
            {t.subtitle}
          </p>

          {/* Primary Scope Switcher */}
          <div
            role="group"
            aria-label={t.scopeLabel}
            className="inline-flex flex-wrap justify-center items-center gap-1 p-1 rounded-2xl sm:rounded-full bg-black/35 border border-bitcoin-gold/30 mb-5"
          >
            <button
              type="button"
              onClick={() => handleViewModeChange('key')}
              aria-pressed={viewMode === 'key' && !hasDimensionFilter}
              className={`px-4 py-2 rounded-full text-sm font-semibold transition-all focus-ring ${
                viewMode === 'key' && !hasDimensionFilter
                  ? 'bg-bitcoin-orange text-white shadow'
                  : 'text-historical-parchment/85 hover:text-white'
              }`}
            >
              {t.keyTab}
            </button>
            <button
              type="button"
              onClick={() => handleViewModeChange('artifacts')}
              aria-pressed={viewMode === 'artifacts'}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold transition-all focus-ring ${
                viewMode === 'artifacts'
                  ? 'bg-bitcoin-orange text-white shadow'
                  : 'text-historical-parchment/85 hover:text-white'
              }`}
            >
              <FaCube className="text-xs" aria-hidden="true" />
              <span>{t.artifactsTab}</span>
            </button>
            <button
              type="button"
              onClick={() => handleViewModeChange('all')}
              aria-pressed={viewMode === 'all'}
              className={`px-4 py-2 rounded-full text-sm font-semibold transition-all focus-ring ${
                viewMode === 'all'
                  ? 'bg-bitcoin-orange text-white shadow'
                  : 'text-historical-parchment/85 hover:text-white'
              }`}
            >
              {t.allTab}
            </button>
          </div>

          {/* Interactive Era Filter Row */}
          <div
            role="group"
            aria-label={t.eraLabel}
            className="flex flex-wrap justify-center gap-1.5 sm:gap-2 mb-3 max-w-5xl mx-auto"
          >
            <button
              type="button"
              onClick={() => setSelectedEra('all')}
              aria-pressed={selectedEra === 'all'}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors focus-ring border ${
                selectedEra === 'all'
                  ? 'bg-bitcoin-gold text-[#2c1810] border-bitcoin-gold shadow-sm'
                  : 'bg-black/30 text-historical-parchment/90 border-bitcoin-gold/25 hover:border-bitcoin-gold/60 hover:text-white'
              }`}
            >
              {t.allEras}
            </button>
            {timelineEras.map((era) => {
              const active = selectedEra === era.id;
              const count = eraCounts[era.id] || 0;
              return (
                <button
                  key={era.id}
                  type="button"
                  onClick={() => setSelectedEra((prev) => (prev === era.id ? 'all' : era.id))}
                  aria-pressed={active}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors focus-ring border ${
                    active
                      ? 'bg-bitcoin-gold text-[#2c1810] border-bitcoin-gold shadow-sm'
                      : 'bg-black/30 text-historical-parchment/90 border-bitcoin-gold/25 hover:border-bitcoin-gold/60 hover:text-white'
                  }`}
                >
                  {`${era.name[lang]} · ${era.years} (${count})`}
                </button>
              );
            })}
          </div>

          {/* Interactive Category Filter Row */}
          <div
            role="group"
            aria-label={t.categoryLabel}
            className="flex flex-wrap justify-center gap-1.5 max-w-5xl mx-auto mb-4"
          >
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              aria-pressed={selectedCategory === 'all'}
              className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors focus-ring border ${
                selectedCategory === 'all'
                  ? 'bg-white text-[#2c1810] border-white font-semibold'
                  : 'bg-white/10 text-white/85 border-white/15 hover:bg-white/20 hover:text-white'
              }`}
            >
              {t.allCategories}
            </button>
            {CATEGORY_ORDER.map((catId) => {
              const cat = Object.hasOwn(categories, catId) ? categories[catId] : null;
              if (!cat) return null;
              const active = selectedCategory === catId;
              const count = categoryCounts[catId] || 0;
              return (
                <button
                  key={catId}
                  type="button"
                  onClick={() => setSelectedCategory((prev) => (prev === catId ? 'all' : catId))}
                  aria-pressed={active}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors focus-ring border ${
                    active
                      ? 'bg-bitcoin-orange text-white border-bitcoin-orange font-semibold shadow-sm'
                      : 'bg-white/10 text-white/85 border-white/15 hover:bg-white/20 hover:text-white'
                  }`}
                >
                  {`${cat[lang]} (${count})`}
                </button>
              );
            })}
          </div>

          {/* Active filter summary & keyboard navigation cue */}
          <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-historical-parchment/80">
            {hasDimensionFilter && (
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/40 border border-bitcoin-gold/30">
                <span>{t.showingPrefix}</span>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 text-bitcoin-gold hover:text-white font-semibold focus-ring rounded"
                >
                  <FaUndo className="text-[10px]" aria-hidden="true" />
                  <span>{t.resetFilters}</span>
                </button>
              </div>
            )}
            <p className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-historical-parchment/70">
              <FaKeyboard className="text-bitcoin-gold/80" aria-hidden="true" />
              <span>{t.kbdHint}</span>
            </p>
          </div>
        </motion.div>

        {/* Empty filter state */}
        {visibleEvents.length === 0 ? (
          <div className="max-w-xl mx-auto text-center py-12 px-6 rounded-2xl bg-black/45 border border-bitcoin-gold/30">
            <p className="text-base text-historical-parchment mb-4">{t.emptyTitle}</p>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-bitcoin-orange hover:bg-[#e07f0b] text-white text-sm font-semibold transition-colors focus-ring"
            >
              <FaUndo className="text-xs" aria-hidden="true" />
              <span>{t.resetFilters}</span>
            </button>
          </div>
        ) : (
          /* Timeline */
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
              const eraObj = timelineEras.find((er) => er.id === event.era);

              return (
                <motion.div
                  key={`${event.date}-${event.title.en}`}
                  role="listitem"
                  className={`relative mb-8 md:mb-10 flex items-center ${
                    isLeft ? 'md:justify-start' : 'md:justify-end'
                  } justify-start`}
                  initial={{ opacity: 1, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 'some' }}
                  transition={{ duration: 0.25 }}
                >
                  {/* Content */}
                  <div
                    className={`w-[calc(100%-2.5rem)] ml-10 md:ml-0 md:w-5/12 ${
                      isLeft ? 'md:text-right md:pr-10' : 'md:text-left md:pl-10'
                    } text-left`}
                  >
                    <div
                      ref={(el) => {
                        cardRefs.current[index] = el;
                      }}
                      tabIndex={0}
                      data-testid={`timeline-card-${index}`}
                      aria-label={`${event.date} ${event.title[lang]}`}
                      onKeyDown={(e) => handleCardKeyDown(e, index, event)}
                      className="bg-black/55 backdrop-blur-sm p-4 md:p-5 rounded-xl shadow-xl border border-bitcoin-gold/35 hover:border-bitcoin-gold/80 focus-visible:ring-2 focus-visible:ring-bitcoin-gold focus-visible:border-bitcoin-gold outline-none transition-all duration-200"
                    >
                      {/* Date + Era + Category */}
                      <div className={`flex items-center gap-2 flex-wrap mb-2 ${isLeft ? 'md:justify-end' : 'md:justify-start'}`}>
                        <span className="text-bitcoin-gold font-bold text-base md:text-lg">
                          {event.date}
                        </span>
                        {eraObj && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-bitcoin-gold/15 text-bitcoin-lightGold border border-bitcoin-gold/30">
                            {eraObj.name[lang]}
                          </span>
                        )}
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-white/15 text-white border border-white/20">
                          {Object.hasOwn(categories, event.category) ? categories[event.category]?.[lang] : ''}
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

                      {/* Verifiable On-Chain Historical Artifact */}
                      {event.artifact && (
                        <ArtifactInspector
                          artifact={event.artifact}
                          lang={lang}
                          isLeft={isLeft}
                          expanded={isArtifactExpanded(event.artifact.blockHeight)}
                          onToggle={() => toggleArtifactExpanded(event.artifact.blockHeight)}
                        />
                      )}

                      {/* Direct jump to corresponding chapter + Byte Decoder Lab */}
                      {(chapter || event.labArtifactId) && (
                        <div className={`mt-3 flex items-center gap-3 flex-wrap ${isLeft ? 'md:justify-end' : 'md:justify-start'}`}>
                          {event.labArtifactId && (
                            <button
                              type="button"
                              onClick={() => handleInspectLab(event.labArtifactId)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-white/10 hover:bg-bitcoin-orange text-bitcoin-lightGold hover:text-white border border-white/20 hover:border-bitcoin-orange transition-colors focus-ring"
                            >
                              <FaMicroscope className="text-[11px]" aria-hidden="true" />
                              <span>{t.inspectLab}</span>
                            </button>
                          )}
                          {chapter && chapterHref && (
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
                          )}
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
        )}

        {/* Bottom Expand / Collapse Action */}
        <div className="mt-10 text-center">
          <button
            type="button"
            onClick={() => {
              resetFilters();
              setViewMode((prev) => (prev === 'all' ? 'key' : 'all'));
            }}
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
