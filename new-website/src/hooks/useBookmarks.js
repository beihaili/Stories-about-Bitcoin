import { useState, useCallback, useEffect } from 'react';

const STORAGE_KEY = 'bookmarkedChapters';

function getStoredBookmarks() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? [...new Set(parsed)] : [];
  } catch {
    return [];
  }
}

function persistBookmarks(ids) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors
  }
}

export default function useBookmarks() {
  const [bookmarks, setBookmarks] = useState(getStoredBookmarks);

  useEffect(() => {
    const sync = () => {
      const stored = getStoredBookmarks();
      setBookmarks((prev) => {
        if (prev.length === stored.length && prev.every((id, i) => id === stored[i])) {
          return prev;
        }
        return stored;
      });
    };
    const handleStorage = (e) => {
      if (e.key === STORAGE_KEY || e.key === null) sync();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') sync();
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const toggleBookmark = useCallback((chapterId) => {
    let added = false;
    setBookmarks((prev) => {
      const exists = prev.includes(chapterId);
      added = !exists;
      const updated = exists
        ? prev.filter((id) => id !== chapterId)
        : [...prev, chapterId];
      persistBookmarks(updated);
      return updated;
    });
    return added;
  }, []);

  const isBookmarked = useCallback((chapterId) => {
    return bookmarks.includes(chapterId);
  }, [bookmarks]);

  return { bookmarks, toggleBookmark, isBookmarked, bookmarkCount: bookmarks.length };
}
