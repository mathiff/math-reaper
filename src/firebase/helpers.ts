import {
  BookGlobalStatsDoc,
  ConceptStatCounters,
  ConceptUserRecord,
  LeaderboardProfileDoc,
  MasteryLevel,
  StatQuestionType,
  StudyStore,
  UserCloudProfile,
  UserCompetitiveMeta,
  UserModerationMeta
} from '../types';

/** 顯示全體答對率的最低樣本門檻（避免人數過少時數據失真） */
export const MIN_PUBLIC_STAT_SAMPLES = 10;

/** F11 精準勝率榜的最低累計作答題數門檻 */
export const MIN_ACCURACY_LEADERBOARD_ANSWERS = 20;

/**
 * 計算 F11 精準勝率榜排序分數：
 * - 未滿 20 題回傳 -1（排除於勝率榜外）
 * - 滿 20 題回傳 0–1000（代表 0.0%–100.0%，精確至小數第一位）
 */
export function computeQualifiedAccuracy(answered: number, correct: number): number {
  if (answered < MIN_ACCURACY_LEADERBOARD_ANSWERS || answered <= 0) {
    return -1;
  }
  const safeCorrect = Math.max(0, Math.min(correct, answered));
  return Math.round((safeCorrect / answered) * 1000);
}

/** 頭像表情符號預設選項（供個人檔案、F11 排行榜與 F12 即時對戰使用） */
export const AVATAR_EMOJIS = ['💀', '🔥', '⚡', '🦊', '🦉', '👑', '🎯', '🐉', '🌙', '⚔️'] as const;

export const DEFAULT_COMPETITIVE_META: UserCompetitiveMeta = {
  eloRating: 1000,
  rankTier: 'apprentice',
  seasonId: 'S1',
  battleWins: 0,
  battlePlayed: 0,
  rankedWinStreak: 0,
  bestRankedWinStreak: 0
};

