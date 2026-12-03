import { useState, useCallback, useMemo, useRef } from 'react';
import { chapters, periods } from '../data/chapters';

const STORAGE_KEY = 'achievements';

const PERIOD_ICONS = {
  prologue: '📖',
  genesis: '🔮',
  'first-steps': '👤',
  'rising-storm': '🌪️',
  undercurrents: '🌊',
  'civil-war': '⚔️',
  'suit-revolution': '🏛️',
  'future-promise': '🚀',
  special: '💐',
};

const MILESTONES = [
  {
    id: 'starter',
    threshold: 1,
    name: { zh: '启程者', en: 'Starter' },
    icon: '🚀',
    description: { zh: '阅读第 1 章', en: 'Read your first chapter' },
  },
  {
    id: 'explorer',
    threshold: 5,
    name: { zh: '探索者', en: 'Explorer' },
    icon: '🧭',
    description: { zh: '累计阅读 5 章', en: 'Read 5 chapters' },
  },
  {
    id: 'scholar',
    threshold: 10,
    name: { zh: '学者', en: 'Scholar' },
    icon: '📚',
    description: { zh: '累计阅读 10 章', en: 'Read 10 chapters' },
  },
  {
    id: 'master',
    threshold: 20,
    name: { zh: '大师', en: 'Master' },
    icon: '🎓',
    description: { zh: '累计阅读 20 章', en: 'Read 20 chapters' },
  },
  {
    id: 'completionist',
    threshold: chapters.length,
    name: { zh: '全书通关', en: 'Completionist' },
    icon: '👑',
    description: {
      zh: `阅读全部 ${chapters.length} 章`,
      en: `Read all ${chapters.length} chapters`,
    },
  },
];

// Dynamically derived from periods + chapters so badges never drift out of sync
const PERIOD_BADGES = periods.map((period) => {
  const chapterIds = chapters
    .filter((ch) => ch.period === period.id)
    .map((ch) => ch.id);
  const count = chapterIds.length;

  return {
    id: `badge-${period.id}`,
    period: period.id,
    chapterIds,
    icon: PERIOD_ICONS[period.id] || '🏅',
    name: {
      zh: `${period.name.zh}通关`,
      en: `${period.name.en} Complete`,
    },
    description: {
      zh: `读完「${period.name.zh}」全部 ${count} 章`,
      en: `Complete all ${count} ${count === 1 ? 'chapter' : 'chapters'} in ${period.name.en}`,
    },
  };
});

export const ALL_ACHIEVEMENTS = [...MILESTONES, ...PERIOD_BADGES];

function getStoredAchievements() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistAchievements(ids) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors
  }
}

export function computeUnlocked(readChapters) {
  const readSet = new Set(readChapters);
  const unlocked = [];

  for (const m of MILESTONES) {
    if (readSet.size >= m.threshold) {
      unlocked.push(m.id);
    }
  }

  for (const b of PERIOD_BADGES) {
    if (b.chapterIds.length > 0 && b.chapterIds.every((id) => readSet.has(id))) {
      unlocked.push(b.id);
    }
  }

  return unlocked;
}

export default function useAchievements(readChapters = []) {
  const [shownIds, setShownIds] = useState(getStoredAchievements);
  const shownIdsRef = useRef(shownIds);
  const [newAchievement, setNewAchievement] = useState(null);

  const unlockedIds = useMemo(() => computeUnlocked(readChapters), [readChapters]);

  // Event-driven notification using the exact updated chapter list (zero stale closures)
  const checkAchievements = useCallback((nextReadChapters) => {
    const nextUnlocked = computeUnlocked(nextReadChapters);
    const currentShown = shownIdsRef.current;
    const newlyUnlocked = nextUnlocked.filter((id) => !currentShown.includes(id));

    if (newlyUnlocked.length > 0) {
      const updated = [...currentShown, ...newlyUnlocked];
      shownIdsRef.current = updated;
      setShownIds(updated);
      persistAchievements(updated);
      const achievement = ALL_ACHIEVEMENTS.find((a) => a.id === newlyUnlocked[0]);
      if (achievement) {
        setNewAchievement(achievement);
      }
    }
  }, []);

  const dismissAchievement = useCallback(() => {
    setNewAchievement(null);
  }, []);

  const resetAchievements = useCallback(() => {
    const snapshot = [...shownIdsRef.current];
    shownIdsRef.current = [];
    setShownIds([]);
    setNewAchievement(null);
    persistAchievements([]);
    return snapshot;
  }, []);

  const restoreAchievements = useCallback((snapshot) => {
    if (!Array.isArray(snapshot)) return;
    shownIdsRef.current = snapshot;
    setShownIds(snapshot);
    persistAchievements(snapshot);
  }, []);

  const isPeriodComplete = useCallback((periodId) => {
    const badge = PERIOD_BADGES.find((b) => b.period === periodId);
    if (!badge || badge.chapterIds.length === 0) return false;
    const readSet = new Set(readChapters);
    return badge.chapterIds.every((id) => readSet.has(id));
  }, [readChapters]);

  return {
    unlockedIds,
    unlockedCount: unlockedIds.length,
    totalCount: ALL_ACHIEVEMENTS.length,
    newAchievement,
    dismissAchievement,
    resetAchievements,
    restoreAchievements,
    isPeriodComplete,
    checkAchievements,
    onChapterRead: checkAchievements,
    allAchievements: ALL_ACHIEVEMENTS,
  };
}
