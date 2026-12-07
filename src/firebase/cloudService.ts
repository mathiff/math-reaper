import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  QueryConstraint,
  setDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import {
  BattleAccessPolicy,
  BattleAppConfig,
  BookGlobalStatsDoc,
  ClassStatsDoc,
  LeaderboardMetric,
  LeaderboardProfileDoc,
  LeaderboardQueryResult,
  LeaderboardScope,
  ModerationReportDoc,
  ModerationReportReason,
  ModerationReportStatus,
  ModerationSourceContext,
  QuizAnswerBatchItem,
  ReadyBookId,
  RosterClassMeta,
  RosterEntry,
  StudyStore,
  UserCloudProfile
} from '../types';
import { getFirebaseDb, isTeacherEmail } from './config';
import { validateNickname } from '../utils/moderation';
import {
  computeRankedEloDelta,
  EloDeltaResult,
  eloToRankTier,
  getCurrentSeasonId,
  INITIAL_ELO
} from '../utils/rankedElo';
import {
  AVATAR_EMOJIS,
  buildDefaultNickname,
  buildLeaderboardDoc,
  computeNextStreak,
  countMasteredConcepts,
  DEFAULT_COMPETITIVE_META,
  DEFAULT_MODERATION_META,
  getIsoWeekKey,
  getLocalDateKey,
  mergeStudyStores,
  normalizeEmail,
  ParsedRosterRow
} from './helpers';

const GLOBAL_STATS_CACHE_PREFIX = 'math_reaper_global_stats_cache_v1_';
const GLOBAL_STATS_TTL_MS = 24 * 60 * 60 * 1000; // 24 小時本機快取，大幅節省 Spark 讀取額度
const LEADERBOARD_CACHE_TTL_MS = 3 * 60 * 1000; // 3 分鐘記憶體快取，避免反覆切換分頁重複讀取

interface CachedBookStats {
  fetchedAt: number;
  data: BookGlobalStatsDoc;
}

const leaderboardMemoryCache = new Map<string, LeaderboardQueryResult>();

/** Firestore 缺少複合索引時的專屬錯誤（攜帶一鍵建立索引直達連結） */
export class LeaderboardIndexRequiredError extends Error {
  readonly indexUrl: string | null;

  constructor(message: string, indexUrl: string | null) {
    super(message);
    this.name = 'LeaderboardIndexRequiredError';
    this.indexUrl = indexUrl;
  }
}

/** 清除排行榜前端記憶體快取（於使用者更新暱稱／上榜設定或測驗結算後呼叫） */
export function clearLeaderboardCache(): void {
  leaderboardMemoryCache.clear();
}

