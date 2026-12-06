import { useCallback, useEffect, useState } from 'react';
import { GsatBankData, GsatQuestion, GsatUserRecord } from '../types';

const GSAT_PROGRESS_KEY = 'math_reaper_gsat_progress_v1';

let cachedBank: GsatBankData | null = null;
let inflightPromise: Promise<GsatBankData> | null = null;

async function fetchGsatBank(): Promise<GsatBankData> {
  if (cachedBank) return cachedBank;
  if (!inflightPromise) {
    inflightPromise = fetch('./gsat/gsat_bank.json')
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.json() as Promise<GsatBankData>;
      })
      .then((data) => {
        cachedBank = data;
        return data;
      })
      .catch((err) => {
        inflightPromise = null;
        throw err;
      });
  }
  return inflightPromise;
}

/** 按需動態載入歷屆學測真題題庫（首屏零負擔，載入後記憶體快取） */
export function useGsatBank(autoLoad: boolean) {
  const [bank, setBank] = useState<GsatBankData | null>(cachedBank);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const ensureLoaded = useCallback(async () => {
    if (cachedBank) {
      setBank(cachedBank);
      return cachedBank;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchGsatBank();
      setBank(data);
      return data;
    } catch {
      setError('無法載入歷屆學測真題資料，請確認網路連線或稍後重試。');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (autoLoad && !cachedBank) {
      void ensureLoaded();
    }
  }, [autoLoad, ensureLoaded]);

  return { bank, loading, error, ensureLoaded };
}

/** 依 108 課綱代碼清單媒合歷屆學測真題，並依優先分流與年份新到舊排序 */
export function matchGsatByCodes(
  bank: GsatBankData | null,
  codes: string[],
  preferTrack?: string[]
): GsatQuestion[] {
  if (!bank || codes.length === 0) return [];
  const codeSet = new Set(codes);
  const preferA = preferTrack?.includes('數A') && !preferTrack?.includes('數B');
  const preferB = preferTrack?.includes('數B') && !preferTrack?.includes('數A');

  const matched = bank.items.filter((q) => q.codes.some((c) => codeSet.has(c)));
  return matched.sort((a, b) => {
    // 若該觀念專屬數A或數B，該考科優先置頂
    const scoreSubj = (q: GsatQuestion) => {
      if (preferA) return q.subj === '數A' ? 0 : q.subj === '數學' ? 1 : 2;
      if (preferB) return q.subj === '數B' ? 0 : q.subj === '數學' ? 1 : 2;
      return q.subj === '數A' ? 0 : q.subj === '數B' ? 1 : 2;
    };
    const sa = scoreSubj(a);
    const sb = scoreSubj(b);
    if (sa !== sb) return sa - sb;
    if (b.year !== a.year) return b.year - a.year;
    return a.id.localeCompare(b.id);
  });
}

function loadGsatProgress(): Record<string, GsatUserRecord> {
  try {
    const raw = window.localStorage.getItem(GSAT_PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, GsatUserRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** 本機儲存歷屆學測真題作答紀錄 */
export function useGsatProgress() {
  const [records, setRecords] = useState<Record<string, GsatUserRecord>>(loadGsatProgress);

  useEffect(() => {
    try {
      window.localStorage.setItem(GSAT_PROGRESS_KEY, JSON.stringify(records));
    } catch {
      // 忽略隱私模式儲存例外
    }
  }, [records]);

  const recordGsatAttempt = useCallback(
    (questionId: string, outcome: 'correct' | 'wrong' | 'viewed') => {
      setRecords((prev) => {
        const curr = prev[questionId];
        return {
          ...prev,
          [questionId]: {
            status: outcome,
            attempts: (curr?.attempts ?? 0) + 1,
            wrongCount: (curr?.wrongCount ?? 0) + (outcome === 'wrong' ? 1 : 0),
            lastAnsweredAt: new Date().toISOString()
          }
        };
      });
    },
    []
  );

  const resetGsatProgress = useCallback(() => {
    setRecords({});
  }, []);

  return { records, recordGsatAttempt, resetGsatProgress };
}
