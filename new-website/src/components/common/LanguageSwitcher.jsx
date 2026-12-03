import { motion } from 'framer-motion';

const LanguageSwitcher = ({ lang, setLang, isCompact = false }) => {
  if (isCompact) {
    return (
      <div
        role="group"
        aria-label={lang === 'zh' ? '切换语言' : 'Switch language'}
        className="flex gap-1 bg-gray-100 dark:bg-gray-800 rounded-full p-1 border border-gray-200/80 dark:border-gray-700"
      >
        <button
          type="button"
          onClick={() => setLang('zh')}
          aria-pressed={lang === 'zh'}
          className={`px-2 sm:px-3 py-1 rounded-full text-xs sm:text-sm font-semibold transition-all duration-200 focus-ring ${
            lang === 'zh'
              ? 'bg-bitcoin-orange text-white shadow-sm'
              : 'text-historical-sepia dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
          }`}
        >
          中
        </button>
        <button
          type="button"
          onClick={() => setLang('en')}
          aria-pressed={lang === 'en'}
          className={`px-2 sm:px-3 py-1 rounded-full text-xs sm:text-sm font-semibold transition-all duration-200 focus-ring ${
            lang === 'en'
              ? 'bg-bitcoin-orange text-white shadow-sm'
              : 'text-historical-sepia dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
          }`}
        >
          EN
        </button>
      </div>
    );
  }

  return (
    <motion.div
      role="group"
      aria-label={lang === 'zh' ? '切换语言' : 'Switch language'}
      className="fixed top-6 right-6 z-50 flex gap-2 bg-white dark:bg-gray-800 rounded-full shadow-lg p-2 border border-gray-200/80 dark:border-gray-700"
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.5 }}
    >
      <button
        type="button"
        onClick={() => setLang('zh')}
        aria-pressed={lang === 'zh'}
        className={`px-4 py-2 rounded-full font-semibold transition-all duration-200 focus-ring ${
          lang === 'zh'
            ? 'bg-bitcoin-orange text-white shadow-md'
            : 'text-historical-sepia dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
        }`}
      >
        中文
      </button>
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        className={`px-4 py-2 rounded-full font-semibold transition-all duration-200 focus-ring ${
          lang === 'en'
            ? 'bg-bitcoin-orange text-white shadow-md'
            : 'text-historical-sepia dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
        }`}
      >
        English
      </button>
    </motion.div>
  );
};

export default LanguageSwitcher;