/** 登入後讀取個人名冊歸班、雲端檔案與學習紀錄，並與本機進度無損合併 */
export async function syncUserProfileOnSignIn(
  user: User,
  localStore: StudyStore
): Promise<{ profile: UserCloudProfile; mergedStore: StudyStore }> {
  const db = getFirebaseDb();
  if (!db) {
    throw new Error('Firebase 尚未設定');
  }

  const uid = user.uid;
  const email = normalizeEmail(user.email ?? '');
  const nowIso = new Date().toISOString();
  const currentWeek = getIsoWeekKey();
  const role: 'student' | 'teacher' = isTeacherEmail(email) ? 'teacher' : 'student';

  const userRef = doc(db, 'users', uid);
  const progressRef = doc(db, 'users', uid, 'private', 'study_store');
  const rosterRef = email ? doc(db, 'roster', email) : null;

  // 平行讀取雲端資料（最多 3 次讀取）
  const [userSnap, progressSnap, rosterSnap] = await Promise.all([
    getDoc(userRef),
    getDoc(progressRef),
    rosterRef ? getDoc(rosterRef).catch(() => null) : Promise.resolve(null)
  ]);

  const existingProfile = userSnap.exists() ? (userSnap.data() as Partial<UserCloudProfile>) : null;
  const remoteStore = progressSnap.exists()
    ? (progressSnap.data() as Partial<StudyStore>)
    : null;
  const rosterData =
    rosterSnap && rosterSnap.exists() ? (rosterSnap.data() as Partial<RosterEntry>) : null;

  const mergedStore = mergeStudyStores(localStore, remoteStore);
  const masteredCount = countMasteredConcepts(mergedStore.records);

  const prevStats = existingProfile?.stats;
  const sameWeek = prevStats?.weekKey === currentWeek;

  // 合併本機與既有雲端 profile 的每日連勝狀態（支援舊帳號已累積的連勝回寫本機）
  const localStreakDate = mergedStore.lastStudyDate ?? '';
  const profileStreakDate = prevStats?.lastStudyDate ?? '';
  const mergedLastStudyDate =
    localStreakDate || profileStreakDate
      ? localStreakDate >= profileStreakDate
        ? localStreakDate
        : profileStreakDate
      : null;
  const mergedStreakDays =
    localStreakDate === profileStreakDate
      ? Math.max(mergedStore.streakDays ?? 0, prevStats?.streakDays ?? 0)
      : localStreakDate > profileStreakDate
        ? (mergedStore.streakDays ?? 0)
        : (prevStats?.streakDays ?? 0);

  mergedStore.streakDays = mergedStreakDays;
  mergedStore.bestStreakDays = Math.max(mergedStore.bestStreakDays ?? 0, mergedStreakDays);
  mergedStore.lastStudyDate = mergedLastStudyDate;

  const nextProfile: UserCloudProfile = {
    uid,
    email,
    displayName: user.displayName ?? existingProfile?.displayName ?? '',
    nickname: existingProfile?.nickname?.trim() || buildDefaultNickname(uid),
    avatarEmoji: existingProfile?.avatarEmoji || AVATAR_EMOJIS[0],
    showOnLeaderboard: Boolean(existingProfile?.showOnLeaderboard ?? false),
    classId: rosterData?.classId ?? existingProfile?.classId ?? null,
    seatNo: rosterData?.seatNo ?? existingProfile?.seatNo ?? null,
    academicYear: rosterData?.academicYear ?? existingProfile?.academicYear ?? null,
    role,
    stats: {
      totalQuizAnswered: Math.max(
        mergedStore.totalQuizAnswered,
        prevStats?.totalQuizAnswered ?? 0
      ),
      totalQuizCorrect: Math.max(
        mergedStore.totalQuizCorrect,
        prevStats?.totalQuizCorrect ?? 0
      ),
      masteredCount,
      maxCombo: Math.max(mergedStore.maxCombo ?? 0, prevStats?.maxCombo ?? 0),
      weeklyCorrect: sameWeek ? (prevStats?.weeklyCorrect ?? 0) : 0,
      weeklyAnswered: sameWeek ? (prevStats?.weeklyAnswered ?? 0) : 0,
      weekKey: currentWeek,
      streakDays: mergedStreakDays,
      lastStudyDate: mergedLastStudyDate
    },
    competitive: {
      ...DEFAULT_COMPETITIVE_META,
      ...(existingProfile?.competitive ?? {})
    },
    moderation: {
      ...DEFAULT_MODERATION_META,
      ...(existingProfile?.moderation ?? {})
    },
    progressUpdatedAt: nowIso,
    createdAt: existingProfile?.createdAt ?? nowIso,
    updatedAt: nowIso
  };

  const batch = writeBatch(db);
  batch.set(userRef, nextProfile, { merge: true });
  batch.set(progressRef, mergedStore, { merge: true });
  batch.set(doc(db, 'leaderboard_profiles', uid), buildLeaderboardDoc(nextProfile), {
    merge: true
  });
  await batch.commit();

  return { profile: nextProfile, mergedStore };
}

/** 同步個人學習進度與摘要統計至雲端（debounce 呼叫用） */
export async function saveProgressToCloud(
  profile: UserCloudProfile,
  store: StudyStore
): Promise<UserCloudProfile> {
  const db = getFirebaseDb();
  if (!db) return profile;

  const nowIso = new Date().toISOString();
  const currentWeek = getIsoWeekKey();
  const masteredCount = countMasteredConcepts(store.records);
  const sameWeek = profile.stats.weekKey === currentWeek;

  const localDate = store.lastStudyDate ?? '';
  const profileDate = profile.stats.lastStudyDate ?? '';
  const nextLastStudyDate =
    localDate || profileDate ? (localDate >= profileDate ? localDate : profileDate) : null;
  const nextStreakDays =
    localDate === profileDate
      ? Math.max(store.streakDays ?? 0, profile.stats.streakDays)
      : localDate > profileDate
        ? (store.streakDays ?? 0)
        : profile.stats.streakDays;

  const nextProfile: UserCloudProfile = {
    ...profile,
    stats: {
      ...profile.stats,
      totalQuizAnswered: Math.max(store.totalQuizAnswered, profile.stats.totalQuizAnswered),
      totalQuizCorrect: Math.max(store.totalQuizCorrect, profile.stats.totalQuizCorrect),
      masteredCount,
      maxCombo: Math.max(store.maxCombo ?? 0, profile.stats.maxCombo),
      weeklyCorrect: sameWeek ? profile.stats.weeklyCorrect : 0,
      weeklyAnswered: sameWeek ? profile.stats.weeklyAnswered : 0,
      weekKey: currentWeek,
      streakDays: nextStreakDays,
      lastStudyDate: nextLastStudyDate
    },
    progressUpdatedAt: nowIso,
    updatedAt: nowIso
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'users', profile.uid, 'private', 'study_store'), store, { merge: true });
  batch.set(
    doc(db, 'users', profile.uid),
    {
      stats: nextProfile.stats,
      progressUpdatedAt: nowIso,
      updatedAt: nowIso
    },
    { merge: true }
  );
  batch.set(doc(db, 'leaderboard_profiles', profile.uid), buildLeaderboardDoc(nextProfile), {
    merge: true
  });
  await batch.commit();

  return nextProfile;
}

