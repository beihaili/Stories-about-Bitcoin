import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const ActionToast = ({ toast, lang = 'zh', onDismiss }) => {
  const timerRef = useRef(null);

  useEffect(() => {
    if (!toast) return;
    const duration = toast.duration ?? 5000;
    timerRef.current = setTimeout(onDismiss, duration);

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(timerRef.current);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [toast, onDismiss]);

  const handlePause = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  };

  const handleResume = () => {
    if (!toast) return;
    timerRef.current = setTimeout(onDismiss, 2500);
  };

  return (
    <AnimatePresence>
      {toast && (
        <div className="fixed inset-x-4 bottom-6 z-50 flex justify-center pointer-events-none">
          <motion.div
            role="status"
            aria-live="polite"
            onMouseEnter={handlePause}
            onMouseLeave={handleResume}
            onFocus={handlePause}
            onBlur={handleResume}
            className="pointer-events-auto inline-flex items-center gap-3 bg-gray-900/95 dark:bg-gray-800/95 backdrop-blur-md text-white px-4 py-3 rounded-xl shadow-2xl border border-white/15 dark:border-bitcoin-orange/40 max-w-md"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ duration: 0.2 }}
          >
            <span className="text-sm font-medium leading-snug">{toast.message}</span>
            {toast.onUndo && (
              <button
                type="button"
                onClick={() => {
                  toast.onUndo();
                  onDismiss();
                }}
                className="text-sm font-semibold text-bitcoin-orange hover:text-bitcoin-gold hover:underline whitespace-nowrap focus-ring rounded px-1"
              >
                {toast.undoLabel || (lang === 'zh' ? '撤销' : 'Undo')}
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              aria-label={lang === 'zh' ? '关闭提示' : 'Dismiss notification'}
              className="text-white/70 hover:text-white text-base leading-none pl-1 focus-ring rounded"
            >
              ×
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default ActionToast;
