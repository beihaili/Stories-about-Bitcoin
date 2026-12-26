import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  FaCheck,
  FaCheckCircle,
  FaChevronLeft,
  FaChevronRight,
  FaCode,
  FaCopy,
  FaCube,
  FaExchangeAlt,
  FaExclamationTriangle,
  FaExternalLinkAlt,
  FaArrowRight,
  FaFlask,
  FaLayerGroup,
  FaShieldAlt,
} from 'react-icons/fa';
import {
  CANONICAL_ARTIFACTS,
  BYTE_KIND_META,
  getCanonicalArtifactById,
} from '../../data/canonicalArtifacts';
import { getChapterById } from '../../data/chapters';
import {
  copyToClipboard,
  getChapterLabel,
  getChapterUrl,
} from '../../utils/site';
import {
  formatBlockHeight,
  formatHashShort,
  isSafeExplorerUrl,
} from '../../utils/onChainArtifact';
import {
  formatSatsNumber,
  parseBitcoinTransactionHex,
} from '../../utils/txByteDecoder';

const KIND_ORDER = [
  'version',
  'marker-flag',
  'varint',
  'txid',
  'vout-index',
  'script-sig',
  'sequence',
  'value',
  'script-pubkey',
  'op-return',
  'witness',
  'locktime',
];