/** 更新個人公開暱稱、頭像與排行榜意願（F11 預留欄位） */
export async function updateUserPreferences(
  profile: UserCloudProfile,
  updates: {
    nickname: string;
    avatarEmoji: string;
    showOnLeaderboard: boolean;
  }
): Promise<UserCloudProfile> {
  const db = getFirebaseDb();
  if (!db) return profile;

  let nextNickname = profile.nickname;
  if (!profile.moderation.nicknameLocked) {
    const check = validateNickname(updates.nickname);
    if (!check.valid) {
      throw new Error(check.reason ?? '暱稱格式不符合規範，請更換後再試。');
    }
    nextNickname = check.cleaned || buildDefaultNickname(profile.uid);
  }
  const nowIso = new Date().toISOString();
  const nextProfile: UserCloudProfile = {
    ...profile,
    nickname: nextNickname,
    avatarEmoji: updates.avatarEmoji || profile.avatarEmoji,
    showOnLeaderboard: updates.showOnLeaderboard,
    updatedAt: nowIso
  };

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'users', profile.uid),
    {
      nickname: nextProfile.nickname,
      avatarEmoji: nextProfile.avatarEmoji,
      showOnLeaderboard: nextProfile.showOnLeaderboard,
      updatedAt: nowIso
    },
    { merge: true }
  );
  batch.set(doc(db, 'leaderboard_profiles', profile.uid), buildLeaderboardDoc(nextProfile), {
    merge: true
  });
  await batch.commit();

  return nextProfile;
}

/**
 * 測驗結算批次上報統計（F10 核心省寫入設計）：
 * 1. 依冊別打包成單一原子 increment 寫入 global_stats/{bookId}
 * 2. 若已歸班，打包成單一原子 increment 寫入 class_stats/{classId}
 * 3. 更新個人週榜數據、最高連斬與每日連勝（為 F11 / F07 預先累積數據）
 */
export async function submitQuizBatchStats(
  profile: UserCloudProfile,
  items: QuizAnswerBatchItem[],
  sessionMaxCombo: number,
  latestStore: StudyStore
): Promise<UserCloudProfile> {
  const db = getFirebaseDb();
  if (!db || items.length === 0) return profile;

  const nowIso = new Date().toISOString();
  const currentWeek = getIsoWeekKey();
  const todayKey = getLocalDateKey();

  // 按冊別彙總本場作答增量
  type DeltaMap = Record<
    string,
    {
      totalA: number;
      totalC: number;
      mcqA: number;
      mcqC: number;
      clozeA: number;
      clozeC: number;
      tfA: number;
      tfC: number;
    }
  >;

  const byBook = new Map<ReadyBookId, DeltaMap>();
  const classDeltas: DeltaMap = {};

  let sessionCorrect = 0;

  for (const item of items) {
    if (item.isCorrect) sessionCorrect += 1;

    const ensureBucket = (map: DeltaMap, conceptId: string) => {
      if (!map[conceptId]) {
        map[conceptId] = {
          totalA: 0,
          totalC: 0,
          mcqA: 0,
          mcqC: 0,
          clozeA: 0,
          clozeC: 0,
          tfA: 0,
          tfC: 0
        };
      }
      return map[conceptId];
    };

    const applyItem = (bucket: DeltaMap[string]) => {
      bucket.totalA += 1;
      if (item.isCorrect) bucket.totalC += 1;
      if (item.questionType === 'mcq') {
        bucket.mcqA += 1;
        if (item.isCorrect) bucket.mcqC += 1;
      } else if (item.questionType === 'cloze') {
        bucket.clozeA += 1;
        if (item.isCorrect) bucket.clozeC += 1;
      } else {
        bucket.tfA += 1;
        if (item.isCorrect) bucket.tfC += 1;
      }
    };

    if (!byBook.has(item.bookId)) {
      byBook.set(item.bookId, {});
    }
    applyItem(ensureBucket(byBook.get(item.bookId)!, item.conceptId));

    if (profile.classId) {
      applyItem(ensureBucket(classDeltas, item.conceptId));
    }
  }

  const buildConceptsIncrementPayload = (deltas: DeltaMap) => {
    const conceptsPayload: Record<string, Record<string, ReturnType<typeof increment>>> = {};
    for (const [conceptId, d] of Object.entries(deltas)) {
      const entry: Record<string, ReturnType<typeof increment>> = {};
      if (d.totalA) entry.totalA = increment(d.totalA);
      if (d.totalC) entry.totalC = increment(d.totalC);
      if (d.mcqA) entry.mcqA = increment(d.mcqA);
      if (d.mcqC) entry.mcqC = increment(d.mcqC);
      if (d.clozeA) entry.clozeA = increment(d.clozeA);
      if (d.clozeC) entry.clozeC = increment(d.clozeC);
      if (d.tfA) entry.tfA = increment(d.tfA);
      if (d.tfC) entry.tfC = increment(d.tfC);
      conceptsPayload[conceptId] = entry;
    }
    return conceptsPayload;
  };

  const sameWeek = profile.stats.weekKey === currentWeek;
  const nextStreak = computeNextStreak(
    profile.stats.streakDays,
    profile.stats.lastStudyDate,
    todayKey
  );

  const nextProfile: UserCloudProfile = {
    ...profile,
    stats: {
      totalQuizAnswered: Math.max(
        latestStore.totalQuizAnswered,
        profile.stats.totalQuizAnswered + items.length
      ),
      totalQuizCorrect: Math.max(
        latestStore.totalQuizCorrect,
        profile.stats.totalQuizCorrect + sessionCorrect
      ),
      masteredCount: countMasteredConcepts(latestStore.records),
      maxCombo: Math.max(profile.stats.maxCombo, latestStore.maxCombo ?? 0, sessionMaxCombo),
      weeklyCorrect: (sameWeek ? profile.stats.weeklyCorrect : 0) + sessionCorrect,
      weeklyAnswered: (sameWeek ? profile.stats.weeklyAnswered : 0) + items.length,
      weekKey: currentWeek,
      streakDays: nextStreak.streakDays,
      lastStudyDate: nextStreak.lastStudyDate
    },
    progressUpdatedAt: nowIso,
    updatedAt: nowIso
  };

  const batch = writeBatch(db);

  // 1. 寫入各冊匿名全體彙總
  for (const [bookId, deltas] of byBook.entries()) {
    batch.set(
      doc(db, 'global_stats', bookId),
      {
        bookId,
        updatedAt: nowIso,
        concepts: buildConceptsIncrementPayload(deltas)
      },
      { merge: true }
    );
  }

  // 2. 若已歸班，寫入班級彙總
  if (profile.classId && Object.keys(classDeltas).length > 0) {
    batch.set(
      doc(db, 'class_stats', profile.classId),
      {
        classId: profile.classId,
        totalSubmissions: increment(1),
        updatedAt: nowIso,
        concepts: buildConceptsIncrementPayload(classDeltas)
      },
      { merge: true }
    );
  }

  // 3. 同步更新個人檔案、進度與排行榜摘要
  batch.set(doc(db, 'users', profile.uid, 'private', 'study_store'), latestStore, {
    merge: true
  });
  batch.set(
    doc(db, 'users', profile.uid),
    {
      stats: nextProfile.stats,
      progressUpdatedAt: nowIso,
      updatedAt: nowIso
    },
    { merge: true }
  );
  batch.set(doc(db, 'leaderboard_profiles', profile.uid), buildLeaderboardDoc(nextProfile), {
    merge: true
  });

  await batch.commit();
  return nextProfile;
}

