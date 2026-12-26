import { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { FaGithub, FaTwitter, FaBook, FaHeart, FaBitcoin, FaRss, FaBolt, FaCopy, FaCheck, FaQrcode, FaDownload } from 'react-icons/fa';
import { QRCodeSVG } from 'qrcode.react';
import ShareButtons from './ShareButtons';
import {
  GITHUB_REPO_URL,
  EBOOK_RELEASE_URL,
  getBookUrl,
  getChapterUrl,
  copyToClipboard,
} from '../../utils/site';

const BTC_ADDRESS = 'bc1qjt7uhztd2pumpx6p5w0sl8jxfzmxp3nyahysmcqklqfkecqftuysu733ca';
const LIGHTNING_ADDRESS = 'latebrook396888@getalby.com';
const NOSTR_NPUB = 'npub1xk5up2m7egnktyulkwrj5wfyts2gmk3vur95qchwzvvnr9jkkgaqqvxa5t';

const Footer = ({ lang: rawLang = 'zh', nextChapter = null, onResumeRead }) => {
  const lang = rawLang === 'en' ? 'en' : 'zh';
  const [activeQR, setActiveQR] = useState(null); // null | 'ln' | 'btc'
  const [copied, setCopied] = useState(null); // null | 'btc' | 'ln'
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => clearTimeout(copyTimerRef.current);
  }, []);

  const content = {
    zh: {
      title: '比特币那些事儿',
      description: '一部用《明朝那些事儿》风格讲述比特币历史的开源双语电子书',
      readNow: '开始阅读',
      continueRead: '继续阅读',
      downloadEbook: '下载电子书',
      quickLinks: '快速导航',
      timeline: '时间线',
      lab: '字节实验室',
      figures: '关键人物',
      chapters: '章节目录',
      connect: '关注我们',
      support: '支持项目',
      supportDesc: '如果这个故事对你有启发，欢迎支持开源创作',
      btcDonate: 'BTC 链上捐赠',
      lnDonate: 'Lightning 打赏',
      copyAddress: '复制地址',
      copied: '已复制',
      showQR: '显示二维码',
      hideQR: '收起二维码',
      madeWith: '用心制作',
      license: '内容 CC BY-SA 4.0 · 代码 MIT',
      copyright: '© 2024–2026 Stories about Bitcoin',
    },
    en: {
      title: 'Stories about Bitcoin',
      description: 'An open-source bilingual ebook telling Bitcoin history in literary narrative style',
      readNow: 'Start Reading',
      continueRead: 'Continue Reading',
      downloadEbook: 'Download Ebook',
      quickLinks: 'Quick Links',
      timeline: 'Timeline',
      lab: 'Byte Lab',
      figures: 'Key Figures',
      chapters: 'Chapters',
      connect: 'Connect',
      support: 'Support',
      supportDesc: 'If you enjoy this story, consider supporting the open-source project',
      btcDonate: 'BTC Donation',
      lnDonate: 'Lightning Tips',
      copyAddress: 'Copy Address',
      copied: 'Copied',
      showQR: 'Show QR',
      hideQR: 'Hide QR',
      madeWith: 'Made with',
      license: 'Content CC BY-SA 4.0 · Code MIT',
      copyright: '© 2024–2026 Stories about Bitcoin',
    }
  };

  const t = content[lang];
  const primaryHref = nextChapter ? (getChapterUrl(nextChapter, lang) || getBookUrl(lang)) : getBookUrl(lang);
  const primaryLabel = nextChapter ? t.continueRead : t.readNow;

  const scrollToSection = (id) => {
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleCopy = async (text, type) => {
    await copyToClipboard(text);
    setCopied(type);
    clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(null), 2000);
  };

  const toggleQR = (type) => {
    setActiveQR((prev) => (prev === type ? null : type));
  };

  const truncatedAddress = `${BTC_ADDRESS.slice(0, 10)}...${BTC_ADDRESS.slice(-6)}`;

  return (
    <footer className="bg-gradient-to-b from-historical-sepia to-[#4a2b0d] text-bitcoin-lightGold" aria-label={lang === 'zh' ? '页脚导航' : 'Footer navigation'}>
      {/* Main Footer Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-12">
          {/* Brand Column */}
          <div className="col-span-1 md:col-span-2 lg:col-span-1">
            <motion.div
              className="flex items-center gap-3 mb-4"
              whileHover={{ scale: 1.02 }}
            >
              <FaBitcoin className="text-3xl text-bitcoin-orange" aria-hidden="true" />
              <h3 className="text-xl font-bold text-white">{t.title}</h3>
            </motion.div>
            <p className="text-sm opacity-85 mb-5 leading-relaxed">
              {t.description}
            </p>
            <div className="flex flex-wrap gap-2.5">
              <a
                href={primaryHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => nextChapter && onResumeRead?.(nextChapter.id)}
                className="inline-flex items-center gap-2 bg-bitcoin-orange hover:bg-[#e07f0b] text-white hover:text-white font-semibold py-2 px-4 rounded-lg transition-colors focus-ring"
              >
                <FaBook aria-hidden="true" />
                {primaryLabel}
              </a>
              <a
                href={EBOOK_RELEASE_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="PDF / EPUB"
                className="inline-flex items-center gap-2 border border-bitcoin-orange text-bitcoin-lightGold hover:bg-bitcoin-orange hover:text-white font-semibold py-2 px-4 rounded-lg transition-colors focus-ring"
              >
                <FaDownload aria-hidden="true" />
                {t.downloadEbook}
              </a>
            </div>
          </div>

          {/* Quick Links (matching page & Navbar order) */}
          <div>
            <h4 className="text-lg font-semibold mb-4 text-white">{t.quickLinks}</h4>
            <ul className="space-y-2.5">
              <li>
                <button
                  type="button"
                  onClick={() => scrollToSection('timeline')}
                  className="text-sm opacity-85 hover:opacity-100 hover:text-bitcoin-orange transition-all focus-ring rounded"
                >
                  {t.timeline}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => scrollToSection('artifact-lab')}
                  className="text-sm opacity-85 hover:opacity-100 hover:text-bitcoin-orange transition-all focus-ring rounded"
                >
                  {t.lab}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => scrollToSection('figures')}
                  className="text-sm opacity-85 hover:opacity-100 hover:text-bitcoin-orange transition-all focus-ring rounded"
                >
                  {t.figures}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => scrollToSection('chapters')}
                  className="text-sm opacity-85 hover:opacity-100 hover:text-bitcoin-orange transition-all focus-ring rounded"
                >
                  {t.chapters}
                </button>
              </li>
            </ul>
          </div>

          {/* Connect */}
          <div>
            <h4 className="text-lg font-semibold mb-4 text-white">{t.connect}</h4>
            <div className="flex flex-col gap-3">
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 text-sm opacity-85 hover:opacity-100 hover:text-bitcoin-orange transition-all focus-ring rounded"
              >
                <FaGithub className="text-lg" aria-hidden="true" />
                GitHub
              </a>
              <a
                href="https://twitter.com/bhbtc1337"
                target="_blank"
                rel="noopener noreferrer"
                aria-label={lang === 'zh' ? 'Twitter 账号' : 'Twitter account'}
                className="flex items-center gap-3 text-sm opacity-85 hover:opacity-100 hover:text-bitcoin-orange transition-all focus-ring rounded"
              >
                <FaTwitter className="text-lg" aria-hidden="true" />
                Twitter
              </a>
              <a
                href={`https://njump.me/${NOSTR_NPUB}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Nostr"
                className="flex items-center gap-3 text-sm opacity-85 hover:opacity-100 hover:text-bitcoin-orange transition-all focus-ring rounded"
              >
                <FaBolt className="text-lg" aria-hidden="true" />
                Nostr
              </a>
              <a
                href={lang === 'en' ? '/Stories-about-Bitcoin/feed-en.xml' : '/Stories-about-Bitcoin/feed.xml'}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 text-sm opacity-85 hover:opacity-100 hover:text-bitcoin-orange transition-all focus-ring rounded"
              >
                <FaRss className="text-lg" aria-hidden="true" />
                RSS
              </a>
            </div>
          </div>

          {/* Support Project */}
          <div>
            <h4 className="text-lg font-semibold mb-4 text-white">{t.support}</h4>
            <p className="text-sm opacity-85 mb-3">{t.supportDesc}</p>

            {/* Lightning Address */}
            <div className="bg-black/25 rounded-lg p-3 mb-2.5 border border-white/10">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-1.5">
                  <FaBolt className="text-yellow-400 text-sm" aria-hidden="true" />
                  <span className="text-xs font-semibold text-yellow-300">{t.lnDonate}</span>
                </div>
                {copied === 'ln' && (
                  <span role="status" className="text-[11px] font-semibold text-emerald-300">
                    {t.copied}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <code className="text-[11px] opacity-95 flex-1 truncate select-all" title={LIGHTNING_ADDRESS}>{LIGHTNING_ADDRESS}</code>
                <button
                  type="button"
                  onClick={() => handleCopy(LIGHTNING_ADDRESS, 'ln')}
                  className="p-1.5 rounded hover:bg-white/10 hover:text-bitcoin-orange transition-colors focus-ring"
                  aria-label={`${t.copyAddress} (${t.lnDonate})`}
                  title={copied === 'ln' ? t.copied : t.copyAddress}
                >
                  {copied === 'ln' ? <FaCheck className="text-emerald-400 text-xs" /> : <FaCopy className="text-xs" />}
                </button>
                <button
                  type="button"
                  onClick={() => toggleQR('ln')}
                  aria-expanded={activeQR === 'ln'}
                  aria-label={activeQR === 'ln' ? t.hideQR : t.showQR}
                  title={activeQR === 'ln' ? t.hideQR : t.showQR}
                  className={`p-1.5 rounded transition-colors focus-ring ${
                    activeQR === 'ln' ? 'bg-bitcoin-orange text-white' : 'hover:bg-white/10 hover:text-bitcoin-orange'
                  }`}
                >
                  <FaQrcode className="text-xs" />
                </button>
              </div>
              {activeQR === 'ln' && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  className="mt-3 flex justify-center"
                >
                  <div className="bg-white p-2 rounded-lg">
                    <QRCodeSVG
                      value={`lightning:${LIGHTNING_ADDRESS}`}
                      size={120}
                      bgColor="#ffffff"
                      fgColor="#000000"
                    />
                  </div>
                </motion.div>
              )}
            </div>

            {/* BTC Address */}
            <div className="bg-black/25 rounded-lg p-3 mb-3 border border-white/10">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-1.5">
                  <FaBitcoin className="text-bitcoin-orange text-sm" aria-hidden="true" />
                  <span className="text-xs font-semibold text-bitcoin-orange">{t.btcDonate}</span>
                </div>
                {copied === 'btc' && (
                  <span role="status" className="text-[11px] font-semibold text-emerald-300">
                    {t.copied}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <code className="text-xs opacity-95 flex-1 truncate" title={BTC_ADDRESS}>{truncatedAddress}</code>
                <button
                  type="button"
                  onClick={() => handleCopy(BTC_ADDRESS, 'btc')}
                  className="p-1.5 rounded hover:bg-white/10 hover:text-bitcoin-orange transition-colors focus-ring"
                  aria-label={`${t.copyAddress} (${t.btcDonate})`}
                  title={copied === 'btc' ? t.copied : t.copyAddress}
                >
                  {copied === 'btc' ? <FaCheck className="text-emerald-400 text-xs" /> : <FaCopy className="text-xs" />}
                </button>
                <button
                  type="button"
                  onClick={() => toggleQR('btc')}
                  aria-expanded={activeQR === 'btc'}
                  aria-label={activeQR === 'btc' ? t.hideQR : t.showQR}
                  title={activeQR === 'btc' ? t.hideQR : t.showQR}
                  className={`p-1.5 rounded transition-colors focus-ring ${
                    activeQR === 'btc' ? 'bg-bitcoin-orange text-white' : 'hover:bg-white/10 hover:text-bitcoin-orange'
                  }`}
                >
                  <FaQrcode className="text-xs" />
                </button>
              </div>
              {activeQR === 'btc' && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  className="mt-3 flex justify-center"
                >
                  <div className="bg-white p-2 rounded-lg">
                    <QRCodeSVG
                      value={`bitcoin:${BTC_ADDRESS}`}
                      size={120}
                      bgColor="#ffffff"
                      fgColor="#000000"
                    />
                  </div>
                </motion.div>
              )}
            </div>

            {/* Share */}
            <div className="mt-3">
              <ShareButtons lang={lang} />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Bar */}
      <div className="border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex flex-col sm:flex-row justify-between items-center gap-2 text-xs opacity-75">
            <p>{t.copyright}</p>
            <div className="flex items-center gap-1.5">
              <span>{t.madeWith}</span>
              <FaHeart className="text-red-400" aria-hidden="true" />
              <span>· {t.license}</span>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
