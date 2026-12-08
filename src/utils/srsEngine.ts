import { allConcepts } from '../data/books';
import { computeNextStreak, getLocalDateKey } from '../firebase/helpers';
import { ConceptItem, ConceptUserRecord, MasteryLevel, StudyStore } from '../types';

/**
 * F07 輕量 Leitner 遺忘曲線間隔階梯（天數）：
 * Lv.0 = 今日待複習（0 天）
 * Lv.1 = 1 天後
 * Lv.2 = 3 天後
 * Lv.3 = 7 天後
 * Lv.4 = 14 天後
 * Lv.5 = 30 天後（長期記憶）
 */
export const SRS_INTERVAL_DAYS = [0, 1, 3, 7, 14, 30] as const;

export const SRS_BOX_LABELS = [
  '待複習',
  'Lv.1・1 天',
  'Lv.2・3 天',
  'Lv.3・7 天',
  'Lv.4・14 天',
  'Lv.5・30 天'
] as const;

export const DAILY_REVIEW_GOAL = 10;

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  return getLocalDateKey(dt);
}

export function diffDaysBetweenKeys(fromKey: string, toKey: string): number {
  const [fy, fm, fd] = fromKey.split('-').map(Number);
  const [ty, tm, td] = toKey.split('-').map(Number);
  const fromUtc = Date.UTC(fy, (fm || 1) - 1, fd || 1);
  const toUtc = Date.UTC(ty, (tm || 1) - 1, td || 1);
  return Math.round((toUtc - fromUtc) / 86400000);
}

function isoToLocalDateKey(iso?: string): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return getLocalDateKey(parsed);
}

/** 推算觀念的實質到期日（相容尚未寫入 nextReviewDate 之舊版進度紀錄） */
export function getEffectiveNextReviewDate(
  rec: ConceptUserRecord,
  todayKey: string = getLocalDateKey()
): string | null {
  if (rec.nextReviewDate) return rec.nextReviewDate;
  if (rec.mastery === 'learning') return todayKey;
  if (rec.mastery === 'mastered') {
    const lastKey = isoToLocalDateKey(rec.lastReviewed);
    if (!lastKey) return todayKey;
    // 舊紀錄視為 Lv.1（上次複習 1 天後到期），確保老用戶也能立即啟用遺忘曲線
    return addDaysToDateKey(lastKey, SRS_INTERVAL_DAYS[1]);
  }
  return null;
}

export function getEffectiveSrsBox(rec: ConceptUserRecord): number {
  if (typeof rec.srsBox === 'number' && Number.isFinite(rec.srsBox)) {
    return Math.max(0, Math.min(SRS_INTERVAL_DAYS.length - 1, Math.round(rec.srsBox)));
  }
  if (rec.mastery === 'mastered') return 1;
  return 0;
}

/** 判斷單一觀念今日是否到期（今日待斬） */
export function isConceptDueForReview(
  rec: ConceptUserRecord,
  todayKey: string = getLocalDateKey()
): boolean {
  if (rec.mastery === 'new' && !rec.nextReviewDate) return false;
  const dueDate = getEffectiveNextReviewDate(rec, todayKey);
  if (!dueDate) return false;
  return dueDate <= todayKey;
}

/**
 * 依據本次作答／閃卡評分更新 SRS 盒子與下次複習到期日：
 * - outcome === 'pass'：已到期或初學時升級（1→3→7→14→30 天）；未到期提前刷題則保底重算但不跳級
 * - outcome === 'fail'：退回 Lv.0，設為今日立即待複習
 * - outcome === 'reset'：切回未學習，清除排程
 */