/** 讀取單冊全體匿名答對率（含 24 小時 localStorage 快取） */
export async function fetchBookGlobalStats(
  bookId: ReadyBookId,
  forceRefresh: boolean = false
): Promise<BookGlobalStatsDoc | null> {
  const cacheKey = `${GLOBAL_STATS_CACHE_PREFIX}${bookId}`;

  if (!forceRefresh) {
    try {
      const cachedRaw = localStorage.getItem(cacheKey);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw) as CachedBookStats;
        if (Date.now() - cached.fetchedAt < GLOBAL_STATS_TTL_MS && cached.data) {
          return cached.data;
        }
      }
    } catch {
      // 忽略快取解析錯誤
    }
  }

  const db = getFirebaseDb();
  if (!db) return null;

  try {
    const snap = await getDoc(doc(db, 'global_stats', bookId));
    const docData: BookGlobalStatsDoc = snap.exists()
      ? (snap.data() as BookGlobalStatsDoc)
      : { bookId, updatedAt: '', concepts: {} };

    try {
      const payload: CachedBookStats = { fetchedAt: Date.now(), data: docData };
      localStorage.setItem(cacheKey, JSON.stringify(payload));
    } catch {
      // 忽略瀏覽器空間配額錯誤
    }
    return docData;
  } catch {
    return null;
  }
}

/** 教師後台：讀取單一班級的答對率彙總 */
export async function fetchClassStats(classId: string): Promise<ClassStatsDoc | null> {
  const db = getFirebaseDb();
  if (!db || !classId) return null;
  const snap = await getDoc(doc(db, 'class_stats', classId));
  if (!snap.exists()) {
    return { classId, totalSubmissions: 0, updatedAt: '', concepts: {} };
  }
  return snap.data() as ClassStatsDoc;
}

/** 教師後台：讀取已匯入的班級清單索引 */
export async function fetchRosterClasses(): Promise<RosterClassMeta[]> {
  const db = getFirebaseDb();
  if (!db) return [];
  const snap = await getDoc(doc(db, 'roster_meta', 'classes'));
  if (!snap.exists()) return [];
  const data = snap.data() as { classes?: Record<string, RosterClassMeta> };
  if (!data.classes) return [];
  return Object.values(data.classes).sort((a, b) => a.classId.localeCompare(b.classId));
}

