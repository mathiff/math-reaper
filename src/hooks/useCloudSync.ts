import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User
} from 'firebase/auth';
import {
  CloudSyncState,
  QuizAnswerBatchItem,
  StudyStore,
  UserCloudProfile
} from '../types';
import {
  createGoogleProvider,
  getFirebaseAuth,
  isFirebaseConfigured,
  isTeacherEmail
} from '../firebase/config';
import {
  clearLeaderboardCache,
  recordBattleOutcome,
  saveProgressToCloud,
  submitQuizBatchStats,
  syncUserProfileOnSignIn,
  updateUserPreferences
} from '../firebase/cloudService';
import { detectInAppBrowser } from '../utils/inAppBrowser';
import { EloDeltaResult } from '../utils/rankedElo';

interface UseCloudSyncOptions {
  store: StudyStore;
  onMergedStore: (merged: StudyStore) => void;
}

export interface UseCloudSyncResult {
  configured: boolean;
  user: User | null;
  profile: UserCloudProfile | null;
  isTeacher: boolean;
  syncState: CloudSyncState;
  lastSyncedAt: string | null;
  errorMessage: string | null;
  inAppWarning: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  syncNow: () => Promise<void>;
  savePreferences: (updates: {
    nickname: string;
    avatarEmoji: string;
    showOnLeaderboard: boolean;
  }) => Promise<boolean>;
  reportQuizCompletion: (
    items: QuizAnswerBatchItem[],
    sessionMaxCombo: number
  ) => Promise<void>;
  reportBattleOutcome: (
    won: boolean,
    ranked?: {
      opponentElo: number;
      outcome: 'win' | 'draw' | 'loss';
      correctCount?: number;
      totalQuestions?: number;
    }
  ) => Promise<EloDeltaResult | null>;
  clearError: () => void;
}

const SYNC_DEBOUNCE_MS = 2800;

