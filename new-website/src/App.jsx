import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { Helmet } from 'react-helmet-async';
import Hero from './components/home/Hero';
import Navbar from './components/common/Navbar';
import Footer from './components/common/Footer';
import BackToTop from './components/common/BackToTop';
import AchievementToast from './components/common/AchievementToast';
import ActionToast from './components/common/ActionToast';
import ErrorBoundary from './components/common/ErrorBoundary';
import useTheme from './hooks/useTheme';
import useReadingProgress from './hooks/useReadingProgress';
import useAchievements from './hooks/useAchievements';
import useBookmarks from './hooks/useBookmarks';
import { getChapterById } from './data/chapters';
import { getChapterLabel } from './utils/site';

const Timeline = lazy(() => import('./components/home/Timeline'));
const ArtifactDecoderLab = lazy(() => import('./components/home/ArtifactDecoderLab'));
const FiguresGallery = lazy(() => import('./components/home/FiguresGallery'));
const ChapterGrid = lazy(() => import('./components/home/ChapterGrid'));
const GiscusComments = lazy(() => import('./components/common/GiscusComments'));

const LoadingSpinner = () => (
  <div className="flex justify-center items-center py-20">
    <div className="w-10 h-10 border-4 border-bitcoin-orange border-t-transparent rounded-full animate-spin" />
  </div>
);

function getInitialLang() {
  // 1. URL param takes priority
  const params = new URLSearchParams(window.location.search);
  const urlLang = params.get('lang');
  if (urlLang === 'en' || urlLang === 'zh') return urlLang;

  // 2. localStorage
  try {
    const stored = localStorage.getItem('lang');
    if (stored === 'en' || stored === 'zh') return stored;
  } catch {
    // Ignore storage errors
  }

  // 3. Browser language detection
  const browserLang = navigator.language || navigator.userLanguage || '';
  if (browserLang.startsWith('zh')) return 'zh';
  if (browserLang.startsWith('en')) return 'en';

  return 'zh';
}

function getInitialLabArtifact() {
  const params = new URLSearchParams(window.location.search);
  const a = params.get('artifact');
  const validIds = new Set([
    'genesis-coinbase',
    'block-170-hal-finney',
    'pizza-10000-btc',
    'segwit-activation',
    'taproot-schnorr',
    'op-return-666666',
    'runes-ordinals-840000',
  ]);
  return a && validIds.has(a) ? a : 'genesis-coinbase';
}