/** 教師後台：讀取指定班級的名冊名單（不含真實姓名） */
export async function fetchRosterByClass(classId: string): Promise<RosterEntry[]> {
  const db = getFirebaseDb();
  if (!db || !classId) return [];
  const q = query(collection(db, 'roster'), where('classId', '==', classId));
  const snap = await getDocs(q);
  const rows = snap.docs.map((d) => d.data() as RosterEntry);
  return rows.sort((a, b) => (a.seatNo || '').localeCompare(b.seatNo || '') || a.email.localeCompare(b.email));
}

/** 教師後台：批次匯入班級名冊並自動重算各班人數 */
export async function batchImportRoster(
  rows: ParsedRosterRow[],
  teacherEmail: string
): Promise<{ imported: number; touchedClasses: string[] }> {
  const db = getFirebaseDb();
  if (!db || rows.length === 0) {
    return { imported: 0, touchedClasses: [] };
  }

  const nowIso = new Date().toISOString();
  const touchedClassSet = new Set<string>();

  // Firestore writeBatch 上限 500 筆，以 400 筆分批送出
  const CHUNK_SIZE = 400;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const row of chunk) {
      touchedClassSet.add(row.classId);
      const entry: RosterEntry = {
        email: row.email,
        classId: row.classId,
        seatNo: row.seatNo,
        ...(row.academicYear ? { academicYear: row.academicYear } : {}),
        updatedAt: nowIso,
        updatedBy: normalizeEmail(teacherEmail)
      };
      batch.set(doc(db, 'roster', row.email), entry, { merge: true });
    }
    await batch.commit();
  }

  // 重新統計受影響班級的實際人數並寫回 roster_meta/classes
  const metaUpdates: Record<string, RosterClassMeta> = {};
  for (const classId of touchedClassSet) {
    const classRows = await fetchRosterByClass(classId);
    metaUpdates[classId] = {
      classId,
      count: classRows.length,
      updatedAt: nowIso
    };
  }

  await setDoc(doc(db, 'roster_meta', 'classes'), { classes: metaUpdates }, { merge: true });

  return {
    imported: rows.length,
    touchedClasses: Array.from(touchedClassSet).sort()
  };
}

/** 教師後台：刪除單筆名冊並更新班級人數 */
export async function deleteRosterEntry(email: string, classId: string): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  await deleteDoc(doc(db, 'roster', normalizeEmail(email)));
  const remaining = await fetchRosterByClass(classId);
  await setDoc(
    doc(db, 'roster_meta', 'classes'),
    {
      classes: {
        [classId]: {
          classId,
          count: remaining.length,
          updatedAt: new Date().toISOString()
        }
      }
    },
    { merge: true }
  );
}

/**
 * F11：讀取班級／全站排行榜（含 3 分鐘前端記憶體快取）
 * - 查詢條件明確包含 showOnLeaderboard == true 與 isBannedFromLeaderboard == false，
 *   完全符合 firestore.rules 靜態安全規則驗證。
 * - 全站限制 Top 20、本班限制 Top 50，將 Spark 每日讀取量壓到最低。
 */
