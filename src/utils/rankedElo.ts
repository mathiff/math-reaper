import { RankTierId } from '../types';

export interface RankTierMeta {
  id: RankTierId;
  label: string;
  shortLabel: string;
  emoji: string;
  minElo: number;
  nextMinElo: number | null;
  colorClass: string;
}

export const RANK_TIERS: RankTierMeta[] = [
  {
    id: 'apprentice',
    label: '見習衝刺者',
    shortLabel: '見習',
    emoji: '🌱',
    minElo: 800,
    nextMinElo: 1050,
    colorClass: 'tier-apprentice'
  },
  {
    id: 'bronze',
    label: '青銅速算師',
    shortLabel: '青銅',
    emoji: '🥉',
    minElo: 1050,
    nextMinElo: 1200,
    colorClass: 'tier-bronze'
  },
  {
    id: 'silver',
    label: '白銀速算師',
    shortLabel: '白銀',
    emoji: '🥈',
    minElo: 1200,
    nextMinElo: 1400,
    colorClass: 'tier-silver'
  },
  {
    id: 'gold',
    label: '黃金速算師',
    shortLabel: '黃金',
    emoji: '🥇',
    minElo: 1400,
    nextMinElo: 1600,
    colorClass: 'tier-gold'
  },
  {
    id: 'reaper',
    label: '極速宗師',
    shortLabel: '宗師',
    emoji: '⚡',
    minElo: 1600,
    nextMinElo: null,
    colorClass: 'tier-reaper'
  }
];

export const RANK_TIER_BY_ID: Record<RankTierId, RankTierMeta> = {
  apprentice: RANK_TIERS[0],
  bronze: RANK_TIERS[1],
  silver: RANK_TIERS[2],
  gold: RANK_TIERS[3],
  reaper: RANK_TIERS[4]
};

export const INITIAL_ELO = 1000;
export const MIN_ELO_FLOOR = 800;

/** 取得目前賽季代號（依年份與季度，如 2026-S4） */
export function getCurrentSeasonId(date: Date = new Date()): string {
  const year = date.getFullYear();
  const quarter = Math.floor(date.getMonth() / 3) + 1;
  return `${year}-S${quarter}`;
}

/** 依 Elo 積分判定對應段位 */
export function eloToRankTier(elo: number): RankTierId {
  if (elo >= 1600) return 'reaper';
  if (elo >= 1400) return 'gold';
  if (elo >= 1200) return 'silver';
  if (elo >= 1050) return 'bronze';
  return 'apprentice';
}

export function getRankTierMeta(tierOrElo: RankTierId | number): RankTierMeta {
  if (typeof tierOrElo === 'number') {
    return RANK_TIER_BY_ID[eloToRankTier(tierOrElo)];
  }
  return RANK_TIER_BY_ID[tierOrElo] ?? RANK_TIERS[0];
}

export interface EloDeltaResult {
  prevElo: number;
  nextElo: number;
  delta: number;
  /** 基礎 Elo 變動（含勝場保底與低分扣分減半） */
  baseDelta: number;
  /** 高答對率額外加分（≥80% +2、≥90% +4、100% +6；需至少 5 題） */
  accuracyBonus: number;
  /** 排位連勝額外加分（2 連勝 +2、3 連勝 +4、4 連勝 +6、5+ 連勝 +8） */
  streakBonus: number;
  /** 本局答對率百分比（0–100，若無題數資料則為 null） */
  accuracyPct: number | null;
  /** 結算後目前排位連勝數 */
  winStreak: number;
  prevTier: RankTierId;
  nextTier: RankTierId;
  promoted: boolean;
  demoted: boolean;
}

/** 計算高答對率獎勵分（需至少 5 題有效對戰） */
export function computeAccuracyBonus(correctCount?: number, totalQuestions?: number): {
  bonus: number;
  accuracyPct: number | null;
} {
  if (
    typeof correctCount !== 'number' ||
    typeof totalQuestions !== 'number' ||
    totalQuestions <= 0
  ) {
    return { bonus: 0, accuracyPct: null };
  }
  const safeCorrect = Math.max(0, Math.min(correctCount, totalQuestions));
  const ratio = safeCorrect / totalQuestions;
  const accuracyPct = Math.round(ratio * 100);
  if (totalQuestions < 5) {
    return { bonus: 0, accuracyPct };
  }
  if (ratio >= 1) return { bonus: 6, accuracyPct };
  if (ratio >= 0.9) return { bonus: 4, accuracyPct };
  if (ratio >= 0.8) return { bonus: 2, accuracyPct };
  return { bonus: 0, accuracyPct };
}

