import { useState, useEffect, useCallback } from 'react';
import { ConceptUserRecord, MasteryLevel, StudyStore } from '../types';
import {
  applyDailyStudyTouch,
  computeNextSrsState,
  computeSrsFromMastery
} from '../utils/srsEngine';

const STORAGE_KEY = 'math_reaper_study_store_v1';

const DEFAULT_RECORD: ConceptUserRecord = {
  starred: false,
  mastery: 'new',
  wrongCount: 0,
  correctCount: 0,
  note: ''
};

const DEFAULT_STORE: StudyStore = {
  records: {},
  theme: 'dark',
  totalQuizAnswered: 0,
  totalQuizCorrect: 0,
  maxCombo: 0,
  streakDays: 0,
  bestStreakDays: 0,
  lastStudyDate: null,
  dailyStudyDate: '',
  dailyReviewedCount: 0
};

function applySrsToRecord(
  base: ConceptUserRecord,
  srs: { srsBox?: number; nextReviewDate?: string; srsReps?: number }
): ConceptUserRecord {
  const next: ConceptUserRecord = { ...base };
  if (typeof srs.srsBox === 'number') next.srsBox = srs.srsBox;
  else delete next.srsBox;
  if (typeof srs.nextReviewDate === 'string') next.nextReviewDate = srs.nextReviewDate;
  else delete next.nextReviewDate;
  if (typeof srs.srsReps === 'number') next.srsReps = srs.srsReps;
  else delete next.srsReps;
  return next;
}

// 向下相容遷移：將舊版小寫 ID 自動轉為 02_題庫編碼規範 v0.11 之 CON 大寫編碼
function migrateLegacyRecordId(id: string): string {
  const m1 = /^m1-u(\d{2})-(\d{2})$/i.exec(id);
  if (m1) return `CON-10-1-U${m1[1]}-${m1[2]}`;
  const mj1 = /^mj1-u(\d{2})-(\d{2})$/i.exec(id);
  if (mj1) return `CON-12P-1-U${mj1[1]}-${mj1[2]}`;
  return id;
}

function migrateRecordsMap(
  rawRecords?: Record<string, ConceptUserRecord>
): Record<string, ConceptUserRecord> {
  if (!rawRecords) return {};
  const next: Record<string, ConceptUserRecord> = {};
  for (const [key, value] of Object.entries(rawRecords)) {
    const normalizedKey = migrateLegacyRecordId(key);
    if (!next[normalizedKey] || key === normalizedKey) {
      next[normalizedKey] = value;
    }
  }
  return next;
}

function loadStore(): StudyStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STORE;
    const parsed = JSON.parse(raw) as Partial<StudyStore>;
    return {
      records: migrateRecordsMap(parsed.records),
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      totalQuizAnswered: parsed.totalQuizAnswered ?? 0,
      totalQuizCorrect: parsed.totalQuizCorrect ?? 0,
      maxCombo: typeof parsed.maxCombo === 'number' ? parsed.maxCombo : 0,
      streakDays: typeof parsed.streakDays === 'number' ? parsed.streakDays : 0,
      bestStreakDays: typeof parsed.bestStreakDays === 'number' ? parsed.bestStreakDays : 0,
      lastStudyDate: typeof parsed.lastStudyDate === 'string' ? parsed.lastStudyDate : null,
      dailyStudyDate: typeof parsed.dailyStudyDate === 'string' ? parsed.dailyStudyDate : '',
      dailyReviewedCount:
        typeof parsed.dailyReviewedCount === 'number' ? parsed.dailyReviewedCount : 0,
      ...(typeof parsed.updatedAt === 'string' ? { updatedAt: parsed.updatedAt } : {})
    };
  } catch {
    return DEFAULT_STORE;
  }
}

