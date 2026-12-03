import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const AUTO_DISMISS_MS = 5000;

const AchievementToast = ({ achievement, lang = 'zh', onDismiss }) => {
  const timerRef = useRef(null);

  useEffect(() => {
    if (!achievement) return;
    timerRef.current = setTimeout(onDismiss, AUTO_DISMISS_MS);

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(timerRef.current);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [achievement, onDismiss]);

  const handlePause = () => {
    clearTimeout(timerRef.current);
  };

  const handleResume = () => {
    if (!achievement) return;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(onDismiss, 2500);
  };

  return (
    <AnimatePresence>
      {achievement && (
        <motion.div
          role="alert"
          onMouseEnter={handlePause}
          onMouseLeave={handleResume}
          onFocus={handlePause}
          onBlur={handleResume}
          className="fixed bottom-20 right-6 z-50 bg-gradient-to-r from-bitcoin-orange to-[#d97706] text-white rounded-xl shadow-2xl p-4 max-w-xs border border-white/20"
          initial={{ opacity: 0, x: 100, scale: 0.85 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 100, scale: 0.85 }}
          transition={{ type: 'spring', damping: 22, stiffness: 300 }}
        >
          <div className="flex items-start gap-3">
            <span className="text-3xl" aria-hidden="true">{achievement.icon}</span>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium opacity-95">
                {lang === 'zh' ? '🎉 成就解锁！' : '🎉 Achievement Unlocked!'}
              </p>
              <p className="font-bold text-sm mt-0.5">{achievement.name[lang]}</p>
              {achievement.description && (
                <p className="text-xs opacity-90 mt-0.5">{achievement.description[lang]}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onDismiss}
              className="text-white/80 hover:text-white text-lg leading-none focus-ring rounded px-1"
              aria-label={lang === 'zh' ? '关闭' : 'Close'}
            >
              ×
            </button>
          </div>
          {/* Auto-dismiss progress bar */}
          <motion.div
            key={achievement.id || achievement.name?.zh}
            className="absolute bottom-0 left-0 h-1 bg-white/40 rounded-b-xl"
            initial={{ width: '100%' }}
            animate={{ width: '0%' }}
            transition={{ duration: AUTO_DISMISS_MS / 1000, ease: 'linear' }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default AchievementToast;