export async function fetchLeaderboard(params: {
  scope: LeaderboardScope;
  metric: LeaderboardMetric;
  classId?: string | null;
  forceRefresh?: boolean;
}): Promise<LeaderboardQueryResult> {
  const { scope, metric, classId, forceRefresh = false } = params;
  const currentWeek = getIsoWeekKey();

  if (scope === 'class' && !classId) {
    return {
      entries: [],
      weekKey: currentWeek,
      fetchedAt: Date.now(),
      fromCache: false
    };
  }

  const cacheKey = `${scope}:${scope === 'class' ? classId : 'all'}:${metric}:${
    metric === 'weekly' ? currentWeek : 'ever'
  }`;

  if (!forceRefresh) {
    const cached = leaderboardMemoryCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < LEADERBOARD_CACHE_TTL_MS) {
      return { ...cached, fromCache: true };
    }
  }

  const db = getFirebaseDb();
  if (!db) {
    return {
      entries: [],
      weekKey: currentWeek,
      fetchedAt: Date.now(),
      fromCache: false
    };
  }

  const constraints: QueryConstraint[] = [
    where('showOnLeaderboard', '==', true),
    where('isBannedFromLeaderboard', '==', false)
  ];

  if (scope === 'class' && classId) {
    constraints.push(where('classId', '==', classId));
  }

  if (metric === 'weekly') {
    constraints.push(where('weekKey', '==', currentWeek));
    constraints.push(orderBy('weeklyCorrect', 'desc'));
  } else if (metric === 'combo') {
    constraints.push(orderBy('maxCombo', 'desc'));
  } else if (metric === 'mastered') {
    constraints.push(orderBy('masteredCount', 'desc'));
  } else if (metric === 'elo') {
    constraints.push(orderBy('eloRating', 'desc'));
  } else {
    constraints.push(where('qualifiedAccuracy', '>=', 0));
    constraints.push(orderBy('qualifiedAccuracy', 'desc'));
  }

  constraints.push(limit(scope === 'class' ? 50 : 20));

  try {
    const snap = await getDocs(query(collection(db, 'leaderboard_profiles'), ...constraints));
    let entries = snap.docs.map((d) => d.data() as LeaderboardProfileDoc);

    // 前端過濾 0 分紀錄並加上次要排序（同分時依作答數／斬獲數穩定排序）
    if (metric === 'weekly') {
      entries = entries
        .filter((e) => e.weeklyCorrect > 0)
        .sort(
          (a, b) =>
            b.weeklyCorrect - a.weeklyCorrect ||
            (b.weeklyAnswered > 0 ? b.weeklyCorrect / b.weeklyAnswered : 0) -
              (a.weeklyAnswered > 0 ? a.weeklyCorrect / a.weeklyAnswered : 0) ||
            b.maxCombo - a.maxCombo
        );
    } else if (metric === 'combo') {
      entries = entries
        .filter((e) => e.maxCombo > 0)
        .sort((a, b) => b.maxCombo - a.maxCombo || b.totalQuizCorrect - a.totalQuizCorrect);
    } else if (metric === 'mastered') {
      entries = entries
        .filter((e) => e.masteredCount > 0)
        .sort((a, b) => b.masteredCount - a.masteredCount || b.totalQuizCorrect - a.totalQuizCorrect);
    } else if (metric === 'elo') {
      entries = entries
        .filter((e) => (e.battlePlayed ?? 0) > 0 || (e.eloRating ?? INITIAL_ELO) !== INITIAL_ELO)
        .sort(
          (a, b) =>
            (b.eloRating ?? INITIAL_ELO) - (a.eloRating ?? INITIAL_ELO) ||
            (b.battleWins ?? 0) - (a.battleWins ?? 0)
        );
    } else {
      entries = entries
        .filter((e) => (e.qualifiedAccuracy ?? -1) >= 0 && e.totalQuizAnswered >= 20)
        .sort(
          (a, b) =>
            (b.qualifiedAccuracy ?? -1) - (a.qualifiedAccuracy ?? -1) ||
            b.totalQuizAnswered - a.totalQuizAnswered
        );
    }

    const result: LeaderboardQueryResult = {
      entries,
      weekKey: currentWeek,
      fetchedAt: Date.now(),
      fromCache: false
    };
    leaderboardMemoryCache.set(cacheKey, result);
    return result;
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: string }).code ?? '')
        : '';
    const message =
      err && typeof err === 'object' && 'message' in err
        ? String((err as { message?: string }).message ?? '')
        : '';

    if (code === 'failed-precondition' || /requires an index/i.test(message)) {
      const urlMatch = message.match(/https:\/\/console\.firebase\.google\.com\/[^\s"']+/);
      throw new LeaderboardIndexRequiredError(
        '排行榜查詢所需的 Firestore 複合索引尚未建立或仍在建置中。',
        urlMatch ? urlMatch[0] : null
      );
    }
    throw err;
  }
}

const BATTLE_CONFIG_TTL_MS = 5 * 60 * 1000;
let cachedBattleConfig: { fetchedAt: number; data: BattleAppConfig } | null = null;

/** 讀取 F12 即時對戰防外流權限設定（Firestore app_config/battle，含 5 分鐘記憶體快取） */
export async function fetchBattleAppConfig(forceRefresh = false): Promise<BattleAppConfig> {
  if (!forceRefresh && cachedBattleConfig && Date.now() - cachedBattleConfig.fetchedAt < BATTLE_CONFIG_TTL_MS) {
    return cachedBattleConfig.data;
  }

  const fallback: BattleAppConfig = { accessPolicy: 'open', updatedAt: '' };
  const db = getFirebaseDb();
  if (!db) return fallback;

  try {
    const snap = await getDoc(doc(db, 'app_config', 'battle'));
    if (!snap.exists()) {
      cachedBattleConfig = { fetchedAt: Date.now(), data: fallback };
      return fallback;
    }
    const raw = snap.data() as Partial<BattleAppConfig>;
    const validPolicies: BattleAccessPolicy[] = ['open', 'host_roster_only', 'roster_only'];
    const policy: BattleAccessPolicy =
      raw.accessPolicy && validPolicies.includes(raw.accessPolicy) ? raw.accessPolicy : 'open';
    const data: BattleAppConfig = {
      accessPolicy: policy,
      updatedAt: raw.updatedAt ?? '',
      updatedBy: raw.updatedBy
    };
    cachedBattleConfig = { fetchedAt: Date.now(), data };
    return data;
  } catch {
    return fallback;
  }
}

/** 教師後台：一鍵切換 F12 即時對戰防外流權限模式 */
export async function updateBattleAppConfig(
  accessPolicy: BattleAccessPolicy,
  teacherEmail: string
): Promise<BattleAppConfig> {
  const db = getFirebaseDb();
  if (!db) {
    throw new Error('Firebase 尚未設定');
  }
  const data: BattleAppConfig = {
    accessPolicy,
    updatedAt: new Date().toISOString(),
    updatedBy: normalizeEmail(teacherEmail)
  };
  await setDoc(doc(db, 'app_config', 'battle'), data, { merge: true });
  cachedBattleConfig = { fetchedAt: Date.now(), data };
  return data;
}

