import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FaBook, FaGithub, FaBars, FaTimes, FaSun, FaMoon } from 'react-icons/fa';
import LanguageSwitcher from './LanguageSwitcher';
import { GITHUB_REPO_URL, getBookUrl, getChapterUrl, getChapterLabel } from '../../utils/site';

const SECTION_IDS = ['timeline', 'artifact-lab', 'figures', 'chapters'];

const Navbar = ({ lang: rawLang = 'zh', setLang, theme, toggleTheme, nextChapter = null, onResumeRead }) => {
  const lang = rawLang === 'en' ? 'en' : 'zh';
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState('');

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 50);

      // Highlight whichever major section is currently in focus
      const offset = 140;
      let current = '';
      for (const id of SECTION_IDS) {
        const el = document.getElementById(id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= offset && rect.bottom > offset) {
          current = id;
          break;
        }
      }
      setActiveSection(current);
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Close mobile drawer on Escape and prevent background scroll while open
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMobileMenuOpen]);

  const content = {
    zh: {
      title: '比特币那些事儿',
      read: '开始阅读',
      continueRead: '继续阅读',
      chapters: '章节目录',
      timeline: '时间线',
      lab: '字节实验室',
      figures: '关键人物',
    },
    en: {
      title: 'Stories about Bitcoin',
      read: 'Start Reading',
      continueRead: 'Continue Reading',
      chapters: 'Chapters',
      timeline: 'Timeline',
      lab: 'Byte Lab',
      figures: 'Key Figures',
    }
  };

  const t = content[lang];
  const primaryHref = nextChapter ? (getChapterUrl(nextChapter, lang) || getBookUrl(lang)) : getBookUrl(lang);
  const primaryLabel = nextChapter ? t.continueRead : t.read;
  const primaryTitle = nextChapter
    ? `${getChapterLabel(nextChapter, lang)} · ${nextChapter.title[lang]}`
    : t.read;

  const scrollToSection = (id) => {
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
    setIsMobileMenuOpen(false);
  };

  const navItems = [
    { id: 'timeline', label: t.timeline },
    { id: 'artifact-lab', label: t.lab },
    { id: 'figures', label: t.figures },
    { id: 'chapters', label: t.chapters },
  ];

  const handlePrimaryClick = () => {
    setIsMobileMenuOpen(false);
    if (nextChapter) {
      onResumeRead?.(nextChapter.id);
    }
  };

  return (
    <>
      <nav
        aria-label={lang === 'zh' ? '主导航' : 'Main navigation'}
        className={`fixed top-0 left-0 right-0 z-50 transition-colors duration-200 ${
          isScrolled
            ? 'bg-white dark:bg-gray-900 shadow-lg border-b border-amber-900/10 dark:border-gray-800'
            : 'bg-transparent'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between h-16 sm:h-20">
            {/* Logo */}
            <motion.a
              href="#hero"
              className="flex items-center gap-2 sm:gap-3 focus-ring rounded-lg px-1"
              whileHover={{ scale: 1.02 }}
              onClick={(e) => {
                e.preventDefault();
                setIsMobileMenuOpen(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <FaBook className="text-xl sm:text-2xl text-bitcoin-orange" aria-hidden="true" />
              <span className="font-bold text-sm sm:text-lg whitespace-nowrap text-historical-sepia dark:text-bitcoin-lightGold">
                {t.title}
              </span>
            </motion.a>

            {/* Desktop Navigation */}
            <div className="hidden md:flex items-center gap-5 lg:gap-7">
              {navItems.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => scrollToSection(item.id)}
                    aria-current={isActive ? 'location' : undefined}
                    className={`relative py-1 font-medium transition-colors focus-ring rounded ${
                      isActive
                        ? 'text-bitcoin-orange font-semibold'
                        : isScrolled
                          ? 'text-historical-antique dark:text-gray-300 hover:text-bitcoin-orange dark:hover:text-bitcoin-orange'
                          : 'text-historical-sepia dark:text-gray-200 hover:text-bitcoin-orange dark:hover:text-bitcoin-orange'
                    }`}
                  >
                    {item.label}
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 right-0 -bottom-0.5 h-0.5 bg-bitcoin-orange rounded-full"
                      />
                    )}
                  </button>
                );
              })}

              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={lang === 'zh' ? 'GitHub 仓库' : 'GitHub repository'}
                title="GitHub"
                className={`p-2 rounded-full transition-colors focus-ring ${
                  isScrolled
                    ? 'text-historical-antique dark:text-gray-300 hover:text-bitcoin-orange dark:hover:text-bitcoin-orange'
                    : 'text-historical-sepia dark:text-gray-200 hover:text-bitcoin-orange dark:hover:text-bitcoin-orange'
                }`}
              >
                <FaGithub className="text-xl" />
              </a>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={lang === 'zh' ? (theme === 'dark' ? '切换到浅色模式' : '切换到深色模式') : (theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode')}
                title={lang === 'zh' ? (theme === 'dark' ? '切换到浅色模式' : '切换到深色模式') : (theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode')}
                className={`p-2 rounded-full transition-colors focus-ring ${
                  isScrolled
                    ? 'text-historical-antique dark:text-gray-300 hover:text-bitcoin-orange dark:hover:text-bitcoin-orange'
                    : 'text-historical-sepia dark:text-gray-200 hover:text-bitcoin-orange dark:hover:text-bitcoin-orange'
                }`}
              >
                {theme === 'dark' ? <FaSun className="text-lg" /> : <FaMoon className="text-lg" />}
              </button>

              <LanguageSwitcher lang={lang} setLang={setLang} isCompact />

              <a
                href={primaryHref}
                target="_blank"
                rel="noopener noreferrer"
                title={primaryTitle}
                onClick={handlePrimaryClick}
                className="btn-primary text-sm px-4 py-2 hover:text-white"
              >
                {primaryLabel}
              </a>
            </div>

            {/* Mobile Controls */}
            <div className="flex items-center gap-2 sm:gap-3 md:hidden">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={lang === 'zh' ? (theme === 'dark' ? '切换到浅色模式' : '切换到深色模式') : (theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode')}
                className="p-2 text-historical-sepia dark:text-gray-200 hover:text-bitcoin-orange focus-ring rounded-full"
              >
                {theme === 'dark' ? <FaSun className="text-lg" /> : <FaMoon className="text-lg" />}
              </button>
              <LanguageSwitcher lang={lang} setLang={setLang} isCompact />
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen((prev) => !prev)}
                aria-expanded={isMobileMenuOpen}
                aria-label={lang === 'zh' ? (isMobileMenuOpen ? '关闭菜单' : '切换菜单') : (isMobileMenuOpen ? 'Close menu' : 'Toggle menu')}
                className="p-2 text-historical-sepia dark:text-gray-200 hover:text-bitcoin-orange focus-ring rounded-full"
              >
                {isMobileMenuOpen ? <FaTimes className="text-xl" /> : <FaBars className="text-xl" />}
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* Mobile Menu */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={lang === 'zh' ? '导航菜单' : 'Navigation menu'}
            className="fixed inset-0 z-40 bg-white/98 dark:bg-gray-900/98 backdrop-blur-md md:hidden"
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={{ duration: 0.2 }}
          >
            <div className="flex flex-col items-center justify-center h-full gap-6 pt-20 px-6">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className={`text-xl font-medium transition-colors focus-ring rounded px-4 py-2 ${
                    activeSection === item.id
                      ? 'text-bitcoin-orange font-bold'
                      : 'text-historical-sepia dark:text-gray-200 hover:text-bitcoin-orange'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setIsMobileMenuOpen(false)}
                className="flex items-center gap-2 text-xl font-medium text-historical-sepia dark:text-gray-200 hover:text-bitcoin-orange transition-colors focus-ring rounded px-4 py-2"
              >
                <FaGithub />
                GitHub
              </a>
              <a
                href={primaryHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handlePrimaryClick}
                className="btn-primary text-lg px-8 py-3 mt-2 hover:text-white text-center"
              >
                {primaryLabel}
                {nextChapter && (
                  <span className="block text-xs font-normal opacity-90 mt-0.5">
                    {getChapterLabel(nextChapter, lang)} · {nextChapter.title[lang]}
                  </span>
                )}
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default Navbar;