function App() {
  const [lang, setLangState] = useState(getInitialLang);
  const [actionToast, setActionToast] = useState(null);
  const [selectedLabArtifactId, setSelectedLabArtifactId] = useState(getInitialLabArtifact);
  const [labInspectNonce, setLabInspectNonce] = useState(0);
  const { theme, toggleTheme } = useTheme();

  // We wire achievement check after reading progress updates (including cross-tab HonKit reads)
  const {
    readChapters,
    nextChapter,
    markAsRead,
    unmarkAsRead,
    toggleRead,
    resetProgress,
    restoreProgress,
    isRead,
    readCount,
  } = useReadingProgress();

  const {
    unlockedIds,
    unlockedCount,
    totalCount,
    newAchievement,
    dismissAchievement,
    resetAchievements,
    restoreAchievements,
    isPeriodComplete,
    checkAchievements,
    allAchievements,
  } = useAchievements(readChapters);

  const { toggleBookmark, isBookmarked, bookmarkCount } = useBookmarks();

  // Keep achievements synced if readChapters grows via external HonKit tab
  useEffect(() => {
    const handleFocusSync = () => {
      try {
        const stored = JSON.parse(localStorage.getItem('readChapters') || '[]');
        if (Array.isArray(stored) && stored.length > 0) {
          checkAchievements(stored);
        }
      } catch {
        // Ignore
      }
    };
    window.addEventListener('storage', handleFocusSync);
    window.addEventListener('focus', handleFocusSync);
    return () => {
      window.removeEventListener('storage', handleFocusSync);
      window.removeEventListener('focus', handleFocusSync);
    };
  }, [checkAchievements]);

  const handleMarkAsRead = useCallback((chapterId) => {
    const updated = markAsRead(chapterId);
    checkAchievements(updated);
  }, [markAsRead, checkAchievements]);

  const handleToggleRead = useCallback((chapterId) => {
    const { isNowRead, readChapters: updated } = toggleRead(chapterId);
    const ch = getChapterById(chapterId);
    const label = ch ? getChapterLabel(ch, lang) : '';

    if (isNowRead) {
      checkAchievements(updated);
      setActionToast({
        message: lang === 'zh' ? `已标记「${label}」为已读` : `Marked ${label} as read`,
        onUndo: () => unmarkAsRead(chapterId),
      });
    } else {
      setActionToast({
        message: lang === 'zh' ? `已将「${label}」改回未读` : `Marked ${label} as unread`,
        onUndo: () => {
          const restored = markAsRead(chapterId);
          checkAchievements(restored);
        },
      });
    }
  }, [toggleRead, lang, checkAchievements, unmarkAsRead, markAsRead]);

  const handleToggleBookmark = useCallback((chapterId) => {
    const wasBookmarked = isBookmarked(chapterId);
    toggleBookmark(chapterId);
    const ch = getChapterById(chapterId);
    const label = ch ? getChapterLabel(ch, lang) : '';

    setActionToast({
      message: wasBookmarked
        ? (lang === 'zh' ? `已取消收藏「${label}」` : `Removed ${label} from bookmarks`)
        : (lang === 'zh' ? `已收藏「${label}」` : `Bookmarked ${label}`),
      onUndo: () => toggleBookmark(chapterId),
      duration: 4000,
    });
  }, [isBookmarked, toggleBookmark, lang]);

  const handleResetProgress = useCallback(() => {
    const progressSnap = resetProgress();
    const achSnap = resetAchievements();
    setActionToast({
      message: lang === 'zh' ? '已清空阅读进度' : 'Reading progress cleared',
      onUndo: () => {
        restoreProgress(progressSnap);
        restoreAchievements(achSnap);
      },
      duration: 6000,
    });
  }, [resetProgress, resetAchievements, restoreProgress, restoreAchievements, lang]);

  const setLang = useCallback((newLang) => {
    const safeLang = newLang === 'en' ? 'en' : 'zh';
    setLangState(safeLang);
    try {
      localStorage.setItem('lang', safeLang);
    } catch {
      // Ignore storage errors
    }

    // Update URL param without reload
    const url = new URL(window.location);
    url.searchParams.set('lang', safeLang);
    window.history.replaceState({}, '', url);
  }, []);

  const handleInspectInLab = useCallback((artifactId) => {
    if (artifactId) {
      setSelectedLabArtifactId(artifactId);
      setLabInspectNonce((n) => n + 1);
    }
    const el = document.getElementById('artifact-lab');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  }, []);

  // Sync if URL changes externally (e.g. back/forward)
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const urlLang = params.get('lang');
      if (urlLang === 'en' || urlLang === 'zh') {
        setLangState(urlLang);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  return (
    <div className="min-h-screen">
      {/* Dynamic meta tags — override static index.html values based on language */}
      <Helmet>
        <html lang={lang === 'zh' ? 'zh-CN' : 'en'} />
        <title>
          {lang === 'zh'
            ? '比特币那些事儿 — 用文学风格讲述比特币历史'
            : 'Stories about Bitcoin — Bitcoin History in Literary Style'}
        </title>
        <meta property="og:title" content={lang === 'zh'
          ? '比特币那些事儿 — 用文学风格讲述比特币历史'
          : 'Stories about Bitcoin — Bitcoin History in Literary Style'} />
        <meta property="og:description" content={lang === 'zh'
          ? '39章开源双语电子书，覆盖1976-2025年比特币历史'
          : '39-chapter open-source bilingual ebook covering Bitcoin history from 1976 to 2025'} />
        <meta property="og:locale" content={lang === 'zh' ? 'zh_CN' : 'en_US'} />
        <meta name="twitter:title" content={lang === 'zh'
          ? '比特币那些事儿 — 用文学风格讲述比特币历史'
          : 'Stories about Bitcoin — Bitcoin History in Literary Style'} />
        <meta name="twitter:description" content={lang === 'zh'
          ? '39章开源双语电子书，覆盖1976-2025年比特币历史'
          : '39-chapter open-source bilingual ebook covering Bitcoin history from 1976 to 2025'} />
      </Helmet>

      {/* Skip to content link for keyboard users */}
      <a href="#main-content" className="skip-link">
        {lang === 'zh' ? '跳转到主要内容' : 'Skip to main content'}
      </a>

      {/* Navigation */}
      <Navbar
        lang={lang}
        setLang={setLang}
        theme={theme}
        toggleTheme={toggleTheme}
        nextChapter={nextChapter}
        onResumeRead={handleMarkAsRead}
      />

      <main id="main-content" className="relative z-0 isolate">
        {/* Hero Section */}
        <section id="hero">
          <Hero
            lang={lang}
            nextChapter={nextChapter}
            readCount={readCount}
            onResumeRead={handleMarkAsRead}
          />
        </section>

        {/* Timeline Section */}
        <section id="timeline" className="scroll-mt-16 sm:scroll-mt-20">
          <Suspense fallback={<LoadingSpinner />}>
            <Timeline
              lang={lang}
              setLang={setLang}
              onReadChapter={handleMarkAsRead}
              onInspectInLab={handleInspectInLab}
            />
          </Suspense>
        </section>

        {/* 7 Classic On-Chain Artifacts Byte-Level Decoder Lab */}
        <section id="artifact-lab" className="scroll-mt-16 sm:scroll-mt-20">
          <Suspense fallback={<LoadingSpinner />}>
            <ArtifactDecoderLab
              lang={lang}
              setLang={setLang}
              selectedArtifactId={selectedLabArtifactId}
              inspectNonce={labInspectNonce}
              onSelectArtifact={setSelectedLabArtifactId}
              onReadChapter={handleMarkAsRead}
            />
          </Suspense>
        </section>

        {/* Key Figures Gallery */}
        <section id="figures" className="scroll-mt-16 sm:scroll-mt-20">
          <Suspense fallback={<LoadingSpinner />}>
            <FiguresGallery lang={lang} onReadChapter={handleMarkAsRead} />
          </Suspense>
        </section>

        {/* Chapters Grid */}
        <section id="chapters" className="scroll-mt-16 sm:scroll-mt-20">
          <Suspense fallback={<LoadingSpinner />}>
            <ChapterGrid
              lang={lang}
              markAsRead={handleMarkAsRead}
              toggleRead={handleToggleRead}
              resetProgress={handleResetProgress}
              isRead={isRead}
              readCount={readCount}
              nextChapter={nextChapter}
              unlockedIds={unlockedIds}
              unlockedCount={unlockedCount}
              totalAchievements={totalCount}
              allAchievements={allAchievements}
              isPeriodComplete={isPeriodComplete}
              isBookmarked={isBookmarked}
              bookmarkCount={bookmarkCount}
              toggleBookmark={handleToggleBookmark}
            />
          </Suspense>
        </section>

        {/* Discussion Section */}
        <ErrorBoundary lang={lang}>
          <Suspense fallback={<LoadingSpinner />}>
            <GiscusComments lang={lang} theme={theme} />
          </Suspense>
        </ErrorBoundary>
      </main>

      {/* Footer */}
      <Footer
        lang={lang}
        nextChapter={nextChapter}
        onResumeRead={handleMarkAsRead}
      />

      {/* Back to Top */}
      <BackToTop lang={lang} />

      {/* Undoable Action Feedback Toast */}
      <ActionToast
        toast={actionToast}
        lang={lang}
        onDismiss={() => setActionToast(null)}
      />

      {/* Achievement Toast */}
      <AchievementToast
        achievement={newAchievement}
        lang={lang}
        onDismiss={dismissAchievement}
      />
    </div>
  );
}

export default App;