/** 計算排位連勝獎勵分（僅勝場且達 2 連勝以上觸發，上限 +8） */
export function computeStreakBonus(outcome: 'win' | 'draw' | 'loss', nextWinStreak: number): number {
  if (outcome !== 'win' || nextWinStreak < 2) return 0;
  return Math.min(8, (nextWinStreak - 1) * 2);
}

/**
 * 輕量 Elo 排位積分計算（K = 32）：
 * - 勝利保底至少 +8 分，落敗於 920 分以下扣分減半並保底 800 分，讓學生有持續爬分動力
 * - 高答對率加分（至少 5 題）：≥80% +2、≥90% +4、100% +6（敗場亦可用來減免扣分，最多抵銷至 0）
 * - 連勝加分（僅勝場）：2 連勝 +2、3 連勝 +4、4 連勝 +6、5 連勝以上 +8
 */
export function computeRankedEloDelta(params: {
  myElo: number;
  opponentElo: number;
  outcome: 'win' | 'draw' | 'loss';
  correctCount?: number;
  totalQuestions?: number;
  /** 結算後的新排位連勝數（勝場傳 prev+1、平手傳 prev、敗場傳 0） */
  winStreak?: number;
}): EloDeltaResult {
  const prevElo = Math.max(MIN_ELO_FLOOR, Math.round(params.myElo || INITIAL_ELO));
  const oppElo = Math.max(MIN_ELO_FLOOR, Math.round(params.opponentElo || INITIAL_ELO));
  const expected = 1 / (1 + Math.pow(10, (oppElo - prevElo) / 400));
  const score = params.outcome === 'win' ? 1 : params.outcome === 'draw' ? 0.5 : 0;

  let baseDelta = Math.round(32 * (score - expected));
  if (params.outcome === 'win') {
    baseDelta = Math.max(8, baseDelta);
  } else if (params.outcome === 'loss') {
    if (prevElo < 920) {
      baseDelta = Math.round(baseDelta * 0.5);
    }
    baseDelta = Math.min(-4, baseDelta);
  }

  const winStreak = Math.max(0, Math.round(params.winStreak ?? (params.outcome === 'win' ? 1 : 0)));
  const { bonus: accuracyBonus, accuracyPct } = computeAccuracyBonus(
    params.correctCount,
    params.totalQuestions
  );
  const streakBonus = computeStreakBonus(params.outcome, winStreak);

  let totalRawDelta: number;
  if (params.outcome === 'win') {
    totalRawDelta = baseDelta + accuracyBonus + streakBonus;
  } else if (params.outcome === 'draw') {
    totalRawDelta = baseDelta + accuracyBonus;
  } else {
    // 敗場若達高答對率可減輕扣分，但最多抵銷至 0（不出現輸了反而倒加分）
    totalRawDelta = Math.min(0, baseDelta + accuracyBonus);
  }

  const nextElo = Math.max(MIN_ELO_FLOOR, prevElo + totalRawDelta);
  const actualDelta = nextElo - prevElo;
  const prevTier = eloToRankTier(prevElo);
  const nextTier = eloToRankTier(nextElo);
  const tierOrder: RankTierId[] = ['apprentice', 'bronze', 'silver', 'gold', 'reaper'];
  const promoted = tierOrder.indexOf(nextTier) > tierOrder.indexOf(prevTier);
  const demoted = tierOrder.indexOf(nextTier) < tierOrder.indexOf(prevTier);

  return {
    prevElo,
    nextElo,
    delta: actualDelta,
    baseDelta,
    accuracyBonus,
    streakBonus,
    accuracyPct,
    winStreak,
    prevTier,
    nextTier,
    promoted,
    demoted
  };
}