export function useCloudSync({
  store,
  onMergedStore
}: UseCloudSyncOptions): UseCloudSyncResult {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserCloudProfile | null>(null);
  const [syncState, setSyncState] = useState<CloudSyncState>(() =>
    isFirebaseConfigured ? 'signed-out' : 'disabled'
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const inApp = detectInAppBrowser();
  const inAppWarning = inApp.isInApp
    ? `偵測到你正在使用 ${inApp.appName ?? '社群 App'} 內建瀏覽器，Google 登入可能被系統封鎖。請點右上角選單選擇「以 Chrome 或 Safari 開啟」後再登入。`
    : null;

  // 保存最新 store 與 profile 的 ref，避免 listener 或 debounce 閉包讀到舊資料
  const storeRef = useRef<StudyStore>(store);
  storeRef.current = store;

  const profileRef = useRef<UserCloudProfile | null>(profile);
  const commitProfile = useCallback((next: UserCloudProfile | null) => {
    profileRef.current = next;
    setProfile(next);
  }, []);

  // 序列化所有會寫入 users / leaderboard_profiles 的雲端任務，避免對戰結算時答題統計與 Elo 互蓋舊值
  const profileWriteQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const enqueueProfileWrite = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = profileWriteQueueRef.current.then(task, task);
    profileWriteQueueRef.current = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }, []);

  const skipNextAutoSyncRef = useRef(false);
  const syncSignatureRef = useRef('');

  // 產生資料簽名（排除純介面 theme 切換，避免切換主題消耗寫入額度）
  const progressSignature = JSON.stringify({
    records: store.records,
    a: store.totalQuizAnswered,
    c: store.totalQuizCorrect,
    m: store.maxCombo ?? 0,
    s: store.streakDays ?? 0,
    d: store.lastStudyDate ?? ''
  });

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const auth = getFirebaseAuth();
    if (!auth) return;

    // 處理行動裝置若改用 redirect 登入後的回傳狀態
    getRedirectResult(auth).catch((err) => {
      if (err && typeof err === 'object' && 'code' in err) {
        const code = String((err as { code?: string }).code ?? '');
        if (code && code !== 'auth/popup-closed-by-user') {
          setErrorMessage('Google 登入驗證未完成，請改用 Chrome 或 Safari 再試一次。');
        }
      }
    });

    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        commitProfile(null);
        setSyncState('signed-out');
        return;
      }

      setSyncState('syncing');
      setErrorMessage(null);
      try {
        const { profile: syncedProfile, mergedStore } = await syncUserProfileOnSignIn(
          nextUser,
          storeRef.current
        );
        skipNextAutoSyncRef.current = true;
        onMergedStore(mergedStore);
        commitProfile(syncedProfile);
        setLastSyncedAt(new Date().toISOString());
        setSyncState('synced');
      } catch (err) {
        console.error('[MathReaper CloudSync] 登入同步失敗', err);
        setSyncState('error');
        setErrorMessage(
          '雲端同步失敗，請確認網路連線正常或 Firestore 權限規則已發佈（本機進度不受影響）。'
        );
      }
    });

    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 已登入狀態下，本機進度變動時以 debounce 同步至雲端
  useEffect(() => {
    if (!isFirebaseConfigured || !user || !profileRef.current) {
      syncSignatureRef.current = progressSignature;
      return;
    }

    if (skipNextAutoSyncRef.current) {
      skipNextAutoSyncRef.current = false;
      syncSignatureRef.current = progressSignature;
      return;
    }

    if (syncSignatureRef.current === progressSignature) {
      return;
    }
    syncSignatureRef.current = progressSignature;

    const timer = window.setTimeout(() => {
      void enqueueProfileWrite(async () => {
        const currProfile = profileRef.current;
        if (!currProfile) return;
        setSyncState('syncing');
        try {
          const updated = await saveProgressToCloud(currProfile, storeRef.current);
          commitProfile(updated);
          setLastSyncedAt(new Date().toISOString());
          setSyncState('synced');
        } catch (err) {
          console.error('[MathReaper CloudSync] 自動同步失敗', err);
          setSyncState('error');
        }
      });
    }, SYNC_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [progressSignature, user]);

  const signInWithGoogle = useCallback(async () => {
    if (!isFirebaseConfigured) return;
    if (inApp.isInApp) {
      setErrorMessage(
        `請勿在 ${inApp.appName ?? 'App'} 內建瀏覽器直接登入 Google；請先點右上角「以外部瀏覽器開啟」（Chrome / Safari）。`
      );
      return;
    }

    const auth = getFirebaseAuth();
    if (!auth) return;

    setErrorMessage(null);
    const provider = createGoogleProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: string }).code ?? '')
          : '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        try {
          await signInWithRedirect(auth, provider);
          return;
        } catch {
          setErrorMessage('無法開啟 Google 登入頁面，請確認瀏覽器未封鎖彈出視窗。');
        }
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        // 使用者主動關閉視窗，不報錯
        return;
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMessage('此網域尚未加入 Firebase Authorized Domains，請聯絡管理員設定。');
      } else {
        setErrorMessage('Google 登入失敗，請稍後再試或改用 Chrome / Safari 開啟。');
      }
    }
  }, [inApp.appName, inApp.isInApp]);

  const signOutUser = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    await signOut(auth);
    commitProfile(null);
    setUser(null);
    setSyncState('signed-out');
    setErrorMessage(null);
  }, [commitProfile]);

  const syncNow = useCallback(async () => {
    if (!isFirebaseConfigured || !user || !profileRef.current) return;
    await enqueueProfileWrite(async () => {
      const curr = profileRef.current;
      if (!curr) return;
      setSyncState('syncing');
      setErrorMessage(null);
      try {
        const updated = await saveProgressToCloud(curr, storeRef.current);
        commitProfile(updated);
        setLastSyncedAt(new Date().toISOString());
        setSyncState('synced');
      } catch (err) {
        console.error('[MathReaper CloudSync] 手動同步失敗', err);
        setSyncState('error');
        setErrorMessage('手動同步失敗，請稍後再試。');
      }
    });
  }, [user, enqueueProfileWrite, commitProfile]);

  const savePreferences = useCallback(
    async (updates: {
      nickname: string;
      avatarEmoji: string;
      showOnLeaderboard: boolean;
    }): Promise<boolean> => {
      if (!isFirebaseConfigured || !profileRef.current) return false;
      return enqueueProfileWrite(async () => {
        const curr = profileRef.current;
        if (!curr) return false;
        setSyncState('syncing');
        setErrorMessage(null);
        try {
          const updated = await updateUserPreferences(curr, updates);
          clearLeaderboardCache();
          commitProfile(updated);
          setLastSyncedAt(new Date().toISOString());
          setSyncState('synced');
          return true;
        } catch (err) {
          console.error('[MathReaper CloudSync] 更新個人偏好失敗', err);
          setSyncState('error');
          const msg =
            err instanceof Error && err.message
              ? err.message
              : '儲存暱稱與排行榜設定失敗，請稍後再試。';
          setErrorMessage(msg);
          return false;
        }
      });
    },
    [enqueueProfileWrite, commitProfile]
  );

  const reportQuizCompletion = useCallback(
    async (items: QuizAnswerBatchItem[], sessionMaxCombo: number) => {
      if (!isFirebaseConfigured || !user || !profileRef.current || items.length === 0) return;
      // 取消即將觸發的一般 debounce 同步，改由這次批次寫入一次打包完成
      skipNextAutoSyncRef.current = true;
      await enqueueProfileWrite(async () => {
        const curr = profileRef.current;
        if (!curr) return;
        setSyncState('syncing');
        try {
          const updated = await submitQuizBatchStats(
            curr,
            items,
            sessionMaxCombo,
            storeRef.current
          );
          clearLeaderboardCache();
          commitProfile(updated);
          setLastSyncedAt(new Date().toISOString());
          setSyncState('synced');
        } catch (err) {
          console.error('[MathReaper CloudSync] 測驗統計結算上報失敗', err);
          setSyncState('error');
        }
      });
    },
    [user, enqueueProfileWrite, commitProfile]
  );

  const reportBattleOutcome = useCallback(
    async (
      won: boolean,
      ranked?: {
        opponentElo: number;
        outcome: 'win' | 'draw' | 'loss';
        correctCount?: number;
        totalQuestions?: number;
      }
    ): Promise<EloDeltaResult | null> => {
      if (!isFirebaseConfigured || !user || !profileRef.current) return null;
      return enqueueProfileWrite(async () => {
        const curr = profileRef.current;
        if (!curr) return null;
        try {
          const { profile: updated, eloDelta } = await recordBattleOutcome(curr, won, ranked);
          commitProfile(updated);
          return eloDelta;
        } catch (err) {
          console.error('[MathReaper CloudSync] 對戰戰績累計失敗', err);
          return null;
        }
      });
    },
    [user, enqueueProfileWrite, commitProfile]
  );

  const clearError = useCallback(() => setErrorMessage(null), []);

  const isTeacher = Boolean(
    user?.email && (profile?.role === 'teacher' || isTeacherEmail(user.email))
  );

  return {
    configured: isFirebaseConfigured,
    user,
    profile,
    isTeacher,
    syncState,
    lastSyncedAt,
    errorMessage,
    inAppWarning,
    signInWithGoogle,
    signOutUser,
    syncNow,
    savePreferences,
    reportQuizCompletion,
    reportBattleOutcome,
    clearError
  };
}