/** F12 / F13 對戰結算：累計戰績（battlePlayed / battleWins）並於排位賽時更新 Elo 段位積分與連勝 */
export async function recordBattleOutcome(
  profile: UserCloudProfile,
  won: boolean,
  ranked?: {
    opponentElo: number;
    outcome: 'win' | 'draw' | 'loss';
    correctCount?: number;
    totalQuestions?: number;
  }
): Promise<{ profile: UserCloudProfile; eloDelta: EloDeltaResult | null }> {
  const db = getFirebaseDb();
  if (!db) return { profile, eloDelta: null };

  const nowIso = new Date().toISOString();
  const prevElo = profile.competitive?.eloRating ?? INITIAL_ELO;
  const prevWinStreak = profile.competitive?.rankedWinStreak ?? 0;
  const prevBestStreak = profile.competitive?.bestRankedWinStreak ?? prevWinStreak;
  let eloDelta: EloDeltaResult | null = null;
  let nextElo = prevElo;
  let nextTier = profile.competitive?.rankTier ?? eloToRankTier(prevElo);
  let nextWinStreak = prevWinStreak;
  let nextBestStreak = prevBestStreak;

  if (ranked) {
    nextWinStreak =
      ranked.outcome === 'win'
        ? prevWinStreak + 1
        : ranked.outcome === 'draw'
          ? prevWinStreak
          : 0;
    nextBestStreak = Math.max(prevBestStreak, nextWinStreak);

    eloDelta = computeRankedEloDelta({
      myElo: prevElo,
      opponentElo: ranked.opponentElo,
      outcome: ranked.outcome,
      correctCount: ranked.correctCount,
      totalQuestions: ranked.totalQuestions,
      winStreak: nextWinStreak
    });
    nextElo = eloDelta.nextElo;
    nextTier = eloDelta.nextTier;
  }

  const nextProfile: UserCloudProfile = {
    ...profile,
    competitive: {
      ...profile.competitive,
      eloRating: nextElo,
      rankTier: nextTier,
      seasonId: getCurrentSeasonId(),
      battlePlayed: (profile.competitive?.battlePlayed ?? 0) + 1,
      battleWins: (profile.competitive?.battleWins ?? 0) + (won ? 1 : 0),
      rankedWinStreak: nextWinStreak,
      bestRankedWinStreak: nextBestStreak
    },
    updatedAt: nowIso
  };

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'users', profile.uid),
    {
      competitive: nextProfile.competitive,
      updatedAt: nowIso
    },
    { merge: true }
  );
  batch.set(doc(db, 'leaderboard_profiles', profile.uid), buildLeaderboardDoc(nextProfile), {
    merge: true
  });
  await batch.commit();
  clearLeaderboardCache();
  return { profile: nextProfile, eloDelta };
}