export function computeNextSrsState(
  prev: ConceptUserRecord,
  outcome: 'pass' | 'fail' | 'reset',
  todayKey: string = getLocalDateKey()
): { srsBox?: number; nextReviewDate?: string; srsReps?: number; intervalDays: number } {
  if (outcome === 'reset') {
    return {
      srsBox: undefined,
      nextReviewDate: undefined,
      srsReps: undefined,
      intervalDays: 0
    };
  }

  if (outcome === 'fail') {
    return {
      srsBox: 0,
      nextReviewDate: todayKey,
      srsReps: 0,
      intervalDays: 0
    };
  }

  const prevBox = getEffectiveSrsBox(prev);
  const prevDue = getEffectiveNextReviewDate(prev, todayKey);
  const isNewOrDue = prev.mastery === 'new' || !prevDue || prevDue <= todayKey || prevBox === 0;
  const maxBox = SRS_INTERVAL_DAYS.length - 1;

  const nextBox = isNewOrDue ? Math.min(maxBox, Math.max(1, prevBox + 1)) : Math.max(1, prevBox);
  const intervalDays = SRS_INTERVAL_DAYS[nextBox];
  const candidateDate = addDaysToDateKey(todayKey, intervalDays);
  const nextReviewDate =
    prevDue && prevDue > candidateDate ? prevDue : candidateDate;

  return {
    srsBox: nextBox,
    nextReviewDate,
    srsReps: (prev.srsReps ?? 0) + 1,
    intervalDays
  };
}

/** 對應 setMastery 的結果轉為 SRS 更新 */
export function computeSrsFromMastery(
  prev: ConceptUserRecord,
  nextMastery: MasteryLevel,
  todayKey: string = getLocalDateKey()
) {
  if (nextMastery === 'new') return computeNextSrsState(prev, 'reset', todayKey);
  if (nextMastery === 'learning') return computeNextSrsState(prev, 'fail', todayKey);
  return computeNextSrsState(prev, 'pass', todayKey);
}

/** 更新每日打卡連勝與今日複習計數 */
export function applyDailyStudyTouch(
  prev: StudyStore,
  todayKey: string = getLocalDateKey()
): Pick<
  StudyStore,
  'streakDays' | 'bestStreakDays' | 'lastStudyDate' | 'dailyStudyDate' | 'dailyReviewedCount'
> {
  const { streakDays, lastStudyDate } = computeNextStreak(
    prev.streakDays ?? 0,
    prev.lastStudyDate ?? null,
    todayKey
  );
  const bestStreakDays = Math.max(prev.bestStreakDays ?? 0, streakDays);
  const dailyReviewedCount =
    prev.dailyStudyDate === todayKey ? (prev.dailyReviewedCount ?? 0) + 1 : 1;

  return {
    streakDays,
    bestStreakDays,
    lastStudyDate,
    dailyStudyDate: todayKey,
    dailyReviewedCount
  };
}

export interface StreakStatusSummary {
  /** 目前有效連勝天數（今天已打卡或昨天有打卡尚未斷；超過 1 天未學則為 0） */
  currentStreak: number;
  bestStreak: number;
  studiedToday: boolean;
  /** 昨天有打卡但今天尚未完成第一則（提醒學生今日續命） */
  needsTodayCheckIn: boolean;
  dailyReviewedCount: number;
  dailyGoal: number;
}

export function getStreakStatus(
  store: StudyStore,
  todayKey: string = getLocalDateKey()
): StreakStatusSummary {
  const storedStreak = store.streakDays ?? 0;
  const bestStreak = Math.max(store.bestStreakDays ?? 0, storedStreak);
  const lastDate = store.lastStudyDate ?? null;
  const dailyReviewedCount =
    store.dailyStudyDate === todayKey ? (store.dailyReviewedCount ?? 0) : 0;

  if (!lastDate || storedStreak <= 0) {
    return {
      currentStreak: 0,
      bestStreak,
      studiedToday: false,
      needsTodayCheckIn: false,
      dailyReviewedCount,
      dailyGoal: DAILY_REVIEW_GOAL
    };
  }

  const gap = diffDaysBetweenKeys(lastDate, todayKey);
  if (gap <= 0) {
    return {
      currentStreak: storedStreak,
      bestStreak,
      studiedToday: true,
      needsTodayCheckIn: false,
      dailyReviewedCount,
      dailyGoal: DAILY_REVIEW_GOAL
    };
  }
  if (gap === 1) {
    return {
      currentStreak: storedStreak,
      bestStreak,
      studiedToday: false,
      needsTodayCheckIn: true,
      dailyReviewedCount,
      dailyGoal: DAILY_REVIEW_GOAL
    };
  }

  return {
    currentStreak: 0,
    bestStreak,
    studiedToday: false,
    needsTodayCheckIn: false,
    dailyReviewedCount,
    dailyGoal: DAILY_REVIEW_GOAL
  };
}

