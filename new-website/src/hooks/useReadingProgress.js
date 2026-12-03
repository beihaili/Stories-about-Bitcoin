import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { chapters } from '../data/chapters';

const STORAGE_KEY = 'readChapters';
const LAST_READ_KEY = 'lastReadChapterId';

const VALID_IDS = new Set(chapters.map((ch) => ch.id));

function getStoredChapters() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id) => VALID_IDS.has(id)))];
  } catch {
    return [];
  }
}

function getStoredLastReadId() {
  try {
    const raw = localStorage.getItem(LAST_READ_KEY);
    if (raw === null || raw === '') return null;
    const id = Number(raw);
    return Number.isInteger(id) && VALID_IDS.has(id) ? id : null;
  } catch {
    return null;
  }
}

function persistChapters(ids) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors
  }
}

function persistLastReadId(id) {
  try {
    if (id === null || id === undefined) {
      localStorage.removeItem(LAST_READ_KEY);
    } else {
      localStorage.setItem(LAST_READ_KEY, String(id));
    }
  } catch {
    // Ignore storage errors
  }
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export default function useReadingProgress({ onExternalSync } = {}) {
  const [readChapters, setReadChapters] = useState(getStoredChapters);
  const [lastReadChapterId, setLastReadChapterId] = useState(getStoredLastReadId);
  const readChaptersRef = useRef(readChapters);
  const onExternalSyncRef = useRef(onExternalSync);

  useEffect(() => {
    readChaptersRef.current = readChapters;
  }, [readChapters]);

  useEffect(() => {
    onExternalSyncRef.current = onExternalSync;
  }, [onExternalSync]);

  const syncFromStorage = useCallback(() => {
    const stored = getStoredChapters();
    const storedLast = getStoredLastReadId();
    const prev = readChaptersRef.current;
    if (!arraysEqual(prev, stored)) {
      readChaptersRef.current = stored;
      setReadChapters(stored);
      if (stored.length > prev.length) {
        onExternalSyncRef.current?.(stored);
      }
    }
    setLastReadChapterId((current) => (current === storedLast ? current : storedLast));
  }, []);

  // Automatically pick up progress recorded in HonKit reading tabs or other tabs
  useEffect(() => {
    const handleStorage = (e) => {
      if (e.key === STORAGE_KEY || e.key === LAST_READ_KEY || e.key === null) {
        syncFromStorage();
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncFromStorage();
      }
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', syncFromStorage);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', syncFromStorage);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [syncFromStorage]);

  const markAsRead = useCallback((chapterId) => {
    setLastReadChapterId(chapterId);
    persistLastReadId(chapterId);
    const prev = readChaptersRef.current;
    if (prev.includes(chapterId)) return prev;
    const updated = [...prev, chapterId];
    readChaptersRef.current = updated;
    setReadChapters(updated);
    persistChapters(updated);
    return updated;
  }, []);

  const unmarkAsRead = useCallback((chapterId) => {
    const prev = readChaptersRef.current;
    if (!prev.includes(chapterId)) return prev;
    const updated = prev.filter((id) => id !== chapterId);
    readChaptersRef.current = updated;
    setReadChapters(updated);
    persistChapters(updated);
    if (updated.length === 0) {
      setLastReadChapterId(null);
      persistLastReadId(null);
    } else {
      setLastReadChapterId((currentLast) => {
        if (currentLast !== chapterId) return currentLast;
        const fallback = updated[updated.length - 1];
        persistLastReadId(fallback);
        return fallback;
      });
    }
    return updated;
  }, []);

  const toggleRead = useCallback((chapterId) => {
    const currentlyRead = readChaptersRef.current.includes(chapterId);
    if (currentlyRead) {
      const updated = unmarkAsRead(chapterId);
      return { isNowRead: false, readChapters: updated };
    }
    const updated = markAsRead(chapterId);
    return { isNowRead: true, readChapters: updated };
  }, [markAsRead, unmarkAsRead]);

  const resetProgress = useCallback(() => {
    const snapshot = {
      readChapters: [...readChaptersRef.current],
      lastReadChapterId,
    };
    readChaptersRef.current = [];
    setReadChapters([]);
    setLastReadChapterId(null);
    persistChapters([]);
    persistLastReadId(null);
    return snapshot;
  }, [lastReadChapterId]);

  const restoreProgress = useCallback((snapshot) => {
    if (!snapshot) return;
    const restored = Array.isArray(snapshot.readChapters) ? snapshot.readChapters : [];
    const restoredLast = snapshot.lastReadChapterId ?? null;
    readChaptersRef.current = restored;
    setReadChapters(restored);
    setLastReadChapterId(restoredLast);
    persistChapters(restored);
    persistLastReadId(restoredLast);
  }, []);

  const isRead = useCallback((chapterId) => {
    return readChapters.includes(chapterId);
  }, [readChapters]);

  // Smartly determine the next unread chapter right after the user's last read spot
  const nextChapter = useMemo(() => {
    if (readChapters.length === 0 || readChapters.length >= chapters.length) {
      return null;
    }
    const readSet = new Set(readChapters);
    const anchorId = lastReadChapterId ?? readChapters[readChapters.length - 1];
    const anchorIdx = chapters.findIndex((ch) => ch.id === anchorId);

    if (anchorIdx >= 0) {
      for (let i = anchorIdx + 1; i < chapters.length; i++) {
        if (!readSet.has(chapters[i].id)) {
          return chapters[i];
        }
      }
    }

    return chapters.find((ch) => !readSet.has(ch.id)) || null;
  }, [readChapters, lastReadChapterId]);

  return {
    readChapters,
    lastReadChapterId,
    nextChapter,
    markAsRead,
    unmarkAsRead,
    toggleRead,
    resetProgress,
    restoreProgress,
    isRead,
    readCount: readChapters.length,
  };
}