export const DEFAULT_MODERATION_META: UserModerationMeta = {
  isBannedFromLeaderboard: false,
  nicknameLocked: false
};

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** 取得本機日期字串 YYYY-MM-DD（供 F07 每日連勝與紀錄用） */
export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 取得 ISO 週次字串 YYYY-Www（供 F11 每週自動重置排行榜使用） */
export function getIsoWeekKey(date: Date = new Date()): string {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** 計算更新後的連續學習天數（為 F07 每日連勝預留） */
export function computeNextStreak(
  prevStreak: number,
  lastStudyDate: string | null,
  todayKey: string = getLocalDateKey()
): { streakDays: number; lastStudyDate: string } {
  if (!lastStudyDate) {
    return { streakDays: Math.max(1, prevStreak), lastStudyDate: todayKey };
  }
  if (lastStudyDate === todayKey) {
    return { streakDays: Math.max(1, prevStreak), lastStudyDate: todayKey };
  }
  const prevDate = new Date(`${lastStudyDate}T00:00:00`);
  const todayDate = new Date(`${todayKey}T00:00:00`);
  const diffDays = Math.round((todayDate.getTime() - prevDate.getTime()) / 86400000);
  if (diffDays === 1) {
    return { streakDays: prevStreak + 1, lastStudyDate: todayKey };
  }
  return { streakDays: 1, lastStudyDate: todayKey };
}

/** 由 UID 產生不曝露真實姓名的預設匿名暱稱 */
export function buildDefaultNickname(uid: string): string {
  const suffix = uid.replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || '0001';
  return `收割者#${suffix}`;
}

/** 統計已斬獲（mastered）觀念總數 */
export function countMasteredConcepts(records: Record<string, ConceptUserRecord>): number {
  let count = 0;
  for (const rec of Object.values(records)) {
    if (rec.mastery === 'mastered') count += 1;
  }
  return count;
}

const MASTERY_RANK: Record<MasteryLevel, number> = {
  new: 0,
  learning: 1,
  mastered: 2
};

function pickNewerIso(a?: string, b?: string): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

/**
 * 合併本機與雲端學習進度（無損策略）：
 * - 熟悉度取較高階段（mastered > learning > new）
 * - 星號收藏取聯集
 * - 答對／答錯次數與累計答題數取較大值
 * - 個人筆記優先保留較新或非空內容
 */
export function mergeStudyStores(local: StudyStore, remote: Partial<StudyStore> | null): StudyStore {
  if (!remote || !remote.records) {
    return {
      ...local,
      maxCombo: local.maxCombo ?? 0,
      updatedAt: local.updatedAt ?? new Date().toISOString()
    };
  }

  const mergedRecords: Record<string, ConceptUserRecord> = {};
  const allKeys = new Set([...Object.keys(local.records), ...Object.keys(remote.records)]);

  for (const key of allKeys) {
    const l = local.records[key];
    const r = remote.records[key];
    if (l && !r) {
      mergedRecords[key] = l;
      continue;
    }
    if (!l && r) {
      mergedRecords[key] = r;
      continue;
    }
    if (!l || !r) continue;

    const lTime = l.lastReviewed ?? '';
    const rTime = r.lastReviewed ?? '';
    const mastery =
      MASTERY_RANK[l.mastery] >= MASTERY_RANK[r.mastery] ? l.mastery : r.mastery;

    let note = l.note;
    if (!l.note && r.note) {
      note = r.note;
    } else if (l.note && r.note && l.note !== r.note) {
      note = rTime > lTime ? r.note : l.note;
    }

    const preferRemoteSrs =
      (!l.nextReviewDate && Boolean(r.nextReviewDate)) ||
      (Boolean(r.nextReviewDate) && rTime > lTime);
    const pickedSrsBox = preferRemoteSrs ? r.srsBox : l.srsBox ?? r.srsBox;
    const pickedNextReview = preferRemoteSrs
      ? r.nextReviewDate
      : l.nextReviewDate ?? r.nextReviewDate;
    const pickedSrsReps = preferRemoteSrs ? r.srsReps : l.srsReps ?? r.srsReps;

    const mergedRec: ConceptUserRecord = {
      starred: Boolean(l.starred || r.starred),
      mastery,
      wrongCount: Math.max(l.wrongCount ?? 0, r.wrongCount ?? 0),
      correctCount: Math.max(l.correctCount ?? 0, r.correctCount ?? 0),
      note
    };
    const newerIso = pickNewerIso(l.lastReviewed, r.lastReviewed);
    if (newerIso) mergedRec.lastReviewed = newerIso;
    if (typeof pickedSrsBox === 'number') mergedRec.srsBox = pickedSrsBox;
    if (typeof pickedNextReview === 'string') mergedRec.nextReviewDate = pickedNextReview;
    if (typeof pickedSrsReps === 'number') mergedRec.srsReps = pickedSrsReps;

    mergedRecords[key] = mergedRec;
  }

  const lDate = local.lastStudyDate ?? '';
  const rDate = remote.lastStudyDate ?? '';
  let mergedLastStudyDate: string | null = null;
  let mergedStreakDays = 0;
  if (lDate && rDate) {
    if (lDate === rDate) {
      mergedLastStudyDate = lDate;
      mergedStreakDays = Math.max(local.streakDays ?? 0, remote.streakDays ?? 0);
    } else if (lDate > rDate) {
      mergedLastStudyDate = lDate;
      mergedStreakDays = local.streakDays ?? 0;
    } else {
      mergedLastStudyDate = rDate;
      mergedStreakDays = remote.streakDays ?? 0;
    }
  } else if (lDate) {
    mergedLastStudyDate = lDate;
    mergedStreakDays = local.streakDays ?? 0;
  } else if (rDate) {
    mergedLastStudyDate = rDate;
    mergedStreakDays = remote.streakDays ?? 0;
  }

  const lDailyDate = local.dailyStudyDate ?? '';
  const rDailyDate = remote.dailyStudyDate ?? '';
  const mergedDailyStudyDate = lDailyDate >= rDailyDate ? lDailyDate : rDailyDate;
  const mergedDailyReviewedCount =
    lDailyDate && lDailyDate === rDailyDate
      ? Math.max(local.dailyReviewedCount ?? 0, remote.dailyReviewedCount ?? 0)
      : lDailyDate >= rDailyDate
        ? (local.dailyReviewedCount ?? 0)
        : (remote.dailyReviewedCount ?? 0);

  return {
    records: mergedRecords,
    theme: local.theme,
    totalQuizAnswered: Math.max(local.totalQuizAnswered ?? 0, remote.totalQuizAnswered ?? 0),
    totalQuizCorrect: Math.max(local.totalQuizCorrect ?? 0, remote.totalQuizCorrect ?? 0),
    maxCombo: Math.max(local.maxCombo ?? 0, remote.maxCombo ?? 0),
    streakDays: mergedStreakDays,
    bestStreakDays: Math.max(
      local.bestStreakDays ?? 0,
      remote.bestStreakDays ?? 0,
      mergedStreakDays
    ),
    lastStudyDate: mergedLastStudyDate,
    dailyStudyDate: mergedDailyStudyDate,
    dailyReviewedCount: mergedDailyReviewedCount,
    updatedAt: new Date().toISOString()
  };
}

/** 將 UserCloudProfile 投影為零個資公開排行文件（leaderboard_profiles/{uid}） */
export function buildLeaderboardDoc(profile: UserCloudProfile): LeaderboardProfileDoc {
  return {
    uid: profile.uid,
    nickname: profile.nickname,
    avatarEmoji: profile.avatarEmoji,
    classId: profile.classId,
    showOnLeaderboard: profile.showOnLeaderboard && !profile.moderation.isBannedFromLeaderboard,
    weekKey: profile.stats.weekKey,
    weeklyCorrect: profile.stats.weeklyCorrect,
    weeklyAnswered: profile.stats.weeklyAnswered,
    maxCombo: profile.stats.maxCombo,
    masteredCount: profile.stats.masteredCount,
    totalQuizAnswered: profile.stats.totalQuizAnswered,
    totalQuizCorrect: profile.stats.totalQuizCorrect,
    qualifiedAccuracy: computeQualifiedAccuracy(
      profile.stats.totalQuizAnswered,
      profile.stats.totalQuizCorrect
    ),
    streakDays: profile.stats.streakDays,
    eloRating: profile.competitive.eloRating,
    rankTier: profile.competitive.rankTier,
    seasonId: profile.competitive.seasonId,
    battleWins: profile.competitive.battleWins,
    battlePlayed: profile.competitive.battlePlayed,
    isBannedFromLeaderboard: profile.moderation.isBannedFromLeaderboard,
    updatedAt: profile.updatedAt
  };
}

/** 從彙總文件擷取某觀念（與題型）的答對率摘要 */
export interface PublicAccuracySummary {
  answered: number;
  correct: number;
  rate: number;
  scope: 'type' | 'concept';
}

export function normalizeCounters(raw?: Partial<ConceptStatCounters>): ConceptStatCounters {
  return {
    totalA: Number(raw?.totalA ?? 0),
    totalC: Number(raw?.totalC ?? 0),
    mcqA: Number(raw?.mcqA ?? 0),
    mcqC: Number(raw?.mcqC ?? 0),
    clozeA: Number(raw?.clozeA ?? 0),
    clozeC: Number(raw?.clozeC ?? 0),
    tfA: Number(raw?.tfA ?? 0),
    tfC: Number(raw?.tfC ?? 0)
  };
}

export function extractPublicAccuracy(
  statsDoc: BookGlobalStatsDoc | null | undefined,
  conceptId: string,
  questionType: StatQuestionType,
  minSamples: number = MIN_PUBLIC_STAT_SAMPLES
): PublicAccuracySummary | null {
  const raw = statsDoc?.concepts?.[conceptId];
  if (!raw) return null;
  const c = normalizeCounters(raw);

  const typeA =
    questionType === 'mcq' ? c.mcqA : questionType === 'cloze' ? c.clozeA : c.tfA;
  const typeC =
    questionType === 'mcq' ? c.mcqC : questionType === 'cloze' ? c.clozeC : c.tfC;

  if (typeA >= minSamples) {
    return {
      answered: typeA,
      correct: typeC,
      rate: Math.round((typeC / typeA) * 100),
      scope: 'type'
    };
  }

  if (c.totalA >= minSamples) {
    return {
      answered: c.totalA,
      correct: c.totalC,
      rate: Math.round((c.totalC / c.totalA) * 100),
      scope: 'concept'
    };
  }

  return null;
}

/** 解析老師貼上的名冊文字（支援 CSV / TSV，欄位：Email, 班級, 座號） */
export interface ParsedRosterRow {
  email: string;
  classId: string;
  seatNo: string;
  academicYear?: string;
}

export function parseRosterText(rawText: string): {
  rows: ParsedRosterRow[];
  skippedLines: number;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const dedup = new Map<string, ParsedRosterRow>();
  let skippedLines = 0;

  for (const line of lines) {
    const parts = line
      .split(/[\t,，]+/)
      .map((p) => p.trim().replace(/^["']|["']$/g, ''))
      .filter((p) => p.length > 0);

    if (parts.length < 2) {
      skippedLines += 1;
      continue;
    }

    // 略過常見表頭列
    if (!parts[0].includes('@')) {
      skippedLines += 1;
      continue;
    }

    const email = normalizeEmail(parts[0]);
    const classId = parts[1];
    const seatNo = parts[2] ? parts[2].padStart(2, '0') : '';
    const yearMatch = /^(\d{2,3})[-_]/.exec(classId);

    dedup.set(email, {
      email,
      classId,
      seatNo,
      academicYear: yearMatch ? yearMatch[1] : undefined
    });
  }

  return {
    rows: Array.from(dedup.values()),
    skippedLines
  };
}