/** 取得待複習觀念清單（逾期最久與錯題次數高者排最前） */
export function getDueConcepts(
  sourceConcepts: ConceptItem[],
  getRecord: (id: string) => ConceptUserRecord,
  todayKey: string = getLocalDateKey()
): ConceptItem[] {
  const dueList = sourceConcepts.filter((c) => isConceptDueForReview(getRecord(c.id), todayKey));
  return dueList.sort((a, b) => {
    const ra = getRecord(a.id);
    const rb = getRecord(b.id);
    const da = getEffectiveNextReviewDate(ra, todayKey) ?? todayKey;
    const db = getEffectiveNextReviewDate(rb, todayKey) ?? todayKey;
    if (da !== db) return da.localeCompare(db);
    if (rb.wrongCount !== ra.wrongCount) return rb.wrongCount - ra.wrongCount;
    return a.id.localeCompare(b.id);
  });
}

export function getAllDueConcepts(
  getRecord: (id: string) => ConceptUserRecord,
  todayKey: string = getLocalDateKey()
): ConceptItem[] {
  return getDueConcepts(allConcepts, getRecord, todayKey);
}

/** 統計明天與未來 7 天即將到期的觀念數（提供預告） */
export function getUpcomingDueCounts(
  sourceConcepts: ConceptItem[],
  getRecord: (id: string) => ConceptUserRecord,
  todayKey: string = getLocalDateKey()
): { tomorrowCount: number; weekCount: number } {
  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  const weekEndKey = addDaysToDateKey(todayKey, 7);
  let tomorrowCount = 0;
  let weekCount = 0;

  for (const c of sourceConcepts) {
    const rec = getRecord(c.id);
    if (rec.mastery === 'new' && !rec.nextReviewDate) continue;
    const dueDate = getEffectiveNextReviewDate(rec, todayKey);
    if (!dueDate || dueDate <= todayKey) continue;
    if (dueDate === tomorrowKey) tomorrowCount += 1;
    if (dueDate <= weekEndKey) weekCount += 1;
  }

  return { tomorrowCount, weekCount };
}

export interface SrsBadgeInfo {
  label: string;
  tone: 'due' | 'soon' | 'later' | 'none';
  box: number;
}

export function formatSrsBadge(
  rec: ConceptUserRecord,
  todayKey: string = getLocalDateKey()
): SrsBadgeInfo {
  if (rec.mastery === 'new' && !rec.nextReviewDate) {
    return { label: '', tone: 'none', box: 0 };
  }
  const box = getEffectiveSrsBox(rec);
  const dueDate = getEffectiveNextReviewDate(rec, todayKey);
  if (!dueDate) {
    return { label: '', tone: 'none', box };
  }
  const diff = diffDaysBetweenKeys(todayKey, dueDate);
  if (diff < 0) {
    return { label: `逾期 ${Math.abs(diff)} 天`, tone: 'due', box };
  }
  if (diff === 0) {
    return { label: '今日待練', tone: 'due', box };
  }
  if (diff === 1) {
    return { label: `明天複習・Lv.${box}`, tone: 'soon', box };
  }
  return { label: `${diff} 天後・Lv.${box}`, tone: 'later', box };
}
