import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import { Auth, getAuth, GoogleAuthProvider } from 'firebase/auth';
import { Database, getDatabase, goOffline, goOnline } from 'firebase/database';
import { Firestore, getFirestore } from 'firebase/firestore';

/**
 * 讀取 Vite 環境變數內的 Firebase 設定。
 * 未填入時自動停用雲端功能，降級為純本機 localStorage 離線模式。
 */
const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY ?? '').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? '').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '').trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? '').trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID ?? '').trim(),
  databaseURL: (import.meta.env.VITE_FIREBASE_DATABASE_URL ?? '').trim()
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
);

/** F12 即時對戰是否已設定 Realtime Database URL */
export const isRealtimeBattleConfigured = Boolean(
  isFirebaseConfigured && firebaseConfig.databaseURL
);

/**
 * 判斷目前頁面網域是否與 Firebase authDomain 同源。
 * 部署於 GitHub Pages（如 mathiff.github.io）搭配 *.firebaseapp.com 時屬跨網域，
 * 現代 Safari／Chrome／Firefox 啟用第三方儲存空間分區後，跨網域 signInWithRedirect
 * 會因讀取不到 sessionStorage 而觸發 missing initial state 錯誤，因此不可自動改走 redirect。
 */
export function isSameOriginAuthDomain(): boolean {
  if (typeof window === 'undefined' || !firebaseConfig.authDomain) return false;
  return window.location.hostname.toLowerCase() === firebaseConfig.authDomain.toLowerCase();
}

const teacherEmailSet = new Set(
  (import.meta.env.VITE_TEACHER_EMAILS ?? '')
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

export function isTeacherEmail(email?: string | null): boolean {
  if (!email) return false;
  return teacherEmailSet.has(email.trim().toLowerCase());
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedRtdb: Database | null = null;

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured) return null;
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  }
  return cachedApp;
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedAuth) {
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}

export function getFirebaseDb(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedDb) {
    cachedDb = getFirestore(app);
  }
  return cachedDb;
}

/**
 * 取得 Firebase Realtime Database 實例（僅 F12 對戰使用）。
 * 預設啟動後不主動連線，由對戰視窗透過 connectBattleRtdb / disconnectBattleRtdb 按需連線，
 * 避免一般刷題學生佔用 Spark 免費版 100 同時連線名額。
 */
export function getFirebaseRtdb(): Database | null {
  if (!isRealtimeBattleConfigured) return null;
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedRtdb) {
    try {
      cachedRtdb = getDatabase(app, firebaseConfig.databaseURL);
    } catch (err) {
      console.error('[MathReaper] Realtime Database 初始化失敗', err);
      return null;
    }
  }
  return cachedRtdb;
}

export function connectBattleRtdb(): Database | null {
  const rtdb = getFirebaseRtdb();
  if (!rtdb) return null;
  try {
    goOnline(rtdb);
  } catch {
    // 忽略連線狀態切換例外
  }
  return rtdb;
}

export function disconnectBattleRtdb(): void {
  if (!cachedRtdb) return;
  try {
    goOffline(cachedRtdb);
  } catch {
    // 忽略斷線例外
  }
}

export function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}
