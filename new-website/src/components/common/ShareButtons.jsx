import { useState, useEffect, useRef } from 'react';
import { FaTwitter, FaTelegramPlane, FaWeixin, FaLink, FaCheck, FaShareAlt } from 'react-icons/fa';
import { SITE_BASE_URL, copyToClipboard } from '../../utils/site';

const ShareButtons = ({ url, title, lang = 'zh', compact = false }) => {
  const [copied, setCopied] = useState(false);
  const [showWeChatHint, setShowWeChatHint] = useState(false);
  const wechatRef = useRef(null);
  const copiedTimerRef = useRef(null);
  const wechatTimerRef = useRef(null);

  const shareUrl = url || `${SITE_BASE_URL}/`;
  const shareTitle = title || (lang === 'zh' ? '比特币那些事儿' : 'Stories about Bitcoin');

  const tweetText = lang === 'zh'
    ? `${shareTitle} - 用《明朝那些事儿》风格讲述1976-2025年比特币历史的39章开源双语电子书 #Bitcoin #比特币`
    : `${shareTitle} - Bitcoin's 1976-2025 history in 39 chapters. Open source & bilingual. #Bitcoin #CryptoHistory`;

  useEffect(() => {
    return () => {
      clearTimeout(copiedTimerRef.current);
      clearTimeout(wechatTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!showWeChatHint) return;
    const handleOutside = (e) => {
      if (wechatRef.current && !wechatRef.current.contains(e.target)) {
        setShowWeChatHint(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setShowWeChatHint(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showWeChatHint]);

  const handleCopyLink = async () => {
    const ok = await copyToClipboard(shareUrl);
    if (!ok) return false;
    setCopied(true);
    clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    return true;
  };

  const handleWeChatClick = async (e) => {
    e.stopPropagation();
    if (showWeChatHint) {
      // Pressing again cleanly closes the popover without duplicating the action
      setShowWeChatHint(false);
      clearTimeout(wechatTimerRef.current);
      return;
    }
    const ok = await handleCopyLink();
    if (!ok) return;
    setShowWeChatHint(true);
    clearTimeout(wechatTimerRef.current);
    wechatTimerRef.current = setTimeout(() => setShowWeChatHint(false), 3500);
  };

  const buttons = [
    {
      icon: FaTwitter,
      label: 'Twitter',
      color: 'hover:bg-[#1DA1F2] hover:text-white',
      href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(tweetText)}&url=${encodeURIComponent(shareUrl)}`,
    },
    {
      icon: FaTelegramPlane,
      label: 'Telegram',
      color: 'hover:bg-[#0088cc] hover:text-white',
      href: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareTitle)}`,
    },
  ];

  const btnSize = compact ? 'w-8 h-8 text-sm' : 'w-9 h-9 text-sm';

  return (
    <div className="flex items-center gap-2">
      {buttons.map((btn) => (
        <a
          key={btn.label}
          href={btn.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={btn.label}
          className={`${btnSize} flex items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 transition-all duration-200 focus-ring ${btn.color}`}
          title={btn.label}
          onClick={(e) => e.stopPropagation()}
        >
          <btn.icon />
        </a>
      ))}

      {/* WeChat - copies link and toggles hint */}
      <div className="relative" ref={wechatRef}>
        <button
          type="button"
          className={`${btnSize} flex items-center justify-center rounded-full transition-all duration-200 focus-ring ${
            showWeChatHint
              ? 'bg-[#07C160] text-white'
              : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-[#07C160] hover:text-white'
          }`}
          title={lang === 'zh' ? '微信分享' : 'WeChat'}
          aria-label={lang === 'zh' ? '微信分享' : 'WeChat'}
          aria-expanded={showWeChatHint}
          onClick={handleWeChatClick}
        >
          <FaWeixin />
        </button>
        {showWeChatHint && (
          <div
            role="status"
            aria-live="polite"
            className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 rounded-lg shadow-xl px-3 py-2 text-xs text-center whitespace-nowrap z-50"
          >
            <p className="font-medium">
              {lang === 'zh' ? '链接已复制，去微信粘贴分享' : 'Link copied! Paste in WeChat'}
            </p>
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 rotate-45 w-2 h-2 bg-gray-900 dark:bg-gray-100" />
          </div>
        )}
      </div>

      {/* Copy Link */}
      <button
        type="button"
        className={`${btnSize} flex items-center justify-center rounded-full transition-all duration-200 focus-ring ${
          copied
            ? 'bg-emerald-500 text-white'
            : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-bitcoin-orange hover:text-white'
        }`}
        title={copied ? (lang === 'zh' ? '已复制链接' : 'Link copied') : (lang === 'zh' ? '复制链接' : 'Copy Link')}
        aria-label={copied ? (lang === 'zh' ? '已复制链接' : 'Link copied') : (lang === 'zh' ? '复制链接' : 'Copy Link')}
        onClick={(e) => {
          e.stopPropagation();
          handleCopyLink();
        }}
      >
        {copied ? <FaCheck /> : <FaLink />}
      </button>
    </div>
  );
};

export const ShareButton = ({ url, title, lang = 'zh' }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        className={`w-9 h-9 flex items-center justify-center rounded-full transition-all duration-200 shadow-sm focus-ring ${
          isOpen
            ? 'bg-bitcoin-orange text-white'
            : 'bg-white/90 dark:bg-gray-900/85 text-gray-700 dark:text-gray-200 hover:text-bitcoin-orange dark:hover:text-bitcoin-orange hover:bg-white dark:hover:bg-gray-900'
        }`}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        aria-expanded={isOpen}
        aria-haspopup="true"
        aria-label={lang === 'zh' ? (isOpen ? '收起分享选项' : '分享本章') : (isOpen ? 'Close share menu' : 'Share chapter')}
        title={lang === 'zh' ? '分享' : 'Share'}
      >
        <FaShareAlt className="text-xs" />
      </button>
      {isOpen && (
        <div
          className="absolute top-full right-0 mt-2 bg-white dark:bg-gray-800 rounded-xl shadow-2xl border border-gray-200 dark:border-gray-700 p-2.5 z-50"
          onClick={(e) => e.stopPropagation()}
        >
          <ShareButtons url={url} title={title} lang={lang} compact />
        </div>
      )}
    </div>
  );
};

export default ShareButtons;