/** F13：送出不雅暱稱／疑似作弊檢舉至 Firestore moderation_reports */
export async function submitModerationReport(params: {
  targetUid: string;
  targetNickname: string;
  targetClassId: string | null;
  reporterUid: string;
  reporterNickname: string;
  reason: ModerationReportReason;
  note: string;
  source: ModerationSourceContext;
}): Promise<string> {
  const db = getFirebaseDb();
  if (!db) throw new Error('Firebase 尚未設定');

  const reportId = `rpt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const docData: ModerationReportDoc = {
    id: reportId,
    targetUid: params.targetUid,
    targetNickname: params.targetNickname.slice(0, 20),
    targetClassId: params.targetClassId ?? null,
    reporterUid: params.reporterUid,
    reporterNickname: params.reporterNickname.slice(0, 20),
    reason: params.reason,
    note: params.note.trim().slice(0, 120),
    source: params.source,
    status: 'pending',
    createdAt: new Date().toISOString()
  };

  await setDoc(doc(db, 'moderation_reports', reportId), docData);
  return reportId;
}

/** F13 教師後台：讀取全部檢舉佇列 */
export async function fetchModerationReports(): Promise<ModerationReportDoc[]> {
  const db = getFirebaseDb();
  if (!db) return [];
  const snap = await getDocs(
    query(collection(db, 'moderation_reports'), orderBy('createdAt', 'desc'), limit(100))
  );
  return snap.docs.map((d) => ({ ...(d.data() as ModerationReportDoc), id: d.id }));
}

/** F13 教師後台：更新檢舉案件狀態（resolved / dismissed） */
export async function resolveModerationReport(
  reportId: string,
  status: ModerationReportStatus,
  teacherEmail: string,
  actionTaken: string
): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  await setDoc(
    doc(db, 'moderation_reports', reportId),
    {
      status,
      resolvedAt: new Date().toISOString(),
      resolvedBy: normalizeEmail(teacherEmail),
      actionTaken
    },
    { merge: true }
  );
}

/**
 * F13 教師後台／排行榜直管：處置目標玩家（重置暱稱、自訂改名、鎖定暱稱、暫停／恢復上榜）
 * 以 writeBatch 同時更新 users/{uid} 與 leaderboard_profiles/{uid}，立即生效
 */
export async function moderateUserAccount(params: {
  targetUid: string;
  resetNickname?: boolean;
  customNickname?: string;
  lockNickname?: boolean;
  banFromLeaderboard?: boolean;
  reportId?: string;
  teacherEmail: string;
}): Promise<{ nickname: string; nicknameLocked: boolean; isBannedFromLeaderboard: boolean }> {
  const db = getFirebaseDb();
  if (!db) throw new Error('Firebase 尚未設定');

  const userRef = doc(db, 'users', params.targetUid);
  const lbRef = doc(db, 'leaderboard_profiles', params.targetUid);
  const [userSnap, lbSnap] = await Promise.all([getDoc(userRef), getDoc(lbRef)]);

  const existingUser = userSnap.exists() ? (userSnap.data() as Partial<UserCloudProfile>) : null;
  const existingLb = lbSnap.exists() ? (lbSnap.data() as Partial<LeaderboardProfileDoc>) : null;

  let nextNickname =
    existingUser?.nickname ?? existingLb?.nickname ?? buildDefaultNickname(params.targetUid);
  if (params.resetNickname) {
    nextNickname = buildDefaultNickname(params.targetUid);
  } else if (params.customNickname && params.customNickname.trim()) {
    nextNickname = params.customNickname.trim().slice(0, 16);
  }

  const nextLocked =
    typeof params.lockNickname === 'boolean'
      ? params.lockNickname
      : Boolean(existingUser?.moderation?.nicknameLocked ?? false);

  const nextBanned =
    typeof params.banFromLeaderboard === 'boolean'
      ? params.banFromLeaderboard
      : Boolean(
          existingUser?.moderation?.isBannedFromLeaderboard ??
            existingLb?.isBannedFromLeaderboard ??
            false
        );

  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);

  if (existingUser) {
    batch.set(
      userRef,
      {
        nickname: nextNickname,
        moderation: {
          isBannedFromLeaderboard: nextBanned,
          nicknameLocked: nextLocked
        },
        updatedAt: nowIso
      },
      { merge: true }
    );
  }

  if (existingLb || existingUser) {
    batch.set(
      lbRef,
      {
        nickname: nextNickname,
        isBannedFromLeaderboard: nextBanned,
        showOnLeaderboard: nextBanned
          ? false
          : Boolean(existingUser?.showOnLeaderboard ?? existingLb?.showOnLeaderboard ?? true),
        updatedAt: nowIso
      },
      { merge: true }
    );
  }

  if (params.reportId) {
    const actions: string[] = [];
    if (params.resetNickname) actions.push(`重置暱稱為 ${nextNickname}`);
    else if (params.customNickname?.trim()) actions.push(`改暱稱為 ${nextNickname}`);
    if (params.lockNickname === true) actions.push('鎖定暱稱');
    if (params.lockNickname === false) actions.push('解鎖暱稱');
    if (params.banFromLeaderboard === true) actions.push('暫停公開上榜');
    if (params.banFromLeaderboard === false) actions.push('恢復公開上榜');
    batch.set(
      doc(db, 'moderation_reports', params.reportId),
      {
        status: 'resolved',
        resolvedAt: nowIso,
        resolvedBy: normalizeEmail(params.teacherEmail),
        actionTaken: actions.join('＋') || '已由教師處置'
      },
      { merge: true }
    );
  }

  await batch.commit();
  clearLeaderboardCache();

  return {
    nickname: nextNickname,
    nicknameLocked: nextLocked,
    isBannedFromLeaderboard: nextBanned
  };
}

/** F13 教師後台：查詢目前被暫停公開上榜或鎖定暱稱之玩家名單 */
export async function fetchRestrictedLeaderboardProfiles(): Promise<
  Array<{
    uid: string;
    nickname: string;
    classId: string | null;
    isBannedFromLeaderboard: boolean;
    nicknameLocked: boolean;
    updatedAt: string;
  }>
> {
  const db = getFirebaseDb();
  if (!db) return [];

  const snap = await getDocs(
    query(collection(db, 'users'), limit(200))
  );
  const rows: Array<{
    uid: string;
    nickname: string;
    classId: string | null;
    isBannedFromLeaderboard: boolean;
    nicknameLocked: boolean;
    updatedAt: string;
  }> = [];

  for (const d of snap.docs) {
    const u = d.data() as Partial<UserCloudProfile>;
    const banned = Boolean(u.moderation?.isBannedFromLeaderboard);
    const locked = Boolean(u.moderation?.nicknameLocked);
    if (banned || locked) {
      rows.push({
        uid: d.id,
        nickname: u.nickname || buildDefaultNickname(d.id),
        classId: u.classId ?? null,
        isBannedFromLeaderboard: banned,
        nicknameLocked: locked,
        updatedAt: u.updatedAt ?? ''
      });
    }
  }
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