function formatHexPreview(hex, maxChars = 160) {
  if (hex.length <= maxChars) return hex;
  const head = Math.floor(maxChars * 0.6);
  const tail = maxChars - head;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

function formatByteSize(bytes, lang) {
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return lang === 'zh' ? `${bytes} 字节` : `${bytes} B`;
}

function getInitialArtifactFromUrl() {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const id = params.get('artifact');
  if (id && CANONICAL_ARTIFACTS.some((a) => a.id === id)) return id;
  return null;
}

function getInitialFieldFromUrl() {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const f = params.get('field');
  return f && /^[a-z0-9-]{1,48}$/.test(f) ? f : null;
}

function getInitialInputIndexFromField(fieldId) {
  if (!fieldId) return 0;
  const m = /^(?:vin|wit)-(\d+)(?:-|$)/.exec(fieldId);
  return m ? Number(m[1]) : 0;
}

function getKindMeta(kind) {
  return Object.hasOwn(BYTE_KIND_META, kind) ? BYTE_KIND_META[kind] : null;
}

function formatRunestoneInteger(str) {
  try {
    return formatSatsNumber(BigInt(str));
  } catch {
    return String(str);
  }
}

const ArtifactDecoderLab = ({
  lang: rawLang = 'zh',
  setLang,
  selectedArtifactId,
  inspectNonce = 0,
  onSelectArtifact,
  onReadChapter,
}) => {
  const lang = rawLang === 'en' ? 'en' : 'zh';
  const [internalArtifactId, setInternalArtifactId] = useState(
    () => getInitialArtifactFromUrl() || CANONICAL_ARTIFACTS[0].id
  );
  const activeArtifactId = selectedArtifactId || internalArtifactId;

  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [customHex, setCustomHex] = useState('');
  const [pinnedSegId, setPinnedSegId] = useState(() => getInitialFieldFromUrl());
  const [hoveredSegId, setHoveredSegId] = useState(null);
  const [highlightedKind, setHighlightedKind] = useState(null);
  const [inspectedInputIdx, setInspectedInputIdx] = useState(() =>
    getInitialInputIndexFromField(getInitialFieldFromUrl())
  );
  const [copiedKey, setCopiedKey] = useState(null);
  const [prevInspectSync, setPrevInspectSync] = useState(() => `${selectedArtifactId || ''}:${inspectNonce}`);

  const inspectSyncKey = `${selectedArtifactId || ''}:${inspectNonce}`;
  if (inspectSyncKey !== prevInspectSync) {
    setPrevInspectSync(inspectSyncKey);
    if (customHex) setCustomHex('');
    if (pinnedSegId !== null) setPinnedSegId(null);
    if (hoveredSegId !== null) setHoveredSegId(null);
    if (highlightedKind !== null) setHighlightedKind(null);
    if (inspectedInputIdx !== 0) setInspectedInputIdx(0);
  }

  const tabRefs = useRef([]);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => clearTimeout(copyTimerRef.current);
  }, []);

  const activeArtifact = useMemo(
    () => getCanonicalArtifactById(activeArtifactId),
    [activeArtifactId]
  );

  const isCustomMode = sandboxOpen && customHex.trim().length > 0;
  const activeHex = isCustomMode ? customHex : activeArtifact.rawHex;

  const parsed = useMemo(() => parseBitcoinTransactionHex(activeHex), [activeHex]);

  const handleSelectArtifact = useCallback(
    (id) => {
      setInternalArtifactId(id);
      onSelectArtifact?.(id);
      setCustomHex('');
      setPinnedSegId(null);
      setHoveredSegId(null);
      setHighlightedKind(null);
      setInspectedInputIdx(0);
    },
    [onSelectArtifact]
  );

  const handleCopy = useCallback(async (text, key) => {
    const ok = await copyToClipboard(text);
    if (!ok) return;
    setCopiedKey(key);
    clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2000);
  }, []);

  // Determine the currently active segment (hover previews, click pins, default uses artifact focusSegmentId)
  const segments = useMemo(() => (parsed.ok ? parsed.segments : []), [parsed]);

  const defaultSegId = useMemo(() => {
    if (!parsed.ok || segments.length === 0) return null;
    if (!isCustomMode && segments.some((s) => s.id === activeArtifact.focusSegmentId)) {
      return activeArtifact.focusSegmentId;
    }
    return segments[0].id;
  }, [parsed.ok, segments, isCustomMode, activeArtifact.focusSegmentId]);

  const effectivePinnedId = useMemo(() => {
    if (pinnedSegId && segments.some((s) => s.id === pinnedSegId)) return pinnedSegId;
    return defaultSegId;
  }, [pinnedSegId, segments, defaultSegId]);

  const currentSegId = hoveredSegId || effectivePinnedId;
  const currentSegIndex = useMemo(
    () => segments.findIndex((s) => s.id === currentSegId),
    [segments, currentSegId]
  );
  const currentSegment = currentSegIndex >= 0 ? segments[currentSegIndex] : segments[0] || null;

  // Present byte kinds for legend
  const presentKinds = useMemo(() => {
    if (!parsed.ok) return [];
    const set = new Set(segments.map((s) => s.kind));
    return KIND_ORDER.filter((k) => set.has(k));
  }, [parsed.ok, segments]);

  // For massive multi-input txs (like 131-input Pizza tx), render header + inspected input + last input + outputs + locktime cleanly
  const isLargeMultiInput = parsed.ok && parsed.vinCount > 4;

  const displayItems = useMemo(() => {
    if (!parsed.ok) return [];
    if (!isLargeMultiInput) {
      return segments.map((seg) => ({ type: 'segment', seg }));
    }

    const safeInputIdx = Math.min(Math.max(inspectedInputIdx, 0), parsed.vinCount - 1);
    const lastInputIdx = parsed.vinCount - 1;
    const shownInputIndices = new Set([0, safeInputIdx, lastInputIdx]);

    const items = [];
    let collapsedBuffer = [];

    const flushCollapsed = () => {
      if (collapsedBuffer.length === 0) return;
      const first = collapsedBuffer[0];
      const last = collapsedBuffer[collapsedBuffer.length - 1];
      const firstIn = first.inputIndex;
      const lastIn = last.inputIndex;
      items.push({
        type: 'collapsed-inputs',
        id: `collapsed-${firstIn}-${lastIn}`,
        firstInput: firstIn,
        lastInput: lastIn,
        inputCount: lastIn - firstIn + 1,
        start: first.start,
        end: last.end,
        byteLength: last.end - first.start,
      });
      collapsedBuffer = [];
    };

    for (const seg of segments) {
      if (seg.group === 'inputs' && seg.inputIndex !== undefined && !shownInputIndices.has(seg.inputIndex)) {
        collapsedBuffer.push(seg);
      } else {
        flushCollapsed();
        items.push({ type: 'segment', seg });
      }
    }
    flushCollapsed();
    return items;
  }, [parsed, segments, isLargeMultiInput, inspectedInputIdx]);

  const handleTabKeyDown = (e, idx) => {
    const count = CANONICAL_ARTIFACTS.length;
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % count;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + count) % count;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = count - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      handleSelectArtifact(CANONICAL_ARTIFACTS[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const handleStepSegment = (delta) => {
    if (segments.length === 0) return;
    const baseIdx = currentSegIndex >= 0 ? currentSegIndex : 0;
    const nextIdx = (baseIdx + delta + segments.length) % segments.length;
    const nextSeg = segments[nextIdx];
    setPinnedSegId(nextSeg.id);
    setHoveredSegId(null);
    if (isLargeMultiInput && nextSeg.inputIndex !== undefined) {
      setInspectedInputIdx(nextSeg.inputIndex);
    }
  };

  const handleKindClick = (kind) => {
    const nextKind = highlightedKind === kind ? null : kind;
    setHighlightedKind(nextKind);
    if (nextKind) {
      const match = segments.find((s) => s.kind === nextKind);
      if (match) {
        setPinnedSegId(match.id);
        setHoveredSegId(null);
        if (isLargeMultiInput && match.inputIndex !== undefined) {
          setInspectedInputIdx(match.inputIndex);
        }
      }
    }
  };

  const handleCopyPermalink = useCallback(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.origin + window.location.pathname);
    url.searchParams.set('lang', lang);
    url.searchParams.set('artifact', activeArtifact.id);
    if (effectivePinnedId) {
      url.searchParams.set('field', effectivePinnedId);
    }
    url.hash = 'artifact-lab';
    handleCopy(url.toString(), 'permalink');
  }, [lang, activeArtifact.id, effectivePinnedId, handleCopy]);

  const txidVerified =
    !isCustomMode &&
    parsed.ok &&
    parsed.txid === activeArtifact.expectedTxid &&
    parsed.wtxid === activeArtifact.expectedWtxid;

  const chapter = getChapterById(activeArtifact.chapterId);
  const chapterHref = chapter ? getChapterUrl(chapter, lang) : null;
  const safeExplorerUrl = isSafeExplorerUrl(activeArtifact.explorerUrl)
    ? activeArtifact.explorerUrl
    : null;

  const t = lang === 'zh'
    ? {
        eyebrow: '7 件经典链上文物 · 字节级协议解剖室',
        title: '🔬 链上原件字节解码实验室',
        subtitle: '零伪造字节——全部采用真实比特币主网原始十六进制交易，在浏览器内实时执行 SHA-256d 哈希验真并逐字节可视化拆解',
        langLabel: '实验室语言切换',
        tabListLabel: '选择 7 件经典链上文物',
        sandboxBtn: sandboxOpen ? '收起自定义 Hex 沙盒' : '粘贴自定义交易 Hex 试译',
        sandboxPlaceholder: '在此粘贴任意比特币原始交易十六进制（支持 Legacy / SegWit / Taproot），留空则恢复当前经典原件…',
        sandboxLoadCurrent: '载入当前原件 Hex',
        sandboxTestBad: '测试损坏 Hex 防护',
        sandboxClear: '恢复原件',
        sandboxActiveBadge: '自定义沙盒模式',
        verifiedBadge: 'SHA-256d 实时验真通过',
        segwitSplitBadge: 'SegWit 延展性免疫：TxID ≠ wTxID',
        txidLabel: '交易哈希 (TxID · SHA-256d)',
        wtxidLabel: '见证哈希 (wTxID)',
        totalOutLabel: '输出总金额',
        sizeWeightLabel: '原始体积 / 权重',
        ioLockLabel: '输入 · 输出 · 时间锁',
        readChapter: '阅读对应章节',
        verifyExplorer: '在 mempool.space 核验',
        copy: '复制',
        copied: '已复制',
        copyRawHex: '复制完整 Raw Hex',
        copyPermalink: '复制字段直达链接',
        permalinkCopied: '链接已复制',
        legendLabel: '按字节字段类型高亮',
        hexPanelTitle: '原始十六进制字节流（悬停预览 · 点击锁定）',
        inspectorTitle: '逐字节协议解析器',
        prevField: '上一字段',
        nextField: '下一字段',
        byteRangePrefix: '字节偏移',
        rawBytesLabel: '当前字段原始 Hex',
        wireLeLabel: '网络底层小端序 (Wire LE)',
        rpcBeLabel: '区块浏览器大端序 (RPC BE)',
        decodedValueLabel: '实时解码结果',
        decodedHighlightTitle: '链上永久刻录内容（实时解码）',
        runestoneTitle: 'Runes 符文石 LEB128 实时解码 (OP_RETURN OP_13)',
        ordinalsTitle: 'Taproot Witness Ordinals 信封结构',
        pizzaJumpLabel: '快速切换查看 131 笔输入：输入 #',
        collapsedInputsSummary: (first, last, count, bytes) =>
          `已折叠输入 #${first}–#${last}（共 ${count} 笔 UTXO 输入，${bytes.toLocaleString('en-US')} 字节，已全部纳入 SHA-256d 验真）`,
        inspectInputBtn: '跳至输入 #1',
        parseErrorTitle: '交易十六进制解析失败（安全拦截）',
        blockPrefix: '区块',
        inputsUnit: '输入',
        outputsUnit: '输出',
        locktimeUnit: '时间锁',
        satsUnit: '聪',
      }
    : {
        eyebrow: '7 Classic Mainnet Artifacts · Byte-Level Protocol Lab',
        title: '🔬 On-Chain Artifact Byte Decoder Lab',
        subtitle: 'Zero fake hex bytes — every payload is a canonical Bitcoin mainnet raw transaction verified live in-browser via SHA-256d with interactive byte-range anatomy',
        langLabel: 'Lab language toggle',
        tabListLabel: 'Select from 7 classic on-chain artifacts',
        sandboxBtn: sandboxOpen ? 'Hide Custom Hex Sandbox' : 'Try Custom Raw Tx Hex',
        sandboxPlaceholder: 'Paste any raw Bitcoin transaction hex (Legacy / SegWit / Taproot) to decode live, or clear to return to the selected canonical artifact…',
        sandboxLoadCurrent: 'Load active artifact hex',
        sandboxTestBad: 'Test malformed hex guard',
        sandboxClear: 'Back to artifact',
        sandboxActiveBadge: 'Custom Sandbox Mode',
        verifiedBadge: 'SHA-256d Verified Live',
        segwitSplitBadge: 'SegWit Malleability Fix: TxID ≠ wTxID',
        txidLabel: 'Transaction ID (TxID · SHA-256d)',
        wtxidLabel: 'Witness TxID (wTxID)',
        totalOutLabel: 'Total Output Value',
        sizeWeightLabel: 'Raw Size / Weight',
        ioLockLabel: 'Inputs · Outputs · Locktime',
        readChapter: 'Read story chapter',
        verifyExplorer: 'Verify on mempool.space',
        copy: 'Copy',
        copied: 'Copied',
        copyRawHex: 'Copy Full Raw Hex',
        copyPermalink: 'Copy field link',
        permalinkCopied: 'Link copied',
        legendLabel: 'Highlight by byte field kind',
        hexPanelTitle: 'Color-Coded Wire Hex Stream (Hover to preview · Click to pin)',
        inspectorTitle: 'Byte-Range Protocol Inspector',
        prevField: 'Prev field',
        nextField: 'Next field',
        byteRangePrefix: 'Byte Offset',
        rawBytesLabel: 'Selected Field Raw Hex',
        wireLeLabel: 'Wire Little-Endian (raw bytes)',
        rpcBeLabel: 'Explorer Big-Endian (RPC display)',
        decodedValueLabel: 'Live Decoded Value',
        decodedHighlightTitle: 'Decoded On-Chain Payload (Live)',
        runestoneTitle: 'Runes LEB128 Runestone Live Decode (OP_RETURN OP_13)',
        ordinalsTitle: 'Taproot Witness Ordinals Envelope',
        pizzaJumpLabel: 'Jump across 131 inputs: Input #',
        collapsedInputsSummary: (first, last, count, bytes) =>
          `Collapsed inputs #${first}–#${last} (${count} UTXO inputs, ${bytes.toLocaleString('en-US')} bytes — all hashed in live SHA-256d)`,
        inspectInputBtn: 'Inspect input #1',
        parseErrorTitle: 'Malformed Transaction Hex Rejected Safely',
        blockPrefix: 'Block',
        inputsUnit: 'in',
        outputsUnit: 'out',
        locktimeUnit: 'Locktime',
        satsUnit: 'sats',
      };

  return (
    <section
      aria-labelledby="artifact-lab-title"
      className="py-20 px-4 sm:px-6 bg-gradient-to-b from-[#faf4e6] via-[#f4ead3] to-[#fbf6ea] dark:from-[#0f172a] dark:via-[#141a29] dark:to-[#0f172a] border-y border-amber-900/15 dark:border-amber-500/15"
    >
      <div className="max-w-7xl mx-auto">
        {/* Section Header */}
        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full text-xs font-semibold bg-bitcoin-orange/15 text-historical-sepia dark:text-bitcoin-gold border border-bitcoin-orange/35 mb-4">
            <FaCube className="text-bitcoin-orange" aria-hidden="true" />
            <span>{t.eyebrow}</span>
          </div>

          <h2
            id="artifact-lab-title"
            className="text-3xl sm:text-4xl md:text-5xl font-bold text-historical-sepia dark:text-bitcoin-lightGold mb-3"
          >
            {t.title}
          </h2>

          <p className="text-base sm:text-lg text-historical-antique dark:text-slate-300 max-w-3xl mx-auto mb-6 leading-relaxed">
            {t.subtitle}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3">
            {setLang && (
              <div
                role="group"
                aria-label={t.langLabel}
                className="inline-flex items-center gap-1 p-0.5 rounded-full bg-white dark:bg-slate-800 border border-amber-900/15 dark:border-slate-700 text-xs shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => setLang('zh')}
                  aria-pressed={lang === 'zh'}
                  className={`px-3 py-1 rounded-full font-semibold transition-colors focus-ring ${
                    lang === 'zh'
                      ? 'bg-bitcoin-orange text-white'
                      : 'text-historical-sepia dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-slate-700'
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
                      ? 'bg-bitcoin-orange text-white'
                      : 'text-historical-sepia dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-slate-700'
                  }`}
                >
                  English
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setSandboxOpen((prev) => !prev)}
              aria-expanded={sandboxOpen}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold bg-white dark:bg-slate-800 text-historical-sepia dark:text-bitcoin-lightGold border border-amber-900/20 dark:border-slate-700 hover:border-bitcoin-orange transition-colors shadow-sm focus-ring"
            >
              <FaFlask className="text-bitcoin-orange" aria-hidden="true" />
              <span>{t.sandboxBtn}</span>
            </button>
          </div>
        </div>

        {/* 7 Classic Artifact Tabs */}
        <div
          role="tablist"
          aria-label={t.tabListLabel}
          className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 mb-6"
        >
          {CANONICAL_ARTIFACTS.map((item, idx) => {
            const selected = !isCustomMode && item.id === activeArtifact.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                id={`lab-tab-${item.id}`}
                aria-selected={selected}
                aria-controls="lab-tabpanel"
                onClick={() => handleSelectArtifact(item.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`text-left p-2.5 sm:p-3 rounded-xl border transition-all focus-ring last:col-span-2 lg:last:col-span-1 ${
                  selected
                    ? 'bg-bitcoin-orange text-white border-bitcoin-orange shadow-lg'
                    : 'bg-white/90 dark:bg-slate-900/85 text-historical-sepia dark:text-slate-200 border-amber-900/15 dark:border-slate-700 hover:border-bitcoin-orange/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-mono opacity-85 mb-0.5">
                  <span>{String(item.index).padStart(2, '0')}</span>
                  <span>{item.year}</span>
                </div>
                <div className="font-bold text-xs sm:text-sm truncate">
                  {item.shortTitle[lang]}
                </div>
                <div
                  className={`text-[10px] font-mono mt-1 truncate ${
                    selected ? 'text-white/90' : 'text-historical-antique dark:text-slate-400'
                  }`}
                >
                  {formatBlockHeight(item.blockHeight)} · {formatByteSize(item.expectedByteLength, lang)}
                </div>
              </button>
            );
          })}
        </div>

        {/* Optional Custom Raw Hex Sandbox */}
        {sandboxOpen && (
          <div className="mb-6 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-bitcoin-orange/40 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-historical-sepia dark:text-bitcoin-lightGold">
                <FaCode className="text-bitcoin-orange" aria-hidden="true" />
                <span>{t.sandboxActiveBadge}</span>
              </span>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setCustomHex(activeArtifact.rawHex)}
                  className="px-2.5 py-1 rounded-md bg-amber-100 dark:bg-slate-800 text-historical-sepia dark:text-slate-200 hover:bg-amber-200 dark:hover:bg-slate-700 font-medium focus-ring"
                >
                  {t.sandboxLoadCurrent}
                </button>
                <button
                  type="button"
                  onClick={() => setCustomHex('010000000002deadbeef')}
                  className="px-2.5 py-1 rounded-md bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 hover:bg-rose-200 dark:hover:bg-rose-900/60 font-medium focus-ring"
                >
                  {t.sandboxTestBad}
                </button>
                {customHex && (
                  <button
                    type="button"
                    onClick={() => setCustomHex('')}
                    className="px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100 font-medium focus-ring"
                  >
                    {t.sandboxClear}
                  </button>
                )}
              </div>
            </div>
            <textarea
              value={customHex}
              onChange={(e) => {
                setCustomHex(e.target.value);
                setPinnedSegId(null);
                setHoveredSegId(null);
                setInspectedInputIdx(0);
              }}
              rows={3}
              aria-label={t.sandboxActiveBadge}
              placeholder={t.sandboxPlaceholder}
              className="w-full font-mono text-xs p-3 rounded-xl bg-amber-50/70 dark:bg-slate-950 text-slate-900 dark:text-amber-100 border border-amber-900/20 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-bitcoin-orange break-all"
            />
          </div>
        )}

        {/* Active Artifact Panel */}
        <div
          id="lab-tabpanel"
          role="tabpanel"
          aria-labelledby={`lab-tab-${activeArtifact.id}`}
          className="space-y-5"
        >
          {/* Artifact Story + Meta Card */}
          {!isCustomMode && (
            <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-amber-900/15 dark:border-slate-800 shadow-md">
              <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                <div className="space-y-2 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-bitcoin-orange/15 text-bitcoin-orange border border-bitcoin-orange/30">
                      {activeArtifact.tag[lang]}
                    </span>
                    <span className="font-mono text-xs font-semibold text-historical-antique dark:text-slate-400">
                      {t.blockPrefix} {formatBlockHeight(activeArtifact.blockHeight)} · {activeArtifact.date}
                    </span>
                    {txidVerified && (
                      <span
                        data-testid="lab-sha256d-verified"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/40"
                      >
                        <FaCheckCircle className="text-[11px]" aria-hidden="true" />
                        <span>{t.verifiedBadge}</span>
                      </span>
                    )}
                    {parsed.ok && parsed.isSegWit && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-violet-500/15 text-violet-900 dark:text-violet-300 border border-violet-500/35">
                        <FaShieldAlt className="text-[11px]" aria-hidden="true" />
                        <span>{t.segwitSplitBadge}</span>
                      </span>
                    )}
                  </div>

                  <h3 className="text-xl sm:text-2xl font-bold text-historical-sepia dark:text-bitcoin-lightGold">
                    {activeArtifact.title[lang]}
                  </h3>

                  <p className="text-sm text-historical-antique dark:text-slate-300 leading-relaxed">
                    {activeArtifact.story[lang]}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {chapter && chapterHref && (
                    <a
                      href={chapterHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => onReadChapter?.(chapter.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-bitcoin-orange hover:bg-[#e07f0b] text-white hover:text-white transition-colors shadow-sm focus-ring"
                    >
                      <span>{t.readChapter} · {getChapterLabel(chapter, lang)}</span>
                      <FaArrowRight className="text-[11px]" aria-hidden="true" />
                    </a>
                  )}
                  {safeExplorerUrl && (
                    <a
                      href={safeExplorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-amber-50 dark:bg-slate-800 text-historical-sepia dark:text-bitcoin-lightGold border border-amber-900/20 dark:border-slate-700 hover:border-bitcoin-orange transition-colors focus-ring"
                    >
                      <span>{t.verifyExplorer}</span>
                      <FaExternalLinkAlt className="text-[10px]" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Malformed Hex Error Banner */}
          {!parsed.ok ? (
            <div
              role="alert"
              data-testid="lab-parse-error"
              className="p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200 flex items-start gap-3"
            >
              <FaExclamationTriangle className="text-rose-600 dark:text-rose-400 text-lg shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1 min-w-0">
                <p className="font-bold text-sm">{t.parseErrorTitle}</p>
                <p className="font-mono text-xs break-all">
                  [{parsed.errorCode}] {parsed.error}
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Cryptographic Proof & Telemetry Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* TxID + optional wTxID */}
                <div className="sm:col-span-2 p-4 rounded-xl bg-white dark:bg-slate-900 border border-amber-900/15 dark:border-slate-800 shadow-sm min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-historical-antique dark:text-slate-400">
                      {t.txidLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(parsed.txid, 'txid')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100/80 dark:bg-slate-800 text-historical-sepia dark:text-slate-200 hover:bg-amber-200 dark:hover:bg-slate-700 focus-ring"
                    >
                      {copiedKey === 'txid' ? <FaCheck className="text-emerald-600 dark:text-emerald-400 text-[10px]" /> : <FaCopy className="text-[10px]" />}
                      <span>{copiedKey === 'txid' ? t.copied : t.copy}</span>
                    </button>
                  </div>
                  <code
                    data-testid="lab-computed-txid"
                    title={parsed.txid}
                    className="block font-mono text-xs text-slate-900 dark:text-amber-100 break-all select-all"
                  >
                    {parsed.txid}
                  </code>
                  {parsed.isSegWit && parsed.wtxid !== parsed.txid && (
                    <div className="mt-2 pt-2 border-t border-amber-900/10 dark:border-slate-800">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">
                        {t.wtxidLabel}
                      </span>
                      <code
                        data-testid="lab-computed-wtxid"
                        className="block font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all select-all mt-0.5"
                      >
                        {parsed.wtxid}
                      </code>
                    </div>
                  )}
                </div>

                {/* Total Output Value */}
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-amber-900/15 dark:border-slate-800 shadow-sm min-w-0">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-historical-antique dark:text-slate-400 mb-1">
                    {t.totalOutLabel}
                  </span>
                  <div
                    data-testid="lab-total-btc"
                    className="font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400 break-all"
                  >
                    {parsed.totalOutputBtc} BTC
                  </div>
                  <div
                    data-testid="lab-total-sats"
                    className="font-mono text-xs text-historical-antique dark:text-slate-400 mt-0.5"
                  >
                    {formatSatsNumber(parsed.totalOutputSats)} {t.satsUnit}
                  </div>
                </div>

                {/* Size / Weight + I/O */}
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-amber-900/15 dark:border-slate-800 shadow-sm min-w-0">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-historical-antique dark:text-slate-400 mb-1">
                    {t.sizeWeightLabel}
                  </span>
                  <div className="font-mono text-sm font-bold text-historical-sepia dark:text-bitcoin-lightGold">
                    {parsed.byteLength.toLocaleString('en-US')} B · {parsed.weight.toLocaleString('en-US')} WU · {parsed.vsize.toLocaleString('en-US')} vB
                  </div>
                  <div className="font-mono text-xs text-historical-antique dark:text-slate-400 mt-1">
                    {parsed.vinCount} {t.inputsUnit} → {parsed.voutCount} {t.outputsUnit} · {t.locktimeUnit} {parsed.locktime.toLocaleString('en-US')}
                  </div>
                </div>
              </div>

              {/* Decoded Historical Message / Runes / Ordinals Banner */}
              {(parsed.extractedTexts.length > 0 || parsed.runestone || parsed.ordinalsEnvelope) && (
                <div
                  data-testid="lab-decoded-banner"
                  className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-amber-50 via-white to-amber-50/70 dark:from-slate-900 dark:via-slate-900 dark:to-amber-950/30 border border-bitcoin-orange/35 shadow-sm space-y-3"
                >
                  {parsed.extractedTexts.length > 0 && (
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-bitcoin-orange mb-1">
                        {t.decodedHighlightTitle}
                      </div>
                      <p className="font-mono text-sm sm:text-base font-semibold text-historical-sepia dark:text-bitcoin-lightGold break-words">
                        &ldquo;{parsed.extractedTexts.join(' · ')}&rdquo;
                      </p>
                    </div>
                  )}

                  {parsed.runestone && (
                    <div className="space-y-2">
                      <div className="text-xs font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                        {t.runestoneTitle}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3 font-mono text-xs sm:text-sm">
                        <span className="px-3 py-1 rounded-lg bg-rose-500/15 text-rose-900 dark:text-rose-200 border border-rose-500/35 font-bold">
                          {parsed.runestone.spacedRuneName} {parsed.runestone.symbol ? `(${parsed.runestone.symbol})` : ''}
                        </span>
                        <span className="text-historical-antique dark:text-slate-300">
                          {lang === 'zh' ? '精度' : 'Divisibility'}: {parsed.runestone.divisibility}
                        </span>
                        {parsed.runestone.premine && (
                          <span className="text-historical-antique dark:text-slate-300">
                            {lang === 'zh' ? '预挖原始单位' : 'Premine'}: {formatRunestoneInteger(parsed.runestone.premine)}
                          </span>
                        )}
                        {parsed.runestone.cap && (
                          <span className="text-historical-antique dark:text-slate-300">
                            {lang === 'zh' ? '铸造上限' : 'Cap'}: {formatRunestoneInteger(parsed.runestone.cap)}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {parsed.ordinalsEnvelope && (
                    <div className="pt-2 border-t border-amber-900/10 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs font-mono">
                      <span className="font-bold text-violet-800 dark:text-violet-300">
                        {t.ordinalsTitle}:
                      </span>
                      <span className="px-2 py-0.5 rounded bg-violet-500/15 text-violet-900 dark:text-violet-200 border border-violet-500/35">
                        OP_FALSE OP_IF &quot;{parsed.ordinalsEnvelope.marker}&quot; … OP_ENDIF
                      </span>
                      {parsed.ordinalsEnvelope.hasRuneCommitment && (
                        <span className="text-historical-antique dark:text-slate-300">
                          {lang === 'zh' ? '内含 Tag 0x0d 符文提交承诺（防抢注）' : 'Includes Tag 0x0d Rune commit (anti-front-running)'}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Color-Coded Byte Field Legend */}
              <div
                role="group"
                aria-label={t.legendLabel}
                className="flex flex-wrap items-center gap-1.5 sm:gap-2"
              >
                {presentKinds.map((kind) => {
                  const meta = getKindMeta(kind);
                  if (!meta) return null;
                  const active = highlightedKind === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => handleKindClick(kind)}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all focus-ring ${
                        meta.chipClass
                      } ${active ? 'ring-2 ring-bitcoin-orange scale-[1.02]' : 'opacity-90 hover:opacity-100'}`}
                    >
                      <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} aria-hidden="true" />
                      <span>{meta[lang]}</span>
                    </button>
                  );
                })}
              </div>

              {/* Synchronized 2-Pane Byte Matrix + Live Inspector */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left 7 Cols: Color-Coded Interactive Hex Stream */}
                <div className="lg:col-span-7 p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-amber-900/15 dark:border-slate-800 shadow-md min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-amber-900/10 dark:border-slate-800">
                    <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-historical-sepia dark:text-bitcoin-lightGold">
                      <FaLayerGroup className="text-bitcoin-orange shrink-0" aria-hidden="true" />
                      <span>{t.hexPanelTitle}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(parsed.normalizedHex, 'rawHex')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-50 dark:bg-slate-800 text-historical-sepia dark:text-slate-200 border border-amber-900/15 dark:border-slate-700 hover:border-bitcoin-orange transition-colors focus-ring"
                    >
                      {copiedKey === 'rawHex' ? (
                        <FaCheck className="text-emerald-600 dark:text-emerald-400 text-[10px]" />
                      ) : (
                        <FaCopy className="text-[10px]" />
                      )}
                      <span>{copiedKey === 'rawHex' ? t.copied : t.copyRawHex}</span>
                    </button>
                  </div>

                  {/* Multi-input Quick Jumper (Pizza Tx has 131 real inputs!) */}
                  {isLargeMultiInput && (
                    <div className="mb-3 p-3 rounded-xl bg-amber-50/90 dark:bg-slate-800/80 border border-amber-900/15 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <label htmlFor="pizza-input-jump" className="font-semibold text-historical-sepia dark:text-amber-200">
                        {t.pizzaJumpLabel}
                        <span className="font-mono text-bitcoin-orange ml-1">{inspectedInputIdx}</span>
                        <span className="opacity-70 ml-1">/ {parsed.vinCount - 1}</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="pizza-input-jump"
                          type="range"
                          min={0}
                          max={parsed.vinCount - 1}
                          value={inspectedInputIdx}
                          onChange={(e) => {
                            const idx = Number(e.target.value);
                            setInspectedInputIdx(idx);
                            setPinnedSegId(`vin-${idx}-txid`);
                            setHoveredSegId(null);
                          }}
                          className="w-28 sm:w-40 accent-bitcoin-orange"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setPinnedSegId('vout-0-value');
                            setHoveredSegId(null);
                          }}
                          className="px-2 py-0.5 rounded bg-emerald-600 text-white font-semibold hover:bg-emerald-700 focus-ring"
                        >
                          10,000 BTC
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Byte Segments Stream */}
                  <div
                    data-testid="lab-hex-matrix"
                    className="flex flex-wrap gap-1.5 font-mono text-[11px] sm:text-xs leading-relaxed"
                    onMouseLeave={() => setHoveredSegId(null)}
                  >
                    {displayItems.map((item) => {
                      if (item.type === 'collapsed-inputs') {
                        return (
                          <div
                            key={item.id}
                            className="w-full my-1 p-2.5 rounded-lg bg-amber-50 dark:bg-slate-800/90 border border-dashed border-amber-900/30 dark:border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-[11px] font-sans text-historical-sepia dark:text-slate-300"
                          >
                            <span>
                              {t.collapsedInputsSummary(
                                item.firstInput,
                                item.lastInput,
                                item.inputCount,
                                item.byteLength
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedInputIdx(item.firstInput);
                                setPinnedSegId(`vin-${item.firstInput}-txid`);
                              }}
                              className="px-2 py-0.5 rounded bg-bitcoin-orange/15 text-bitcoin-orange hover:bg-bitcoin-orange hover:text-white font-semibold transition-colors focus-ring"
                            >
                              {lang === 'zh' ? `查看输入 #${item.firstInput}` : `Inspect input #${item.firstInput}`}
                            </button>
                          </div>
                        );
                      }

                      const { seg } = item;
                      const meta = getKindMeta(seg.kind);
                      if (!meta) return null;
                      const isPinned = seg.id === effectivePinnedId;
                      const isHovered = seg.id === hoveredSegId;
                      const dimmed = highlightedKind && seg.kind !== highlightedKind && !isPinned && !isHovered;

                      return (
                        <button
                          key={seg.id}
                          type="button"
                          data-testid={`hex-seg-${seg.id}`}
                          aria-pressed={isPinned}
                          title={`${seg.label[lang]} [${seg.start}..${seg.end - 1}]`}
                          onMouseEnter={() => setHoveredSegId(seg.id)}
                          onFocus={() => setHoveredSegId(seg.id)}
                          onClick={() => setPinnedSegId(seg.id)}
                          className={`group text-left px-2 py-1 rounded-md border transition-all break-all focus-ring ${
                            meta.chipClass
                          } ${
                            isPinned || isHovered
                              ? 'ring-2 ring-bitcoin-orange shadow-sm opacity-100'
                              : dimmed
                              ? 'opacity-30 hover:opacity-90'
                              : 'opacity-95 hover:opacity-100'
                          }`}
                        >
                          <span className="block text-[9px] font-sans font-semibold opacity-70 leading-tight mb-0.5">
                            {seg.start}..{seg.end - 1} · {meta[lang]}
                          </span>
                          <span className="break-all">
                            {formatHexPreview(seg.hex, 136)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Right 5 Cols: Synchronized Live Protocol Inspector */}
                {currentSegment && (
                  <div
                    data-testid="lab-byte-inspector"
                    className="lg:col-span-5 lg:sticky lg:top-24 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-bitcoin-orange/35 shadow-lg space-y-4 min-w-0"
                  >
                    {/* Header + Stepper */}
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-amber-900/10 dark:border-slate-800">
                      <span className="text-xs font-bold uppercase tracking-wider text-historical-antique dark:text-slate-400">
                        {t.inspectorTitle} ({currentSegIndex + 1}/{segments.length})
                      </span>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleStepSegment(-1)}
                          aria-label={t.prevField}
                          className="p-1.5 rounded-lg bg-amber-50 dark:bg-slate-800 text-historical-sepia dark:text-slate-200 border border-amber-900/15 dark:border-slate-700 hover:border-bitcoin-orange focus-ring"
                        >
                          <FaChevronLeft className="text-xs" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStepSegment(1)}
                          aria-label={t.nextField}
                          className="p-1.5 rounded-lg bg-amber-50 dark:bg-slate-800 text-historical-sepia dark:text-slate-200 border border-amber-900/15 dark:border-slate-700 hover:border-bitcoin-orange focus-ring"
                        >
                          <FaChevronRight className="text-xs" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Active Field Pill & Byte Range */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                            getKindMeta(currentSegment.kind)?.chipClass || ''
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${getKindMeta(currentSegment.kind)?.dotClass || ''}`}
                            aria-hidden="true"
                          />
                          {getKindMeta(currentSegment.kind)?.[lang]}
                        </span>
                        <span className="font-mono text-xs text-historical-antique dark:text-slate-400">
                          {t.byteRangePrefix}: {currentSegment.start}–{currentSegment.end - 1} ({currentSegment.byteLength} B · 0x
                          {currentSegment.start.toString(16).padStart(4, '0')})
                        </span>
                      </div>

                      <h4
                        data-testid="inspector-field-label"
                        className="text-lg font-bold text-historical-sepia dark:text-bitcoin-lightGold"
                      >
                        {currentSegment.label[lang]}
                      </h4>

                      <p
                        data-testid="inspector-field-summary"
                        className="font-mono text-xs sm:text-sm font-semibold text-bitcoin-orange break-words"
                      >
                        {currentSegment.summary[lang]}
                      </p>
                    </div>

                    {/* Protocol Explanation */}
                    <p className="text-sm text-historical-antique dark:text-slate-300 leading-relaxed">
                      {currentSegment.detail[lang]}
                    </p>

                    {/* Field-Specific Interactive Visualizations */}
                    {currentSegment.kind === 'txid' && currentSegment.decoded && (
                      <div
                        data-testid="inspector-endian-box"
                        className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-300/60 dark:border-indigo-700/50 space-y-2"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                          <FaExchangeAlt className="text-[11px]" aria-hidden="true" />
                          <span>LE ↔ BE</span>
                        </div>
                        <div>
                          <div className="text-[10px] font-semibold uppercase text-indigo-800/80 dark:text-indigo-300/80">
                            {t.wireLeLabel}
                          </div>
                          <code className="block font-mono text-[11px] text-slate-900 dark:text-indigo-100 break-all">
                            {currentSegment.decoded.txidLE}
                          </code>
                        </div>
                        <div>
                          <div className="text-[10px] font-semibold uppercase text-indigo-800/80 dark:text-indigo-300/80">
                            {t.rpcBeLabel}
                          </div>
                          <code className="block font-mono text-[11px] font-semibold text-indigo-950 dark:text-white break-all">
                            {currentSegment.decoded.txidBE}
                          </code>
                        </div>
                      </div>
                    )}

                    {currentSegment.kind === 'op-return' && currentSegment.decoded?.runestone && (
                      <div
                        data-testid="inspector-runestone-box"
                        className="p-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/35 border border-rose-300/60 dark:border-rose-700/50 space-y-1.5 font-mono text-xs"
                      >
                        <div className="font-bold text-rose-900 dark:text-rose-200">
                          {currentSegment.decoded.runestone.spacedRuneName}{' '}
                          {currentSegment.decoded.runestone.symbol || ''}
                        </div>
                        <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-800 dark:text-slate-200">
                          <span>{lang === 'zh' ? 'Tag 4 (名称)' : 'Tag 4 (Name)'}: {currentSegment.decoded.runestone.runeName}</span>
                          <span>{lang === 'zh' ? 'Tag 5 (符号)' : 'Tag 5 (Symbol)'}: {currentSegment.decoded.runestone.symbolCodePoint}</span>
                          <span>{lang === 'zh' ? 'Tag 1 (精度)' : 'Tag 1 (Div)'}: {currentSegment.decoded.runestone.divisibility}</span>
                          <span>{lang === 'zh' ? 'Tag 2 (标志)' : 'Tag 2 (Flags)'}: 0b{currentSegment.decoded.runestone.flagsBinary || currentSegment.decoded.runestone.flags.toString(2)}</span>
                          {currentSegment.decoded.runestone.premine && (
                            <span>{lang === 'zh' ? 'Tag 6 (预挖)' : 'Tag 6 (Premine)'}: {currentSegment.decoded.runestone.premine}</span>
                          )}
                          {currentSegment.decoded.runestone.cap && (
                            <span>{lang === 'zh' ? 'Tag 8 (上限)' : 'Tag 8 (Cap)'}: {currentSegment.decoded.runestone.cap}</span>
                          )}
                        </div>
                      </div>
                    )}

                    {currentSegment.kind === 'op-return' && currentSegment.decoded?.utf8Text && (
                      <div className="p-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/35 border border-rose-300/60 dark:border-rose-700/50">
                        <div className="text-[10px] font-bold uppercase text-rose-800 dark:text-rose-300 mb-1">
                          {t.decodedValueLabel}
                        </div>
                        <p className="font-mono text-xs text-slate-900 dark:text-rose-100 break-words">
                          &ldquo;{currentSegment.decoded.utf8Text}&rdquo;
                        </p>
                      </div>
                    )}

                    {currentSegment.kind === 'script-sig' && currentSegment.decoded?.readableText && (
                      <div className="p-3 rounded-xl bg-orange-50/80 dark:bg-orange-950/35 border border-orange-300/60 dark:border-orange-700/50">
                        <div className="text-[10px] font-bold uppercase text-orange-800 dark:text-orange-300 mb-1">
                          {t.decodedValueLabel}
                        </div>
                        <p className="font-mono text-xs text-slate-900 dark:text-orange-100 break-all">
                          {currentSegment.decoded.readableText}
                        </p>
                      </div>
                    )}

                    {currentSegment.kind === 'witness' && currentSegment.decoded?.ordinalsEnvelope && (
                      <div className="p-3 rounded-xl bg-violet-50/80 dark:bg-violet-950/35 border border-violet-300/60 dark:border-violet-700/50 space-y-1 font-mono text-[11px]">
                        <div className="font-bold text-violet-900 dark:text-violet-200">
                          {currentSegment.decoded.ordinalsEnvelope.protocol}
                        </div>
                        {currentSegment.decoded.ordinalsEnvelope.tags.slice(0, 32).map((tg, i) => (
                          <div key={`${tg.tagHex}-${i}`} className="text-slate-800 dark:text-slate-200 break-all">
                            Tag 0x{tg.tagHex} ({tg.byteLength} B): {formatHashShort(tg.hex)}
                          </div>
                        ))}
                        {currentSegment.decoded.ordinalsEnvelope.tags.length > 32 && (
                          <div className="text-slate-600 dark:text-slate-400">
                            {lang === 'zh'
                              ? `…其余 ${currentSegment.decoded.ordinalsEnvelope.tags.length - 32} 个标签已省略`
                              : `…${currentSegment.decoded.ordinalsEnvelope.tags.length - 32} more tags omitted`}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Raw Hex Box for Selected Field */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-historical-antique dark:text-slate-400">
                          {t.rawBytesLabel}
                        </span>
                        <div className="inline-flex items-center gap-1.5">
                          {!isCustomMode && (
                            <button
                              type="button"
                              onClick={handleCopyPermalink}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100/80 dark:bg-slate-800 text-historical-sepia dark:text-slate-200 hover:bg-amber-200 dark:hover:bg-slate-700 focus-ring"
                            >
                              {copiedKey === 'permalink' ? (
                                <FaCheck className="text-emerald-600 dark:text-emerald-400 text-[10px]" />
                              ) : (
                                <FaExternalLinkAlt className="text-[9px]" />
                              )}
                              <span>{copiedKey === 'permalink' ? t.permalinkCopied : t.copyPermalink}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCopy(currentSegment.hex, 'segHex')}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100/80 dark:bg-slate-800 text-historical-sepia dark:text-slate-200 hover:bg-amber-200 dark:hover:bg-slate-700 focus-ring"
                          >
                            {copiedKey === 'segHex' ? (
                              <FaCheck className="text-emerald-600 dark:text-emerald-400 text-[10px]" />
                            ) : (
                              <FaCopy className="text-[10px]" />
                            )}
                            <span>{copiedKey === 'segHex' ? t.copied : t.copy}</span>
                          </button>
                        </div>
                      </div>
                      <code className="block max-h-36 overflow-y-auto font-mono text-[11px] text-slate-900 dark:text-amber-100 bg-amber-50/80 dark:bg-slate-950 p-2.5 rounded-lg border border-amber-900/15 dark:border-slate-800 break-all select-all">
                        {currentSegment.hex}
                      </code>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
};

export default ArtifactDecoderLab;