export function useStudyProgress() {
  const [store, setStore] = useState<StudyStore>(loadStore);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // 忽略瀏覽器隱私模式配額錯誤
    }
    document.documentElement.setAttribute('data-theme', store.theme);
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', store.theme === 'light' ? '#f4f6fb' : '#0b0e14');
    }
  }, [store]);

  const getRecord = useCallback(
    (id: string): ConceptUserRecord => store.records[id] ?? DEFAULT_RECORD,
    [store.records]
  );

  const toggleStar = useCallback((id: string) => {
    setStore((prev) => {
      const curr = prev.records[id] ?? DEFAULT_RECORD;
      return {
        ...prev,
        records: {
          ...prev.records,
          [id]: { ...curr, starred: !curr.starred }
        }
      };
    });
  }, []);

  const setMastery = useCallback((id: string, mastery: MasteryLevel) => {
    setStore((prev) => {
      const curr = prev.records[id] ?? DEFAULT_RECORD;
      const srs = computeSrsFromMastery(curr, mastery);
      const streakPatch = mastery === 'new' ? {} : applyDailyStudyTouch(prev);
      const nextRec = applySrsToRecord(
        {
          ...curr,
          mastery,
          lastReviewed: new Date().toISOString()
        },
        srs
      );
      return {
        ...prev,
        ...streakPatch,
        records: {
          ...prev.records,
          [id]: nextRec
        }
      };
    });
  }, []);

  const cycleMastery = useCallback((id: string) => {
    setStore((prev) => {
      const curr = prev.records[id] ?? DEFAULT_RECORD;
      const next: MasteryLevel =
        curr.mastery === 'new' ? 'learning' : curr.mastery === 'learning' ? 'mastered' : 'new';
      const srs = computeSrsFromMastery(curr, next);
      const streakPatch = next === 'new' ? {} : applyDailyStudyTouch(prev);
      const nextRec = applySrsToRecord(
        {
          ...curr,
          mastery: next,
          lastReviewed: new Date().toISOString()
        },
        srs
      );
      return {
        ...prev,
        ...streakPatch,
        records: {
          ...prev.records,
          [id]: nextRec
        }
      };
    });
  }, []);

  const saveNote = useCallback((id: string, note: string) => {
    setStore((prev) => {
      const curr = prev.records[id] ?? DEFAULT_RECORD;
      return {
        ...prev,
        records: {
          ...prev.records,
          [id]: { ...curr, note }
        }
      };
    });
  }, []);

  const recordQuizResult = useCallback((id: string, isCorrect: boolean) => {
    setStore((prev) => {
      const curr = prev.records[id] ?? DEFAULT_RECORD;
      const nextMastery: MasteryLevel = isCorrect
        ? curr.mastery === 'new'
          ? 'mastered'
          : curr.mastery === 'learning' && curr.correctCount + 1 >= 2
            ? 'mastered'
            : curr.mastery
        : 'learning';
      const srs = computeNextSrsState(curr, isCorrect ? 'pass' : 'fail');
      const streakPatch = applyDailyStudyTouch(prev);

      return {
        ...prev,
        ...streakPatch,
        totalQuizAnswered: prev.totalQuizAnswered + 1,
        totalQuizCorrect: prev.totalQuizCorrect + (isCorrect ? 1 : 0),
        records: {
          ...prev.records,
          [id]: applySrsToRecord(
            {
              ...curr,
              mastery: nextMastery,
              wrongCount: curr.wrongCount + (isCorrect ? 0 : 1),
              correctCount: curr.correctCount + (isCorrect ? 1 : 0),
              lastReviewed: new Date().toISOString()
            },
            srs
          )
        }
      };
    });
  }, []);

  const recordSessionMaxCombo = useCallback((sessionCombo: number) => {
    if (sessionCombo <= 0) return;
    setStore((prev) => {
      const nextMax = Math.max(prev.maxCombo ?? 0, sessionCombo);
      if (nextMax === (prev.maxCombo ?? 0)) return prev;
      return {
        ...prev,
        maxCombo: nextMax,
        updatedAt: new Date().toISOString()
      };
    });
  }, []);

  const replaceStore = useCallback((nextStore: StudyStore) => {
    setStore({
      records: migrateRecordsMap(nextStore.records),
      theme: nextStore.theme === 'light' ? 'light' : 'dark',
      totalQuizAnswered: nextStore.totalQuizAnswered ?? 0,
      totalQuizCorrect: nextStore.totalQuizCorrect ?? 0,
      maxCombo: nextStore.maxCombo ?? 0,
      streakDays: nextStore.streakDays ?? 0,
      bestStreakDays: nextStore.bestStreakDays ?? 0,
      lastStudyDate: nextStore.lastStudyDate ?? null,
      dailyStudyDate: nextStore.dailyStudyDate ?? '',
      dailyReviewedCount: nextStore.dailyReviewedCount ?? 0,
      updatedAt: nextStore.updatedAt ?? new Date().toISOString()
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setStore((prev) => ({
      ...prev,
      theme: prev.theme === 'dark' ? 'light' : 'dark'
    }));
  }, []);

  const resetProgress = useCallback(() => {
    setStore((prev) => ({
      ...DEFAULT_STORE,
      theme: prev.theme
    }));
  }, []);

  const exportProgressJson = useCallback((): string => {
    return JSON.stringify(
      {
        app: 'math-reaper',
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        data: store
      },
      null,
      2
    );
  }, [store]);

  const importProgressJson = useCallback((rawText: string): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(rawText) as { data?: Partial<StudyStore> } & Partial<StudyStore>;
      const payload: Partial<StudyStore> = parsed.data ?? parsed;
      if (!payload || typeof payload.records !== 'object' || payload.records === null) {
        return { ok: false, message: '備份檔格式不正確（找不到 records 欄位）。' };
      }
      const migrated = migrateRecordsMap(payload.records);
      setStore((prev) => ({
        records: migrated,
        theme: payload.theme === 'light' || payload.theme === 'dark' ? payload.theme : prev.theme,
        totalQuizAnswered: typeof payload.totalQuizAnswered === 'number' ? payload.totalQuizAnswered : 0,
        totalQuizCorrect: typeof payload.totalQuizCorrect === 'number' ? payload.totalQuizCorrect : 0,
        maxCombo: typeof payload.maxCombo === 'number' ? payload.maxCombo : 0,
        streakDays: typeof payload.streakDays === 'number' ? payload.streakDays : 0,
        bestStreakDays: typeof payload.bestStreakDays === 'number' ? payload.bestStreakDays : 0,
        lastStudyDate: typeof payload.lastStudyDate === 'string' ? payload.lastStudyDate : null,
        dailyStudyDate: typeof payload.dailyStudyDate === 'string' ? payload.dailyStudyDate : '',
        dailyReviewedCount:
          typeof payload.dailyReviewedCount === 'number' ? payload.dailyReviewedCount : 0
      }));
      return {
        ok: true,
        message: `成功還原 ${Object.keys(migrated).length} 筆學習進度與筆記！`
      };
    } catch {
      return { ok: false, message: '無法解析 JSON 檔案，請確認是否為本 App 匯出的備份檔。' };
    }
  }, []);

  return {
    store,
    getRecord,
    toggleStar,
    setMastery,
    cycleMastery,
    saveNote,
    recordQuizResult,
    recordSessionMaxCombo,
    replaceStore,
    toggleTheme,
    resetProgress,
    exportProgressJson,
    importProgressJson
  };
}
